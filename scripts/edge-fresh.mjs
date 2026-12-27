import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-edge';
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const info = async () => p.evaluate(() => {
  const pick = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; };
  return {
    iw: window.innerWidth,
    docSW: document.documentElement.scrollWidth,
    bodySW: document.body.scrollWidth,
    scrollX: window.scrollX, scrollY: window.scrollY,
    announce: pick('.announce'), shopbar: pick('.shopbar'), header: pick('.site-header'), wrap: pick('.wrap'), footer: pick('.site-footer, footer'),
  };
});
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(700);
console.log('PDP ' + JSON.stringify(await info()));
await p.screenshot({ path: `${OUT}/pdp-390-scroll0.png` });
await p.goto(B + '/cart', { waitUntil: 'domcontentloaded' }); await wait(600);
console.log('CART ' + JSON.stringify(await info()));
await p.screenshot({ path: `${OUT}/cart-390-scroll0.png` });
// منتج في السلة لعرض سلة فيها قطع
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(500);
await p.click('.size-btn:not([disabled])'); await wait(150);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('#addBtn')]);
await p.goto(B + '/cart', { waitUntil: 'domcontentloaded' }); await wait(600);
console.log('CART_FULL ' + JSON.stringify(await info()));
await p.screenshot({ path: `${OUT}/cart-390-with-item.png` });
await b.close(); console.log('done');
