// يقرا كلمات المرور من متغيرات البيئة: E2E_ADMIN_PASSWORD / E2E_NEW_USER_PASSWORD
import puppeteer from 'puppeteer-core';
import { createRequire } from 'module';
import { spawn } from 'child_process';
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

const BASE = 'http://localhost:3100';
// clean leftovers from a previous test run
db.prepare("DELETE FROM products WHERE sku = 'TEST-JK-900'").run();
db.prepare("DELETE FROM coupons WHERE code LIKE 'TEST%'").run();
db.prepare("DELETE FROM categories WHERE slug = 'denim-trousers'").run();
db.prepare("DELETE FROM products WHERE sku = 'TEST-CSV-1'").run();
db.prepare("DELETE FROM orders WHERE customer_phone = '01270001122'").run();
db.prepare("DELETE FROM orders WHERE customer_phone = '01000000001'").run();
const server = spawn(process.execPath, ['src/server.js'], {
  cwd: '/workspace/samra',
  env: { ...process.env, PORT: '3100', SAMRA_DB: TEST_DB },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', d => process.stdout.write('[server] ' + d));
server.stderr.on('data', d => process.stdout.write('[server:err] ' + d));
async function waitForServer(tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(BASE + '/health');
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}
await waitForServer();
const results = [];
function check(name, ok, extra = '') { results.push({ name, ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'} · ${name}${extra ? ' · ' + extra : ''}`); }

async function setVal(sel, v) {
  await page.click(sel);
  await page.$eval(sel, el => { el.value = ''; });
  await page.type(sel, v);
}
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 950 });

// ---------- login ----------
await page.goto(BASE + '/admin/login', { waitUntil: 'networkidle0' });
await page.type('#email', 'owner@samra.local');
await page.type('#password', process.env.E2E_ADMIN_PASSWORD || '');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type=submit]')]);
check('تسجيل الدخول', page.url().endsWith('/admin'), page.url());

// ---------- create category ----------
await page.goto(BASE + '/admin/categories', { waitUntil: 'networkidle0' });
await page.type('input[name=name_ar]', 'بناطيل جينز');
await page.type('input[name=name_en]', 'Denim Trousers');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/categories"] button.btn--block')]);
const cat = db.prepare("SELECT * FROM categories WHERE name_ar = 'بناطيل جينز'").get();
check('إضافة تصنيف من اللوحة', !!cat, cat ? 'slug=' + cat.slug : '');

// ---------- edit category ----------
await page.goto(BASE + '/admin/categories?edit=' + cat.id, { waitUntil: 'networkidle0' });
await setVal('input[name=name_ar]', 'جينز');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click(`form[action="/admin/categories/${cat.id}"] button.btn--block`)]);
const cat2 = db.prepare('SELECT * FROM categories WHERE id = ?').get(cat.id);
check('تعديل تصنيف', cat2.name_ar === 'جينز', cat2.name_ar);

// ---------- create product ----------
await page.goto(BASE + '/admin/products/new', { waitUntil: 'networkidle0' });
await page.type('input[name=name_ar]', 'جاكيت تجريبي');
await page.type('input[name=sku]', 'TEST-JK-900');
await page.type('input[name=short_desc]', 'منتج للاختبار الآلي');
await page.type('input[name=price]', '1000');
await page.type('input[name=cost_price]', '600');
await page.select('select[name=category_id]', String(cat.id));
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/products"] button.btn')]);
const prod = db.prepare("SELECT * FROM products WHERE sku = 'TEST-JK-900'").get();
check('إنشاء منتج من اللوحة', !!prod && prod.price === 100000, prod ? `price=${prod.price}` : '');
check('ربط المنتج بالتصنيف', prod && prod.category_id === cat.id);

// ---------- variants matrix ----------
const colors = db.prepare('SELECT * FROM colors ORDER BY id LIMIT 2').all();
const sizes = db.prepare('SELECT * FROM sizes ORDER BY sort_order LIMIT 2').all();
await page.goto(`${BASE}/admin/products/${prod.id}`, { waitUntil: 'networkidle0' });
const cells = [[colors[0].id, sizes[0].id, '7'], [colors[0].id, sizes[1].id, '3'], [colors[1].id, sizes[0].id, '5']];
for (const [c, s, v] of cells) {
  const sel = `input[name="stock[${c}:${s}]"]`;
  await setVal(sel, v);
}
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action$="/variants"] button.btn')]);
const variants = db.prepare('SELECT * FROM product_variants WHERE product_id = ?').all(prod.id);
check('مصفوفة لون×مقاس بمخزون مستقل', variants.length === 3, variants.map(v => `${v.color_id}:${v.size_id}=${v.stock_qty}`).join(', '));
check('قيم المخزون اتحفظت صح', variants.find(v => v.color_id === colors[0].id && v.size_id === sizes[0].id)?.stock_qty === 7);

// ---------- stock change is logged ----------
const moves = db.prepare('SELECT * FROM inventory_movements WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id = ?)').all(prod.id);
check('سجل حركة مخزون', moves.length >= 3, 'movements=' + moves.length);

// ---------- shipping edit ----------
await page.goto(BASE + '/admin/shipping', { waitUntil: 'networkidle0' });
const cairo = db.prepare("SELECT * FROM governorates WHERE name_ar = 'القاهرة'").get();
const originalCost = cairo.shipping_cost;
const originalFree = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='free_shipping_threshold'").get().value || '0');
const costSel = `input[name="cost_${cairo.id}"]`;
await setVal(costSel, '75');
const freeSel = 'input[name=free_shipping_threshold]';
await setVal(freeSel, '3000');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/shipping"] button.btn')]);
const cairo2 = db.prepare('SELECT * FROM governorates WHERE id = ?').get(cairo.id);
const freeRow = db.prepare("SELECT value FROM settings WHERE key='free_shipping_threshold'").get();
check('تعديل شحن محافظة', cairo2.shipping_cost === 7500, cairo2.shipping_cost);
check('شحن مجاني فوق حد', JSON.parse(freeRow.value) === 300000, freeRow.value);

// ---------- coupon ----------
await page.goto(BASE + '/admin/coupons/new', { waitUntil: 'networkidle0' });
await page.type('input[name=code]', 'TEST20');
await page.select('select[name=type]', 'percent');
await page.type('input[name=value]', '20');
await page.type('input[name=min_order_total]', '500');
await page.type('input[name=max_discount]', '300');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/coupons"] button.btn')]);
const coupon = db.prepare("SELECT * FROM coupons WHERE code = 'TEST20'").get();
check('إنشاء كوبون بشروط', !!coupon && coupon.value === 20 && coupon.min_order_total === 50000 && coupon.max_discount === 30000);

// ---------- order status change (self-provisioned test orders) ----------
const { createOrder } = require('../src/lib/orders.js');
const owner = db.prepare('SELECT * FROM users ORDER BY id LIMIT 1').get();
const tv = db.prepare(`SELECT v.*, p.name_ar, p.price, p.cost_price, p.id AS pid FROM product_variants v
  JOIN products p ON p.id = v.product_id WHERE (v.stock_qty - v.reserved_qty) > 4 ORDER BY (v.stock_qty - v.reserved_qty) DESC LIMIT 1`).get();
function makeOrder() {
  return createOrder({
    customer_name: 'عميل اختبار', customer_phone: '01000000001', governorate_id: 1, governorate_name: 'القاهرة',
    city: 'اختبار', address: 'عنوان اختبار', subtotal: tv.price * 2, discount_total: 0,
    shipping_total: 5000, shipping_cost_actual: 4000, total: tv.price * 2 + 5000,
    items: [{ variant_id: tv.id, product_id: tv.pid, product_name: tv.name_ar, variant_label: 'اختبار', qty: 2, unit_price: tv.price, unit_cost: tv.cost_price }],
    source: 'demo',
  }, { user: owner });
}
const orderId = makeOrder();
await page.goto(`${BASE}/admin/orders/${orderId}`, { waitUntil: 'networkidle0' });
await page.select('select[name=status]', 'confirmed');
await page.type('input[name=note]', 'تم التأكيد من اختبار آلي');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action$="/status"] button.btn')]);
const order2 = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
const hist = db.prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(orderId);
check('تغيير حالة الطلب', order2.status === 'confirmed');
check('سجل التغييرات بالتاريخ والمستخدم', hist.to_status === 'confirmed' && hist.user_name === 'صاحب العلامة', `${hist.from_status}→${hist.to_status} · ${hist.user_name}`);
check('المخزون محجوز للطلب', order2.stock_state === 'reserved', order2.stock_state);

const before = db.prepare('SELECT stock_qty FROM product_variants WHERE id = ?').get(tv.id).stock_qty;
await page.select('select[name=status]', 'delivered');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action$="/status"] button.btn')]);
const after = db.prepare('SELECT stock_qty FROM product_variants WHERE id = ?').get(tv.id).stock_qty;
const order3 = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
check('التسليم بيخصم المخزون نهائيًا', order3.stock_state === 'committed' && after === before - 2, `${before} → ${after}`);

const cancelId = makeOrder();
await page.goto(`${BASE}/admin/orders/${cancelId}`, { waitUntil: 'networkidle0' });
await page.select('select[name=status]', 'cancelled');
await page.type('input[name=reason]', 'اختبار إلغاء');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action$="/status"] button.btn')]);
const cancelled = db.prepare('SELECT * FROM orders WHERE id = ?').get(cancelId);
check('الإلغاء بيرجّع الحجز', cancelled.status === 'cancelled' && cancelled.stock_state === 'released' && !!cancelled.cancel_reason, cancelled.stock_state);

// ---------- CSV export ----------
const csvBody = await page.evaluate(async () => {
  const r = await fetch('/admin/orders/export.csv');
  return r.status + '|' + (await r.text());
});
check('تصدير الطلبات CSV', csvBody.includes('رقم الطلب') && csvBody.split('\n').length > 3, 'lines=' + csvBody.split('\n').length);

// ---------- reports ----------
await page.goto(BASE + '/admin/reports?range=30d', { waitUntil: 'networkidle0' });
const reportText = await page.evaluate(() => document.body.innerText);
check('تقرير الربحية بيحسب التكلفة والشحن', reportText.includes('تكلفة البضاعة') && reportText.includes('الربح التقديري'));

// ---------- reviews moderation ----------
const pendingReview = db.prepare("SELECT * FROM reviews WHERE status='pending' ORDER BY id DESC LIMIT 1").get();
if (pendingReview) {
  await page.goto(BASE + '/admin/reviews?status=pending', { waitUntil: 'networkidle0' });
  const pubBtn = await page.$('form[action="/admin/reviews/' + pendingReview.id + '/status"] button.btn--sm');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), pubBtn.click()]);
  const after = db.prepare('SELECT * FROM reviews WHERE id = ?').get(pendingReview.id);
  check('نشر تقييم من اللوحة', after.status === 'published' && !!after.moderated_by, after.status);
} else { check('نشر تقييم من اللوحة', true, 'skipped'); }

// ---------- pages editor ----------
await page.goto(BASE + '/admin/pages', { waitUntil: 'networkidle0' });
const pageRow = db.prepare("SELECT * FROM pages WHERE slug='returns'").get();
await page.goto(BASE + '/admin/pages/' + pageRow.id, { waitUntil: 'networkidle0' });
await page.$eval('textarea[name=body_html]', el => { el.value = el.value; });
const marker = 'مراجعة ' + Date.now();
await page.$eval('textarea[name=body_html]', (el, m) => { el.value = el.value + '<p>' + m + '</p>'; }, marker);
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/pages/' + pageRow.id + '"] button.btn')]);
const pageAfter = db.prepare('SELECT * FROM pages WHERE id = ?').get(pageRow.id);
check('تعديل صفحة من اللوحة', pageAfter.body_html.includes(marker));

// ---------- analytics injection ----------
await page.goto(BASE + '/admin/settings', { waitUntil: 'networkidle0' });
await page.type('input[name=ga4_id]', 'G-TEST12345');
await page.type('input[name=meta_pixel_id]', '1234567890');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/settings"] button.btn')]);
const homeHtml = await page.evaluate(async () => (await fetch('/')).text());
check('تحليلات GA4 وMeta بتتحقن', homeHtml.includes('G-TEST12345') && homeHtml.includes('fbq') && homeHtml.includes('ViewContent'));
await page.goto(BASE + '/admin/settings', { waitUntil: 'networkidle0' });
await page.$eval('input[name=ga4_id]', el => el.value = '');
await page.$eval('input[name=meta_pixel_id]', el => el.value = '');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/settings"] button.btn')]);
const s2 = db.prepare("SELECT value FROM settings WHERE key='ga4_id'").get();
check('مسح معرّفات التحليلات بعد الاختبار', JSON.parse(s2.value) === '');

// ---------- manual order ----------
const mv = db.prepare(`SELECT v.id, v.stock_qty, v.reserved_qty, p.name_ar FROM product_variants v JOIN products p ON p.id = v.product_id
  WHERE v.is_active = 1 ORDER BY (v.stock_qty - v.reserved_qty) DESC LIMIT 1`).get();
await page.goto(BASE + '/admin/orders/new', { waitUntil: 'networkidle0' });
await page.select('select[name=variant_id]', String(mv.id));
await page.type('input[name=customer_name]', 'عميل تليفون');
await page.type('input[name=customer_phone]', '01270001122');
await page.select('select[name=governorate_id]', String(db.prepare("SELECT id FROM governorates WHERE is_active=1 LIMIT 1").get().id));
await page.type('input[name=city]', 'شبرا');
await page.type('input[name=address]', 'شارع ٢، الدور الأول');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/orders/new"] button.btn--block')]);
const manual = db.prepare("SELECT * FROM orders WHERE customer_phone = '01270001122' ORDER BY id DESC LIMIT 1").get();
check('إنشاء طلب يدوي من اللوحة', !!manual && manual.source === 'manual' && manual.stock_state === 'reserved', manual ? manual.order_number : '');
const govCost = db.prepare('SELECT shipping_cost FROM governorates WHERE id = ?').get(manual ? manual.governorate_id : 0).shipping_cost;
check('الطلب اليدوي اتحسب بشحن المحافظة', manual && manual.shipping_total === govCost, manual ? `${manual.shipping_total} = ${govCost}` : '');

// ---------- products CSV ----------
const csvOut = await page.evaluate(async () => (await fetch('/admin/products/export.csv')).text());
check('تصدير المنتجات CSV', csvOut.includes('كود المنتج') && csvOut.split('\n').length > 3);
await page.goto(BASE + '/admin/products/import', { waitUntil: 'networkidle0' });
const csvIn = 'كود المنتج,الاسم,السعر,التكلفة,التصنيف,اللون,المقاس,المخزون\nTEST-CSV-1,منتج استيراد,900,500,هودي,أسود,M,9';
await page.$eval('textarea[name=csv]', (el, v) => { el.value = v; }, csvIn);
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/products/import"] button.btn')]);
const imported = db.prepare("SELECT p.*, (SELECT stock_qty FROM product_variants v WHERE v.product_id = p.id LIMIT 1) stock FROM products p WHERE sku = 'TEST-CSV-1'").get();
check('استيراد منتج من CSV', !!imported && imported.price === 90000 && imported.stock === 9, imported ? `price=${imported.price} stock=${imported.stock}` : '');
await page.goto(BASE + '/admin/products/import', { waitUntil: 'networkidle0' });
await page.$eval('textarea[name=csv]', (el, v) => { el.value = v; }, 'كود المنتج,الاسم,السعر,التكلفة,التصنيف,اللون,المقاس,المخزون\nTEST-CSV-1,منتج استيراد,950,500,هودي,أسود,M,4');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/products/import"] button.btn')]);
const imported2 = db.prepare("SELECT p.*, (SELECT stock_qty FROM product_variants v WHERE v.product_id = p.id LIMIT 1) stock FROM products p WHERE sku = 'TEST-CSV-1'").get();
const dup = db.prepare("SELECT COUNT(*) n FROM products WHERE sku = 'TEST-CSV-1'").get().n;
check('إعادة الاستيراد بتحدّث مش بتكرر', imported2.price === 95000 && imported2.stock === 4 && dup === 1, `price=${imported2.price} stock=${imported2.stock} rows=${dup}`);

// ---------- permissions ----------
const existingUser = db.prepare("SELECT * FROM users WHERE email='content@samra.local'").get();
if (!existingUser) {
  await page.goto(BASE + '/admin/users', { waitUntil: 'networkidle0' });
  await page.type('form[action="/admin/users"] input[name=name]', 'موظف محتوى');
  await page.type('form[action="/admin/users"] input[name=email]', 'content@samra.local');
  await page.select('form[action="/admin/users"] select[name=role]', 'content');
  await page.type('form[action="/admin/users"] input[name=password]', process.env.E2E_NEW_USER_PASSWORD || '');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/admin/users"] button.btn--block')]);
}
const ctx = await browser.createBrowserContext();
const page2 = await ctx.newPage();
await page2.goto(BASE + '/admin/login', { waitUntil: 'networkidle0' });
await page2.type('#email', 'content@samra.local');
await page2.type('#password', process.env.E2E_NEW_USER_PASSWORD || '');
await Promise.all([page2.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => null), page2.click('button[type=submit]')]);
const resp = await page2.goto(BASE + '/admin/orders', { waitUntil: 'networkidle0' });
const body2 = await page2.evaluate(() => document.body.innerText);
check('صلاحيات: موظف المحتوى ممنوع من الطلبات', resp.status() === 403 && body2.includes('ممنوع'), 'status=' + resp.status());
const respProducts = await page2.goto(BASE + '/admin/products', { waitUntil: 'networkidle0' });
check('صلاحيات: موظف المحتوى بيدخل المنتجات', respProducts.status() === 200);
await ctx.close();

// ---------- coupon engine ----------
const { validateCoupon } = require('../src/lib/coupons.js');
const items = db.prepare('SELECT p.id AS product_id, p.category_id, p.price AS unit_price, 1 AS qty FROM products p LIMIT 2').all();
const subtotal = items.reduce((s, i) => s + i.unit_price, 0);
const v1 = validateCoupon('TEST20', { subtotal, items, customerId: null });
check('محرك الكوبونات: نسبة + حد أقصى', v1.ok && v1.discount === Math.min(30000, Math.round(subtotal * 0.2)), `discount=${v1.discount}`);
const v2 = validateCoupon('TEST20', { subtotal: 10000, items, customerId: null });
check('محرك الكوبونات: حد أدنى', !v2.ok, v2.message);

console.log('\n' + results.filter(r => r.ok).length + '/' + results.length + ' passed');
// restore values the test changed
db.prepare('UPDATE governorates SET shipping_cost = ? WHERE id = ?').run(originalCost, cairo.id);
db.prepare("UPDATE settings SET value = ? WHERE key = 'free_shipping_threshold'").run(JSON.stringify(originalFree));
// leave the demo data as we found it
db.prepare("DELETE FROM products WHERE sku = 'TEST-JK-900'").run();
db.prepare("DELETE FROM coupons WHERE code LIKE 'TEST%'").run();
db.prepare("DELETE FROM orders WHERE customer_phone = '01000000001'").run();
db.prepare("DELETE FROM categories WHERE slug = 'denim-trousers'").run();
db.prepare("DELETE FROM products WHERE sku = 'TEST-CSV-1'").run();
db.prepare("DELETE FROM orders WHERE customer_phone = '01270001122'").run();

await browser.close();
await new Promise(resolve => { server.on('exit', resolve); server.kill('SIGTERM'); setTimeout(resolve, 3000); });
try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch {}
if (results.some(r => !r.ok)) process.exit(1);
