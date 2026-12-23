/**
 * Demo data for testing the panel (products, variants, orders across all 9 statuses).
 * Everything it creates is ordinary panel data: edit or delete it from the admin.
 * Remove with: npm run seed:clear
 */
const { db, migrate } = require('../src/db');
const { createOrder, applyStatusChange } = require('../src/lib/orders');
const { hashPassword } = require('../src/lib/auth');

migrate();

const CATS = [
  ['سويت شيرت', 'Sweatshirts', 1], ['هودي', 'Hoodies', 2], ['جاكيتات', 'Jackets', 3], ['قمصان', 'Shirts', 4],
  ['بولو شيرت', 'Polo Shirts', 5], ['بناطيل', 'Trousers', 6], ['جينز', 'Jeans', 7], ['ترنج', 'Tracksuits', 8],
];
const catIds = {};
for (const [ar, en, i] of CATS) {
  let row = db.prepare('SELECT * FROM categories WHERE slug = ?').get(en.toLowerCase().replace(/\s+/g, '-'));
  if (!row) {
    const info = db.prepare('INSERT INTO categories (slug, name_ar, name_en, sort_order, is_active, show_in_menu) VALUES (?,?,?,?,1,1)')
      .run(en.toLowerCase().replace(/\s+/g, '-'), ar, en, i);
    catIds[ar] = Number(info.lastInsertRowid);
  } else catIds[ar] = row.id;
}

const COLORS = [['كحلي', '#1b2c47'], ['أسود', '#14110e'], ['بيج', '#cbb99b'], ['رمادي', '#6f6f6f'], ['أخضر غامق', '#2f4436']];
const colorIds = {};
for (const [n, hex] of COLORS) {
  let r = db.prepare('SELECT * FROM colors WHERE name_ar = ?').get(n);
  if (!r) r = { id: Number(db.prepare('INSERT INTO colors (name_ar, hex, sort_order) VALUES (?,?,?)').run(n, hex, Object.keys(colorIds).length).lastInsertRowid) };
  colorIds[n] = r.id;
}
const sizes = db.prepare('SELECT * FROM sizes ORDER BY sort_order').all();
const sizeIds = Object.fromEntries(sizes.map(s => [s.name, s.id]));

const PRODUCTS = [
  { name: 'بليزر كتان', en: 'Linen Blazer', sku: 'SM-BZ-001', cat: 'جاكيتات', price: 225000, compare: 275000, cost: 135000,
    img: 'blazer-902521b6-m.webp', desc: 'بليزر كتان بياقة كلاسيك وزراير، تفصيل مريح للاستخدام اليومي.',
    colors: ['كحلي', 'رمادي'], sizes: ['M', 'L', 'XL'], stock: 4 },
  { name: 'جاكيت كشمير', en: 'Cashmere Jacket', sku: 'SM-JK-002', cat: 'جاكيتات', price: 250000, compare: null, cost: 150000,
    img: 'cashmere-12081e43-m.webp', desc: 'جاكيت كشمير بياقة وسحاب كامل، خامة دافية وخفيفة.',
    colors: ['رمادي', 'أسود'], sizes: ['M', 'L', 'XL', '2XL'], stock: 3 },
  { name: 'ترنج PEARLESS', en: 'Pearless Tracksuit', sku: 'SM-TR-003', cat: 'ترنج', price: 250000, compare: 290000, cost: 150000,
    img: 'tracksuit-pearless-80cf8fb9-m.webp', desc: 'ترنج هودي وجوجر مطابق، قماش قطني ثقيل.',
    colors: ['أخضر غامق', 'كحلي'], sizes: ['M', 'L', 'XL', '2XL'], stock: 5 },
  { name: 'بلوفر تريكو وافل', en: 'Waffle Knit Polo', sku: 'SM-PL-004', cat: 'بولو شيرت', price: 185000, compare: null, cost: 110000,
    img: 'polo-waffle-26c4a6b1-m.webp', desc: 'بلوفر تريكو بياقة بولو وتلات أزرار، قماش وافل.',
    colors: ['أسود', 'بيج'], sizes: ['M', 'L', 'XL'], stock: 6 },
  { name: 'بليزر كتان فاتح', en: 'Light Linen Blazer', sku: 'SM-BZ-005', cat: 'جاكيتات', price: 210000, compare: null, cost: 128000,
    img: 'blazer-a2869b56-m.webp', desc: 'بليزر كتان بلون فاتح، مناسب للصيف والمناسبات.',
    colors: ['بيج'], sizes: ['L', 'XL'], stock: 2 },
  { name: 'هودي سمرة الأساسي', en: 'SAMRA Core Hoodie', sku: 'SM-HD-006', cat: 'هودي', price: 145000, compare: 165000, cost: 85000,
    img: 'cashmere-618ad126-m.webp', desc: 'هودي قطني ثقيل بشعار سمرة، قصّة واسعة.',
    colors: ['أسود', 'كحلي', 'بيج'], sizes: ['S', 'M', 'L', 'XL', '2XL'], stock: 8 },
];

for (const p of PRODUCTS) {
  if (db.prepare('SELECT id FROM products WHERE sku = ?').get(p.sku)) continue;
  const slug = p.en.toLowerCase().replace(/\s+/g, '-');
  const info = db.prepare(`INSERT INTO products (sku, slug, name_ar, name_en, short_desc, description, material, care, origin_country,
      category_id, price, compare_price, cost_price, is_active, is_featured, is_new, seo_title, seo_description)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)`).run(
    p.sku, slug, p.name, p.en, p.desc, p.desc, 'قطن / كتان', 'غسيل جاف أو يدوي بماء بارد', 'مصر',
    catIds[p.cat] || null, p.price, p.compare, p.cost, Math.random() > 0.6 ? 1 : 0, Math.random() > 0.5 ? 1 : 0,
    `${p.name} · سمرة`, p.desc);
  const pid = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO product_images (product_id, path, alt, sort_order) VALUES (?,?,?,0)').run(pid, '/img/demo/' + p.img, p.name);
  for (const c of p.colors) for (const s of p.sizes) {
    const stock = Math.random() < 0.15 ? 0 : p.stock + Math.floor(Math.random() * 4);
    db.prepare('INSERT INTO product_variants (product_id, color_id, size_id, sku, stock_qty, low_stock_alert) VALUES (?,?,?,?,?,2)')
      .run(pid, colorIds[c], sizeIds[s], `${p.sku}-${c.slice(0, 2)}-${s}`, stock);
  }
}

// ---- demo orders ----
const existing = db.prepare("SELECT COUNT(*) n FROM orders WHERE source = 'demo'").get().n;
if (existing === 0) {
  const owner = db.prepare('SELECT * FROM users ORDER BY id LIMIT 1').get();
  const govs = db.prepare('SELECT * FROM governorates WHERE is_active = 1').all();
  const names = ['أحمد سمير', 'محمد جابر', 'كريم عبد الله', 'يوسف حسن', 'مصطفى فتحي', 'عمرو سعيد', 'شريف مجدي', 'حسام الدين'];
  const variants = db.prepare('SELECT v.*, p.name_ar, p.price, p.cost_price, p.id AS product_id, c.name_ar AS color, s.name AS size, s.id AS size_id, c.id AS color_id FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN colors c ON c.id = v.color_id LEFT JOIN sizes s ON s.id = v.size_id WHERE v.stock_qty > 3').all();
  const statuses = ['delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'shipped', 'out_for_delivery', 'confirmed', 'preparing', 'new', 'new', 'cancelled', 'returned', 'delivery_failed'];
  statuses.forEach((st, idx) => {
    const g = govs[idx % govs.length];
    const v1 = variants[(idx * 3) % variants.length];
    const v2 = variants[(idx * 5 + 1) % variants.length];
    const items = [{ variant_id: v1.id, product_id: v1.product_id, product_name: v1.name_ar, variant_label: `${v1.color || ''} · ${v1.size || ''}`, sku: v1.sku, qty: 1 + (idx % 2), unit_price: v1.price, unit_cost: v1.cost_price }];
    if (idx % 3 === 0 && v2.id !== v1.id) items.push({ variant_id: v2.id, product_id: v2.product_id, product_name: v2.name_ar, variant_label: `${v2.color || ''} · ${v2.size || ''}`, sku: v2.sku, qty: 1, unit_price: v2.price, unit_cost: v2.cost_price });
    const subtotal = items.reduce((s, i) => s + i.qty * i.unit_price, 0);
    const discount = idx % 4 === 0 ? Math.round(subtotal * 0.1) : 0;
    const shipping = g.shipping_cost;
    const orderId = createOrder({
      customer_name: names[idx % names.length], customer_phone: '010' + String(10000000 + idx * 1234567).slice(0, 8),
      governorate_id: g.id, governorate_name: g.name_ar, city: 'مركز المدينة', address: `شارع ${idx + 1} — عمارة ${idx + 3}`,
      notes_customer: idx === 2 ? 'يرجى الاتصال قبل التوصيل' : null,
      subtotal, discount_total: discount, shipping_total: shipping, shipping_cost_actual: Math.round(shipping * 0.75),
      total: subtotal - discount + shipping, items, source: 'demo',
      coupon_code: discount ? 'WELCOME10' : null,
    }, { user: owner });
    const daysAgo = 24 - idx;
    const d = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    db.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(d, orderId);
    if (st !== 'new') applyStatusChange(orderId, 'confirmed', { user: owner, note: 'تأكيد تجريبي' });
    if (['preparing', 'shipped', 'out_for_delivery', 'delivered', 'returned'].includes(st)) applyStatusChange(orderId, 'preparing', { user: owner });
    if (['shipped', 'out_for_delivery', 'delivered', 'returned'].includes(st)) {
      applyStatusChange(orderId, 'shipped', { user: owner, note: 'تم التسليم لشركة الشحن' });
      db.prepare('UPDATE orders SET shipping_company = ?, tracking_number = ? WHERE id = ?').run('أرامكس', 'ARX' + (100000 + idx), orderId);
    }
    if (['out_for_delivery', 'delivered', 'returned'].includes(st)) applyStatusChange(orderId, 'out_for_delivery', { user: owner });
    if (st === 'delivered') applyStatusChange(orderId, 'delivered', { user: owner, note: 'تم التحصيل' });
    if (st === 'cancelled') applyStatusChange(orderId, 'cancelled', { user: owner, reason: 'العميل غيّر رأيه' });
    if (st === 'returned') applyStatusChange(orderId, 'delivered', { user: owner });
    if (st === 'returned') applyStatusChange(orderId, 'returned', { user: owner, reason: 'المقاس مش مناسب' });
    if (st === 'delivery_failed') applyStatusChange(orderId, 'delivery_failed', { user: owner, reason: 'العميل مش بيرد على التليفون' });
  });
  console.log('demo orders created:', statuses.length);
}

// demo coupon
if (!db.prepare("SELECT 1 FROM coupons WHERE code = 'WELCOME10'").get()) {
  db.prepare(`INSERT INTO coupons (code, description, type, value, min_order_total, per_customer_limit, applies_to, is_active)
    VALUES ('WELCOME10','خصم ١٠٪ على أول طلب', 'percent', 10, 100000, 1, 'all', 1)`).run();
}
console.log('products:', db.prepare('SELECT COUNT(*) n FROM products').get().n,
  '· variants:', db.prepare('SELECT COUNT(*) n FROM product_variants').get().n,
  '· orders:', db.prepare('SELECT COUNT(*) n FROM orders').get().n);
