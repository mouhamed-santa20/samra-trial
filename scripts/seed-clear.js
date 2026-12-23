const { db, migrate } = require('../src/db');
migrate();
db.transaction(() => {
  db.prepare('DELETE FROM order_status_history').run();
  db.prepare('DELETE FROM order_items').run();
  db.prepare('DELETE FROM coupon_redemptions').run();
  db.prepare('DELETE FROM orders').run();
  db.prepare('DELETE FROM inventory_movements').run();
  db.prepare('DELETE FROM product_images').run();
  db.prepare('DELETE FROM product_variants').run();
  db.prepare('DELETE FROM products').run();
  db.prepare('DELETE FROM customers').run();
})();
console.log('demo catalog + orders cleared (categories, colors, sizes, governorates and users kept)');
