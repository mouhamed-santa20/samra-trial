import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-batch1';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async (name) => { await p.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); };

await p.goto('https://samra-trial.onrender.com/', { waitUntil: 'networkidle2', timeout: 90000 });
await wait(800); await shot('01-home-top');
await p.evaluate(() => window.scrollTo(0, 1150)); await wait(700); await shot('02-home-categories');
await p.evaluate(() => window.scrollTo(0, 2500)); await wait(700); await shot('03-home-story');

await p.goto('https://samra-trial.onrender.com/p/linen-blazer', { waitUntil: 'networkidle2' });
await wait(700); await shot('04-product');

// pick first available size, add to cart
const sizeClicked = await p.evaluate(() => {
  const btn = document.querySelector('.size-btn:not([disabled])');
  if (btn) { btn.click(); return true; } return false;
});
await wait(600);
if (sizeClicked) { await p.click('#addBtn'); await p.waitForNavigation({ waitUntil: 'networkidle2' }).catch(()=>{}); }
await wait(800);
await p.goto('https://samra-trial.onrender.com/checkout', { waitUntil: 'networkidle2' });
await wait(800); await shot('05-checkout');

// fill and submit a demo order
const filled = await p.evaluate(() => {
  const set = (sel, v) => { const el = document.querySelector(sel); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); return true; } return false; };
  const okName = set('input[name=customer_name]', 'تجربة موبايل');
  const okPhone = set('input[name=customer_phone]', '01012345678');
  const gov = document.querySelector('select[name=governorate_id]');
  if (gov) { gov.value = gov.options[1].value; gov.dispatchEvent(new Event('change', { bubbles: true })); }
  const city = document.querySelector('select[name=city]') || document.querySelector('input[name=city]');
  if (city) {
    if (city.tagName === 'SELECT' && city.options.length > 1) { city.value = city.options[1].value; }
    else { city.value = 'الخانكة'; }
    city.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const addr = set('textarea[name=address]', 'شارع الجيش 12 — الدور الثاني — الخانكة') || set('input[name=address]', 'شارع الجيش 12 — الدور الثاني');
  return { okName, okPhone, addr };
});
console.log('filled', JSON.stringify(filled));
await wait(900); await shot('06-checkout-filled');
const btn = await p.$('button[type=submit].btn:not([disabled])');
if (btn) { await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2', timeout: 60000 }).catch(()=>{}), btn.click()]); }
await wait(1200);
console.log('after submit url', p.url());
await shot('07-order-whatsapp');
await p.evaluate(() => window.scrollTo(0, 700)); await wait(600); await shot('08-order-whatsapp-detail');

await p.goto('https://samra-trial.onrender.com/pages/size-guide', { waitUntil: 'networkidle2' });
await wait(600); await shot('09-size-guide');
await p.goto('https://samra-trial.onrender.com/admin/login', { waitUntil: 'networkidle2' });
await wait(600); await shot('10-admin-login');
await b.close();
console.log('done');
