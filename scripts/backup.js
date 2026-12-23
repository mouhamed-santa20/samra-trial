/**
 * نسخة احتياطية متسقة من قاعدة البيانات (بتستخدم backup API بتاع SQLite، آمنة أثناء التشغيل).
 *   node scripts/backup.js            → data/backups/samra-YYYY-MM-DD-HHmm.db
 * الاستعادة: وقّف الخدمة، انسخ الملف بدل data/samra.db، وشيل data/samra.db-wal و -shm، وشغّل تاني.
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const src = process.env.SAMRA_DB || path.join(__dirname, '..', 'data', 'samra.db');
const dir = path.join(__dirname, '..', 'data', 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
const dest = path.join(dir, `samra-${stamp}.db`);

const db = new Database(src, { readonly: true });
db.backup(dest)
  .then(() => {
    const check = new Database(dest, { readonly: true });
    const ok = check.pragma('integrity_check', { simple: true });
    const counts = {
      products: check.prepare('SELECT COUNT(*) n FROM products').get().n,
      variants: check.prepare('SELECT COUNT(*) n FROM product_variants').get().n,
      orders: check.prepare('SELECT COUNT(*) n FROM orders').get().n,
      customers: check.prepare('SELECT COUNT(*) n FROM customers').get().n,
    };
    check.close();
    const size = (fs.statSync(dest).size / 1024).toFixed(0);
    console.log(JSON.stringify({ file: dest, size_kb: Number(size), integrity: ok, counts }, null, 2));
    db.close();
    if (ok !== 'ok') process.exit(1);
  })
  .catch(e => { console.error('backup failed', e.message); process.exit(1); });
