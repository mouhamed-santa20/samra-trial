import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/ship-test.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const OUT = '/downloads/samra-ship';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const PORT = 3131, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', d => process.stdout.write('[err] ' + d));
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = []; const t0=Date.now(); const log = (k, v) => { const l=`${k}: ${v}`; out.push(l); console.log(((Date.now()-t0)/1000).toFixed(1)+'s '+l); };

await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(500);
await p.click('.size-btn:not([disabled])'); await wait(150);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(500);
const readSummary = () => p.evaluate(() => {
  const dl = document.querySelector('.summary dl');
  const g = document.getElementById('grandCell');
  return { ship: document.getElementById('shipCell').innerText.trim(), grand: g ? g.innerText.trim() : '', note: (document.getElementById('totalNote') || {}).innerText || '', all: dl ? dl.innerText.replace(/\s+/g, ' ') : '' };
});
const before = await readSummary();
log('checkout_before_gov', JSON.stringify(before));
await (await p.$('.summary')).screenshot({ path: `${OUT}/01-checkout-before-address.png` });

await p.type('input[name=customer_name]', 'تجربة الإجمالي');
await p.type('input[name=customer_phone]', '01099994444');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(400);
const afterGov = await readSummary();
log('checkout_after_gov', JSON.stringify(afterGov));
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع الإجمالي ٣، الدور الثاني، جنب الصيدلية');
await (await p.$('.summary')).screenshot({ path: `${OUT}/02-checkout-after-address.png` });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(900);
const orderTxt = await p.evaluate(() => document.body.innerText);
fs.writeFileSync(`${OUT}/order-page.txt`, orderTxt);
const totals = await p.evaluate(() => {
  const dl = [...document.querySelectorAll('dl')].find(d => d.innerText.includes('الإجمالي'));
  return dl ? dl.innerText.replace(/\s+/g, ' ') : '';
});
log('order_page_totals', totals);
log('order_url', p.url());
const num = (p.url().match(/SM-\d{2}-\d{4}/) || [])[0];
const db2 = new Database(DB, { readonly: true });
const row = db2.prepare('SELECT order_number, subtotal, shipping_total, total, payment_method FROM orders WHERE order_number = ?').get(num);
db2.close();
log('db_row', JSON.stringify(row));
const dl = await p.evaluateHandle(() => [...document.querySelectorAll('dl')].find(d => d.innerText.includes('الإجمالي')));
await dl.asElement().screenshot({ path: `${OUT}/03-order-totals.png` });
await b.close(); srv.kill();

// side by side
const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff;font-family:sans-serif">
<div style="display:flex;gap:16px;padding:16px;align-items:flex-start">
<div><div style="font:600 13px sans-serif;padding:6px 0;text-align:center">صفحة الدفع (قبل التأكيد)</div><img src="file://${OUT}/02-checkout-after-address.png" style="width:360px;border:1px solid #ddd"></div>
<div><div style="font:600 13px sans-serif;padding:6px 0;text-align:center">صفحة الطلب (بعد التأكيد)</div><img src="file://${OUT}/03-order-totals.png" style="width:360px;border:1px solid #ddd"></div>
</div></body>`;
fs.writeFileSync('/tmp/comp.html', html);
const b2 = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const p2 = await b2.newPage();
await p2.setViewport({ width: 800, height: 700, deviceScaleFactor: 2 });
await p2.goto('file:///tmp/comp.html', { waitUntil: 'load' });
await wait(500);
await p2.screenshot({ path: `${OUT}/00-side-by-side.png`, fullPage: true });
await b2.close();
fs.writeFileSync(`${OUT}/results.txt`, out.join('\n'));
console.log('done');
