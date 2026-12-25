import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-identity';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const B = 'https://samra-trial.onrender.com';

await p.goto(B + '/', { waitUntil: 'domcontentloaded', timeout: 45000 });
await wait(1800);
await p.screenshot({ path: `${OUT}/01-home-palette.png` });

await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' });
await wait(1500);
await p.evaluate(() => {
  const sz = document.querySelector('.size-btn:not([disabled])');
  if (sz) sz.click();
  const w = document.getElementById('waOrder');
  if (w) w.scrollIntoView({ block: 'center' });
});
await wait(800);
await p.screenshot({ path: `${OUT}/02-product-wa.png` });
const waText = await p.evaluate(() => { const w = document.getElementById('waOrder'); return w ? decodeURIComponent(w.href.split('text=')[1] || '') : ''; });
console.log('WA TEXT:', waText.replace(/\n/g, ' | '));

await p.goto(B + '/pages/about', { waitUntil: 'domcontentloaded' });
await wait(1400);
await p.screenshot({ path: `${OUT}/03-story.png` });

// admin: orders with Excel export
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded' });
await wait(1000);
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(1200);
await p.goto(B + '/admin/orders', { waitUntil: 'domcontentloaded' });
await wait(1200);
await p.screenshot({ path: `${OUT}/04-admin-excel.png` });
await b.close();
console.log('done');
