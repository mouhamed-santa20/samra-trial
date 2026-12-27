import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-edge'; fs.rmSync(OUT,{recursive:true,force:true}); fs.mkdirSync(OUT,{recursive:true});
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(B + '/cart', { waitUntil: 'domcontentloaded' }); await wait(600);
console.log('DRAWER ' + JSON.stringify(await p.evaluate(() => {
  const d = document.querySelector('.drawer');
  if (!d) return null;
  const r = d.getBoundingClientRect(); const cs = getComputedStyle(d);
  return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), transform: cs.transform, visibility: cs.visibility, cls: d.className, iw: window.innerWidth };
})));
await p.screenshot({ path: `${OUT}/cart-right-edge.png`, clip: { x: 300, y: 0, width: 90, height: 900 } });
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
await p.screenshot({ path: `${OUT}/pdp-right-edge.png`, clip: { x: 300, y: 0, width: 90, height: 900 } });
await b.close(); console.log('done');
