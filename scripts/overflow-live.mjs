import puppeteer from 'puppeteer-core';
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const probe = async (url) => {
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(700);
  return p.evaluate(() => {
    const bad = [];
    document.querySelectorAll('body *').forEach(el => {
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed') return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5)) bad.push({ t: el.tagName + '.' + String(el.className).slice(0, 26), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) });
    });
    return { url: location.pathname, innerWidth: window.innerWidth, docScrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, scrollX: window.scrollX, overflowing: bad.slice(0, 6) };
  });
};
console.log('PDP ' + JSON.stringify(await probe(B + '/p/lorbiana-jacket')));
console.log('CART ' + JSON.stringify(await probe(B + '/cart')));
console.log('HOME ' + JSON.stringify(await probe(B + '/')));
console.log('CHECKOUT ' + JSON.stringify(await probe(B + '/checkout')));
await b.close();
