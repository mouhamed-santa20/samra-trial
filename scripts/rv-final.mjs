import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-reviews-live';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const B = 'https://samra-trial.onrender.com';
const t0 = Date.now();
const log = (k, v) => { const l = ((Date.now()-t0)/1000).toFixed(1)+'s '+k+': '+v; fs.appendFileSync(OUT+'/log.txt', l+'\n'); console.log(l); };
const launch = () => puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- A: أوردر + تسليم + لينك تقييم ---------- */
let b = await launch(); let p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
log('order', num);
await b.close();

b = await launch(); p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(300);
await p.type('#email', 'demo@samra.local'); await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('button[type=submit]')]);
await wait(500);
await p.goto(B + '/admin/orders?q=' + num, { waitUntil: 'domcontentloaded' }); await wait(400);
const href = await p.evaluate(() => [...document.querySelectorAll('a')].map(x => x.getAttribute('href') || '').find(h => /^\/admin\/orders\/\d+$/.test(h)) || null);
await p.goto(B + href, { waitUntil: 'domcontentloaded' }); await wait(400);
await p.select('select[name=status]', 'delivered');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action$="/status"] button.btn')]);
await wait(600);
log('delivered', await p.evaluate(() => document.body.innerText.includes('تم التسليم')));
const mk = await p.$('form[action$="/review-request"] button');
if (mk) { await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), mk.click()]); await wait(600); }
const link = await p.evaluate(() => { const i = document.querySelector('input[readonly]'); return i ? i.value : null; });
log('review_link', link);
await p.evaluate(() => { const el = [...document.querySelectorAll('.card__title')].find(e => e.textContent.includes('تقييم العميل')); if (el) el.scrollIntoView({ block: 'center' }); });
await wait(400);
await p.screenshot({ path: `${OUT}/02-review-link-card.png` });
await p.setRequestInterception(true);
let wa = null;
p.on('request', r => { if (r.isNavigationRequest() && r.url().startsWith('https://wa.me/')) { wa = r.url(); r.abort(); } else r.continue(); });
const sb = await p.$('form[action$="/review-send"] button');
if (sb) { await sb.click(); await wait(1500); }
p.removeAllListeners('request'); await p.setRequestInterception(false);
if (wa) fs.writeFileSync(`${OUT}/wa-message.txt`, decodeURIComponent(wa.split('text=')[1] || ''));
log('wa_number', wa ? wa.split('?')[0] : 'none');
await p.evaluate(() => window.scrollTo(0, 0)); await wait(300);
await p.screenshot({ path: `${OUT}/01-order-delivered.png` });
await b.close();

/* ---------- B: صفحة التقييم ---------- */
b = await launch(); p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto(link, { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(500);
log('form', JSON.stringify(await p.evaluate(() => ({ stars: document.querySelectorAll('.stars-input input').length, nameQ: document.body.innerText.includes('تحب ننشر تقييمك باسمك') }))));
await p.screenshot({ path: `${OUT}/03-review-form.png`, fullPage: true });
await p.click('label[for=star5]'); await wait(200);
await p.type('textarea[name=body]', 'الجاكيت خامته تحفة والمقاس مظبوط، والتوصيل وصل في ٣ أيام. تجربة تستاهل.');
await p.evaluate(() => { const r = document.querySelector('input[name=show_name][value="1"]'); if (r) r.click(); });
await wait(250);
await p.screenshot({ path: `${OUT}/03b-review-filled.png`, fullPage: true });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('#reviewForm button[type=submit]')]);
await wait(600);
log('thanks', await p.evaluate(() => { const t = document.body.innerText; return t.includes('شكرًا لك') ? 'thanks-page' : t.slice(0, 60); }));
await p.screenshot({ path: `${OUT}/04-review-thanks.png` });
await b.close();

/* ---------- C: مراجعة + نشر + الموقع ---------- */
b = await launch(); p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(300);
await p.type('#email', 'demo@samra.local'); await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('button[type=submit]')]);
await wait(500);
await p.goto(B + '/admin/reviews?status=pending', { waitUntil: 'domcontentloaded' }); await wait(600);
log('pending_rows', await p.evaluate(() => document.body.innerText.includes('بانتظار المراجعة') + ' / review=' + document.body.innerText.includes('الجاكيت خامته تحفة')));
await p.screenshot({ path: `${OUT}/05-admin-pending.png`, fullPage: true });
const pub = await p.$('form[action$="/status"] button.btn');
if (pub) { await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), pub.click()]); await wait(600); }
await p.goto(B + '/admin/reviews?status=published', { waitUntil: 'domcontentloaded' }); await wait(500);
log('avg_row', await p.evaluate(() => { const t = [...document.querySelectorAll('.table')].pop(); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 120) : 'none'; }));
await p.screenshot({ path: `${OUT}/06-admin-published.png`, fullPage: true });
await b.close();

b = await launch(); p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const clip = async (name, sel, pad = 100, maxH = 800) => {
  const bx = await p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; }, sel);
  if (!bx) { await p.screenshot({ path: `${OUT}/${name}.png` }); return; }
  await p.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: Math.max(0, bx.y - pad), width: 390, height: Math.min(bx.h + pad * 2, maxH) } });
};
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
log('product', await p.evaluate(() => { const t = document.body.innerText; return JSON.stringify({ section: t.includes('آراء العملاء'), text: t.includes('الجاكيت خامته تحفة'), name: t.includes('أحمد سمير') }); }));
await clip('07-product-review', '.reviews', 150, 800);
await p.goto(B + '/', { waitUntil: 'domcontentloaded' }); await wait(500);
log('home', await p.evaluate(() => document.body.innerText.includes('آراء العملاء')));
await clip('08-home-reviews', '.reviews', 100, 700);

/* ---------- D: الرفض ---------- */
await p.goto(B + '/review', { waitUntil: 'domcontentloaded' }); await wait(300);
await p.type('input[name=order_number]', num);
await p.type('input[name=phone]', '01000000000');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action="/review"] button')]);
await wait(400);
log('wrong_phone', await p.evaluate(() => { const e = document.querySelector('.alert--err'); return e ? e.innerText.trim() : 'NO ERROR SHOWN'; }));
await p.screenshot({ path: `${OUT}/09-wrong-phone.png` });

// أوردر جديد لسه متسلّمش
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.click('.size-btn:not([disabled])'); await wait(120);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('#addBtn')]);
await p.goto(B + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(300);
await p.type('input[name=customer_name]', 'تجربة الرفض');
await p.type('input[name=customer_phone]', '01055554444');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(200);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع ٩، عمارة ٢، الدور الأول، جنب المخبز');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(600);
const num2 = (p.url().match(/SM-\d{2}-\d{4}/) || [])[0];
log('order2_not_delivered', num2);
await p.goto(B + '/review', { waitUntil: 'domcontentloaded' }); await wait(300);
await p.type('input[name=order_number]', num2);
await p.type('input[name=phone]', '01055554444');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action="/review"] button')]);
await wait(400);
log('not_delivered', await p.evaluate(() => { const e = document.querySelector('.alert--err'); return e ? e.innerText.trim() : 'NO ERROR SHOWN'; }));
await p.screenshot({ path: `${OUT}/10-not-delivered.png` });
await b.close();
fs.writeFileSync(`${OUT}/order-info.txt`, `main=${num} / 01099887766 ; second=${num2} / 01055554444`);
console.log('ALL DONE');
