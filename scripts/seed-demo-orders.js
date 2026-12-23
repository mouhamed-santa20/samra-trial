/**
 * بيانات طلبات للعرض والمراجعة: بتعمل طلبات موزعة على آخر ١٨ يوم بحالات مختلفة
 * (مسلّم / مرتجع / ملغي / فشل تسليم) عشان لوحة التحكم والتقارير والأكثر مبيعًا تبان حقيقية.
 * كلها بيانات تجريبية وممكن تتحذف من لوحة التحكم.
 */
const { db, settingsGet } = require('../src/db');
const { createOrder, applyStatusChange } = require('../src/lib/orders');

const variants = db.prepare(`SELECT v.id, v.stock_qty, v.reserved_qty, v.price_override, v.sku, p.id AS pid, p.name_ar, p.price, p.cost_price,
    c.name_ar AS color, s.name AS size, g.id AS gov_id, g.name_ar AS gov, g.shipping_cost
  FROM product_variants v JOIN products p ON p.id = v.product_id
  LEFT JOIN colors c ON c.id = v.color_id LEFT JOIN sizes s ON s.id = v.size_id,
  (SELECT id, name_ar, shipping_cost FROM governorates WHERE is_active = 1 ORDER BY sort_order LIMIT 1) g
  WHERE v.is_active = 1 AND p.is_active = 1 AND (v.stock_qty - v.reserved_qty) > 3
  ORDER BY v.id`).all();

const govs = db.prepare('SELECT * FROM governorates WHERE is_active = 1 ORDER BY sort_order').all();
const people = [
  ['أحمد سمير', '01001234567'], ['محمود عبد الله', '01112345678'], ['كريم فتحي', '01223456789'],
  ['مصطفى حسن', '01534567890'], ['عمرو صلاح', '01098765432'], ['طارق منصور', '01187654321'],
  ['يوسف إبراهيم', '01276543210'], ['حسام الدين', '01011223344'], ['شريف عادل', '01155667788'],
  ['بلال رضا', '01299887766'],
];
const cities = ['الخانكة', 'شبين القناطر', 'بنها', 'قليوب', 'طوخ'];

let seq = 0;
function pick(arr, i) { return arr[i % arr.length]; }

const plan = [
  'delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'delivered',
  'delivered', 'delivered', 'returned', 'cancelled', 'delivery_failed',
];

plan.forEach((outcome, i) => {
  const v = pick(variants, i * 3 + 1);
  const g = pick(govs, i * 2);
  const person = pick(people, i);
  const qty = 1 + (i % 2);
  const unit = v.price_override || v.price;
  const subtotal = unit * qty;
  const shipping = g.shipping_cost;
  const id = createOrder({
    customer_name: person[0], customer_phone: person[1],
    governorate_id: g.id, governorate_name: g.name_ar,
    city: pick(cities, i), address: `شارع ${10 + i}، عمارة ${i + 3}، الدور ${i % 4 + 1}`,
    payment_method: i % 4 === 1 ? 'instapay' : i % 5 === 2 ? 'vodafone_cash' : 'cod',
    subtotal, discount_total: 0, shipping_total: shipping,
    shipping_cost_actual: Number(settingsGet('courier_cost_default', 0) || 0),
    total: subtotal + shipping,
    items: [{
      variant_id: v.id, product_id: v.pid, product_name: v.name_ar,
      variant_label: [v.color, v.size].filter(Boolean).join(' · '), sku: v.sku,
      qty, unit_price: unit, unit_cost: v.cost_price || 0,
    }],
    source: 'web',
    utm_source: i % 3 === 0 ? 'instagram' : i % 3 === 1 ? 'facebook' : 'tiktok',
    utm_medium: 'social', utm_campaign: i % 2 ? 'winter-drop' : 'launch',
  }, {});
  const daysAgo = 17 - Math.floor(i * 1.4);
  const stamp = new Date(Date.now() - daysAgo * 86400000);
  const ts = stamp.toISOString().slice(0, 19).replace('T', ' ');
  db.prepare('UPDATE orders SET created_at = ?, updated_at = ? WHERE id = ?').run(ts, ts, id);
  if (outcome === 'delivered') {
    applyStatusChange(id, 'confirmed', { note: 'تأكيد تلقائي (بيانات عرض)' });
    applyStatusChange(id, 'shipped', { note: 'تسليم لشركة الشحن (بيانات عرض)' });
    applyStatusChange(id, 'delivered', { note: 'تم التسليم (بيانات عرض)' });
  } else if (outcome === 'returned') {
    applyStatusChange(id, 'confirmed', {});
    applyStatusChange(id, 'delivered', {});
    applyStatusChange(id, 'returned', { reason: 'العميل رفض الاستلام', note: 'مرتجع (بيانات عرض)' });
  } else if (outcome === 'cancelled') {
    applyStatusChange(id, 'cancelled', { reason: 'العميل غيّر رأيه', note: 'ملغي (بيانات عرض)' });
  } else if (outcome === 'delivery_failed') {
    applyStatusChange(id, 'confirmed', {});
    applyStatusChange(id, 'delivery_failed', { reason: 'العميل مش بيرد على التليفون', note: 'فشل تسليم (بيانات عرض)' });
  }
  seq++;
});

// مراجعة منشورة على منتج مسلّم
const delivered = db.prepare("SELECT o.id, o.customer_id, o.customer_name, i.product_id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.status='delivered' LIMIT 3").all();
for (const d of delivered) {
  const exists = db.prepare('SELECT 1 FROM reviews WHERE product_id = ? AND order_id = ?').get(d.product_id, d.id);
  if (!exists) {
    db.prepare("INSERT INTO reviews (product_id, customer_id, order_id, author_name, rating, body, status) VALUES (?,?,?,?,?,?,'published')")
      .run(d.product_id, d.customer_id, d.id, d.customer_name, 5, 'الخامة ممتازة والمقاس مظبوط، والتغليف نضيف.');
  }
}
console.log('demo orders created:', seq);
