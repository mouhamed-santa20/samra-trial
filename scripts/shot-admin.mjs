import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-admin';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto('https://samra-trial.onrender.com/admin/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
await wait(1200);
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}), p.click('button[type=submit]')]);
await wait(1500);
const shots = [['/admin', '01-dashboard'], ['/admin/orders', '02-orders'], ['/admin/products/13', '03-product-edit'], ['/admin/reports', '04-reports'], ['/admin/users', '05-users']];
for (const [u, n] of shots) {
  await p.goto('https://samra-trial.onrender.com' + u, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await wait(1200);
  const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, title: document.title }));
  console.log(n, JSON.stringify(r), r.sw > r.cw ? 'OVERFLOW' : 'ok');
  await p.screenshot({ path: `${OUT}/${n}.png` });
}
await b.close();
