const { db } = require('../db');

/** Validates a coupon against a cart. Returns {ok, discount, freeShipping, coupon, message} */
function validateCoupon(code, { subtotal, items, customerId }) {
  const c = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = UPPER(?)').get(String(code || '').trim());
  if (!c) return { ok: false, message: 'الكود غير موجود' };
  if (!c.is_active) return { ok: false, message: 'الكوبون غير مفعّل' };
  const today = new Date().toISOString().slice(0, 10);
  if (c.starts_at && today < c.starts_at.slice(0, 10)) return { ok: false, message: 'الكوبون لم يبدأ بعد' };
  if (c.ends_at && today > c.ends_at.slice(0, 10)) return { ok: false, message: 'الكوبون منتهي' };
  if (c.usage_limit && c.used_count >= c.usage_limit) return { ok: false, message: 'انتهى عدد مرات استخدام الكوبون' };
  if (c.min_order_total && subtotal < c.min_order_total) return { ok: false, message: 'الحد الأدنى للطلب غير متحقق' };
  if (c.per_customer_limit && customerId) {
    const used = db.prepare('SELECT COUNT(*) n FROM coupon_redemptions WHERE coupon_id = ? AND customer_id = ?').get(c.id, customerId).n;
    if (used >= c.per_customer_limit) return { ok: false, message: 'تم استخدام الكوبون من قبل' };
  }
  if (c.first_order_only && customerId) {
    const n = db.prepare('SELECT COUNT(*) n FROM orders WHERE customer_id = ?').get(customerId).n;
    if (n > 0) return { ok: false, message: 'الكوبون لأول طلب فقط' };
  }
  let eligible = subtotal;
  if (c.applies_to !== 'all') {
    const targets = db.prepare('SELECT target_type, target_id FROM coupon_targets WHERE coupon_id = ?').all(c.id);
    const prodIds = new Set(targets.filter(t => t.target_type === 'product').map(t => t.target_id));
    const catIds = new Set(targets.filter(t => t.target_type === 'category').map(t => t.target_id));
    eligible = (items || []).filter(i => prodIds.has(i.product_id) || catIds.has(i.category_id))
      .reduce((s, i) => s + i.qty * i.unit_price, 0);
    if (eligible <= 0) return { ok: false, message: 'الكوبون لا ينطبق على المنتجات في السلة' };
  }
  let discount = 0, freeShipping = false;
  if (c.type === 'percent') discount = Math.round(eligible * c.value / 100);
  else if (c.type === 'fixed') discount = Math.min(c.value, eligible);
  else if (c.type === 'free_shipping') freeShipping = true;
  if (c.max_discount) discount = Math.min(discount, c.max_discount);
  return { ok: true, coupon: c, discount, freeShipping, message: 'تم تطبيق الكوبون' };
}
module.exports = { validateCoupon };
