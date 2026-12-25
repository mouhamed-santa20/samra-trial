const crypto = require('crypto');
const { db, availableOf } = require('../db');
const { validateCoupon } = require('./coupons');

const CART_COOKIE = 'samra_cart';

function getOrCreateCart(req, res) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(CART_COOKIE + '='));
  let token = raw ? decodeURIComponent(raw.split('=')[1]) : null;
  let cart = token ? db.prepare('SELECT * FROM carts WHERE token = ?').get(token) : null;
  if (!cart) {
    token = crypto.randomBytes(18).toString('hex');
    const info = db.prepare('INSERT INTO carts (token) VALUES (?)').run(token);
    cart = db.prepare('SELECT * FROM carts WHERE id = ?').get(Number(info.lastInsertRowid));
    if (res) res.cookie(CART_COOKIE, token, { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 3600 * 24 * 30, path: '/' });
  }
  return cart;
}

function cartItems(cartId) {
  return db.prepare(`
    SELECT ci.id AS item_id, ci.qty, v.id AS variant_id, v.stock_qty, v.reserved_qty, v.price_override, v.sku,
           p.id AS product_id, p.slug, p.name_ar, p.price, p.compare_price, p.cost_price, p.is_active,
           c.name_ar AS color, c.hex AS color_hex, s.name AS size,
           (SELECT i.path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS img
    FROM cart_items ci
    JOIN product_variants v ON v.id = ci.variant_id
    JOIN products p ON p.id = v.product_id
    LEFT JOIN colors c ON c.id = v.color_id
    LEFT JOIN sizes s ON s.id = v.size_id
    WHERE ci.cart_id = ?
    ORDER BY ci.id`).all(cartId);
}

function summarize(cart, items) {
  const lines = items.map(i => ({
    ...i,
    unit_price: i.price_override || i.price,
    available: i.stock_qty - i.reserved_qty,
    line_total: (i.price_override || i.price) * i.qty,
  }));
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  let discount = 0, freeShipping = false, coupon = null, couponMessage = null;
  if (cart && cart.coupon_code) {
    const res = validateCoupon(cart.coupon_code, {
      subtotal, customerId: null,
      items: lines.map(l => ({ product_id: l.product_id, category_id: null, qty: l.qty, unit_price: l.unit_price })),
    });
    if (res.ok) { discount = res.discount; freeShipping = res.freeShipping; coupon = res.coupon; }
    else couponMessage = res.message;
  }
  return { lines, subtotal, discount, freeShipping, coupon, couponMessage, count: lines.reduce((s, l) => s + l.qty, 0) };
}

function shippingFor(governorateId, subtotalAfterDiscount) {
  const { settingsGet } = require('../db');
  const threshold = settingsGet('free_shipping_threshold', 0) || 0;
  const g = governorateId ? db.prepare('SELECT * FROM governorates WHERE id = ? AND is_active = 1').get(governorateId) : null;
  if (threshold > 0 && subtotalAfterDiscount >= threshold) return { cost: 0, free: true, gov: g, days: g ? [g.delivery_days_min, g.delivery_days_max] : null };
  return { cost: g ? g.shipping_cost : 0, free: false, gov: g, days: g ? [g.delivery_days_min, g.delivery_days_max] : null };
}

function shippingPreview() {
  /* what the customer can be told before choosing a governorate:
     one price for every governorate -> show it; prices differ -> say it comes with the address */
  const rows = db.prepare('SELECT shipping_cost FROM governorates WHERE is_active = 1').all();
  const costs = [...new Set(rows.map(r => r.shipping_cost))];
  if (costs.length === 1) return { mode: 'fixed', cost: costs[0] };
  if (costs.length > 1) return { mode: 'from', cost: Math.min(...costs) };
  return { mode: 'later', cost: 0 };
}

function cartCount(cart) {
  if (!cart) return 0;
  return db.prepare('SELECT IFNULL(SUM(qty),0) n FROM cart_items WHERE cart_id = ?').get(cart.id).n;
}

module.exports = { getOrCreateCart, cartItems, summarize, shippingFor, shippingPreview, cartCount, CART_COOKIE };
