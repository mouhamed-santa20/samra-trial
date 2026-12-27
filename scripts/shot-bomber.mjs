import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-bomber';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const B = 'http://127.0.0.1:3000';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
async function shot(url, name, { full = false, openAcc = false, scrollTo = null } = {}) {
  const r = await p.goto(B + url, { waitUntil: 'networkidle2', timeout: 40000 });
  await wait(900);
  if (openAcc) await p.evaluate(() => { document.querySelectorAll('details.acc').forEach(d => d.open = true); });
  if (scrollTo) await p.evaluate(s => { const el = document.querySelector(s); if (el) el.scrollIntoView({ block: 'center' }); }, scrollTo);
  await wait(500);
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
  console.log(name, r.status(), p.url());
}
await shot('/p/bomber', '01-pdp-top');
await shot('/p/bomber', '02-pdp-full', { full: true, openAcc: true });
await shot('/c/jackets', '03-jackets-grid');
await shot('/pages/contact', '04-contact-hours', { scrollTo: 'main' });
await shot('/pages/shipping', '05-shipping');
await shot('/', '06-home');
// texts we must verify
await p.goto(B + '/p/bomber', { waitUntil: 'networkidle2' });
const info = await p.evaluate(() => ({
  title: document.querySelector('h1')?.innerText,
  price: [...document.querySelectorAll('body *')].map(e => e.children.length === 0 ? e.innerText : '').filter(t => t && /2,?500|٢٥٠٠/.test(t)).slice(0, 3),
  sizes: [...document.querySelectorAll('input[type=radio], button, label')].map(e => e.innerText || e.value).filter(t => /^(M|L|XL|2XL|3XL|S)$/.test((t || '').trim())),
  colors: [...document.querySelectorAll('[class*=swatch], [class*=color]')].map(e => (e.getAttribute('title') || e.innerText || '').trim()).filter(Boolean).slice(0, 8),
  imgs: [...document.querySelectorAll('img')].map(i => i.currentSrc || i.src).filter(s => /bomber/.test(s)),
  bodyHasHours: /١٢ الظهر/.test(document.body.innerText),
  bodyHasOldHours: /١٠ صباحًا|١٠ مساءً|10 ص|10 م/.test(document.body.innerText),
}));
console.log(JSON.stringify(info, null, 1));
await p.goto(B + '/pages/contact', { waitUntil: 'networkidle2' });
console.log('CONTACT:', await p.evaluate(() => document.body.innerText.match(/[^\n]*١٢ الظهر[^\n]*/g)));
await b.close();
