const { db, reserveVariant, releaseVariant, commitVariant, adjustStock, settingsGet } = require('../db');

const STATUS_FLOW = {
  confirmed: { ts: 'confirmed_at' },
  shipped: { ts: 'shipped_at' },
  delivered: { ts: 'delivered_at' },
  cancelled: { ts: 'cancelled_at' },
};
const OPEN = ['new', 'confirmed', 'preparing', 'shipped', 'out_for_delivery'];

function nextOrderNumber(id, createdAt) {
  const d = createdAt ? new Date(createdAt.replace(' ', 'T') + 'Z') : new Date();
  const yy = String(d.getFullYear()).slice(2);
  return `SM-${yy}-${String(id).padStart(4, '0')}`;
}

function upsertCustomer(o) {
  const existing = db.prepare('SELECT * FROM customers WHERE phone = ?').get(o.customer_phone);
  if (existing) {
    db.prepare(`UPDATE customers SET name=?, governorate_id=?, city=?, address=?, updated_at=datetime('now') WHERE id=?`)
      .run(o.customer_name, o.governorate_id || null, o.city || null, o.address || null, existing.id);
    return existing.id;
  }
  const r = db.prepare(`INSERT INTO customers (name, phone, governorate_id, city, address, tag) VALUES (?,?,?,?,?,'new')`)
    .run(o.customer_name, o.customer_phone, o.governorate_id || null, o.city || null, o.address || null);
  return Number(r.lastInsertRowid);
}

function refreshCustomerStats(customerId) {
  if (!customerId) return;
  const s = db.prepare(`SELECT COUNT(*) c,
      SUM(CASE WHEN status='delivered' THEN 1 ELSE 0 END) delivered,
      SUM(CASE WHEN status NOT IN ('cancelled','returned','delivery_failed') THEN total ELSE 0 END) spent,
      MIN(created_at) first_at, MAX(created_at) last_at
    FROM orders WHERE customer_id = ?`).get(customerId);
  let tag = 'new';
  const delivered = s.delivered || 0;
  if (delivered >= 4 || (s.spent || 0) >= 2000000) tag = 'vip';
  else if (delivered >= 2) tag = 'repeat';
  db.prepare(`UPDATE customers SET orders_count=?, delivered_count=?, total_spent=?, first_order_at=?, last_order_at=?,
              tag = CASE WHEN tag='follow_up' THEN tag ELSE ? END, updated_at=datetime('now') WHERE id=?`)
    .run(s.c || 0, delivered, s.spent || 0, s.first_at, s.last_at, tag, customerId);
}

/**
 * Creates an order, reserves stock for every line and writes the first history row.
 * items: [{variant_id, product_id, product_name, variant_label, sku, qty, unit_price, unit_cost}]
 */
function createOrder(data, opts = {}) {
  const user = opts.user || null;
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const run = db.transaction(() => {
    const customerId = data.customer_id || upsertCustomer(data);
    const info = db.prepare(`INSERT INTO orders
      (order_number, customer_id, status, payment_method, subtotal, discount_total, shipping_total, shipping_cost_actual, total,
       coupon_id, coupon_code, customer_name, customer_phone, phone_alt, governorate_id, governorate_name, city, address, notes_customer,
       source, utm_source, utm_medium, utm_campaign, utm_content, utm_term, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'TMP', customerId, data.status || 'new', data.payment_method || 'cod',
      data.subtotal || 0, data.discount_total || 0, data.shipping_total || 0, data.shipping_cost_actual || 0, data.total || 0,
      data.coupon_id || null, data.coupon_code || null,
      data.customer_name, data.customer_phone, data.phone_alt || null,
      data.governorate_id || null, data.governorate_name || null,
      data.city || null, data.address || null, data.notes_customer || null,
      data.source || 'web', data.utm_source || null, data.utm_medium || null, data.utm_campaign || null,
      data.utm_content || null, data.utm_term || null, now, now);
    const id = Number(info.lastInsertRowid);
    const number = nextOrderNumber(id, now);
    db.prepare('UPDATE orders SET order_number = ? WHERE id = ?').run(number, id);

    for (const it of data.items) {
      if (it.variant_id) {
        const v = db.prepare(`SELECT v.id, v.is_active, p.is_active AS p_active, p.deleted_at
          FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`).get(it.variant_id);
        if (!v || !v.is_active || !v.p_active || v.deleted_at) { const e = new Error('variant unavailable'); e.code = 'STOCK'; throw e; }
      }
      db.prepare(`INSERT INTO order_items (order_id, product_id, variant_id, product_name, variant_label, sku, qty, unit_price, unit_cost, line_discount, line_total)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, it.product_id || null, it.variant_id || null, it.product_name, it.variant_label || null,
        it.sku || null, it.qty, it.unit_price, it.unit_cost || 0, it.line_discount || 0, it.qty * it.unit_price - (it.line_discount || 0));
      if (it.variant_id) reserveVariant(it.variant_id, it.qty, { refType: 'order', refId: id, note: `حجز للطلب ${number}`, userId: user ? user.id : null });
    }
    db.prepare(`UPDATE orders SET stock_state = 'reserved' WHERE id = ?`).run(id);
    db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, user_id, user_name, created_at)
      VALUES (?,?,?,?,?,?,?)`).run(id, null, data.status || 'new', 'إنشاء الطلب', user ? user.id : null, user ? user.name : 'الموقع', now);
    if (data.coupon_id) {
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(data.coupon_id);
      db.prepare('INSERT INTO coupon_redemptions (coupon_id, order_id, customer_id, amount) VALUES (?,?,?,?)')
        .run(data.coupon_id, id, customerId, data.discount_total || 0);
    }
    refreshCustomerStats(customerId);
    return id;
  });
  return run();
}

function applyStatusChange(orderId, newStatus, { note, reason, user } = {}) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) throw new Error('order not found');
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
  const wasOpen = OPEN.includes(order.status);
  const willOpen = OPEN.includes(newStatus);
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

  const run = db.transaction(() => {
    // stock transitions
    if (order.stock_state === 'reserved' && !willOpen) {
      if (newStatus === 'delivered') {
        for (const it of items) if (it.variant_id) commitVariant(it.variant_id, it.qty, { refType: 'order', refId: orderId, userId: user ? user.id : null });
        db.prepare(`UPDATE orders SET stock_state='committed' WHERE id=?`).run(orderId);
      } else {
        for (const it of items) if (it.variant_id) releaseVariant(it.variant_id, it.qty, { refType: 'order', refId: orderId, userId: user ? user.id : null });
        db.prepare(`UPDATE orders SET stock_state='released' WHERE id=?`).run(orderId);
      }
    }
    if (order.stock_state === 'released' && willOpen) {
      for (const it of items) if (it.variant_id) reserveVariant(it.variant_id, it.qty, { refType: 'order', refId: orderId, userId: user ? user.id : null });
      db.prepare(`UPDATE orders SET stock_state='reserved' WHERE id=?`).run(orderId);
    }
    if (order.stock_state === 'committed' && newStatus === 'returned') {
      for (const it of items) if (it.variant_id) adjustStock(it.variant_id, it.qty, 'return_restock', { refType: 'order', refId: orderId, note: `مرتجع الطلب ${order.order_number}`, userId: user ? user.id : null });
      db.prepare(`UPDATE orders SET stock_state='released' WHERE id=?`).run(orderId);
    }

    const tsField = STATUS_FLOW[newStatus] ? STATUS_FLOW[newStatus].ts : null;
    const sets = ['status = ?', "updated_at = datetime('now')"];
    const vals = [newStatus];
    if (tsField) { sets.push(`${tsField} = ?`); vals.push(now); }
    if (['cancelled', 'returned', 'delivery_failed'].includes(newStatus) && reason) { sets.push('cancel_reason = ?'); vals.push(reason); }
    vals.push(orderId);
    db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).run(...vals);

    db.prepare(`INSERT INTO order_status_history (order_id, from_status, to_status, note, user_id, user_name, created_at)
      VALUES (?,?,?,?,?,?,?)`).run(orderId, order.status, newStatus, note || reason || null, user ? user.id : null, user ? user.name : 'النظام', now);
    refreshCustomerStats(order.customer_id);
  });
  run();
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
}

module.exports = { createOrder, applyStatusChange, nextOrderNumber, upsertCustomer, refreshCustomerStats, OPEN };
