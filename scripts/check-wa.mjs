import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-wa';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded', timeout: 45000 });
await wait(1500);
// pick second colour + a size, then read the rebuilt link
await p.evaluate(() => { const c = document.querySelectorAll('.color-btn'); if (c[1]) c[1].click(); });
await wait(500);
await p.evaluate(() => { const s = document.querySelector('.size-btn:not([disabled])'); if (s) s.click(); });
await wait(500);
const link = await p.evaluate(() => document.getElementById('waOrder').href);
console.log('PRODUCT BUTTON:', link.split('?')[0]);
console.log('MESSAGE:', decodeURIComponent(link.split('text=')[1] || '').replace(/\n/g, ' | '));
await p.evaluate(() => document.getElementById('waOrder').scrollIntoView({ block: 'center' }));
await wait(500);
await p.screenshot({ path: `${OUT}/01-product-wa-button.png` });

await p.goto(B + '/', { waitUntil: 'domcontentloaded' });
await wait(1200);
const fab = await p.evaluate(() => document.querySelector('.whatsapp-fab').href);
console.log('FAB:', fab);

// admin settings screenshot with the live number
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded' });
await wait(1000);
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(1200);
await p.goto(B + '/admin/settings', { waitUntil: 'domcontentloaded' });
await wait(1200);
await p.screenshot({ path: `${OUT}/02-admin-settings.png` });
const vals = await p.evaluate(() => ({ whatsapp: document.querySelector('input[name=whatsapp]').value, phone: document.querySelector('input[name=phone]').value }));
console.log('ADMIN FIELDS:', JSON.stringify(vals));
await b.close();
