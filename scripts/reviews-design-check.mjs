import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/rvd.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const db = new Database(DB);
try { db.prepare('SELECT show_name FROM reviews LIMIT 1'); } catch {
  db.exec(fs.readFileSync('/workspace/samra/src/migrations/004_reviews.sql', 'utf8'));
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  db.prepare("INSERT OR IGNORE INTO schema_migrations (version) VALUES ('004_reviews.sql')").run();
}
const prod = db.prepare("SELECT id FROM products WHERE slug='lorbiana-jacket'").get();
db.prepare("DELETE FROM reviews").run();
db.prepare("INSERT INTO reviews (product_id, author_name, rating, body, status, show_name, created_at) VALUES (?,?,?,?,'published',?, datetime('now','-2 days'))")
  .run(prod.id, 'أحمد سمير', 5, 'الجاكيت خامته تحفة والمقاس مظبوط، والتوصيل وصل في ٣ أيام. تجربة تستاهل.', 1);
db.prepare("INSERT INTO reviews (product_id, author_name, rating, body, status, show_name, created_at) VALUES (?,?,?,?,'published',?, datetime('now','-6 days'))")
  .run(prod.id, 'محمود عبد الله', 4, 'الخامة ممتازة والتقفيل نظيف، بس المقاس جايب أكبر شوية فخدت L بدل M.', 0);
db.prepare("UPDATE orders SET status='delivered', delivered_at=datetime('now','-2 days'), review_token='abcd1234' WHERE id=(SELECT id FROM orders LIMIT 1)").run();
db.close();
const OUT = '/downloads/samra-reviews-design';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const PORT = 3171, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674' }, stdio: ['ignore', 'pipe', 'pipe'] });
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const clip = async (name, sel, pad = 80, maxH = 900) => {
  const bx = await p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; }, sel);
  if (!bx) { await p.screenshot({ path: `${OUT}/${name}.png` }); return; }
  await p.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: Math.max(0, bx.y - pad), width: 390, height: Math.min(bx.h + pad * 2, maxH) } });
};
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(500);
await clip('01-product-reviews', '.reviews', 120, 800);
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await wait(400);
await clip('02-home-reviews', '.reviews', 100, 800);
await p.goto(BASE + '/review', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.screenshot({ path: `${OUT}/03-review-lookup.png`, fullPage: true });
await p.goto(BASE + '/review/abcd1234', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.screenshot({ path: `${OUT}/04-review-form.png`, fullPage: true });
await p.click('label[for=star4]'); await wait(200);
await p.type('textarea[name=body]', 'خامة نضيفة والتقفيل محترم، والتغليف كان مرتب.');
await p.screenshot({ path: `${OUT}/05-review-filled.png`, fullPage: true });
await b.close(); srv.kill();
console.log('done');
