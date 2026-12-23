/** بيمسح طلبات التجربة القديمة (اللي كانت بتحجز مخزون وتخلي المتجر يبان ناقص) ويسيب آخر ٣ طلبات للعرض. */
const { db, releaseVariant } = require('../src/db');
const { refreshCustomerStats } = require('../src/lib/orders');

const KEEP_FROM = 54;
const ids = db.prepare('SELECT id FROM orders WHERE id < ?').all(KEEP_FROM).map(r => r.id);
db.transaction(() => {
  for (const id of ids) {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!o) continue;
    if (o.stock_state === 'reserved') {
      for (const it of db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(id)) {
        if (it.variant_id) releaseVariant(it.variant_id, it.qty, { refType: 'order', refId: id, note: 'تنظيف طلبات تجربة' });
      }
    }
    db.prepare('DELETE FROM order_status_history WHERE order_id = ?').run(id);
    db.prepare('DELETE FROM coupon_redemptions WHERE order_id = ?').run(id);
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(id);
    db.prepare('DELETE FROM orders WHERE id = ?').run(id);
  }
  for (const c of db.prepare('SELECT id FROM customers').all()) refreshCustomerStats(c.id);
  db.prepare('DELETE FROM customers WHERE orders_count = 0 AND delivered_count = 0').run();
})();
console.log('removed test orders:', ids.length);
console.log('open now:', db.prepare("SELECT COUNT(*) n FROM orders WHERE status='new'").get().n);
console.log('hoodie navy:', db.prepare("SELECT v.id, s.name, v.stock_qty, v.reserved_qty FROM product_variants v JOIN sizes s ON s.id=v.size_id WHERE v.product_id=6 AND v.color_id=1").all());
