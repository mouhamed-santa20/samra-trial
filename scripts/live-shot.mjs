import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-live';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const shot = async (url, name, scrollY = 0) => {
  await p.goto(url, { waitUntil: 'networkidle2', timeout: 90000 });
  await new Promise(r => setTimeout(r, 700));
  if (scrollY) { await p.evaluate(y => window.scrollTo(0, y), scrollY); await new Promise(r => setTimeout(r, 600)); }
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
await shot('https://samra-trial.onrender.com/', '01-live-home-top');
await shot('https://samra-trial.onrender.com/', '02-live-home-products', 900);
await shot('https://samra-trial.onrender.com/p/linen-blazer', '03-live-product');
await shot('https://samra-trial.onrender.com/admin/login', '04-live-admin-login');
// admin dashboard with demo login
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.E2E_ADMIN_PASSWORD || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }), p.click('button[type=submit]')]);
await new Promise(r => setTimeout(r, 900));
await p.screenshot({ path: `${OUT}/05-live-admin-dashboard.png` });
console.log('shot 05-live-admin-dashboard');
await b.close();
