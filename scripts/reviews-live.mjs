import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-reviews-live';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const B = 'https://samra-trial.onrender.com';
const t0 = Date.now();
const log = (k, v) => { const l = ((Date.now() - t0) / 1000).toFixed(1) + 's ' + k + ': ' + v; fs.appendFileSync(OUT + '/log.txt', l + '\n'); console.log(l); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const clipShot = async (name, sel, pad = 70, maxH = 900) => {
  const bx = await p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; }, sel);
  if (!bx) { await p.screenshot({ path: `${OUT}/${name}.png` }); return; }
  await p.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: Math.max(0, bx.y - pad), width: 390, height: Math.min(bx.h + pad * 2, maxH) } });
};

/* 1) أوردر حقيقي */
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(500);
await p.click('.size-btn:not([disabled])'); await wait(150);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(B + '/checkout', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(400);
await p.type('input[name=customer_name]', 'أحمد سمير');
await p.type('input[name=customer_phone]', '01099887766');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(250);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع ٢٥، عمارة ٤، الدور الثالث، جنب الصيدلية');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(700);
const num = (p.url().match(/SM-\d{2}-\d{4}/) || [])[0];
log('order', num);

/* 2) دخول اللوحة */
await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(400);
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(700);
log('admin', p.url());

/* 3) علّم عليه تم التسليم */
await p.goto(B + '/admin/orders?q=' + num, { waitUntil: 'domcontentloaded' }); await wait(500);
const href = await p.evaluate(() => { const a = [...document.querySelectorAll('a')].find(x => /\/admin\/orders\/\d+$/.test(x.getAttribute('href') || '')); return a ? a.getAttribute('href') : null; });
log('order_href', href);
await p.goto(B + href, { waitUntil: 'domcontentloaded' }); await wait(500);
await p.select('select[name=status]', 'delivered');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action$="/status"] button.btn')]);
await wait(600);
log('delivered', await p.evaluate(() => document.body.innerText.includes('تم التسليم')));
await clipShot('01-order-delivered', 'body', 0, 900);
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await wait(300);
await p.screenshot({ path: `${OUT}/01b-order-delivered-bottom.png` });

/* 4) اعمل لينك التقييم */
const mk = await p.$('form[action$="/review-request"] button');
if (mk) { await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), mk.click()]); await wait(600); }
const reviewLink = await p.evaluate(() => { const i = document.querySelector('input[readonly]'); return i ? i.value : null; });
log('review_link', reviewLink);
const waHref = await p.evaluate(() => { const f = document.querySelector('form[action$="/review-send"]'); return f ? 'form-ok' : 'no-form'; });
log('send_button', waHref);
await p.evaluate(() => { const el = [...document.querySelectorAll('.card__title')].find(e => e.textContent.includes('تقييم العميل')); if (el) el.scrollIntoView({ block: 'center' }); });
await wait(400);
await p.screenshot({ path: `${OUT}/02-review-link-card.png` });

/* 5) رسالة الواتساب */
await p.setRequestInterception(true);
let waUrl = null;
p.on('request', r => { if (r.isNavigationRequest() && r.url().startsWith('https://wa.me/')) { waUrl = r.url(); r.abort(); } else r.continue(); });
const sendBtn = await p.$('form[action$="/review-send"] button');
if (sendBtn) { await sendBtn.click(); await wait(1200); }
p.removeAllListeners('request');
await p.setRequestInterception(false);
log('wa_url', waUrl || 'none');
if (waUrl) { try { log('wa_text', decodeURIComponent(waUrl.split('text=')[1] || '').replace(/\n/g, ' | ')); } catch (e) { log('wa_text', 'decode-fail'); } }

/* 6) صفحة التقييم */
await p.goto(reviewLink, { waitUntil: 'domcontentloaded' }); await wait(500);
log('review_form', JSON.stringify(await p.evaluate(() => ({ stars: document.querySelectorAll('.stars-input input').length, nameQ: document.body.innerText.includes('تحب ننشر تقييمك باسمك'), title: document.title }))));
await p.screenshot({ path: `${OUT}/03-review-form.png`, fullPage: true });
await p.click('label[for=star5]'); await wait(200);
await p.type('textarea[name=body]', 'الجاكيت خامته تحفة والمقاس مظبوط، والتوصيل وصل في ٣ أيام. تجربة تستاهل.');
await p.evaluate(() => { const r = document.querySelector('input[name=show_name][value="1"]'); r.click(); });
await wait(200);
await p.screenshot({ path: `${OUT}/03b-review-filled.png`, fullPage: true });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#reviewForm button[type=submit]')]);
await wait(600);
log('submitted', await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 80)));
await p.screenshot({ path: `${OUT}/04-review-thanks.png` });

/* 7) لوحة المراجعة */
await p.goto(B + '/admin/reviews?status=pending', { waitUntil: 'domcontentloaded' }); await wait(600);
log('pending_table', await p.evaluate(() => { const t = document.querySelector('.table'); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 200) : 'no table'; }));
await p.screenshot({ path: `${OUT}/05-admin-pending.png`, fullPage: true });

/* 8) وافق */
const pub = await p.$('form[action$="/status"] button.btn');
if (pub) { await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), pub.click()]); await wait(600); }
log('published_url', p.url());
await p.goto(B + '/admin/reviews?status=published', { waitUntil: 'domcontentloaded' }); await wait(500);
log('avg', await p.evaluate(() => { const t = [...document.querySelectorAll('.table')].pop(); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 160) : 'none'; }));
await p.screenshot({ path: `${OUT}/06-admin-published.png`, fullPage: true });

/* 9) صفحة المنتج والرئيسية */
await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
log('product_review', await p.evaluate(() => { const t = document.body.innerText; return JSON.stringify({ section: t.includes('آراء العملاء'), text: t.includes('الجاكيت خامته تحفة'), name: t.includes('أحمد سمير') }); }));
await clipShot('07-product-review', '.reviews', 90, 700);
await p.goto(B + '/', { waitUntil: 'domcontentloaded' }); await wait(500);
log('home_section', await p.evaluate(() => document.body.innerText.includes('آراء العملاء')));
await clipShot('08-home-reviews', '.reviews', 90, 700);

/* 10) المسارات المرفوضة */
await p.goto(B + '/review', { waitUntil: 'domcontentloaded' }); await wait(300);
await p.type('input[name=order_number]', num);
await p.type('input[name=phone]', '01000000000');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action="/review"] button')]);
await wait(400);
log('wrong_phone', await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 90)));
await b.close();
console.log('done');
