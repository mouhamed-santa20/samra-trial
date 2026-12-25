import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto('https://samra-trial.onrender.com/admin/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
await wait(1000);
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}), p.click('button[type=submit]')]);
await wait(1200);
for (const u of ['/admin/products/13', '/admin/users']) {
  await p.goto('https://samra-trial.onrender.com' + u, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await wait(1200);
  const out = await p.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const bad = [];
    document.querySelectorAll('*').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.right > cw + 2 && r.width > 0 && el.children.length < 30) bad.push(el.tagName + '.' + String(el.className || '').slice(0, 34) + ' w=' + Math.round(r.width));
    });
    return bad.slice(0, 8);
  });
  console.log('==', u);
  console.log(out.join('\n'));
}
await b.close();
