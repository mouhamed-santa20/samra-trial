/** يبني نسخة العرض اللي بتتشحن مع النشر: كتالوج + طلبات وهمية، من غير أي بيانات تحويل حقيقية أو حسابات. */
const path = require('path');
const Database = require('better-sqlite3');
const file = process.argv[2] || path.join(__dirname, '..', 'data', 'seed', 'samra-demo.db');
const db = new Database(file);
db.prepare("UPDATE settings SET value = '\"\"' WHERE key IN ('instapay_handle','vodafone_cash_number','meta_pixel_id','ga4_id','tiktok_pixel_id','gsc_verification','meta_capi_token')").run();
db.prepare('DELETE FROM users').run();
try { db.prepare('DELETE FROM sessions').run(); } catch {}
try { db.prepare('DELETE FROM cart_items').run(); db.prepare('DELETE FROM carts').run(); } catch {}
db.pragma('journal_mode = DELETE');
db.pragma('wal_checkpoint(TRUNCATE)');
console.log(JSON.stringify({
  file,
  products: db.prepare('SELECT COUNT(*) n FROM products').get().n,
  variants: db.prepare('SELECT COUNT(*) n FROM product_variants').get().n,
  orders: db.prepare('SELECT COUNT(*) n FROM orders').get().n,
  users: db.prepare('SELECT COUNT(*) n FROM users').get().n,
}, null, 2));
db.close();
