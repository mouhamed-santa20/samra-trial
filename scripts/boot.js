/**
 * بيتشغّل قبل السيرفر على أي استضافة: بيجهّز قاعدة البيانات لو مش موجودة،
 * بيطبّق أي migrations جديدة، وبيتأكد إن حساب الدخول التجريبي موجود.
 * التشغيل: node scripts/boot.js
 */
const fs = require('fs');
const path = require('path');

const DB = process.env.SAMRA_DB || path.join(__dirname, '..', 'data', 'samra.db');
const SEED = path.join(__dirname, '..', 'data', 'seed', 'samra-demo.db');
const DEMO_EMAIL = process.env.SAMRA_DEMO_EMAIL || 'demo@samra.local';
const DEMO_PASS = process.env.SAMRA_ADMIN_PASSWORD || process.env.SAMRA_DEMO_PASSWORD || '';  // no default password in code

fs.mkdirSync(path.dirname(DB), { recursive: true });

if (!fs.existsSync(DB)) {
  if (fs.existsSync(SEED)) {
    fs.copyFileSync(SEED, DB);
    console.log('seeded demo database from', SEED);
  } else {
    console.log('no seed database found — starting empty');
  }
}

const { db, migrate } = require('../src/db');
migrate();

const { hashPassword } = require('../src/lib/auth');
const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_EMAIL);
if (!existing && !DEMO_PASS) {
  console.log('SAMRA_ADMIN_PASSWORD is not set — admin login not created');
} else if (!existing) {
  db.prepare('INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?,?,?,?,1)')
    .run('حساب تجربة', DEMO_EMAIL, hashPassword(DEMO_PASS), 'owner');
  console.log('demo login created:', DEMO_EMAIL);
} else if (process.env.SAMRA_ADMIN_PASSWORD || process.env.SAMRA_DEMO_PASSWORD) {
  db.prepare("UPDATE users SET password_hash = ?, role = 'owner', is_active = 1 WHERE id = ?").run(hashPassword(DEMO_PASS), existing.id);
  console.log('admin password refreshed from env');
}

console.log(JSON.stringify({
  db: DB,
  trial: process.env.SAMRA_TRIAL === '1',
  products: db.prepare('SELECT COUNT(*) n FROM products WHERE deleted_at IS NULL').get().n,
  orders: db.prepare('SELECT COUNT(*) n FROM orders').get().n,
  users: db.prepare('SELECT COUNT(*) n FROM users').get().n,
}));
