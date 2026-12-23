/**
 * طقم صور كامل لكل شاشات المتجر على مقاس موبايل 390px + ديسكتوب للرئيسية وصفحة المنتج.
 * بيشغّل السيرفر بنفسه، وبيمشي على كل صفحة بضغط فعلي، وبيسجّل فحص لكل صفحة
 * (فيض أفقي، صور مكسورة، ارتفاع الصفحة) في manifest.json.
 */
import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const db = new Database('/workspace/samra/data/samra.db');

const BASE = 'http://localhost:3107';
const OUT = '/downloads/samra-full-review';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: '3107' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', d => process.stdout.write('[srv] ' + d));
server.stderr.on('data', d => process.stdout.write('[srv-err] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
const manifest = [];
let n = 0;

async function audit() {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const overflow = document.documentElement.scrollWidth - vw;
    const broken = Array.from(document.images).filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')).slice(0, 5);
    const lazyBroken = Array.from(document.images).filter(i => !i.complete).length;
    const wide = Array.from(document.querySelectorAll('body *')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > vw + 2 && getComputedStyle(el).position !== 'fixed';
    }).slice(0, 4).map(el => el.tagName + '.' + (el.className || '').toString().slice(0, 30));
    return { overflow, broken, lazyBroken, wide, height: document.body.scrollHeight };
  });
}

async function snap(name, label, opts = {}) {
  await page.evaluate(async () => {
    await new Promise(r => setTimeout(r, 120));
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise(r => setTimeout(r, 500));
    window.scrollTo(0, 0);
  });
  await new Promise(r => setTimeout(r, 250));
  const a = await audit();
  const file = `${String(++n).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: `${OUT}/${file}`, fullPage: opts.full !== false });
  manifest.push({ file, label, url: page.url().replace(BASE, ''), ...a, viewport: opts.viewport || 'mobile' });
  console.log(`${a.overflow > 2 || a.broken.length ? 'CHECK' : 'ok   '} ${file} · ${label} · overflow=${a.overflow} broken=${a.broken.length} h=${a.height}`);
}

/* ---------- MOBILE 390 ---------- */
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const prod = db.prepare(`SELECT p.* FROM products p JOIN product_images i ON i.product_id = p.id
  WHERE p.is_active = 1 AND p.deleted_at IS NULL ORDER BY p.id ASC LIMIT 1`).get();
const prod2 = db.prepare(`SELECT p.* FROM products p JOIN product_images i ON i.product_id = p.id
  WHERE p.is_active = 1 AND p.deleted_at IS NULL AND p.id != ? ORDER BY p.id DESC LIMIT 1`).get(prod.id);
const cats = db.prepare(`SELECT c.* FROM categories c WHERE c.is_active = 1
  AND (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL AND p.is_active = 1) > 0
  ORDER BY c.sort_order`).all();

await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
await snap('home', 'الرئيسية');

for (const c of cats) {
  await page.goto(BASE + '/c/' + c.slug, { waitUntil: 'networkidle0' });
  await snap('category-' + c.slug, 'تصنيف: ' + c.name_ar);
}

await page.goto(BASE + '/p/' + prod.slug, { waitUntil: 'networkidle0' });
await snap('product-' + prod.slug, 'منتج: ' + prod.name_ar);
await page.goto(BASE + '/p/' + prod2.slug, { waitUntil: 'networkidle0' });
await snap('product-2-' + prod2.slug, 'منتج: ' + prod2.name_ar);

await page.goto(BASE + '/new', { waitUntil: 'networkidle0' });
await snap('new-arrivals', 'وصل حديثًا');
await page.goto(BASE + '/best', { waitUntil: 'networkidle0' });
await snap('best-sellers', 'الأكثر مبيعًا');
await page.goto(BASE + '/offers', { waitUntil: 'networkidle0' });
await snap('offers', 'العروض');
await page.goto(BASE + '/search?q=' + encodeURIComponent('جاكيت'), { waitUntil: 'networkidle0' });
await snap('search', 'نتائج البحث');

// cart with an item
await page.goto(BASE + '/p/' + (orderableProduct() || prod).slug, { waitUntil: 'networkidle0' });
await page.click('.size-btn:not([disabled])');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#addBtn')]);
await page.goto(BASE + '/cart', { waitUntil: 'networkidle0' });
await snap('cart', 'السلة');

await page.goto(BASE + '/checkout', { waitUntil: 'networkidle0' });
await snap('checkout', 'إتمام الطلب');

function orderableProduct() {
  return db.prepare(`SELECT p.* FROM products p JOIN product_variants v ON v.product_id = p.id
    WHERE p.is_active = 1 AND p.deleted_at IS NULL AND (v.stock_qty - v.reserved_qty) >= 4
      AND EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id)
    ORDER BY (v.stock_qty - v.reserved_qty) DESC LIMIT 1`).get();
}

async function placeOrder(method, name, phone) {
  const target = orderableProduct() || prod;
  await page.goto(BASE + '/p/' + target.slug, { waitUntil: 'networkidle0' });
  await page.click('.size-btn:not([disabled])');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('#addBtn')]);
  await page.goto(BASE + '/checkout', { waitUntil: 'networkidle0' });
  await page.type('input[name=customer_name]', name);
  await page.type('input[name=customer_phone]', phone);
  const gov = db.prepare('SELECT id FROM governorates WHERE is_active=1 ORDER BY sort_order LIMIT 1').get();
  await page.select('select[name=governorate_id]', String(gov.id));
  await page.type('input[name=city]', 'الخانكة');
  await page.type('textarea[name=address]', 'شارع الجمهورية، عمارة ١٢، الدور الثالث');
  await page.click(`input[value=${method}]`);
  if (method !== 'cod') await snap('checkout-' + method, 'إتمام الطلب — ' + (method === 'instapay' ? 'إنستاباي' : 'فودافون كاش'));
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action^="/checkout"] button[type=submit]')]);
  return (await page.evaluate(() => document.body.innerText)).match(/SM-\d{2}-\d{4}/)[0];
}

const codOrder = await placeOrder('cod', 'محمد جابر', '01012345678');
await snap('order-cod', 'تأكيد الطلب — كاش عند الاستلام');
const ipOrder = await placeOrder('instapay', 'سارة أحمد', '01198765432');
await snap('order-instapay', 'تأكيد الطلب — إنستاباي');
const vfOrder = await placeOrder('vodafone_cash', 'كريم عبد الله', '01234567890');
await snap('order-vodafone', 'تأكيد الطلب — فودافون كاش');

await page.goto(BASE + '/track', { waitUntil: 'networkidle0' });
await snap('track', 'تتبع الطلب');

for (const [slug, label] of [['about', 'عن سمرة'], ['contact', 'اتصل بنا'], ['shipping', 'الشحن والتوصيل'],
  ['returns', 'الاستبدال والاسترجاع'], ['privacy', 'الخصوصية'], ['terms', 'الشروط والأحكام'],
  ['size-guide', 'دليل المقاسات'], ['faq', 'الأسئلة الشائعة']]) {
  await page.goto(BASE + '/pages/' + slug, { waitUntil: 'networkidle0' });
  await snap('page-' + slug, label);
}

/* ---------- DESKTOP ---------- */
await page.setViewport({ width: 1440, height: 950, deviceScaleFactor: 1 });
await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
await snap('desktop-home', 'الرئيسية — ديسكتوب', { viewport: 'desktop' });
await page.goto(BASE + '/p/' + prod.slug, { waitUntil: 'networkidle0' });
await snap('desktop-product', 'صفحة المنتج — ديسكتوب', { viewport: 'desktop' });

fs.writeFileSync(OUT + '/manifest.json', JSON.stringify({
  generated_at: new Date().toISOString(),
  orders: { cod: codOrder, instapay: ipOrder, vodafone_cash: vfOrder },
  count: manifest.length,
  pages: manifest,
}, null, 2));

const problems = manifest.filter(m => m.overflow > 2 || m.broken.length);
console.log('\n' + manifest.length + ' screenshots · problems: ' + problems.length);
problems.forEach(p => console.log(' -', p.file, 'overflow=' + p.overflow, 'broken=' + JSON.stringify(p.broken), 'wide=' + JSON.stringify(p.wide)));

await browser.close();
await new Promise(resolve => { server.on('exit', resolve); server.kill('SIGTERM'); setTimeout(resolve, 3000); });
try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch {}
