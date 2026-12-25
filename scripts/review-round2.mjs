/**
 * صور الشاشات اللي اتغيرت في جولة المراجعة التانية:
 * المتجر على 390px + لوحة التحكم على 1280px، مع فحص فيض/صور مكسورة.
 */
import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const db = new Database('/workspace/samra/data/samra.db', { readonly: true });

const BASE = 'http://localhost:3108';
const OUT = '/downloads/samra-review2';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: '3108' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stderr.on('data', d => process.stdout.write('[srv-err] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
const manifest = [];
let n = 0;

async function audit() {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    return {
      overflow: document.documentElement.scrollWidth - vw,
      broken: Array.from(document.images).filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')).slice(0, 5),
      height: document.body.scrollHeight,
    };
  });
}
async function snap(name, label, viewport = 'mobile') {
  // زر واتساب ثابت (fixed) — في تصوير الصفحة كاملة بيتحط في نص الصفحة ويغطي سطر، فبنخفيه وقت التصوير بس
  await page.evaluate(() => { const f = document.querySelector('.whatsapp-fab'); if (f) f.style.visibility = 'hidden'; });
  await page.evaluate(async () => {
    await new Promise(r => setTimeout(r, 120));
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise(r => setTimeout(r, 450));
    window.scrollTo(0, 0);
  });
  await new Promise(r => setTimeout(r, 250));
  const a = await audit();
  const file = `${String(++n).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
  await page.evaluate(() => { const f = document.querySelector('.whatsapp-fab'); if (f) f.style.visibility = ''; });
  manifest.push({ file, label, url: page.url().replace(BASE, ''), viewport, ...a });
  console.log(`${a.overflow > 2 || a.broken.length ? 'CHECK' : 'ok   '} ${file} · ${label} · overflow=${a.overflow} broken=${a.broken.length}`);
}

const orderable = db.prepare(`SELECT p.* FROM products p JOIN product_variants v ON v.product_id = p.id
  WHERE p.is_active = 1 AND p.deleted_at IS NULL AND (v.stock_qty - v.reserved_qty) >= 4
    AND EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id)
  ORDER BY (v.stock_qty - v.reserved_qty) DESC LIMIT 1`).get();

/* ---------- STORE 390 ---------- */
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
await snap('home', 'الرئيسية — هيرو كامل + الأكثر مبيعًا من الطلبات المسلّمة');
await new Promise(r => setTimeout(r, 400));
await page.screenshot({ path: `${OUT}/00-home-viewport-with-fab.png` });
console.log('ok    00-home-viewport-with-fab.png · الرئيسية في أول شاشة — زر واتساب العائم في مكانه');

await page.goto(BASE + '/best', { waitUntil: 'networkidle0' });
await snap('best', 'الأكثر مبيعًا — ترتيب بالطلبات المسلّمة');

await page.goto(BASE + '/p/' + orderable.slug, { waitUntil: 'networkidle0' });
await snap('product', 'صفحة المنتج — جدول المقاسات');

await page.goto(BASE + '/pages/size-guide', { waitUntil: 'networkidle0' });
await snap('size-guide', 'دليل المقاسات — ملابس + بناطيل');

await page.goto(BASE + '/pages/returns', { waitUntil: 'networkidle0' });
await snap('returns', 'سياسة الاستبدال بعد التنقيح');

await page.goto(BASE + '/pages/shipping', { waitUntil: 'networkidle0' });
await snap('shipping', 'سياسة الشحن بعد التوحيد');

// cart + checkout with a coupon applied
await page.goto(BASE + '/p/' + orderable.slug, { waitUntil: 'networkidle0' });
await page.click('.size-btn:not([disabled])');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#addBtn')]);
await page.goto(BASE + '/checkout', { waitUntil: 'networkidle0' });
await snap('checkout', 'إتمام الطلب — كود الخصم + رقم بديل + مناطق المحافظة');

// an instapay order so the receipt block shows
await page.type('input[name=customer_name]', 'سارة أحمد');
await page.type('input[name=customer_phone]', '01198765432');
await page.type('input[name=phone_alt]', '01099887766');
const gov = db.prepare('SELECT id FROM governorates WHERE is_active=1 ORDER BY sort_order LIMIT 1').get();
await page.select('select[name=governorate_id]', String(gov.id));
await page.type('input[name=city]', 'الخانكة');
await page.type('textarea[name=address]', 'شارع الجمهورية، عمارة ١٢، الدور الثالث');
await page.click('input[value=instapay]');
await snap('checkout-instapay', 'إتمام الطلب — إنستاباي');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action^="/checkout"] button[type=submit]')]);
await snap('order-instapay', 'صفحة الطلب — رفع إيصال التحويل');
const ipOrder = (await page.evaluate(() => document.body.innerText)).match(/SM-\d{2}-\d{4}/)[0];

/* ---------- ADMIN 1280 ---------- */
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await page.goto(BASE + '/admin/login', { waitUntil: 'networkidle0' });
await page.type('#email', 'owner@samra.local');
await page.type('#password', process.env.E2E_ADMIN_PASSWORD || '');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type=submit]')]);

await page.goto(BASE + '/admin', { waitUntil: 'networkidle0' });
await snap('admin-dashboard', 'لوحة التحكم — الطلبات الفعلية بدون الملغي والمرتجع', 'desktop');

await page.goto(BASE + '/admin/reports', { waitUntil: 'networkidle0' });
await snap('admin-reports', 'التقارير — خصم شحن المرتجع', 'desktop');

await page.goto(BASE + '/admin/shipping', { waitUntil: 'networkidle0' });
await snap('admin-shipping', 'الشحن — مناطق المحافظة + تكلفة المندوب', 'desktop');

await page.goto(BASE + '/admin/settings', { waitUntil: 'networkidle0' });
await snap('admin-settings', 'الإعدادات — CAPI وتيك توك وSearch Console', 'desktop');

await page.goto(BASE + '/admin/products/' + orderable.id, { waitUntil: 'networkidle0' });
await snap('admin-product', 'المنتج — أكواد إنجليزية وأزرار حفظ موحدة', 'desktop');

await page.goto(BASE + '/admin/reviews?status=published', { waitUntil: 'networkidle0' });
await snap('admin-reviews', 'التقييمات — مربوط برقم الطلب', 'desktop');

const anyOrder = db.prepare("SELECT id FROM orders WHERE payment_method != 'cod' ORDER BY id DESC LIMIT 1").get();
await page.goto(BASE + '/admin/orders/' + anyOrder.id, { waitUntil: 'networkidle0' });
await snap('admin-order', 'الطلب — إيصال التحويل والرقم البديل ومصدر الطلب', 'desktop');

await page.goto(BASE + '/admin/attributes', { waitUntil: 'networkidle0' });
await snap('admin-attributes', 'الألوان — كود إنجليزي لكل لون', 'desktop');

fs.writeFileSync(OUT + '/manifest.json', JSON.stringify({ generated_at: new Date().toISOString(), instapay_order: ipOrder, count: manifest.length, pages: manifest }, null, 2));
const problems = manifest.filter(m => m.overflow > 2 || m.broken.length);
console.log('\n' + manifest.length + ' screenshots · problems: ' + problems.length);
problems.forEach(p => console.log(' -', p.file, 'overflow=' + p.overflow, 'broken=' + JSON.stringify(p.broken)));

await browser.close();
await new Promise(resolve => { server.on('exit', resolve); server.kill('SIGTERM'); setTimeout(resolve, 3000); });
