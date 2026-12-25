import puppeteer from 'puppeteer-core';
const url = process.argv[2];
const out = process.argv[3];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await new Promise(r => setTimeout(r, 700));
// find the heading "إتمام الدفع" and screenshot from there down ~520px
const y = await p.evaluate(() => {
  const hs = [...document.querySelectorAll('h2,h3')];
  const h = hs.find(e => e.textContent.includes('إتمام الدفع'));
  return h ? Math.max(0, h.getBoundingClientRect().top + window.scrollY - 20) : 0;
});
await p.evaluate(y => window.scrollTo(0, y), y);
await new Promise(r => setTimeout(r, 400));
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: 390, height: 900 }, captureBeyondViewport: false });
await b.close();
console.log('ok ' + out);
