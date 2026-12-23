import puppeteer from 'puppeteer-core';
import fs from 'fs';
import { spawn } from 'child_process';

const BASE = process.env.BASE || 'http://localhost:3102';
const server = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: '3102' }, stdio: 'ignore' });
for (let i = 0; i < 40; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const OUT = '/workspace/shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
});

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 950, deviceScaleFactor: 1 });

async function shot(name, opts = {}) {
  await new Promise(r => setTimeout(r, 350));
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: opts.full !== false });
  console.log('shot', name);
}

await page.goto(BASE + '/admin/login', { waitUntil: 'networkidle0' });
await shot('01-login', { full: false });
await page.type('#email', 'owner@samra.local');
await page.type('#password', process.env.SAMRA_DEV_PASSWORD || '');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[type=submit]')]);
await shot('02-dashboard');

// products list
await page.goto(BASE + '/admin/products', { waitUntil: 'networkidle0' });
await shot('03-products');
// first product edit
const firstEdit = await page.evaluate(() => {
  const a = Array.from(document.querySelectorAll('a[href^="/admin/products/"]')).find(x => /\/admin\/products\/\d+$/.test(x.getAttribute('href')));
  return a ? a.getAttribute('href') : null;
});
await page.goto(BASE + firstEdit, { waitUntil: 'networkidle0' });
await shot('04-product-edit');

// attributes
await page.goto(BASE + '/admin/attributes', { waitUntil: 'networkidle0' });
await shot('05-attributes');
// categories
await page.goto(BASE + '/admin/categories', { waitUntil: 'networkidle0' });
await shot('06-categories');
// orders
await page.goto(BASE + '/admin/orders', { waitUntil: 'networkidle0' });
await shot('07-orders');
// first order detail
const orderHref = await page.evaluate(() => {
  const a = Array.from(document.querySelectorAll('a[href^="/admin/orders/"]')).find(x => /\/admin\/orders\/\d+$/.test(x.getAttribute('href')));
  return a ? a.getAttribute('href') : null;
});
await page.goto(BASE + orderHref, { waitUntil: 'networkidle0' });
await shot('08-order-detail');
// print
await page.goto(BASE + orderHref + '/print', { waitUntil: 'networkidle0' });
await shot('09-invoice', { full: false });
// customers
await page.goto(BASE + '/admin/customers', { waitUntil: 'networkidle0' });
await shot('10-customers');
const custHref = await page.evaluate(() => {
  const a = Array.from(document.querySelectorAll('a[href^="/admin/customers/"]')).find(x => /\/admin\/customers\/\d+$/.test(x.getAttribute('href')));
  return a ? a.getAttribute('href') : null;
});
await page.goto(BASE + custHref, { waitUntil: 'networkidle0' });
await shot('11-customer-detail');
// coupons
await page.goto(BASE + '/admin/coupons', { waitUntil: 'networkidle0' });
await shot('12-coupons');
// shipping
await page.goto(BASE + '/admin/shipping', { waitUntil: 'networkidle0' });
await shot('13-shipping');
// reports
await page.goto(BASE + '/admin/reports?range=30d', { waitUntil: 'networkidle0' });
await shot('14-reports');
// settings
await page.goto(BASE + '/admin/settings', { waitUntil: 'networkidle0' });
await shot('15-settings');
await page.goto(BASE + '/admin/users', { waitUntil: 'networkidle0' });
await shot('16-users');

await page.goto(BASE + '/admin/reviews', { waitUntil: 'networkidle0' });
await shot('19-reviews');
await page.goto(BASE + '/admin/pages', { waitUntil: 'networkidle0' });
await shot('20-pages');
await page.goto(BASE + '/admin/shipping', { waitUntil: 'networkidle0' });
await shot('21-shipping-flat');

// mobile views
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.goto(BASE + '/admin', { waitUntil: 'networkidle0' });
await shot('17-mobile-dashboard', { full: false });
await page.goto(BASE + firstEdit, { waitUntil: 'networkidle0' });
await shot('18-mobile-product', { full: false });

await browser.close();
await new Promise(resolve => { server.on('exit', resolve); server.kill('SIGTERM'); setTimeout(resolve, 3000); });
try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch {}
console.log('done');
