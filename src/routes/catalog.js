const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const { db, audit, adjustStock } = require('../db');
const { requireArea } = require('../lib/auth');
const { slugify, str, int } = require('../lib/validate');
const { parseMoney, money } = require('../lib/fmt');
const { parse: parseCsv, toCsv } = require('../lib/csv');
const { cleanSku, hasArabic, ensureSkus } = require('../lib/sku');

const router = express.Router();
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });

function uniqueSlug(base, table, id) {
  let s = slugify(base) || 'item';
  let n = 1, candidate = s;
  while (true) {
    const row = db.prepare(`SELECT id FROM ${table} WHERE slug = ?`).get(candidate);
    if (!row || row.id === id) return candidate;
    candidate = `${s}-${++n}`;
  }
}

/* ======================= PRODUCTS ======================= */
router.get('/products', requireArea('products'), (req, res) => {
  const q = str(req.query.q, 80);
  const cat = int(req.query.cat, 0);
  const state = str(req.query.state, 20);
  const page = Math.max(1, int(req.query.page, 1));
  const per = 25;
  const where = ['p.deleted_at IS NULL'];
  const args = [];
  if (q) { where.push('(p.name_ar LIKE ? OR p.sku LIKE ? OR p.name_en LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (cat) { where.push('p.category_id = ?'); args.push(cat); }
  if (state === 'active') where.push('p.is_active = 1');
  if (state === 'hidden') where.push('p.is_active = 0');
  if (state === 'out') where.push('(SELECT IFNULL(SUM(stock_qty - reserved_qty),0) FROM product_variants v WHERE v.product_id = p.id) <= 0');
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM products p WHERE ${w}`).get(...args).n;
  const rows = db.prepare(`
    SELECT p.*, c.name_ar AS cat,
      (SELECT COUNT(*) FROM product_variants v WHERE v.product_id = p.id) AS variants,
      (SELECT IFNULL(SUM(v.stock_qty - v.reserved_qty),0) FROM product_variants v WHERE v.product_id = p.id) AS avail,
      (SELECT i.path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS img
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`).all(...args, per, (page - 1) * per);
  res.render('products/list', {
    title: 'المنتجات', rows, total, page, per, pages: Math.max(1, Math.ceil(total / per)),
    cats: db.prepare('SELECT * FROM categories ORDER BY sort_order, name_ar').all(),
  });
});

/* ---- products CSV ---- */
router.get('/products/export.csv', requireArea('products'), (req, res) => {
  const rows = db.prepare(`SELECT p.sku, p.name_ar, p.name_en, c.name_ar AS category, p.price, p.compare_price, p.cost_price,
      p.is_active, p.short_desc, p.description, p.material, p.care, p.origin_country,
      co.name_ar AS color, s.name AS size, v.sku AS variant_sku, v.stock_qty, v.price_override, v.cost_override, v.low_stock_alert
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN product_variants v ON v.product_id = p.id
    LEFT JOIN colors co ON co.id = v.color_id
    LEFT JOIN sizes s ON s.id = v.size_id
    WHERE p.deleted_at IS NULL ORDER BY p.id, co.sort_order, s.sort_order`).all();
  const head = ['كود المنتج', 'الاسم', 'الاسم بالإنجليزي', 'التصنيف', 'السعر', 'السعر قبل الخصم', 'التكلفة',
    'ظاهر', 'وصف مختصر', 'الوصف', 'الخامة', 'العناية', 'بلد المنشأ', 'اللون', 'المقاس', 'كود المتغير', 'المخزون', 'سعر المتغير', 'تكلفة المتغير', 'حد التنبيه'];
  const out = [head];
  for (const r of rows) {
    out.push([r.sku || '', r.name_ar, r.name_en || '', r.category || '', (r.price / 100).toFixed(2),
      r.compare_price ? (r.compare_price / 100).toFixed(2) : '', (r.cost_price / 100).toFixed(2), r.is_active ? 1 : 0,
      r.short_desc || '', r.description || '', r.material || '', r.care || '', r.origin_country || '',
      r.color || '', r.size || '', r.variant_sku || '', r.stock_qty == null ? '' : r.stock_qty,
      r.price_override ? (r.price_override / 100).toFixed(2) : '', r.cost_override ? (r.cost_override / 100).toFixed(2) : '', r.low_stock_alert == null ? '' : r.low_stock_alert]);
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="samra-products-${res.locals.today}.csv"`);
  res.send(toCsv(out));
});

router.get('/products/import', requireArea('products'), (req, res) => {
  res.render('products/import', { title: 'استيراد منتجات ومخزون' });
});

router.post('/products/import', requireArea('products'), (req, res) => {
  const text = String(req.body.csv || '');
  const rows = parseCsv(text);
  if (rows.length < 2) return res.redirect('/admin/products/import?err=' + encodeURIComponent('الصق بيانات CSV فيها عنوان وصف واحد على الأقل'));
  const head = rows[0].map(h => String(h).trim());
  const idx = (name) => head.indexOf(name);
  const col = { sku: idx('كود المنتج'), name: idx('الاسم'), en: idx('الاسم بالإنجليزي'), cat: idx('التصنيف'),
    price: idx('السعر'), compare: idx('السعر قبل الخصم'), cost: idx('التكلفة'), active: idx('ظاهر'),
    short: idx('وصف مختصر'), desc: idx('الوصف'), material: idx('الخامة'), care: idx('العناية'), origin: idx('بلد المنشأ'),
    color: idx('اللون'), size: idx('المقاس'), vsku: idx('كود المتغير'), stock: idx('المخزون'),
    vprice: idx('سعر المتغير'), vcost: idx('تكلفة المتغير'), alert: idx('حد التنبيه') };
  if (col.name < 0 || col.price < 0) return res.redirect('/admin/products/import?err=' + encodeURIComponent('الملف لازم يحتوي على عمودي «الاسم» و«السعر» على الأقل'));
  let created = 0, updated = 0, variants = 0, skipped = 0;
  db.transaction(() => {
    for (const r of rows.slice(1)) {
      const val = k => (col[k] >= 0 ? String(r[col[k]] == null ? '' : r[col[k]]).trim() : '');
      const name = val('name');
      if (!name) { skipped++; continue; }
      const sku = cleanSku(val('sku'), 40) || null;
      const catName = val('cat');
      const cat = catName ? db.prepare('SELECT id FROM categories WHERE name_ar = ? OR name_en = ?').get(catName, catName) : null;
      const data = {
        name_ar: name, name_en: val('en') || null, short_desc: val('short') || null, description: val('desc') || null,
        material: val('material') || null, care: val('care') || null, origin_country: val('origin') || null,
        category_id: cat ? cat.id : null, price: parseMoney(val('price')),
        compare_price: val('compare') ? parseMoney(val('compare')) : null, cost_price: parseMoney(val('cost')),
        is_active: val('active') === '0' ? 0 : 1,
      };
      let product = sku ? db.prepare('SELECT * FROM products WHERE sku = ?').get(sku) : db.prepare('SELECT * FROM products WHERE name_ar = ?').get(name);
      if (product) {
        db.prepare(`UPDATE products SET name_ar=@name_ar, name_en=@name_en, short_desc=@short_desc, description=@description,
          material=@material, care=@care, origin_country=@origin_country, category_id=@category_id, price=@price,
          compare_price=@compare_price, cost_price=@cost_price, is_active=@is_active, updated_at=datetime('now') WHERE id=@id`)
          .run({ ...data, id: product.id });
        updated++;
      } else {
        const slug = uniqueSlug(data.name_en || name, 'products', null);
        const info = db.prepare(`INSERT INTO products (sku, slug, name_ar, name_en, short_desc, description, material, care, origin_country,
            category_id, price, compare_price, cost_price, is_active) VALUES (@sku,@slug,@name_ar,@name_en,@short_desc,@description,
            @material,@care,@origin_country,@category_id,@price,@compare_price,@cost_price,@is_active)`).run({ ...data, sku, slug });
        product = { id: Number(info.lastInsertRowid) };
        created++;
      }
      const colorName = val('color'), sizeName = val('size'), stockRaw = val('stock');
      if (colorName || sizeName) {
        let colorId = null, sizeId = null;
        if (colorName) {
          let c = db.prepare('SELECT id FROM colors WHERE name_ar = ?').get(colorName);
          if (!c) c = { id: Number(db.prepare('INSERT INTO colors (name_ar) VALUES (?)').run(colorName).lastInsertRowid) };
          colorId = c.id;
        }
        if (sizeName) {
          let s2 = db.prepare('SELECT id FROM sizes WHERE name = ?').get(sizeName.toUpperCase());
          if (!s2) s2 = { id: Number(db.prepare('INSERT INTO sizes (name) VALUES (?)').run(sizeName.toUpperCase()).lastInsertRowid) };
          sizeId = s2.id;
        }
        const existing = db.prepare('SELECT * FROM product_variants WHERE product_id = ? AND IFNULL(color_id,0) = ? AND IFNULL(size_id,0) = ?').get(product.id, colorId || 0, sizeId || 0);
        const stock = stockRaw === '' ? (existing ? existing.stock_qty : 0) : Math.max(0, parseInt(stockRaw, 10) || 0);
        const vprice = val('vprice') ? parseMoney(val('vprice')) : null;
        const vcost = val('vcost') ? parseMoney(val('vcost')) : null;
        const alert = val('alert') ? parseInt(val('alert'), 10) : 2;
        if (existing) {
          db.prepare(`UPDATE product_variants SET sku=?, stock_qty=?, price_override=?, cost_override=?, low_stock_alert=?, updated_at=datetime('now') WHERE id=?`)
            .run(val('vsku') || existing.sku, stock, vprice, vcost, alert, existing.id);
        } else {
          db.prepare(`INSERT INTO product_variants (product_id, color_id, size_id, sku, stock_qty, price_override, cost_override, low_stock_alert)
            VALUES (?,?,?,?,?,?,?,?)`).run(product.id, colorId, sizeId, val('vsku') || null, stock, vprice, vcost, alert);
        }
        variants++;
      }
    }
  })();
  for (const row of db.prepare('SELECT id FROM products WHERE deleted_at IS NULL').all()) ensureSkus(row.id);
  audit(req.user, 'import', 'product', null, `${created} جديد / ${updated} محدّث / ${variants} متغير`);
  res.redirect('/admin/products?ok=' + encodeURIComponent(`تم الاستيراد: ${created} منتج جديد، ${updated} محدّث، ${variants} متغير${skipped ? '، ' + skipped + ' سطر متجاهل' : ''}`));
});

function loadProductForm(id) {
  return {
    cats: db.prepare('SELECT * FROM categories ORDER BY sort_order, name_ar').all(),
    colors: db.prepare('SELECT * FROM colors ORDER BY sort_order, id').all(),
    sizes: db.prepare('SELECT * FROM sizes ORDER BY sort_order, id').all(),
    product: id ? db.prepare('SELECT * FROM products WHERE id = ?').get(id) : null,
    images: id ? db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id').all(id) : [],
    variants: id ? db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id').all(id) : [],
  };
}

router.get('/products/new', requireArea('products'), (req, res) => {
  res.render('products/form', { title: 'منتج جديد', ...loadProductForm(null), isNew: true });
});

function productPayload(body) {
  return {
    sku: cleanSku(str(body.sku, 60), 40) || null,
    name_ar: str(body.name_ar, 160),
    name_en: str(body.name_en, 160) || null,
    short_desc: str(body.short_desc, 300) || null,
    description: str(body.description, 6000) || null,
    material: str(body.material, 300) || null,
    care: str(body.care, 600) || null,
    origin_country: str(body.origin_country, 80) || null,
    category_id: int(body.category_id, 0) || null,
    price: parseMoney(body.price),
    compare_price: body.compare_price ? parseMoney(body.compare_price) : null,
    cost_price: parseMoney(body.cost_price),
    is_active: body.is_active ? 1 : 0,
    is_featured: body.is_featured ? 1 : 0,
    is_new: body.is_new ? 1 : 0,
    seo_title: str(body.seo_title, 160) || null,
    seo_description: str(body.seo_description, 300) || null,
  };
}

router.post('/products', requireArea('products'), (req, res) => {
  const p = productPayload(req.body);
  if (!p.name_ar) return res.redirect('/admin/products/new?err=' + encodeURIComponent('اسم المنتج مطلوب'));
  p.slug = uniqueSlug(req.body.slug || p.name_en || p.name_ar, 'products', null);
  const info = db.prepare(`INSERT INTO products (sku, slug, name_ar, name_en, short_desc, description, material, care, origin_country,
      category_id, price, compare_price, cost_price, is_active, is_featured, is_new, seo_title, seo_description)
    VALUES (@sku,@slug,@name_ar,@name_en,@short_desc,@description,@material,@care,@origin_country,@category_id,@price,@compare_price,
      @cost_price,@is_active,@is_featured,@is_new,@seo_title,@seo_description)`).run(p);
  const id = Number(info.lastInsertRowid);
  ensureSkus(id);
  audit(req.user, 'create', 'product', id, p.name_ar);
  const note = hasArabic(req.body.sku) ? 'تم إنشاء المنتج، وكود المنتج اتحول لحروف إنجليزية. ' : 'تم إنشاء المنتج. ';
  res.redirect(`/admin/products/${id}?ok=` + encodeURIComponent(note + 'أضف الألوان والمقاسات والمخزون.'));
});

router.get('/products/:id', requireArea('products'), (req, res) => {
  const data = loadProductForm(int(req.params.id));
  if (!data.product) return res.status(404).render('error', { title: 'غير موجود', message: 'المنتج غير موجود', user: req.user });
  res.render('products/form', { title: data.product.name_ar, ...data, isNew: false });
});

router.post('/products/:id', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  const p = productPayload(req.body);
  p.slug = uniqueSlug(req.body.slug || p.name_en || p.name_ar, 'products', id);
  db.prepare(`UPDATE products SET sku=@sku, slug=@slug, name_ar=@name_ar, name_en=@name_en, short_desc=@short_desc, description=@description,
      material=@material, care=@care, origin_country=@origin_country, category_id=@category_id, price=@price, compare_price=@compare_price,
      cost_price=@cost_price, is_active=@is_active, is_featured=@is_featured, is_new=@is_new, seo_title=@seo_title, seo_description=@seo_description,
      updated_at=datetime('now') WHERE id=@id`).run({ ...p, id });
  ensureSkus(id);
  audit(req.user, 'update', 'product', id, p.name_ar);
  res.redirect(`/admin/products/${id}?ok=` + encodeURIComponent('تم حفظ بيانات المنتج'));
});

router.post('/products/:id/delete', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  db.prepare("UPDATE products SET deleted_at = datetime('now'), is_active = 0 WHERE id = ?").run(id);
  audit(req.user, 'delete', 'product', id, '');
  res.redirect('/admin/products?ok=' + encodeURIComponent('تم حذف المنتج'));
});

router.post('/products/:id/images', requireArea('products'), upload.array('images', 8), async (req, res) => {
  const id = int(req.params.id);
  const files = req.files || [];
  let n = 0;
  for (const f of files) {
    try {
      const hash = crypto.randomBytes(6).toString('hex');
      const name = `p${id}-${hash}.webp`;
      await sharp(f.buffer).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 86 }).toFile(path.join(UPLOAD_DIR, name));
      db.prepare('INSERT INTO product_images (product_id, path, alt, sort_order) VALUES (?,?,?,?)')
        .run(id, '/uploads/' + name, str(req.body.alt, 160) || null, 0);
      n++;
    } catch (e) { console.error('image failed', e.message); }
  }
  audit(req.user, 'upload', 'product', id, `${n} صورة`);
  res.redirect(`/admin/products/${id}?ok=` + encodeURIComponent(`تم رفع ${n} صورة`));
});

router.post('/products/:id/images/:imgId/delete', requireArea('products'), (req, res) => {
  const id = int(req.params.id), imgId = int(req.params.imgId);
  const img = db.prepare('SELECT * FROM product_images WHERE id = ? AND product_id = ?').get(imgId, id);
  if (img) {
    db.prepare('DELETE FROM product_images WHERE id = ?').run(imgId);
    const f = path.join(UPLOAD_DIR, path.basename(img.path));
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  res.redirect(`/admin/products/${id}?ok=` + encodeURIComponent('تم حذف الصورة'));
});

/* ---- variants matrix: keys look like stock[3:7] ---- */
function parseMatrixKeys(body) {
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    const m = k.match(/^(stock|sku|price|cost|alert)\[(\d+):(\d+)\]$/);
    if (!m) continue;
    const key = `${m[2]}:${m[3]}`;
    out[key] = out[key] || {};
    out[key][m[1]] = v;
  }
  return out;
}

router.post('/products/:id/variants', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!product) return res.status(404).send('not found');
  const posted = parseMatrixKeys(req.body);
  const existing = db.prepare('SELECT * FROM product_variants WHERE product_id = ?').all(id);
  const byKey = new Map(existing.map(v => [`${v.color_id || 0}:${v.size_id || 0}`, v]));
  let created = 0, updated = 0, removed = 0;
  db.transaction(() => {
    for (const [key, cell] of Object.entries(posted)) {
      const [colorId, sizeId] = key.split(':').map(Number);
      const stockRaw = String(cell.stock == null ? '' : cell.stock).trim();
      const v = byKey.get(key);
      const sku = str(cell.sku, 60) || null;
      const price = cell.price ? parseMoney(cell.price) : null;
      const cost = cell.cost ? parseMoney(cell.cost) : null;
      const alert = cell.alert !== undefined && cell.alert !== '' ? int(cell.alert, 2) : 2;
      if (stockRaw === '') {
        if (v && v.reserved_qty === 0 && v.stock_qty === 0) { db.prepare('DELETE FROM product_variants WHERE id = ?').run(v.id); removed++; }
        continue;
      }
      const stock = Math.max(0, int(stockRaw, 0));
      if (v) {
        db.prepare(`UPDATE product_variants SET sku=?, price_override=?, cost_override=?, low_stock_alert=?, updated_at=datetime('now') WHERE id=?`)
          .run(sku, price, cost, alert, v.id);
        if (stock !== v.stock_qty) {
          const delta = stock - v.stock_qty;
          db.prepare('UPDATE product_variants SET stock_qty = ? WHERE id = ?').run(stock, v.id);
          require('../db').logMovement(v.id, delta, stock, 'manual', { refType: 'product', refId: id, note: 'تعديل مخزون من صفحة المنتج', userId: req.user.id });
        }
        updated++;
      } else {
        const info = db.prepare(`INSERT INTO product_variants (product_id, color_id, size_id, sku, stock_qty, price_override, cost_override, low_stock_alert)
          VALUES (?,?,?,?,?,?,?,?)`).run(id, colorId || null, sizeId || null, sku, stock, price, cost, alert);
        require('../db').logMovement(Number(info.lastInsertRowid), stock, stock, 'manual', { refType: 'product', refId: id, note: 'إضافة متغير', userId: req.user.id });
        created++;
      }
    }
  })();
  ensureSkus(id);
  audit(req.user, 'variants', 'product', id, `+${created} / ~${updated} / -${removed}`);
  res.redirect(`/admin/products/${id}?ok=` + encodeURIComponent(`تم حفظ المخزون: ${created} جديد، ${updated} محدّث، ${removed} محذوف`));
});

router.post('/products/:id/stock', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  const variantId = int(req.body.variant_id);
  const delta = int(req.body.delta, 0);
  const note = str(req.body.note, 200) || 'تعديل سريع';
  try {
    if (delta !== 0) adjustStock(variantId, delta, 'manual', { refType: 'product', refId: id, note, userId: req.user.id });
    res.redirect(`/admin/products/${id}?ok=` + encodeURIComponent('تم تعديل المخزون'));
  } catch (e) {
    res.redirect(`/admin/products/${id}?err=` + encodeURIComponent(e.message));
  }
});

/* ======================= REVIEWS ======================= */
router.get('/reviews', requireArea('products'), (req, res) => {
  const status = ['pending', 'published', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const rows = db.prepare(`SELECT r.*, p.name_ar, p.slug, o.order_number, o.status AS order_status,
      o.customer_phone, o.delivered_at
    FROM reviews r JOIN products p ON p.id = r.product_id LEFT JOIN orders o ON o.id = r.order_id
    WHERE r.status = ? ORDER BY r.id DESC LIMIT 200`).all(status);
  const counts = { pending: 0, published: 0, rejected: 0 };
  for (const c of db.prepare('SELECT status, COUNT(*) n FROM reviews GROUP BY status').all()) counts[c.status] = c.n;
  // متوسط التقييم لكل منتج (المنشور بس)
  const perProduct = db.prepare(`SELECT p.id, p.name_ar, p.slug,
      COUNT(*) n, ROUND(AVG(r.rating), 1) avg
    FROM reviews r JOIN products p ON p.id = r.product_id
    WHERE r.status = 'published' GROUP BY p.id ORDER BY avg DESC, n DESC LIMIT 40`).all();
  // طلبات مستحقة/مستنية تبعتلها لينك التقييم
  const reviewPending = require('../lib/reviews').pendingReviewSends(20);
  res.render('reviews/list', { title: 'التقييمات', rows, status, counts, perProduct, reviewPending });
});

router.post('/reviews/:id/status', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  const status = ['pending', 'published', 'rejected'].includes(req.body.status) ? req.body.status : 'pending';
  db.prepare("UPDATE reviews SET status=?, moderated_by=?, moderated_at=datetime('now') WHERE id=?")
    .run(status, req.user.id, id);
  audit(req.user, 'moderate', 'review', id, status);
  res.redirect('/admin/reviews?status=' + status + '&ok=' + encodeURIComponent('تم تحديث التقييم'));
});

router.post('/reviews/:id/delete', requireArea('products'), (req, res) => {
  db.prepare('DELETE FROM reviews WHERE id = ?').run(int(req.params.id));
  audit(req.user, 'delete', 'review', int(req.params.id), '');
  res.redirect('/admin/reviews?ok=' + encodeURIComponent('تم حذف التقييم'));
});

/* ======================= CATEGORIES ======================= */
router.get('/categories', requireArea('categories'), (req, res) => {
  const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL) products
    FROM categories c ORDER BY c.sort_order, c.name_ar`).all();
  res.render('categories/list', { title: 'التصنيفات', rows });
});

router.post('/categories', requireArea('categories'), (req, res) => {
  const name = str(req.body.name_ar, 120);
  if (!name) return res.redirect('/admin/categories?err=' + encodeURIComponent('اسم التصنيف مطلوب'));
  const slug = uniqueSlug(req.body.slug || req.body.name_en || name, 'categories', null);
  const info = db.prepare(`INSERT INTO categories (parent_id, slug, name_ar, name_en, description, sort_order, is_active, show_in_menu, seo_title, seo_description)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(int(req.body.parent_id, 0) || null, slug, name, str(req.body.name_en, 120) || null,
    str(req.body.description, 600) || null, int(req.body.sort_order, 0), req.body.is_active ? 1 : 0, req.body.show_in_menu ? 1 : 0,
    str(req.body.seo_title, 160) || null, str(req.body.seo_description, 300) || null);
  audit(req.user, 'create', 'category', Number(info.lastInsertRowid), name);
  res.redirect('/admin/categories?ok=' + encodeURIComponent('تم إضافة التصنيف'));
});

router.post('/categories/:id', requireArea('categories'), (req, res) => {
  const id = int(req.params.id);
  const name = str(req.body.name_ar, 120);
  const slug = uniqueSlug(req.body.slug || req.body.name_en || name, 'categories', id);
  db.prepare(`UPDATE categories SET parent_id=?, slug=?, name_ar=?, name_en=?, description=?, sort_order=?, is_active=?, show_in_menu=?,
      seo_title=?, seo_description=?, updated_at=datetime('now') WHERE id=?`)
    .run(int(req.body.parent_id, 0) || null, slug, name, str(req.body.name_en, 120) || null, str(req.body.description, 600) || null,
      int(req.body.sort_order, 0), req.body.is_active ? 1 : 0, req.body.show_in_menu ? 1 : 0,
      str(req.body.seo_title, 160) || null, str(req.body.seo_description, 300) || null, id);
  audit(req.user, 'update', 'category', id, name);
  res.redirect('/admin/categories?ok=' + encodeURIComponent('تم حفظ التصنيف'));
});

router.post('/categories/:id/delete', requireArea('categories'), (req, res) => {
  const id = int(req.params.id);
  const n = db.prepare('SELECT COUNT(*) n FROM products WHERE category_id = ? AND deleted_at IS NULL').get(id).n;
  if (n > 0) return res.redirect('/admin/categories?err=' + encodeURIComponent(`مش هينفع تحذف: فيه ${n} منتج في التصنيف ده. انقلهم الأول.`));
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  audit(req.user, 'delete', 'category', id, '');
  res.redirect('/admin/categories?ok=' + encodeURIComponent('تم حذف التصنيف'));
});

/* ======================= COLORS / SIZES ======================= */
router.get('/attributes', requireArea('products'), (req, res) => {
  res.render('attributes', {
    title: 'الألوان والمقاسات',
    colors: db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM product_variants v WHERE v.color_id = c.id) used FROM colors c ORDER BY c.sort_order, c.id`).all(),
    sizes: db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM product_variants v WHERE v.size_id = s.id) used FROM sizes s ORDER BY s.sort_order, s.id`).all(),
  });
});

router.post('/attributes/colors', requireArea('products'), (req, res) => {
  const name = str(req.body.name_ar, 60);
  if (name) db.prepare('INSERT INTO colors (name_ar, name_en, hex, code, sort_order) VALUES (?,?,?,?,?)')
    .run(name, str(req.body.name_en, 60) || null, str(req.body.hex, 20) || null,
      cleanSku(req.body.code, 6) || cleanSku(req.body.name_en, 3) || null, int(req.body.sort_order, 0));
  res.redirect('/admin/attributes?ok=' + encodeURIComponent('تم إضافة اللون'));
});

router.post('/attributes/colors/:id', requireArea('products'), (req, res) => {
  db.prepare('UPDATE colors SET name_ar=?, name_en=?, hex=?, code=?, sort_order=? WHERE id=?')
    .run(str(req.body.name_ar, 60), str(req.body.name_en, 60) || null, str(req.body.hex, 20) || null,
      cleanSku(req.body.code, 6) || null, int(req.body.sort_order, 0), int(req.params.id));
  res.redirect('/admin/attributes?ok=' + encodeURIComponent('تم حفظ اللون'));
});

router.post('/attributes/colors/:id/delete', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  const used = db.prepare('SELECT COUNT(*) n FROM product_variants WHERE color_id = ?').get(id).n;
  if (used) return res.redirect('/admin/attributes?err=' + encodeURIComponent(`اللون مستخدم في ${used} متغير، مش هينفع يتحذف`));
  db.prepare('DELETE FROM colors WHERE id = ?').run(id);
  res.redirect('/admin/attributes?ok=' + encodeURIComponent('تم حذف اللون'));
});

router.post('/attributes/sizes', requireArea('products'), (req, res) => {
  const name = str(req.body.name, 20).toUpperCase();
  if (name) db.prepare('INSERT OR IGNORE INTO sizes (name, sort_order) VALUES (?,?)').run(name, int(req.body.sort_order, 0));
  res.redirect('/admin/attributes?ok=' + encodeURIComponent('تم إضافة المقاس'));
});

router.post('/attributes/sizes/:id', requireArea('products'), (req, res) => {
  db.prepare('UPDATE sizes SET name=?, sort_order=? WHERE id=?').run(str(req.body.name, 20).toUpperCase(), int(req.body.sort_order, 0), int(req.params.id));
  res.redirect('/admin/attributes?ok=' + encodeURIComponent('تم حفظ المقاس'));
});

router.post('/attributes/sizes/:id/delete', requireArea('products'), (req, res) => {
  const id = int(req.params.id);
  const used = db.prepare('SELECT COUNT(*) n FROM product_variants WHERE size_id = ?').get(id).n;
  if (used) return res.redirect('/admin/attributes?err=' + encodeURIComponent(`المقاس مستخدم في ${used} متغير، مش هينفع يتحذف`));
  db.prepare('DELETE FROM sizes WHERE id = ?').run(id);
  res.redirect('/admin/attributes?ok=' + encodeURIComponent('تم حذف المقاس'));
});

module.exports = router;
