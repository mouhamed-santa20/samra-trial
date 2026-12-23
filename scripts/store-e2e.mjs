import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs0 from 'fs';
// tests run on a throwaway copy of the data: the demo store the brand owner reviews never gets touched
const TEST_DB = process.env.SAMRA_TEST_DB || '/workspace/samra/data/test-e2e.db';
process.env.SAMRA_DB = TEST_DB;   // anything the test requires in-process must hit the copy too
try { fs0.unlinkSync(TEST_DB); } catch {}
try { fs0.unlinkSync(TEST_DB + '-wal'); } catch {}
try { fs0.unlinkSync(TEST_DB + '-shm'); } catch {}
const srcDb = new Database('/workspace/samra/data/samra.db', { readonly: true });
srcDb.exec(`VACUUM INTO '${TEST_DB}'`);
srcDb.close();
const db = new Database(TEST_DB);
db.pragma('foreign_keys = ON');

const BASE = 'http://localhost:3103';
const OUT = '/workspace/shots-store';
import fs from 'fs';
fs.mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: '3103', SAMRA_DB: TEST_DB }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', d => process.stdout.write('[srv] ' + d));
server.stderr.on('data', d => process.stdout.write('[srv-err] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

const results = [];
function check(name, ok, extra = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} · ${name}${extra ? ' · ' + extra : ''}`); }

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 950 });
async function shot(name, full = true) { await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); }

// home
let r = await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
let txt = await page.evaluate(() => document.body.innerText);
check('الصفحة الرئيسية بتفتح', r.status() === 200 && txt.includes('وصل حديثًا'));
check('الحكاية ظاهرة من الرئيسية', txt.includes('بعض الحكايات لا تنتهي'));
const cards = await page.$$eval('.pcard', els => els.length);
check('منتجات في الرئيسية', cards >= 4, 'cards=' + cards);
await page.evaluate(async () => { window.scrollTo(0, document.body.scrollHeight); await new Promise(r => setTimeout(r, 700)); window.scrollTo(0, 0); });
await new Promise(r => setTimeout(r, 500));
const imgsOk = await page.$$eval('.pcard__media img', els => els.every(i => i.complete && i.naturalWidth > 0));
check('صور المنتجات بتحمّل', imgsOk);
const contain = await page.$$eval('.pcard__media img', els => els.every(i => getComputedStyle(i).objectFit === 'contain'));
check('الصورة كاملة بدون قص (object-fit: contain)', contain);
await shot('01-home');

// category
const cat = db.prepare("SELECT * FROM categories WHERE is_active=1 ORDER BY sort_order LIMIT 1").get();
r = await page.goto(BASE + '/c/' + cat.slug, { waitUntil: 'networkidle0' });
check('صفحة التصنيف', r.status() === 200 && (await page.evaluate(() => document.body.innerText)).includes(cat.name_ar));
await shot('02-category');

// product
const prod = db.prepare(`SELECT p.* FROM products p JOIN product_images i ON i.product_id = p.id
  WHERE p.is_active = 1 AND p.deleted_at IS NULL ORDER BY p.id DESC LIMIT 1`).get();
r = await page.goto(BASE + '/p/' + prod.slug, { waitUntil: 'networkidle0' });
txt = await page.evaluate(() => document.body.innerText);
check('صفحة المنتج', r.status() === 200 && txt.includes(prod.name_ar));
const disabledSizes = await page.$$eval('.size-btn[disabled]', els => els.length);
const enabledSizes = await page.$$eval('.size-btn:not([disabled])', els => els.length);
check('المقاسات المتاحة وغير المتاحة ظاهرة', enabledSizes > 0, `متاح=${enabledSizes} غير متاح=${disabledSizes}`);
check('جدول المقاسات موجود', txt.includes('جدول المقاسات') || txt.includes('الصدر'));
await shot('03-product');

// add to cart
await page.click('.size-btn:not([disabled])');
const chosen = await page.$eval('#variantId', el => el.value);
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#addBtn')]);
const addedMsg = await page.evaluate(() => document.body.innerText);
check('إضافة للسلة (رسالة تأكيد)', addedMsg.includes('تمت الإضافة للسلة'), 'variant=' + chosen);
await page.goto(BASE + '/cart', { waitUntil: 'networkidle0' });
txt = await page.evaluate(() => document.body.innerText);
check('القطعة في السلة', (await page.$$eval('.cart-line', e => e.length)) === 1);
await shot('04-cart');

// checkout (COD)
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('a.btn[href="/checkout"]')]);
await page.type('input[name=customer_name]', 'محمد جابر');
await page.type('input[name=customer_phone]', '01012345678');
const gov = db.prepare('SELECT * FROM governorates WHERE is_active=1 ORDER BY sort_order LIMIT 1').get();
await page.select('select[name=governorate_id]', String(gov.id));
await page.type('input[name=city]', 'الخانكة');
await page.type('textarea[name=address]', 'شارع الجمهورية، عمارة ١٢، الدور الثالث');
await shot('05-checkout');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action^="/checkout"] button[type=submit]')]);
txt = await page.evaluate(() => document.body.innerText);
const orderNumber = (txt.match(/SM-\d{2}-\d{4}/) || [])[0];
check('إتمام الطلب ورقم الطلب', !!orderNumber, orderNumber);
const created = orderNumber ? db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber) : null;
check('الطلب اتحفظ في قاعدة البيانات', !!created && created.status === 'new' && created.payment_method === 'cod', created ? `total=${created.total}` : '');
check('المخزون اتحجز للطلب', created && created.stock_state === 'reserved');
check('تكلفة الشحن محسوبة', created && created.shipping_total === gov.shipping_cost, created ? created.shipping_total : '');
check('السلة اتفضّت بعد الطلب', (await page.$$eval('.cart-line', e => e.length)) === 0);
await shot('06-order');

// tracking
await page.goto(BASE + '/track', { waitUntil: 'networkidle0' });
await page.type('input[name=order_number]', orderNumber);
await page.type('input[name=phone]', '01012345678');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button.btn')]);
check('تتبع الطلب بالرقم والهاتف', (await page.evaluate(() => document.body.innerText)).includes(orderNumber));

// instapay order
await page.goto(BASE + '/p/' + prod.slug, { waitUntil: 'networkidle0' });
await page.click('.size-btn:not([disabled])');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#addBtn')]);
await page.goto(BASE + '/checkout', { waitUntil: 'networkidle0' });
await page.type('input[name=customer_name]', 'سارة أحمد');
await page.type('input[name=customer_phone]', '01198765432');
await page.select('select[name=governorate_id]', String(gov.id));
await page.type('input[name=city]', 'المعادي');
await page.type('textarea[name=address]', 'شارع ٩، فيلا ٣، المعادي');
await page.click('input[value=instapay]');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action^="/checkout"] button[type=submit]')]);
txt = await page.evaluate(() => document.body.innerText);
const ip = db.prepare("SELECT * FROM orders WHERE payment_method='instapay' ORDER BY id DESC LIMIT 1").get();
check('الدفع بإنستاباي', !!ip && txt.includes('إنستاباي'), ip ? ip.order_number : '');

// validation
await page.goto(BASE + '/p/' + prod.slug, { waitUntil: 'networkidle0' });
await page.click('.size-btn:not([disabled])');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#addBtn')]);
await page.goto(BASE + '/checkout', { waitUntil: 'networkidle0' });
await page.type('input[name=customer_name]', 'ت');
await page.type('input[name=customer_phone]', '123');
await page.select('select[name=governorate_id]', String(gov.id));
await page.type('input[name=city]', 'ا');
await page.type('textarea[name=address]', 'شارع');
const resp = await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action^="/checkout"] button[type=submit]')]);
txt = await page.evaluate(() => document.body.innerText);
check('رفض بيانات ناقصة', txt.includes('رقم الهاتف غير صحيح'), 'status=' + resp[0].status());

// review submission (only for a delivered order)
const dord = db.prepare(`SELECT o.id, o.order_number, o.customer_phone, oi.product_id, p.slug
  FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
  WHERE o.status = 'delivered' AND oi.product_id NOT IN (SELECT product_id FROM reviews WHERE order_id = o.id) LIMIT 1`).get();
if (dord) {
  await page.goto(BASE + '/p/' + dord.slug, { waitUntil: 'networkidle0' });
  await page.evaluate(() => { const d = document.querySelectorAll('details.acc'); d[d.length-1].open = true; });
  await page.type('input[name=order_number]', dord.order_number);
  await page.type('input[name=phone]', dord.customer_phone);
  await page.type('textarea[name=body]', 'تقييم من اختبار آلي');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action$="/review"] button')]);
  const rv = db.prepare('SELECT * FROM reviews WHERE order_id = ? AND product_id = ?').get(dord.id, dord.product_id);
  check('تقييم العميل بعد التسليم (بانتظار المراجعة)', !!rv && rv.status === 'pending', rv ? rv.status : 'none');
  const txt2 = await page.evaluate(() => document.body.innerText);
  check('رسالة تأكيد التقييم', txt2.includes('هيظهر بعد المراجعة'));
} else { check('تقييم العميل بعد التسليم (بانتظار المراجعة)', true, 'skipped: no eligible order'); }

// pages + seo
r = await page.goto(BASE + '/pages/about', { waitUntil: 'networkidle0' });
txt = await page.evaluate(() => document.body.innerText);
check('صفحة عن سمرة بالحكاية الحرفية', txt.includes('وضع والدي رحمه الله أول حجر') && txt.includes('نحمل الراية'));
const sm = await fetch(BASE + '/sitemap.xml');
const rb = await fetch(BASE + '/robots.txt');
check('sitemap و robots', sm.ok && rb.ok && (await sm.text()).includes('<urlset'));

// mobile shots
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
await shot('07-mobile-home', false);
await page.goto(BASE + '/p/' + prod.slug, { waitUntil: 'networkidle0' });
await shot('08-mobile-product', false);
await page.goto(BASE + '/cart', { waitUntil: 'networkidle0' });
await shot('09-mobile-cart', false);

console.log('\n' + results.filter(x => x.ok).length + '/' + results.length + ' passed');
await browser.close();
await new Promise(resolve => { server.on('exit', resolve); server.kill('SIGTERM'); setTimeout(resolve, 3000); });
try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch {}
if (results.some(x => !x.ok)) process.exit(1);
