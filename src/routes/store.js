const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const sharp = require('sharp');
const { db, settingsAll, settingsGet, availableOf, audit } = require('../db');
const { payInfo } = require('../lib/pay');

// نسخة التجربة: نفس المتجر، بس الدفع الحقيقي متوقف ومفيش أي بيانات تخص صاحب العلامة
const TRIAL = process.env.SAMRA_TRIAL === '1';
function storeSettings() {
  const s = settingsAll();
  // contact details come from the owner's environment, never from the published repo
  if (process.env.SAMRA_WHATSAPP) s.whatsapp = String(process.env.SAMRA_WHATSAPP).replace(/\D/g, '');
  if (process.env.SAMRA_PHONE) s.phone = String(process.env.SAMRA_PHONE);
  if (process.env.GA4_MEASUREMENT_ID) s.ga4_id = String(process.env.GA4_MEASUREMENT_ID);
  if (process.env.META_PIXEL_ID) s.meta_pixel_id = String(process.env.META_PIXEL_ID);
  if (process.env.TIKTOK_PIXEL_ID) s.tiktok_pixel_id = String(process.env.TIKTOK_PIXEL_ID);
  if (process.env.GSC_VERIFICATION) s.gsc_verification = String(process.env.GSC_VERIFICATION);
  if (TRIAL) {
    s.trial = true;
    s.instapay_handle = '';
    s.vodafone_cash_number = '';
    s.payment_note = 'نسخة تجريبية: الدفع الحقيقي متوقف، والطلب بيتسجل بدون أي تحصيل.';
  }
  // what the customer can actually pay with: COD always, transfers only when the data is saved
  s.pay = payInfo(s);
  /* سطر السياسة: الشحن والتوصيل والاستبدال — من نفس الإعدادات اللي بتظهر في الصفحات */
  try {
    const pv = require('../lib/cart').shippingPreview();
    const days = db.prepare('SELECT MIN(delivery_days_min) a, MAX(delivery_days_max) b FROM governorates WHERE is_active = 1').get();
    const ar = n => Number(n).toLocaleString('ar-EG', { useGrouping: false });
    const shipTxt = pv.mode === 'fixed' ? ('شحن ' + ar(pv.cost / 100) + ' ج.م لكل المحافظات') : 'الشحن بيتحسب حسب المحافظة';
    const daysTxt = (days && days.a && days.b) ? ('توصيل ' + ar(days.a) + '–' + ar(days.b) + ' أيام عمل') : '';
    s.policy_line = [shipTxt, daysTxt, s.return_policy_note || 'استبدال واسترجاع خلال ١٤ يوم'].filter(Boolean).join(' · ');
  } catch (e) { s.policy_line = s.shipping_note || ''; }
  if (!s.map_url) s.map_url = 'https://maps.google.com/?q=30.247839,31.353663';
  if (!s.hours_note) s.hours_note = 'يوميًا من ١٢ الظهر لـ١٢ بالليل';
  return s;
}
const { getOrCreateCart, cartItems, summarize, shippingFor, shippingPreview, cartCount } = require('../lib/cart');
const { validateCoupon } = require('../lib/coupons');
const { createOrder } = require('../lib/orders');
const { str, int, isEgyptPhone, normalizePhone } = require('../lib/validate');
const { money, fmtDate, STATUS } = require('../lib/fmt');
const capi = require('../lib/capi');

const router = express.Router();

/* ---------- helpers ---------- */
const CARD_SQL = `
  SELECT p.*, c.name_ar AS cat_name, c.slug AS cat_slug,
    (SELECT i.path FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_card DESC, i.sort_order, i.id LIMIT 1) AS img,
    (SELECT COUNT(DISTINCT v.color_id) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) AS colors_count,
    (SELECT IFNULL(SUM(v.stock_qty - v.reserved_qty),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) AS avail,
    (SELECT IFNULL(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status = 'delivered') AS sold_delivered,
    (SELECT IFNULL(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status NOT IN ('cancelled','returned','delivery_failed')) AS sold_open,
    (SELECT GROUP_CONCAT(nm, ' · ') FROM (
        SELECT s2.name AS nm FROM product_variants v2 JOIN sizes s2 ON s2.id = v2.size_id
        WHERE v2.product_id = p.id AND v2.is_active = 1 AND (v2.stock_qty - v2.reserved_qty) > 0
        GROUP BY s2.id ORDER BY s2.sort_order)) AS sizes_avail
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

function publishedProducts(extraWhere = '1=1', args = [], order = 'p.id DESC', limit = 12) {
  return db.prepare(`${CARD_SQL} WHERE p.deleted_at IS NULL AND p.is_active = 1 AND ${extraWhere} ORDER BY ${order} LIMIT ?`)
    .all(...args, limit);
}

function productBySlug(slug) {
  const p = db.prepare(`${CARD_SQL} WHERE p.slug = ? AND p.deleted_at IS NULL AND p.is_active = 1`).get(slug);
  if (!p) return null;
  const images = db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id').all(p.id);
  const variants = db.prepare(`SELECT v.*, c.name_ar AS color, c.hex, s.name AS size
    FROM product_variants v LEFT JOIN colors c ON c.id = v.color_id LEFT JOIN sizes s ON s.id = v.size_id
    WHERE v.product_id = ? AND v.is_active = 1 ORDER BY c.sort_order, s.sort_order`).all(p.id);
  const colors = [];
  for (const v of variants) {
    let c = colors.find(x => x.name === v.color);
    if (!c) { c = { id: v.color_id, name: v.color || 'اللون الأساسي', hex: v.hex, sizes: [] }; colors.push(c); }
    c.sizes.push({ id: v.id, size: v.size, available: v.stock_qty - v.reserved_qty, price: v.price_override || p.price });
  }
  const reviews = db.prepare("SELECT * FROM reviews WHERE product_id = ? AND status = 'published' ORDER BY id DESC LIMIT 8").all(p.id);
  for (const r of reviews) r.author_display = r.show_name ? r.author_name : 'عميل SAMRA';
  const rating = require('../lib/reviews').ratingOf(p.id);
  const related = db.prepare(`${CARD_SQL} WHERE p.deleted_at IS NULL AND p.is_active = 1 AND p.id != ? AND (p.category_id = ? OR ? IS NULL)
    ORDER BY (p.category_id = ?) DESC, p.id DESC LIMIT 4`).all(p.id, p.category_id, p.category_id, p.category_id);
  db.prepare('UPDATE products SET views_count = views_count + 1 WHERE id = ?').run(p.id);
  return { p, images, variants, colors, reviews, rating, related };
}

function govAreas() {
  const out = {};
  for (const a of db.prepare('SELECT governorate_id, name_ar FROM governorate_areas ORDER BY name_ar').all()) {
    (out[a.governorate_id] = out[a.governorate_id] || []).push(a.name_ar);
  }
  return out;
}
function checkoutGovs() {
  return db.prepare('SELECT * FROM governorates WHERE is_active = 1 ORDER BY sort_order').all();
}

function cartView(req, res) {
  const cart = getOrCreateCart(req, res);
  const items = cartItems(cart.id);
  const sum = summarize(cart, items);
  const govId = cart.governorate_id || null;
  const ship = shippingFor(govId, sum.subtotal - sum.discount);
  return { cart, items, sum, ship, count: cartCount(cart) };
}

/* ---------- shared locals ---------- */
const UTM_COOKIE = 'samra_utm';
function readUtm(req) {
  const raw = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(UTM_COOKIE + '='));
  if (!raw) return {};
  try { return JSON.parse(decodeURIComponent(raw.split('=').slice(1).join('='))); } catch { return {}; }
}
router.use((req, res, next) => {
  res.locals.s = storeSettings();
  res.locals.navCats = db.prepare('SELECT slug, name_ar FROM categories WHERE is_active = 1 AND show_in_menu = 1 ORDER BY sort_order, name_ar').all();
  // first landing wins: keep the campaign that brought the visitor until the order is placed
  const q = req.query || {};
  if (q.utm_source || q.utm_medium || q.utm_campaign) {
    const utm = {
      source: str(q.utm_source, 60) || null, medium: str(q.utm_medium, 60) || null,
      campaign: str(q.utm_campaign, 80) || null, content: str(q.utm_content, 80) || null,
      term: str(q.utm_term, 80) || null, at: new Date().toISOString(),
    };
    res.cookie(UTM_COOKIE, encodeURIComponent(JSON.stringify(utm)), { maxAge: 1000 * 3600 * 24 * 30, path: '/', sameSite: 'lax' });
    res.locals.utm = utm;
  } else {
    res.locals.utm = readUtm(req);
  }
  next();
});

/* ---------- home ---------- */
router.get('/', (req, res) => {
  const s = storeSettings();
  const newArrivals = publishedProducts('1=1', [], 'p.is_new DESC, p.id DESC', 8);
  const bestSellers = publishedProducts("(SELECT IFNULL(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status = 'delivered') > 0", [], 'sold_delivered DESC, p.id DESC', 4);
  const offers = publishedProducts('p.compare_price IS NOT NULL AND p.compare_price > p.price', [], '((p.compare_price - p.price) * 100 / p.compare_price) DESC', 4);
  const cats = db.prepare(`SELECT c.*, (SELECT i.path FROM product_images i JOIN products p ON p.id = i.product_id
      WHERE p.category_id = c.id AND p.deleted_at IS NULL ORDER BY i.sort_order LIMIT 1) AS img,
      (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL AND p.is_active = 1) AS n
    FROM categories c WHERE c.is_active = 1 AND c.show_in_menu = 1
      AND (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL AND p.is_active = 1) > 0
    ORDER BY c.sort_order, c.name_ar`).all();
  // البطل في الرئيسية: المنتج المميز اللي عليه صورة، وإلا أحدث منتج عليه صورة
  const hero = newArrivals.find(p => p.is_featured && p.img) || newArrivals.find(p => p.img) || newArrivals[0] || null;
  const reviews = db.prepare("SELECT r.*, p.name_ar, p.slug FROM reviews r JOIN products p ON p.id = r.product_id WHERE r.status='published' ORDER BY r.id DESC LIMIT 3").all();
  for (const r of reviews) r.author_display = r.show_name ? r.author_name : 'عميل SAMRA';
  const story = page('about');
  res.render('store/home', { title: s.store_name_ar || 'SAMRA', s, hero, newArrivals, bestSellers, offers, cats, reviews, story, count: cartCount(getOrCreateCart(req, res)) });
});

/* ---------- listing ---------- */
function listing(req, res, { base, title, where, args, defaultSort }) {
  const sort = str(req.query.sort, 20) || defaultSort || 'new';
  const orderMap = {
    new: 'p.id DESC',
    price_asc: 'p.price ASC',
    price_desc: 'p.price DESC',
    best: 'sold_delivered DESC, p.id DESC',
  };
  const sortSql = orderMap[sort] || 'p.id DESC';
  const size = str(req.query.size, 10);
  const color = str(req.query.color, 40);
  const availOnly = req.query.avail === '1';
  const maxPrice = int(req.query.max, 0);

  const w = [where];
  const a = [...args];
  if (size) { w.push('EXISTS (SELECT 1 FROM product_variants v JOIN sizes sz ON sz.id = v.size_id WHERE v.product_id = p.id AND sz.name = ? AND (v.stock_qty - v.reserved_qty) > 0)'); a.push(size); }
  if (color) { w.push('EXISTS (SELECT 1 FROM product_variants v JOIN colors cc ON cc.id = v.color_id WHERE v.product_id = p.id AND cc.name_ar = ?)'); a.push(color); }
  if (availOnly) w.push('(SELECT IFNULL(SUM(v.stock_qty - v.reserved_qty),0) FROM product_variants v WHERE v.product_id = p.id) > 0');
  if (maxPrice) { w.push('p.price <= ?'); a.push(maxPrice * 100); }

  const rows = db.prepare(`${CARD_SQL} WHERE p.deleted_at IS NULL AND p.is_active = 1 AND ${w.join(' AND ')} ORDER BY ${sortSql} LIMIT 60`).all(...a);
  const sizes = db.prepare('SELECT * FROM sizes ORDER BY sort_order').all();
  const colors = db.prepare('SELECT * FROM colors ORDER BY sort_order').all();
  res.render('store/listing', {
    title, rows, sizes, colors, sort, base,
    filters: { size, color, avail: availOnly, max: maxPrice },
    count: cartCount(getOrCreateCart(req, res)),
  });
}

router.get('/c/:slug', (req, res) => {
  const cat = db.prepare('SELECT * FROM categories WHERE slug = ? AND is_active = 1').get(req.params.slug);
  if (!cat) return res.status(404).render('store/404', { title: 'التصنيف غير موجود', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
  listing(req, res, {
    base: '/c/' + cat.slug, title: cat.name_ar,
    where: '(p.category_id = ? OR p.category_id IN (SELECT id FROM categories WHERE parent_id = ?))',
    args: [cat.id, cat.id],
  });
});

router.get('/new', (req, res) => listing(req, res, { base: '/new', title: 'وصل حديثًا', where: '1=1', args: [] }));
router.get('/best', (req, res) => listing(req, res, { base: '/best', title: 'الأكثر مبيعًا', where: '1=1', args: [], defaultSort: 'best' }));
router.get('/offers', (req, res) => listing(req, res, { base: '/offers', title: 'العروض', where: 'p.compare_price IS NOT NULL AND p.compare_price > p.price', args: [] }));

router.get('/search', (req, res) => {
  const q = str(req.query.q, 60);
  const like = `%${q}%`;
  listing(req, res, {
    base: '/search?q=' + encodeURIComponent(q), title: q ? `نتائج البحث: ${q}` : 'ابحث',
    where: q ? '(p.name_ar LIKE ? OR p.name_en LIKE ? OR p.sku LIKE ? OR p.description LIKE ?)' : '1=0',
    args: q ? [like, like, like, like] : [],
  });
});

/* ---------- product ---------- */
router.get('/p/:slug', (req, res) => {
  const data = productBySlug(req.params.slug);
  if (!data) return res.status(404).render('store/404', { title: 'المنتج غير موجود', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
  const s = storeSettings();
  res.render('store/product', {
    title: data.p.name_ar, s, ...data,
    count: cartCount(getOrCreateCart(req, res)),
    discountPct: data.p.compare_price ? Math.round((1 - data.p.price / data.p.compare_price) * 100) : 0,
    trackEvent: { name: 'view_item', params: { currency: 'EGP', value: data.p.price / 100, items: [{ item_id: data.p.sku || String(data.p.id), item_name: data.p.name_ar, price: data.p.price / 100 }] } },
  });
});

/* ---------- cart ---------- */
router.get('/cart', (req, res) => {
  const v = cartView(req, res);
  res.render('store/cart', { title: 'السلة', ...v, shipPreview: shippingPreview(), govs: db.prepare('SELECT * FROM governorates WHERE is_active = 1 ORDER BY sort_order').all(), s: storeSettings() });
});

router.post('/cart/add', (req, res) => {
  const variantId = int(req.body.variant_id);
  const qty = Math.max(1, int(req.body.qty, 1));
  const cart = getOrCreateCart(req, res);
  const v = db.prepare('SELECT * FROM product_variants WHERE id = ? AND is_active = 1').get(variantId);
  if (!v) return res.redirect('/cart?err=' + encodeURIComponent('المنتج غير متاح'));
  const avail = availableOf(v);
  const existing = db.prepare('SELECT * FROM cart_items WHERE cart_id = ? AND variant_id = ?').get(cart.id, variantId);
  const wanted = (existing ? existing.qty : 0) + qty;
  if (avail <= 0) return res.redirect((req.body.back || '/cart') + '?err=' + encodeURIComponent('المقاس ده خلص من المخزون'));
  const finalQty = Math.min(wanted, avail);
  if (existing) db.prepare('UPDATE cart_items SET qty = ? WHERE id = ?').run(finalQty, existing.id);
  else db.prepare('INSERT INTO cart_items (cart_id, variant_id, qty) VALUES (?,?,?)').run(cart.id, variantId, finalQty);
  db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);
  const back = str(req.body.back, 200) || '/cart';
  res.redirect(back + (finalQty < wanted ? '?err=' + encodeURIComponent('الكمية المتاحة أقل، حجزنا لك المتاح فقط') : '?ok=' + encodeURIComponent('تمت الإضافة للسلة')));
});

router.post('/cart/qty', (req, res) => {
  const cart = getOrCreateCart(req, res);
  const itemId = int(req.body.item_id), qty = int(req.body.qty, 1);
  const item = db.prepare('SELECT ci.*, v.stock_qty, v.reserved_qty FROM cart_items ci JOIN product_variants v ON v.id = ci.variant_id WHERE ci.id = ? AND ci.cart_id = ?').get(itemId, cart.id);
  if (!item) return res.redirect('/cart');
  if (qty <= 0) db.prepare('DELETE FROM cart_items WHERE id = ?').run(itemId);
  else {
    const avail = item.stock_qty - item.reserved_qty;
    db.prepare('UPDATE cart_items SET qty = ? WHERE id = ?').run(Math.min(qty, Math.max(1, avail)), itemId);
  }
  res.redirect('/cart');
});

router.post('/cart/remove', (req, res) => {
  const cart = getOrCreateCart(req, res);
  db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(int(req.body.item_id), cart.id);
  res.redirect('/cart');
});

router.post('/cart/coupon', (req, res) => {
  const cart = getOrCreateCart(req, res);
  const back = str(req.body.back, 200) || '/cart';
  const code = str(req.body.coupon_code, 30).toUpperCase();
  if (!code) { db.prepare('UPDATE carts SET coupon_code = NULL WHERE id = ?').run(cart.id); return res.redirect(back); }
  const items = cartItems(cart.id).map(i => ({ product_id: i.product_id, category_id: null, qty: i.qty, unit_price: i.price_override || i.price }));
  const subtotal = items.reduce((s, i) => s + i.qty * i.unit_price, 0);
  const r = validateCoupon(code, { subtotal, items, customerId: null });
  if (!r.ok) return res.redirect(back + '?err=' + encodeURIComponent(r.message));
  db.prepare('UPDATE carts SET coupon_code = ? WHERE id = ?').run(code, cart.id);
  res.redirect(back + '?ok=' + encodeURIComponent('تم تطبيق الكوبون ' + code + (r.discount ? ' — الخصم ' + (r.discount / 100).toLocaleString('en-EG') + ' ج.م' : '')));
});

router.post('/cart/governorate', (req, res) => {
  const cart = getOrCreateCart(req, res);
  db.prepare('UPDATE carts SET governorate_id = ? WHERE id = ?').run(int(req.body.governorate_id) || null, cart.id);
  res.redirect(str(req.body.back, 200) || '/cart');
});

/* ---------- checkout ---------- */
const usedCheckoutTokens = new Map();
function checkoutToken(res, req) {
  const t = crypto.randomBytes(12).toString('hex');
  res.cookie('samra_ck', t, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 60 * 1000 });
  return t;
}
router.get('/checkout', (req, res) => {
  const v = cartView(req, res);
  if (!v.items.length) return res.redirect('/cart');
  res.render('store/checkout', {
    formToken: checkoutToken(res, req),
    title: 'إتمام الطلب', ...v, s: storeSettings(), shipPreview: shippingPreview(),
    govs: checkoutGovs(), areas: govAreas(), utm: res.locals.utm || {},
    trackEvent: { name: 'begin_checkout', params: { currency: 'EGP', value: (v.sum.subtotal - v.sum.discount) / 100, items: v.sum.lines.length } },
  });
});

router.post('/checkout', (req, res) => {
  const v = cartView(req, res);
  const s = storeSettings();
  /* duplicate-order protection: the same rendered checkout form can only create one order */
  const sentToken = String(req.body.form_token || '');
  const seen = sentToken ? usedCheckoutTokens.get(sentToken) : null;
  if (seen && seen.number && Date.now() - seen.at < 30 * 60 * 1000) {
    return res.redirect(`/order/${seen.number}?t=${seen.access}`);
  }
  if (sentToken) usedCheckoutTokens.set(sentToken, { at: Date.now(), number: '', access: '' });
  if (!v.items.length) return res.redirect('/cart');
  const name = str(req.body.customer_name, 120);
  const phone = normalizePhone(req.body.customer_phone);
  const govId = int(req.body.governorate_id);
  const city = str(req.body.city, 80);
  const phoneAlt = normalizePhone(req.body.phone_alt || '');
  const address = str(req.body.address, 400);
  const notes = str(req.body.notes_customer, 400);
  // a payment method with no saved destination never becomes an order
  const method = s.pay.methods.includes(req.body.payment_method) ? req.body.payment_method : 'cod';
  const errs = [];
  if (name.length < 3) errs.push('الاسم مطلوب');
  if (!isEgyptPhone(phone)) errs.push('رقم الهاتف غير صحيح (١١ رقم يبدأ بـ 010/011/012/015)');
  const gov = govId ? db.prepare('SELECT * FROM governorates WHERE id = ? AND is_active = 1').get(govId) : null;
  if (!gov) errs.push('اختر المحافظة');
  if (city.length < 2) errs.push('المنطقة/المدينة مطلوبة');
  if (phoneAlt && !isEgyptPhone(phoneAlt)) errs.push('رقم الهاتف البديل غير صحيح');
  if (address.length < 8) errs.push('العنوان بالتفصيل مطلوب');
  // the area must belong to the chosen governorate: "القاهرة — الخانكة" is the classic mix-up
  if (gov && city) {
    const otherGov = db.prepare('SELECT name_ar FROM governorates WHERE name_ar = ? AND id != ?').get(city, gov.id);
    const sameName = city === gov.name_ar;
    const known = db.prepare('SELECT 1 FROM governorate_areas WHERE governorate_id = ? AND name_ar = ?').get(gov.id, city);
    if (otherGov && !sameName) errs.push(`«${city}» تبع محافظة ${otherGov.name_ar}، مش ${gov.name_ar}. غيّر المحافظة أو صحّح المنطقة.`);
    else if (!known && !sameName && db.prepare('SELECT 1 FROM governorates WHERE name_ar = ?').get(city)) errs.push('المنطقة مش مطابقة للمحافظة المختارة');
  }
  if (errs.length) {
    return res.status(400).render('store/checkout', {
      title: 'إتمام الطلب', ...v, s, shipPreview: shippingPreview(), govs: checkoutGovs(), areas: govAreas(), utm: res.locals.utm || {},
      errors: errs, form: req.body,
    });
  }
  const ship = shippingFor(govId, v.sum.subtotal - v.sum.discount);
  const shippingTotal = v.sum.freeShipping ? 0 : ship.cost;
  const total = v.sum.subtotal - v.sum.discount + shippingTotal;
  const items = v.sum.lines.map(l => ({
    variant_id: l.variant_id, product_id: l.product_id, product_name: l.name_ar,
    variant_label: [l.color, l.size].filter(Boolean).join(' · '), sku: l.sku,
    qty: l.qty, unit_price: l.unit_price, unit_cost: l.cost_price || 0,
  }));
  try {
    const utm = res.locals.utm || {};
    const orderId = createOrder({
      customer_name: name, customer_phone: phone, phone_alt: phoneAlt || null,
      governorate_id: gov.id, governorate_name: gov.name_ar,
      city, address, notes_customer: notes || null, payment_method: method,
      subtotal: v.sum.subtotal, discount_total: v.sum.discount, shipping_total: shippingTotal,
      shipping_cost_actual: Number(settingsGet('courier_cost_default', 0) || 0),
      total, coupon_id: v.sum.coupon ? v.sum.coupon.id : null, coupon_code: v.sum.coupon ? v.sum.coupon.code : null,
      items, source: 'web',
      utm_source: utm.source || null, utm_medium: utm.medium || null, utm_campaign: utm.campaign || null,
      utm_content: utm.content || null, utm_term: utm.term || null,
    });
    const token = crypto.randomBytes(16).toString('hex');
    db.prepare('UPDATE orders SET access_token = ? WHERE id = ?').run(token, orderId);
    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(v.cart.id);
    db.prepare('UPDATE carts SET coupon_code = NULL, governorate_id = NULL WHERE id = ?').run(v.cart.id);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    // server-side purchase event (no-op until the owner adds a CAPI token)
    capi.sendPurchase(order, items).catch(() => {});
    if (sentToken) usedCheckoutTokens.set(sentToken, { at: Date.now(), number: order.order_number, access: token });
    res.redirect(`/order/${order.order_number}?t=${token}&send=1`);
  } catch (e) {
    const msg = e.code === 'STOCK' ? 'أحد المقاسات نفد من المخزون أثناء إتمام الطلب. راجع السلة.' : 'حصل خطأ في إنشاء الطلب، جرّب تاني.';
    res.status(409).render('store/checkout', {
      title: 'إتمام الطلب', ...v, s, shipPreview: shippingPreview(), govs: checkoutGovs(), areas: govAreas(), utm: res.locals.utm || {},
      errors: [msg], form: req.body,
    });
  }
});


/* ---------- whatsapp order message (owner's exact layout) ---------- */
function waOrderMessage(order, items, s) {
  const line = (k, v) => `${k}: ${v === null || v === undefined ? '' : v}`;
  const out = [
    'طلب جديد من متجر SAMRA',
    '',
    line('رقم الطلب', order.order_number),
    line('اسم العميل', order.customer_name),
    line('رقم الهاتف', order.customer_phone),
    line('المحافظة', order.governorate_name || ''),
    line('المنطقة', order.city || ''),
    line('العنوان', order.address || ''),
    '',
  ];
  items.forEach((it) => {
    out.push(line('المنتج', it.product_name));
    out.push(line('اللون', it.color_name || ''));
    out.push(line('المقاس', it.size_name || ''));
    out.push(line('الكمية', it.qty));
    out.push(line('سعر المنتج', money(it.unit_price)));
    out.push('');
  });
  out.push(line('الشحن', order.shipping_total ? money(order.shipping_total) : 'مجاني'));
  out.push(line('الإجمالي النهائي', money(order.total)));
  out.push('');
  out.push('يرجى تأكيد الطلب.');
  return out.join('\n');
}
function waUrlFor(text, s) {
  const num = String(s.whatsapp || '').replace(/\D/g, '');
  return 'https://wa.me/' + num + '?text=' + encodeURIComponent(text);
}

/* ---------- order confirmation + tracking ---------- */
router.get('/order/:number', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(req.params.number);
  if (!order) return res.status(404).render('store/404', { title: 'الطلب غير موجود', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
  if (req.query.t !== order.access_token) {
    return res.redirect('/track?err=' + encodeURIComponent('من فضلك أدخل رقم الهاتف لتأكيد الطلب'));
  }
  const items = db.prepare(`SELECT oi.*, c.name_ar AS color_name, sz.name AS size_name
      FROM order_items oi
      LEFT JOIN product_variants v ON v.id = oi.variant_id
      LEFT JOIN colors c ON c.id = v.color_id
      LEFT JOIN sizes sz ON sz.id = v.size_id
      WHERE oi.order_id = ? ORDER BY oi.id`).all(order.id);
  const history = db.prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id').all(order.id);
  if (order.governorate_id) {
    const g = db.prepare('SELECT delivery_days_min, delivery_days_max FROM governorates WHERE id = ?').get(order.governorate_id);
    if (g && g.delivery_days_max) order.gov_days = g.delivery_days_min + '–' + g.delivery_days_max + ' أيام عمل';
  }
  const s = storeSettings();
  const waText = waOrderMessage(order, items, s);
  const changeWaText = 'مرحبًا سمرة، عايز أعدل حاجة في طلب رقم ' + order.order_number + '.' +
    (order.change_request ? '\nالمطلوب: ' + order.change_request : '');
  res.render('store/order', {
    changeWaUrl: waUrlFor(changeWaText, s), changeWaText,
    title: `طلب ${order.order_number}`, order, items, history, s,
    waUrl: waUrlFor(waText, s), waText, autoSend: req.query.send === '1',
    count: cartCount(getOrCreateCart(req, res)),
    trackEvent: { name: 'purchase', params: { transaction_id: order.order_number, currency: 'EGP', value: order.total / 100, shipping: order.shipping_total / 100, items: items.length } },
  });
});

/* ---------- customer confirms the order, or asks for a change ---------- */
function orderByNumber(n) { return db.prepare('SELECT * FROM orders WHERE order_number = ?').get(String(n || '').toUpperCase()); }

router.post('/order/:number/confirm', (req, res) => {
  const order = orderByNumber(req.params.number);
  if (!order) return res.status(404).render('store/404', { title: 'الطلب غير موجود', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
  if (req.query.t !== order.access_token) return res.redirect('/track?err=' + encodeURIComponent('من فضلك أدخل رقم الهاتف لتأكيد الطلب'));
  if (order.confirm_state !== 'confirmed') {
    db.prepare("UPDATE orders SET confirm_state='confirmed', confirmed_at=COALESCE(confirmed_at, datetime('now')), updated_at=datetime('now') WHERE id=?").run(order.id);
    audit(null, 'order.confirmed_by_customer', 'order', order.id, { order_number: order.order_number });
  }
  res.redirect(`/order/${order.order_number}?t=${order.access_token}&ok=` + encodeURIComponent('تم تأكيد الطلب. شكرًا لك.'));
});

router.post('/order/:number/change', (req, res) => {
  const order = orderByNumber(req.params.number);
  if (!order) return res.status(404).render('store/404', { title: 'الطلب غير موجود', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
  if (req.query.t !== order.access_token) return res.redirect('/track?err=' + encodeURIComponent('من فضلك أدخل رقم الهاتف لتأكيد الطلب'));
  const text = String(req.body.change_text || '').trim().slice(0, 600);
  if (!text) return res.redirect(`/order/${order.order_number}?t=${order.access_token}&err=` + encodeURIComponent('اكتب اللي عايز تغيّره الأول'));
  db.prepare("UPDATE orders SET confirm_state='change_requested', change_request=?, change_request_at=datetime('now'), updated_at=datetime('now') WHERE id=?").run(text, order.id);
  audit(null, 'order.change_requested', 'order', order.id, { order_number: order.order_number });
  res.redirect(`/order/${order.order_number}?t=${order.access_token}&changed=1`);
});

/* ---------- transfer receipt upload (instapay / vodafone cash) ---------- */
const RECEIPT_DIR = path.join(__dirname, '..', '..', 'public', 'uploads', 'receipts');
fs.mkdirSync(RECEIPT_DIR, { recursive: true });
const receiptUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

router.post('/order/:number/receipt', receiptUpload.single('receipt'), async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(String(req.params.number || '').toUpperCase());
  if (!order) return res.status(404).render('store/404', { title: 'الطلب غير موجود', s: storeSettings(), count: 0 });
  if (req.query.t !== order.access_token) return res.redirect('/track?err=' + encodeURIComponent('من فضلك أدخل رقم الهاتف لتأكيد الطلب'));
  if (!req.file) return res.redirect(`/order/${order.order_number}?t=${order.access_token}&err=` + encodeURIComponent('اختار صورة الإيصال الأول'));
  if (!/^image\//.test(req.file.mimetype)) return res.redirect(`/order/${order.order_number}?t=${order.access_token}&err=` + encodeURIComponent('الملف لازم يكون صورة'));
  const name = `rc-${order.id}-${Date.now()}.webp`;
  try {
    await sharp(req.file.buffer).rotate().resize({ width: 1400, withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(RECEIPT_DIR, name));
    db.prepare("UPDATE orders SET payment_receipt_path = ?, payment_receipt_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
      .run('/uploads/receipts/' + name, order.id);
    db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, user_name, created_at)
      VALUES (?,?,?,?,?, datetime('now'))`).run(order.id, order.status, order.status, 'العميل رفع صورة إيصال التحويل', 'العميل');
    res.redirect(`/order/${order.order_number}?t=${order.access_token}&ok=` + encodeURIComponent('وصلنا الإيصال، هنراجعه ونشحن الطلب.'));
  } catch (e) {
    console.error('receipt failed', e.message);
    res.redirect(`/order/${order.order_number}?t=${order.access_token}&err=` + encodeURIComponent('الصورة مش واضحة أو مش مقروءة، جرّب صورة تانية'));
  }
});

router.get('/track', (req, res) => {
  res.render('store/track', { title: 'تتبع الطلب', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
});

router.post('/track', (req, res) => {
  const number = str(req.body.order_number, 30).toUpperCase();
  const phone = normalizePhone(req.body.phone);
  const order = db.prepare('SELECT * FROM orders WHERE UPPER(order_number) = ?').get(number);
  if (!order || order.customer_phone !== phone) {
    return res.status(404).render('store/track', { title: 'تتبع الطلب', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)), err: 'مفيش طلب بالبيانات دي. راجع رقم الطلب والهاتف.' });
  }
  res.redirect(`/order/${order.order_number}?t=${order.access_token}`);
});

/* ---------- reviews: اللينك اللي بيتبعت بعد التسليم ---------- */
const rv = require('../lib/reviews');

function reviewPageState(req, res) {
  const token = String(req.params.token || '').trim();
  const s = storeSettings();
  const order = token ? db.prepare('SELECT * FROM orders WHERE review_token = ?').get(token) : null;
  const base = { title: 'قيّم طلبك', s, count: cartCount(getOrCreateCart(req, res)), token };
  if (!order) return { ...base, state: 'notfound' };
  if (order.status !== 'delivered') return { ...base, state: 'not_delivered', order };
  if (order.review_submitted_at) return { ...base, state: 'done', order, products: rv.orderProducts(order.id) };
  return { ...base, state: 'form', order, products: rv.orderProducts(order.id) };
}

function demoReviewOrder() {
  // أوردر تجريبي ثابت في الداتابيز الأساسية، بيظهر كتلميح في نسخة التجربة بس
  try { return db.prepare("SELECT order_number, customer_phone FROM orders WHERE review_token = 'demo2026'").get() || null; } catch { return null; }
}

router.get('/review', (req, res) => {
  const s = storeSettings();
  res.render('store/review', { title: 'قيّم طلبك', s, demo: s.trial ? demoReviewOrder() : null, count: cartCount(getOrCreateCart(req, res)), state: 'lookup', token: '' });
});

router.post('/review', (req, res) => {
  const s = storeSettings();
  const number = str(req.body.order_number, 30).toUpperCase();
  const phone = normalizePhone(req.body.phone);
  const order = db.prepare('SELECT * FROM orders WHERE UPPER(order_number) = ?').get(number);
  const base = { title: 'قيّم طلبك', s, demo: s.trial ? demoReviewOrder() : null, count: cartCount(getOrCreateCart(req, res)), state: 'lookup', token: '' };
  if (!order || order.customer_phone !== phone) {
    return res.status(404).render('store/review', { ...base, err: 'مفيش طلب بالبيانات دي. راجع رقم الطلب والهاتف.' });
  }
  if (order.status !== 'delivered') {
    return res.status(400).render('store/review', { ...base, err: 'التقييم بيتاح بعد تسليم الطلب.' });
  }
  const token = rv.ensureReviewToken(order);
  res.redirect('/review/' + token);
});

router.get('/review/:token', (req, res) => {
  const st = reviewPageState(req, res);
  db.prepare("UPDATE orders SET review_requested_at = COALESCE(review_requested_at, datetime('now')) WHERE review_token = ?").run(st.token);
  res.status(st.state === 'notfound' ? 404 : 200).render('store/review', st);
});

router.post('/review/:token', (req, res) => {
  const st = reviewPageState(req, res);
  if (st.state !== 'form') return res.status(st.state === 'notfound' ? 404 : 400).render('store/review', { ...st, err: st.state === 'done' ? 'التقييم وصلنا قبل كده، شكرًا لك.' : 'التقييم متاح بعد تسليم الطلب.' });
  const order = st.order;
  const rating = Math.min(5, Math.max(1, int(req.body.rating, 0)));
  const body = str(req.body.body, 800);
  const showName = req.body.show_name === '1' ? 1 : 0;
  if (!rating) return res.status(400).render('store/review', { ...st, err: 'اختار عدد النجوم الأول.' });
  const name = order.customer_name || rv.ANON_NAME;
  const products = rv.orderProducts(order.id);
  if (!products.length) return res.status(400).render('store/review', { ...st, err: 'مفيش منتجات في الطلب ده.' });
  const ins = db.prepare(`INSERT INTO reviews (product_id, customer_id, order_id, author_name, rating, body, status, show_name) VALUES (?,?,?,?,?,?,'pending',?)`);
  const add = db.transaction(() => {
    for (const p of products) {
      const dup = db.prepare('SELECT 1 FROM reviews WHERE product_id = ? AND order_id = ?').get(p.id, order.id);
      if (!dup) ins.run(p.id, order.customer_id || null, order.id, name, rating, body || null, showName);
    }
    db.prepare("UPDATE orders SET review_submitted_at = datetime('now') WHERE id = ?").run(order.id);
  });
  add();
  res.redirect('/review/' + st.token + '?ok=1');
});

/* ---------- static pages ---------- */
function page(slug) {
  const p = db.prepare('SELECT * FROM pages WHERE slug = ? AND is_published = 1').get(slug);
  if (!p) return null;
  // نسخة التجربة: أي لينك دفع حقيقي بيتشال من نص الصفحات
  if (TRIAL && p.body_html) {
    p.body_html = p.body_html
      .replace(/<a[^>]*>\s*(https?:\/\/)?ipn\.eg[^<]*<\/a>/gi, 'بيانات التحويل بتظهر في النسخة النهائية')
      .replace(/(https?:\/\/)?ipn\.eg[^\s"'<]*/gi, 'بيانات التحويل بتظهر في النسخة النهائية');
  }
  return p;
}

function renderPageBody(html, s) {
  const wa = String(s.whatsapp || '').replace(/\D/g, '');
  return String(html || '')
    .replace(/\{\{whatsapp\}\}/g, wa ? ('https://wa.me/' + wa) : '/pages/contact')
    .replace(/\{\{phone\}\}/g, s.phone || '')
    .replace(/\{\{facebook\}\}/g, s.facebook || '')
    .replace(/\{\{instagram\}\}/g, s.instagram || '')
    .replace(/\{\{hours\}\}/g, s.hours_note || '')
    .replace(/\{\{pay_line\}\}/g, (s.pay && s.pay.line) || 'كاش عند الاستلام')
    .replace(/\{\{pay_transfer\}\}/g, (s.pay && s.pay.transferNote) || '');
}
router.get('/pages/:slug', (req, res) => {
  const p = page(req.params.slug);
  if (!p) return res.status(404).render('store/404', { title: 'الصفحة غير موجودة', s: storeSettings(), count: cartCount(getOrCreateCart(req, res)) });
  const ps = storeSettings();
  p.body_html = renderPageBody(p.body_html, ps);
  res.render('store/page', { title: p.title_ar, p, s: ps, count: cartCount(getOrCreateCart(req, res)) });
});

/* ---------- seo ---------- */
router.get('/sitemap.xml', (req, res) => {
  const base = settingsGet('site_url', 'https://samraegypt.com');
  const urls = ['/', '/new', '/best', '/offers', '/pages/about', '/pages/contact', '/pages/shipping', '/pages/returns', '/pages/size-guide', '/pages/faq'];
  db.prepare('SELECT slug FROM products WHERE deleted_at IS NULL AND is_active = 1').all().forEach(p => urls.push('/p/' + p.slug));
  db.prepare('SELECT slug FROM categories WHERE is_active = 1').all().forEach(c => urls.push('/c/' + c.slug));
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${base}${u}</loc></url>`).join('\n')}
</urlset>`);
});
router.get('/robots.txt', (req, res) => {
  if (TRIAL) return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  res.type('text/plain').send(`User-agent: *\nDisallow: /cart\nDisallow: /checkout\nDisallow: /order/\nDisallow: /admin\nAllow: /\nSitemap: ${settingsGet('site_url', 'https://samraegypt.com')}/sitemap.xml\n`);
});

module.exports = router;
