import puppeteer from 'puppeteer-core';
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(B + '/', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 600));
console.log(JSON.stringify(await p.evaluate(() => {
  const out = [];
  const sec = document.querySelector('.reviews') ? document.querySelector('.reviews').closest('section') : null;
  if (sec) {
    const r = sec.getBoundingClientRect();
    out.push({ el: 'section', cls: sec.className, x: r.x, w: r.width, cs: getComputedStyle(sec).paddingRight + '/' + getComputedStyle(sec).marginRight + '/' + getComputedStyle(sec).width });
    const h = sec.querySelector('h2');
    if (h) { const hr = h.getBoundingClientRect(); out.push({ el: 'h2', x: hr.x, w: hr.width, text: h.textContent.trim().slice(0,20), cs: getComputedStyle(h).paddingRight }); }
    const head = sec.querySelector('.section__head');
    if (head) { const rr = head.getBoundingClientRect(); out.push({ el: 'head', x: rr.x, w: rr.width, cs: getComputedStyle(head).paddingRight }); }
  }
  const wrap = document.querySelector('.wrap');
  const wr = wrap.getBoundingClientRect();
  out.push({ el: 'firstWrap', x: wr.x, w: wr.width, cs: getComputedStyle(wrap).paddingRight });
  return out;
}), null, 1));
await b.close();
