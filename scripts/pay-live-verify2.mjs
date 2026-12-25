import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-pay-live';
fs.mkdirSync(OUT, { recursive: true });
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = []; const log = (k, v) => { out.push(`${k}: ${v}`); console.log(`${k}: ${v}`); };

await p.goto(B + '/', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(700);
log('footer', await p.$eval('.footer-bottom', el => el.innerText.replace(/\s+/g, ' ').trim()));
log('home_pay', await p.evaluate(() => { const d = [...document.querySelectorAll('strong')].find(e => e.textContent.includes('الدفع')); return d ? d.parentElement.innerText.replace(/\s+/g, ' ') : null; }));

await p.goto(B + '/pages/contact', { waitUntil: 'domcontentloaded' }); await wait(400);
log('contact_dead_ref', await p.evaluate(() => /samracenter/.test(document.body.innerText)));
log('contact_fb', await p.evaluate(() => { const a = [...document.querySelectorAll('a')].find(x => /facebook/.test(x.href)); return a ? a.href + ' | ' + a.textContent.trim() : null; }));
log('contact_pay', await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.includes('طرق الدفع')); return h ? h.nextElementSibling.innerText + ' // ' + h.nextElementSibling.nextElementSibling.innerText : null; }));

await p.goto(B + '/pages/faq', { waitUntil: 'domcontentloaded' }); await wait(250);
log('faq_pay', await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.includes('أدفع')); return h ? h.nextElementSibling.innerText : null; }));
await p.goto(B + '/pages/shipping', { waitUntil: 'domcontentloaded' }); await wait(250);
log('shipping_pay', await p.evaluate(() => { const ps = [...document.querySelectorAll('p')]; const t = ps.find(e => e.textContent.includes('كاش عند الاستلام')); return t ? t.innerText : null; }));
await p.goto(B + '/pages/privacy', { waitUntil: 'domcontentloaded' }); await wait(250);
log('privacy_pay', await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.includes('الدفع')); return h ? h.nextElementSibling.innerText : null; }));

await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
log('pdp_note', await p.$eval('.pdp__note', el => el.innerText.replace(/\s+/g, ' ').trim()));
await p.click('.size-btn:not([disabled])'); await wait(200);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(B + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(500);
log('checkout_methods', JSON.stringify(await p.$$eval('input[name=payment_method]', els => els.map(e => e.value))));
log('checkout_fallback', await p.evaluate(() => { const el = [...document.querySelectorAll('p')].find(e => e.textContent.includes('تحوّل') && e.textContent.includes('واتساب')); return el ? el.innerText.replace(/\s+/g, ' ') + ' | ' + (el.querySelector('a') || {}).href : null; }));

await p.type('input[name=customer_name]', 'تجربة قفل إنستاباي');
await p.type('input[name=customer_phone]', '01099995555');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(250);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع الاختبار ٧، الدور الأول، جنب الصيدلية');
await p.evaluate(() => { const f = document.querySelector('form[action^="/checkout"]'); const i = document.createElement('input'); i.type = 'radio'; i.name = 'payment_method'; i.value = 'instapay'; i.checked = true; f.appendChild(i); });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(1000);
log('forced_url', p.url());
log('forced_payment_block', await p.evaluate(() => { const h = [...document.querySelectorAll('h2,h3')].find(e => e.textContent.includes('إتمام الدفع')); return h ? h.parentElement.innerText.replace(/\s+/g, ' ').slice(0, 200) : 'NO TRANSFER BLOCK (COD)'; }));
const num = (p.url().match(/SM-\d{2}-\d{4}/) || [])[0];
await p.screenshot({ path: `${OUT}/04-forced-instapay-becomes-cod.png` });

await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded' }); await wait(500);
await p.type('#email', 'demo@samra.local'); await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(800);
await p.goto(B + '/admin/settings', { waitUntil: 'domcontentloaded' }); await wait(700);
log('settings_fields', JSON.stringify(await p.evaluate(() => ({ insta: document.querySelector('[name=instapay_handle]') ? document.querySelector('[name=instapay_handle]').value : 'MISSING', voda: document.querySelector('[name=vodafone_cash_number]') ? document.querySelector('[name=vodafone_cash_number]').value : 'MISSING' }))));
const y = await p.evaluate(() => { const el = document.querySelector('[name=instapay_handle]'); return el ? el.getBoundingClientRect().top + window.scrollY : 0; });
await p.evaluate(v => window.scrollTo(0, Math.max(0, v - 320)), y); await wait(400);
await p.screenshot({ path: `${OUT}/05-settings-payment.png` });

// admin orders list: does the test order show as COD?
await p.goto(B + '/admin/orders?q=' + num, { waitUntil: 'domcontentloaded' }); await wait(700);
log('admin_order_row', await p.evaluate(() => { const t = document.querySelector('table'); return t ? t.innerText.replace(/\s+/g, ' ').slice(0, 400) : 'no table'; }));

fs.writeFileSync(`${OUT}/results.txt`, out.join('\n'));
await b.close(); console.log('done');
