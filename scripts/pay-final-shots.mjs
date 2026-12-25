import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-pay-live';
fs.mkdirSync(OUT, { recursive: true });
const B = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = (k, v) => { fs.appendFileSync(`${OUT}/results.txt`, `${k}: ${v}\n`); console.log(`${k}: ${v}`); };
fs.writeFileSync(`${OUT}/results.txt`, '');

await p.goto(B + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(500);
await p.click('.size-btn:not([disabled])'); await wait(150);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(B + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(500);
log('checkout_methods', JSON.stringify(await p.$$eval('input[name=payment_method]', els => els.map(e => e.value))));
log('checkout_labels', JSON.stringify(await p.$$eval('.pay', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))));
log('checkout_fallback', await p.evaluate(() => { const el = [...document.querySelectorAll('p')].find(e => e.textContent.includes('تحوّل') && e.textContent.includes('واتساب')); return el ? el.innerText.replace(/\s+/g, ' ') + ' | ' + (el.querySelector('a') || {}).href : null; }));
const y = await p.evaluate(() => { const h = [...document.querySelectorAll('h2')].find(e => e.textContent.includes('طريقة الدفع')); return h ? h.getBoundingClientRect().top + window.scrollY : 0; });
await p.evaluate(v => window.scrollTo(0, Math.max(0, v - 60)), y); await wait(300);
await p.screenshot({ path: `${OUT}/06-checkout-payment-section.png` });
log('shot_checkout', 'ok');

await p.goto(B + '/admin/login', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.type('#email', 'demo@samra.local'); await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(700);
await p.goto(B + '/admin/settings', { waitUntil: 'domcontentloaded' }); await wait(600);
log('settings_payment_fields', JSON.stringify(await p.evaluate(() => ({ insta: document.querySelector('[name=instapay_handle]') ? document.querySelector('[name=instapay_handle]').value : 'MISSING', voda: document.querySelector('[name=vodafone_cash_number]') ? document.querySelector('[name=vodafone_cash_number]').value : 'MISSING' }))));
const y2 = await p.evaluate(() => { const el = document.querySelector('[name=instapay_handle]'); return el ? el.getBoundingClientRect().top + window.scrollY : 0; });
await p.evaluate(v => window.scrollTo(0, Math.max(0, v - 300)), y2); await wait(350);
await p.screenshot({ path: `${OUT}/07-admin-settings-payment.png` });
log('shot_settings', 'ok');

await b.close(); console.log('done');
