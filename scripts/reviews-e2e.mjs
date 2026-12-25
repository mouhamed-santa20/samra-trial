import puppeteer from 'puppeteer-core';
import { spawn, execFileSync } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import crypto from 'crypto';
import fs from 'fs';

const DB = '/tmp/rv.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const db = new Database(DB);
db.prepare("UPDATE settings SET value='\"\"' WHERE key='site_url'").run();
const salt = crypto.randomBytes(8).toString('hex');
db.prepare("DELETE FROM users WHERE email='rv@samra.local'").run();
db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'owner')")
  .run('rv', 'rv@samra.local', 'scrypt$' + salt + '$' + crypto.scryptSync('RvPass123!', salt, 64).toString('hex'));
db.close();

const OUT = '/downloads/samra-reviews';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const PORT = 3161, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', d => { const t = String(d); if (/migrat|review|Error/.test(t)) process.stdout.write('[srv] ' + t); });
srv.stderr.on('data', d => process.stdout.write('[srv-err] ' + d));
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const t0 = Date.now();
const log = (k, v) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + k + ': ' + v);

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

/* 1) طلب حقيقي من المتجر */
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.click('.size-btn:not([disabled])'); await wait(120);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(300);
await p.type('input[name=customer_name]', 'أحمد سمير');
await p.type('input[name=customer_phone]', '01099887766');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(250);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع ٢٥، عمارة ٤، الدور الثالث، جنب الصيدلية');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(600);
const orderUrl = p.url();
const num = (orderUrl.match(/SM-\d{2}-\d{4}/) || [])[0];
log('order', num);

/* 2) تسليم الطلب من اللوحة */
log('login_page','go');
await p.goto(BASE + '/admin/login', { waitUntil: 'domcontentloaded' }); await wait(400);
log('login_page','loaded');
await p.type('#email', 'rv@samra.local'); await p.type('#password', 'RvPass123!');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(500);
log('logged_in','yes');
const dbA = new Database(DB, { readonly: true });
const ord = dbA.prepare('SELECT * FROM orders WHERE order_number = ?').get(num);
dbA.close();
await p.goto(BASE + '/admin/orders/' + ord.id, { waitUntil: 'domcontentloaded' }); await wait(400);
log('order_page','loaded');
log('order_detail_has_review_card_before_delivery', await p.evaluate(() => document.body.innerText.includes('تقييم العميل')));
// غيّر الحالة لتسليم
await p.select('select[name=status]', 'delivered');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action$="/status"] button.btn')]);
await wait(500);
log('after_deliver_status', await p.evaluate(() => document.body.innerText.includes('تم التسليم')));
log('review_card_after_delivery', await p.evaluate(() => document.body.innerText.includes('اعمل لينك تقييم')));
await p.screenshot({ path: `${OUT}/01-order-delivered-review-card.png` });

/* 3) المحاكاة: التسليم بقى من ٢٥ ساعة + المؤقت التلقائي */
const dbB = new Database(DB);
dbB.prepare("UPDATE orders SET delivered_at = datetime('now','-25 hours') WHERE id = ?").run(ord.id);
dbB.close();
const queued = execFileSync(process.execPath, ['-e', `
  process.env.SAMRA_DB='${DB}';
  const { queueDueReviewRequests } = require('/workspace/samra/src/lib/reviews');
  process.stdout.write(String(queueDueReviewRequests()));
`], { encoding: 'utf8' });
log('auto_queue_created', queued);

/* 4) اللوحة: كارت الطلبات المستنية + بعت */
await p.goto(BASE + '/admin/reviews', { waitUntil: 'domcontentloaded' }); await wait(500);
log('admin_pending_card', await p.evaluate(() => document.body.innerText.includes('مستنية لينك تقييم')));
await p.screenshot({ path: `${OUT}/02-admin-reviews-queue.png`, fullPage: true });
// اضغط زرار الإرسال وسجّل اللينك اللي اتحول عليه
await p.setRequestInterception(true);
let waUrl = null;
p.on('request', r => { if (r.isNavigationRequest() && r.url().startsWith('https://wa.me/')) { waUrl = r.url(); r.abort(); } else r.continue(); });
const btn = await p.$('form[action$="/review-send"] button');
if (btn) { await btn.click(); await wait(1200); }
log('wa_link', waUrl ? waUrl.slice(0, 120) + '…' : 'none');
p.removeAllListeners('request');
await p.setRequestInterception(false);

/* 5) صفحة التقييم العامة */
const dbC = new Database(DB, { readonly: true });
const tok = dbC.prepare('SELECT review_token, review_sent_at FROM orders WHERE id = ?').get(ord.id);
dbC.close();
log('token', tok.review_token + ' sent=' + (tok.review_sent_at || ''));
await p.goto(BASE + '/review/' + tok.review_token, { waitUntil: 'domcontentloaded' }); await wait(400);
log('review_page_state', await p.evaluate(() => ({ stars: document.querySelectorAll('.stars-input input').length, name: document.body.innerText.includes('تحب ننشر تقييمك باسمك') })));
await p.screenshot({ path: `${OUT}/03-review-page.png`, fullPage: true });
// ٥ نجوم + كلام + بدون اسم
await p.click('label[for=star5]'); await wait(200);
await p.type('textarea[name=body]', 'الجاكيت خامته تحفة والمقاس مظبوط، والتوصيل وصل في ٣ أيام. هطلب تاني.');
await p.click('input[name=show_name][value="0"]'); await wait(150);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#reviewForm button[type=submit]')]);
await wait(500);
log('after_submit', await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 90)));
await p.screenshot({ path: `${OUT}/04-review-thanks.png` });

/* 6) اللوحة: التقييم في انتظار المراجعة + نشر */
await p.goto(BASE + '/admin/reviews?status=pending', { waitUntil: 'domcontentloaded' }); await wait(500);
const pendingRow = await p.evaluate(() => document.querySelector('.table') ? document.querySelector('.table').innerText.replace(/\s+/g, ' ').slice(0, 260) : 'no rows');
log('pending_row', pendingRow);
log('anonymous_note', await p.evaluate(() => document.body.innerText.includes('عميل SAMRA')));
await p.screenshot({ path: `${OUT}/05-admin-pending-review.png`, fullPage: true });
const pubBtn = await p.$('form[action$="/status"] button.btn');
if (pubBtn) { await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), pubBtn.click()]); await wait(500); }
log('after_publish_url', p.url());

/* 7) صفحة المنتج + الرئيسية */
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(500);
const prodTxt = await p.evaluate(() => document.body.innerText);
log('product_has_review', prodTxt.includes('آراء العملاء') + ' / ' + prodTxt.includes('الجاكيت خامته تحفة') + ' / anon=' + prodTxt.includes('عميل SAMRA'));
const sec = await p.$('.reviews');
if (sec) { const bx = await p.evaluate(() => { const e = document.querySelector('.reviews'); const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; }); await p.screenshot({ path: `${OUT}/06-product-review.png`, clip: { x: 0, y: Math.max(0, bx.y - 60), width: 390, height: Math.min(bx.h + 90, 600) } }); }
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await wait(400);
log('home_section', await p.evaluate(() => document.body.innerText.includes('آراء العملاء')));
const bx2 = await p.evaluate(() => { const e = document.querySelector('.reviews'); if (!e) return null; const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; });
if (bx2) await p.screenshot({ path: `${OUT}/07-home-reviews.png`, clip: { x: 0, y: Math.max(0, bx2.y - 60), width: 390, height: Math.min(bx2.h + 90, 600) } });
await p.goto(BASE + '/admin/reviews?status=published', { waitUntil: 'domcontentloaded' }); await wait(400);
log('avg_table', await p.evaluate(() => { const t = [...document.querySelectorAll('table')].pop(); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 200) : 'none'; }));
await p.screenshot({ path: `${OUT}/08-admin-avg.png`, fullPage: true });

/* 8) منع التقييم بدون تسليم */
await p.goto(BASE + '/review', { waitUntil: 'domcontentloaded' }); await wait(300);
await p.type('input[name=order_number]', num);
await p.type('input[name=phone]', '01099887766');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action="/review"] button')]);
await wait(400);
log('reuse_after_submit', await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 80)));
await b.close(); srv.kill();
console.log('done');
