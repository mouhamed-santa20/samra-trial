import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-social';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const B = 'https://samra-trial.onrender.com';
// home footer
await p.goto(B + '/', { waitUntil: 'domcontentloaded', timeout: 45000 });
await wait(1500);
const links = await p.evaluate(() => [...document.querySelectorAll('footer a')].map(a => ({ t: a.textContent.trim().slice(0,20), h: a.href })));
console.log('FOOTER ' + JSON.stringify(links));
await p.evaluate(() => { const f = document.querySelector('footer'); f && f.scrollIntoView({ block: 'end' }); });
await wait(900);
await p.screenshot({ path: `${OUT}/01-footer-social.png` });
// admin settings
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
await wait(1200);
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(1400);
await p.goto(B + '/admin/settings', { waitUntil: 'domcontentloaded' });
await wait(1200);
const vals = await p.evaluate(() => {
  const o = {};
  for (const n of ['facebook','instagram','tiktok','whatsapp']) { const el = document.querySelector(`[name="${n}"]`); o[n] = el ? el.value : null; }
  return o;
});
console.log('SETTINGS ' + JSON.stringify(vals));
const box = await p.evaluate(() => {
  const el = document.querySelector('[name="facebook"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { y: r.top + window.scrollY };
});
if (box) { await p.evaluate(y => window.scrollTo(0, Math.max(0, y - 200)), box.y); await wait(700); }
await p.screenshot({ path: `${OUT}/02-admin-social-fields.png` });
await b.close();
console.log('done');
