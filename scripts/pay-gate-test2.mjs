import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const TEST_DB = '/tmp/pay-gate2.db';
for (const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${TEST_DB}'`);
src.close();
const db = new Database(TEST_DB);
db.prepare("UPDATE settings SET value = '\"\"' WHERE key IN ('instapay_handle','vodafone_cash_number','payment_note')").run();
const crypto = require('crypto');
const salt = crypto.randomBytes(8).toString('hex');
db.prepare("DELETE FROM users WHERE email='gate@samra.local'").run();
db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,'owner')").run('gate', 'gate@samra.local', 'scrypt$' + salt + '$' + crypto.scryptSync('TestPass123!', salt, 64).toString('hex'));
db.close();

const OUT = '/downloads/samra-pay-after';
fs.mkdirSync(OUT, { recursive: true });
const PORT = 3122, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: TEST_DB, SAMRA_ADMIN_PASSWORD: 'TestPass123!', SAMRA_WHATSAPP: '201015373674' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', d => process.stdout.write('[srv-err] ' + d));
for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 250)); }

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = []; const log = (k, v) => { out.push(`${k}: ${v}`); console.log(`${k}: ${v}`); };

// footer line after the wording fix
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await wait(500);
log('footer_pay', await p.$eval('.footer-bottom', el => el.innerText.replace(/\s+/g, ' ').trim()));
await p.screenshot({ path: `${OUT}/01-home-footer.png`, fullPage: false });

// owner saves the destinations
await p.goto(BASE + '/admin/login', { waitUntil: 'domcontentloaded' }); await wait(500);
await p.type('#email', 'gate@samra.local'); await p.type('#password', 'TestPass123!');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(600);
await p.goto(BASE + '/admin/settings', { waitUntil: 'domcontentloaded' }); await wait(600);
log('settings_fields', JSON.stringify(await p.evaluate(() => ({ insta: !!document.querySelector('[name=instapay_handle]'), voda: !!document.querySelector('[name=vodafone_cash_number]') }))));
const y = await p.evaluate(() => { const el = document.querySelector('[name=instapay_handle]'); const r = el.getBoundingClientRect(); return r.top + window.scrollY; });
await p.evaluate(yy => window.scrollTo(0, Math.max(0, yy - 240)), y); await wait(300);
await p.screenshot({ path: `${OUT}/05-settings-payment-empty.png`, fullPage: false });
await p.evaluate(() => {
  document.querySelector('[name=instapay_handle]').value = 'https://ipn.eg/S/samra/instapay/12345';
  document.querySelector('[name=vodafone_cash_number]').value = '01015373674';
});
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action="/admin/settings"] button.btn')]);
await wait(700);
log('after_save_flash', await p.evaluate(() => { const a = document.querySelector('.alert'); return a ? a.innerText.trim() : ''; }));
log('after_save_values', JSON.stringify(await p.evaluate(() => ({ i: document.querySelector('[name=instapay_handle]').value, v: document.querySelector('[name=vodafone_cash_number]').value }))));
await p.evaluate(yy => window.scrollTo(0, Math.max(0, yy - 240)), y); await wait(300);
await p.screenshot({ path: `${OUT}/05-settings-payment-filled.png`, fullPage: false });

// storefront now shows both transfer methods
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(600);
log('checkout_methods_after', JSON.stringify(await p.$$eval('input[name=payment_method]', els => els.map(e => e.value))));
log('checkout_labels_after', JSON.stringify(await p.$$eval('.pay', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))));
await p.screenshot({ path: `${OUT}/06-checkout-with-transfers.png`, fullPage: true });

// real instapay order now
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
await p.click('.size-btn:not([disabled])'); await wait(200);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(500);
await p.type('input[name=customer_name]', 'تجربة إنستاباي بعد');
await p.type('input[name=customer_phone]', '01099996666');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(300);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع الاختبار ٩، الدور الثاني');
await p.click('input[name=payment_method][value=instapay]');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(800);
log('instapay_order_url', p.url());
log('instapay_pay_block', await p.evaluate(() => { const h = [...document.querySelectorAll('h2,h3')].find(e => e.textContent.includes('إتمام الدفع')); return h ? h.parentElement.innerText.replace(/\s+/g, ' ').slice(0, 300) : 'none'; }));
const num = (p.url().match(/SM-\d{2}-\d{4}/) || [])[0];
const db2 = new Database(TEST_DB, { readonly: true });
log('saved_method_instapay', JSON.stringify(db2.prepare('SELECT order_number, payment_method, total FROM orders WHERE order_number = ?').get(num)));
db2.close();
const yy = await p.evaluate(() => { const h = [...document.querySelectorAll('h2,h3')].find(e => e.textContent.includes('إتمام الدفع')); return h ? h.getBoundingClientRect().top + window.scrollY : 0; });
await p.evaluate(v => window.scrollTo(0, Math.max(0, v - 120)), yy); await wait(300);
await p.screenshot({ path: `${OUT}/07-order-instapay-with-link.png`, fullPage: false });

// pages reflect the new state
await p.goto(BASE + '/pages/contact', { waitUntil: 'domcontentloaded' }); await wait(400);
log('contact_pay_after', await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.includes('طرق الدفع')); return h ? h.nextElementSibling.innerText + ' / ' + h.nextElementSibling.nextElementSibling.innerText : null; }));
await p.goto(BASE + '/pages/shipping', { waitUntil: 'domcontentloaded' }); await wait(300);
log('shipping_pay_after', await p.evaluate(() => { const ps = [...document.querySelectorAll('p')]; const t = ps.find(e => e.textContent.includes('كاش عند الاستلام')); return t ? t.innerText : null; }));
await p.goto(BASE + '/pages/faq', { waitUntil: 'domcontentloaded' }); await wait(300);
log('faq_pay_after', await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.includes('أدفع')); return h ? h.nextElementSibling.innerText : null; }));
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(400);
log('pdp_note_after', await p.$eval('.pdp__note', el => el.innerText.replace(/\s+/g, ' ').trim()));
await p.screenshot({ path: `${OUT}/08-pdp-badges.png`, fullPage: false });

fs.writeFileSync(`${OUT}/results.txt`, out.join('\n'));
await b.close(); srv.kill();
console.log('done');
