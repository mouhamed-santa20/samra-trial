import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const TEST_DB = '/tmp/pay-gate.db';
for (const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${TEST_DB}'`);
src.close();
const db = new Database(TEST_DB);
db.prepare("UPDATE settings SET value = '\"\"' WHERE key IN ('instapay_handle','vodafone_cash_number','payment_note')").run();
// temp owner login for the settings screen
const crypto = require('crypto');
const salt = crypto.randomBytes(8).toString('hex');
const hash = 'scrypt$' + salt + '$' + crypto.scryptSync('TestPass123!', salt, 64).toString('hex');
db.prepare("DELETE FROM users WHERE email='gate@samra.local'").run();
db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,'owner')").run('gate', 'gate@samra.local', hash);
db.close();

const OUT = '/downloads/samra-pay-after';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const PORT = 3121, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: TEST_DB, SAMRA_ADMIN_PASSWORD: 'TestPass123!' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', d => process.stdout.write('[srv] ' + d));
srv.stderr.on('data', d => process.stdout.write('[srv-err] ' + d));
for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 250)); }

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = [];
const log = (k, v) => { out.push(`${k}: ${v}`); console.log(`${k}: ${v}`); };

// 1) no payment data saved
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await wait(600);
log('footer_pay', await p.$eval('.footer-bottom', el => el.innerText.replace(/\s+/g, ' ').trim()));
await p.screenshot({ path: `${OUT}/01-home-footer.png`, fullPage: false });
const homePay = await p.evaluate(() => { const d = [...document.querySelectorAll('strong')].find(e => e.textContent.includes('الدفع')); return d ? d.parentElement.innerText.replace(/\s+/g, ' ') : null; });
log('home_pay', homePay);

await p.goto(BASE + '/pages/contact', { waitUntil: 'domcontentloaded' }); await wait(400);
const contactTxt = await p.evaluate(() => document.querySelector('.page-body, main, .wrap').innerText.replace(/\n+/g, ' | '));
log('contact_has_dead', /samracenter/.test(contactTxt));
log('contact_fb', await p.$$eval('a', as => { const a = as.find(x => /facebook/.test(x.href)); return a ? a.href + ' / ' + a.textContent.trim() : null; }));
log('contact_pay', (contactTxt.match(/طرق الدفع[^|]*(\|[^|]*){0,3}/) || [''])[0]);
await p.screenshot({ path: `${OUT}/02-contact.png`, fullPage: true });

await p.goto(BASE + '/pages/faq', { waitUntil: 'domcontentloaded' }); await wait(300);
log('faq_pay', await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.includes('أدفع')); return h ? h.nextElementSibling.innerText : null; }));
await p.goto(BASE + '/pages/shipping', { waitUntil: 'domcontentloaded' }); await wait(300);
log('shipping_pay', await p.evaluate(() => { const ps = [...document.querySelectorAll('p')]; const t = ps.find(e => e.textContent.includes('الدفع')); return t ? t.innerText : null; }));

// checkout: only COD
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
log('pdp_note', await p.$eval('.pdp__note', el => el.innerText.replace(/\s+/g, ' ').trim()));
await p.click('.size-btn:not([disabled])'); await wait(200);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(600);
log('checkout_methods', JSON.stringify(await p.$$eval('input[name=payment_method]', els => els.map(e => e.value))));
log('checkout_fallback', await p.evaluate(() => { const el = [...document.querySelectorAll('p')].find(e => e.textContent.includes('كلّمنا على واتساب') && e.textContent.includes('تحوّل')); return el ? el.innerText.replace(/\s+/g, ' ') + ' | href=' + (el.querySelector('a') || {}).href : null; }));
await p.screenshot({ path: `${OUT}/03-checkout-cod-only.png`, fullPage: true });

// crafted instapay post must not create an instapay order
await p.type('input[name=customer_name]', 'تجربة قفل الدفع');
await p.type('input[name=customer_phone]', '01099997777');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value));
await wait(300);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع الاختبار ٥، الدور الأول');
await p.evaluate(() => { const f = document.querySelector('form[action^="/checkout"]'); const i = document.createElement('input'); i.type = 'radio'; i.name = 'payment_method'; i.value = 'instapay'; i.checked = true; f.appendChild(i); });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(800);
const orderUrl = p.url();
log('forced_instapay_order_url', orderUrl);
log('order_page_pay_block', await p.evaluate(() => { const h = [...document.querySelectorAll('h2,h3')].find(e => e.textContent.includes('إتمام الدفع')); return h ? h.parentElement.innerText.replace(/\s+/g, ' ').slice(0, 260) : 'no payment block'; }));
const num = (orderUrl.match(/SM-\d{2}-\d{4}/) || [])[0];
const db2 = new Database(TEST_DB, { readonly: true });
log('saved_method', JSON.stringify(db2.prepare('SELECT order_number, payment_method, total FROM orders WHERE order_number = ?').get(num)));
db2.close();
await p.screenshot({ path: `${OUT}/04-order-forced-cod.png`, fullPage: true });

// 2) owner saves the two destinations -> methods appear
await p.goto(BASE + '/admin/login', { waitUntil: 'domcontentloaded' }); await wait(500);
await p.type('#email', 'gate@samra.local');
await p.type('#password', 'TestPass123!');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(600);
await p.goto(BASE + '/admin/settings', { waitUntil: 'domcontentloaded' }); await wait(600);
const hasFields = await p.evaluate(() => ({ insta: !!document.querySelector('[name=instapay_handle]'), voda: !!document.querySelector('[name=vodafone_cash_number]') }));
log('settings_fields', JSON.stringify(hasFields));
await p.evaluate(() => {
  document.querySelector('[name=instapay_handle]').value = 'https://ipn.eg/S/samra/instapay/12345';
  document.querySelector('[name=vodafone_cash_number]').value = '01015373674';
});
const box = await p.evaluate(() => { const el = document.querySelector('[name=instapay_handle]'); const r = el.getBoundingClientRect(); return r.top + window.scrollY; });
await p.evaluate(y => window.scrollTo(0, Math.max(0, y - 260)), box); await wait(400);
await p.screenshot({ path: `${OUT}/05-settings-payment-fields.png`, fullPage: false });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.evaluate(() => document.querySelector('form[action="/admin/settings"] button.btn, form[action="/admin/settings"] button').click())]);
await wait(700);
log('saved_flash', await p.evaluate(() => (document.querySelector('.alert, .flash') || {}).innerText || ''));
const savedVals = await p.evaluate(() => ({ i: document.querySelector('[name=instapay_handle]').value, v: document.querySelector('[name=vodafone_cash_number]').value }));
log('settings_after_save', JSON.stringify(savedVals));

await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(600);
log('checkout_methods_after', JSON.stringify(await p.$$eval('input[name=payment_method]', els => els.map(e => e.value))));
log('checkout_labels_after', JSON.stringify(await p.$$eval('.pay', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))));
await p.screenshot({ path: `${OUT}/06-checkout-with-transfers.png`, fullPage: true });

fs.writeFileSync(`${OUT}/results.txt`, out.join('\n'));
await b.close();
srv.kill();
console.log('done');
