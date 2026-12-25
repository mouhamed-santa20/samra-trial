import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-reviews-live';
const B = 'https://samra-trial.onrender.com';
const num = fs.readFileSync('/tmp/rv-order.txt', 'utf8').trim().split(/\s+/)[0];
const log = (k, v) => { const l = k + ': ' + v; fs.appendFileSync(OUT+'/log.txt', l+'\n'); console.log(l); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const clip = async (name, sel, pad = 90, maxH = 800) => {
  const bx = await p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; }, sel);
  if (!bx) { await p.screenshot({ path: `${OUT}/${name}.png` }); return; }
  await p.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: Math.max(0, bx.y - pad), width: 390, height: Math.min(bx.h + pad * 2, maxH) } });
};
// لوحة المراجعة
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(300);
await p.type('#email', 'demo@samra.local'); await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('button[type=submit]')]);
await wait(500);
await p.goto(B + '/admin/reviews?status=pending', { waitUntil: 'domcontentloaded' }); await wait(600);
log('pending', await p.evaluate(() => { const t = document.querySelector('.table'); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 180) : 'no table'; }));
await p.screenshot({ path: `${OUT}/05-admin-pending.png`, fullPage: true });
const pub = await p.$('form[action$="/status"] button.btn');
if (pub) { await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), pub.click()]); await wait(600); }
log('after_publish', p.url());
await p.goto(B + '/admin/reviews?status=published', { waitUntil: 'domcontentloaded' }); await wait(500);
log('avg', await p.evaluate(() => { const t = [...document.querySelectorAll('.table')].pop(); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 150) : 'none'; }));
await p.screenshot({ path: `${OUT}/06-admin-published.png`, fullPage: true });
await b.close();

// صفحة المنتج + الرئيسية
const b2 = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const q = await b2.newPage();
await q.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await q.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
const qclip = async (name, sel, pad = 90, maxH = 800) => {
  const bx = await q.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; }, sel);
  if (!bx) { await q.screenshot({ path: `${OUT}/${name}.png` }); return; }
  await q.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: Math.max(0, bx.y - pad), width: 390, height: Math.min(bx.h + pad * 2, maxH) } });
};
log('product', await q.evaluate(() => { const t = document.body.innerText; return JSON.stringify({ section: t.includes('آراء العملاء'), text: t.includes('الجاكيت خامته تحفة'), name: t.includes('أحمد سمير') }); }));
await qclip('07-product-review', '.reviews', 150, 800);
await q.goto(B + '/', { waitUntil: 'domcontentloaded' }); await wait(500);
log('home', await q.evaluate(() => document.body.innerText.includes('آراء العملاء')));
await qclip('08-home-reviews', '.reviews', 100, 700);

// المسار المرفوض: رقم تليفون غلط
await q.goto(B + '/review', { waitUntil: 'domcontentloaded' }); await wait(300);
await q.type('input[name=order_number]', num);
await q.type('input[name=phone]', '01000000000');
await Promise.all([q.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), q.click('form[action="/review"] button')]);
await wait(400);
log('wrong_phone', await q.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 100)));
await q.screenshot({ path: `${OUT}/09-wrong-phone-rejected.png` });
await b2.close();
console.log('phaseC done');
