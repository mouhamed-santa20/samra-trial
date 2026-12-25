import puppeteer from 'puppeteer-core';
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(B + '/', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 500));
console.log(JSON.stringify(await p.evaluate(() => {
  const card = document.querySelector('.pcard');
  const cr = card ? card.getBoundingClientRect() : null;
  const sec = document.querySelector('.section.wrap');
  return { card: cr ? { x: cr.x, right: cr.right, w: cr.width } : null, secPad: sec ? getComputedStyle(sec).padding : null };
})));
await b.close();
