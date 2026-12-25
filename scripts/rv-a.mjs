import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-reviews-live';
fs.mkdirSync(OUT, { recursive: true });
const B = 'https://samra-trial.onrender.com';
const t0 = Date.now(); const log = (k, v) => { const l = ((Date.now()-t0)/1000).toFixed(1)+'s '+k+': '+v; fs.appendFileSync(OUT+'/log.txt', l+'\n'); console.log(l); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(400);
await p.click('.size-btn:not([disabled])'); await wait(120);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('#addBtn')]);
await p.goto(B + '/checkout', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(300);
await p.type('input[name=customer_name]', 'أحمد سمير');
await p.type('input[name=customer_phone]', '01099887766');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(200);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع ٢٥، عمارة ٤، الدور الثالث، جنب الصيدلية');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(600);
const num = (p.url().match(/SM-\d{2}-\d{4}/) || [])[0];
fs.writeFileSync('/tmp/rv-order.txt', num + ' 01099887766');
log('order', num);
await b.close();

const b2 = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const q = await b2.newPage();
await q.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await q.goto(B + '/admin/login', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(300);
await q.type('#email', 'demo@samra.local'); await q.type('#password', process.env.PW || '');
await Promise.all([q.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), q.click('button[type=submit]')]);
await wait(500);
log('admin', q.url());
await q.goto(B + '/admin/orders?q=' + num, { waitUntil: 'domcontentloaded' }); await wait(500);
const href = await q.evaluate(() => { const a = [...document.querySelectorAll('a')].map(x => x.getAttribute('href') || '').find(h => /^\/admin\/orders\/\d+$/.test(h)); return a || null; });
log('order_href', href);
await q.goto(B + href, { waitUntil: 'domcontentloaded' }); await wait(500);
await q.select('select[name=status]', 'delivered');
await Promise.all([q.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), q.click('form[action$="/status"] button.btn')]);
await wait(600);
log('delivered', await q.evaluate(() => document.body.innerText.includes('تم التسليم')));
const mk = await q.$('form[action$="/review-request"] button');
if (mk) { await Promise.all([q.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), mk.click()]); await wait(600); }
const link = await q.evaluate(() => { const i = document.querySelector('input[readonly]'); return i ? i.value : null; });
log('review_link', link);
fs.writeFileSync('/tmp/rv-link.txt', link || '');
// صورة كارت التقييم في الطلب
await q.evaluate(() => { const el = [...document.querySelectorAll('.card__title')].find(e => e.textContent.includes('تقييم العميل')); if (el) el.scrollIntoView({ block: 'center' }); });
await wait(400);
await q.screenshot({ path: `${OUT}/02-review-link-card.png` });
// رسالة الواتساب
await q.setRequestInterception(true);
let wa = null;
q.on('request', r => { if (r.isNavigationRequest() && r.url().startsWith('https://wa.me/')) { wa = r.url(); r.abort(); } else r.continue(); });
const sb = await q.$('form[action$="/review-send"] button');
if (sb) { await sb.click(); await wait(1500); }
q.removeAllListeners('request'); await q.setRequestInterception(false);
log('wa_url', (wa || 'none').slice(0, 60));
if (wa) fs.writeFileSync('/tmp/rv-wa.txt', decodeURIComponent(wa.split('text=')[1] || ''));
await q.evaluate(() => window.scrollTo(0, 0)); await wait(300);
await q.screenshot({ path: `${OUT}/01-order-delivered.png` });
await b2.close();
console.log('phaseA done');
