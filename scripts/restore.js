/**
 * استعادة نسخة احتياطية.
 *   node scripts/restore.js data/backups/samra-2026-12-23-05-00.db
 * بيتأكد من سلامة الملف الأول، وبعدين بيستبدل قاعدة البيانات الحالية
 * (وبيحفظ الحالية كنسخة قبل الاستبدال، فمفيش فقدان).
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const file = process.argv[2];
if (!file) { console.error('اكتب مسار النسخة: node scripts/restore.js data/backups/xxx.db'); process.exit(1); }
const src = path.resolve(file);
if (!fs.existsSync(src)) { console.error('الملف مش موجود:', src); process.exit(1); }

const check = new Database(src, { readonly: true });
const integrity = check.pragma('integrity_check', { simple: true });
const counts = {
  products: check.prepare('SELECT COUNT(*) n FROM products').get().n,
  orders: check.prepare('SELECT COUNT(*) n FROM orders').get().n,
};
check.close();
if (integrity !== 'ok') { console.error('النسخة تالفة:', integrity); process.exit(1); }

const target = process.env.SAMRA_DB || path.join(__dirname, '..', 'data', 'samra.db');
if (fs.existsSync(target)) {
  const safety = target.replace(/\.db$/, '') + '-before-restore-' + Date.now() + '.db';
  fs.copyFileSync(target, safety);
  console.log('حفظت الحالية في', safety);
}
for (const suffix of ['-wal', '-shm']) { try { fs.unlinkSync(target + suffix); } catch {} }
fs.copyFileSync(src, target);
console.log(JSON.stringify({ restored: target, from: src, integrity, counts }, null, 2));
