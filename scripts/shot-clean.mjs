import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-clean';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
for (const [u, n] of [['/p/cashmere-jacket', '01-cashmere-clean'], ['/p/cotton-blazer', '02-blazer-cotton']]) {
  await p.goto('https://samra-trial.onrender.com' + u, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await wait(1500);
  await p.evaluate(() => { const d = [...document.querySelectorAll('details.acc')].find(x => /الخامة|المقاسات/.test(x.innerText)); if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } });
  await wait(600);
  await p.screenshot({ path: `${OUT}/${n}.png` });
}
await b.close();
console.log('done');
