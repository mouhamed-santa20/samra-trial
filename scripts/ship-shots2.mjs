import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/ship-test2.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const OUT = '/downloads/samra-ship'; fs.mkdirSync(OUT, { recursive: true });
const PORT = 3141, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674' }, stdio: ['ignore', 'pipe', 'pipe'] });
for (let i = 0; i < 100; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = (k, v) => console.log(k + ': ' + v);

await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.click('.size-btn:not([disabled])'); await wait(120);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('#addBtn')]);
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(400);
const box1 = await p.evaluate(() => { const s = document.querySelector('.summary'); const r = s.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; });
await p.screenshot({ path: `${OUT}/02-checkout-after-address.png`, clip: { x: 0, y: box1.y, width: 390, height: Math.min(box1.h, 700) } });
log('checkout_shot', 'ok');
await p.type('input[name=customer_name]', 'تجربة الإجمالي');
await p.type('input[name=customer_phone]', '01099994444');
await p.select('#govSelect', await p.$eval('#govSelect option:nth-child(2)', o => o.value)); await wait(300);
await p.type('input[name=city]', 'الخانكة');
await p.type('textarea[name=address]', 'شارع الإجمالي ٣، الدور الثاني، جنب الصيدلية');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(700);
const url = p.url(); log('order_url', url);
const box2 = await p.evaluate(() => {
  const dl = [...document.querySelectorAll('dl')].find(d => d.innerText.includes('إجمالي المنتجات'));
  const r = dl.getBoundingClientRect();
  return { y: Math.max(0, r.top + window.scrollY - 10), h: r.height + 30 };
});
await p.screenshot({ path: `${OUT}/03-order-totals.png`, clip: { x: 0, y: box2.y, width: 390, height: Math.min(box2.h, 700) } });
log('order_shot', 'ok');
const txt = await p.evaluate(() => document.body.innerText);
fs.writeFileSync(`${OUT}/order-page.txt`, txt);
await b.close(); srv.kill();

const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff">
<div style="display:flex;gap:14px;padding:14px;align-items:flex-start">
<div><div style="font:600 14px sans-serif;padding:8px;text-align:center;background:#F3EBDD">صفحة الدفع — قبل التأكيد</div><img src="file://${OUT}/02-checkout-after-address.png" style="width:340px;border:1px solid #ccc"></div>
<div><div style="font:600 14px sans-serif;padding:8px;text-align:center;background:#F3EBDD">صفحة الطلب — بعد التأكيد</div><img src="file://${OUT}/03-order-totals.png" style="width:340px;border:1px solid #ccc"></div>
</div></body>`;
fs.writeFileSync('/tmp/comp.html', html);
const b2 = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const p2 = await b2.newPage();
await p2.setViewport({ width: 760, height: 430, deviceScaleFactor: 2 });
await p2.goto('file:///tmp/comp.html', { waitUntil: 'load' });
await wait(400);
await p2.screenshot({ path: `${OUT}/00-side-by-side.png`, fullPage: true });
await b2.close();
console.log('done');
