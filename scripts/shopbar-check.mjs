import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/sb.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const OUT = '/downloads/samra-six';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const PORT = 3191, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674', SAMRA_PHONE: '+201015373674' }, stdio: ['ignore','pipe','pipe'] });
srv.stderr.on('data', d => process.stdout.write('[err] ' + d));
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await wait(600);
console.log('BAR ' + JSON.stringify(await p.evaluate(() => { const b = document.querySelector('.shopbar'); return b ? b.innerText.replace(/\s+/g, ' ') : 'none'; })));
console.log('CARD_SIZES ' + JSON.stringify(await p.evaluate(() => { const c = document.querySelector('.pcard__sizes'); return c ? c.innerText : 'none'; })));
console.log('FAB ' + JSON.stringify(await p.evaluate(() => !!document.querySelector('.whatsapp-fab'))));
await p.screenshot({ path: `${OUT}/01-home-top.png` });
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(700);
console.log('WA ' + JSON.stringify(await p.evaluate(() => {
  const a = document.getElementById('waOrder'), z = document.getElementById('waSize');
  return { order: a ? decodeURIComponent(a.href.split('text=')[1] || '') : null, size: z ? decodeURIComponent(z.href.split('text=')[1] || '') : null, sizes: (document.querySelector('.pdp__sizes') || {}).innerText, policy: (document.querySelector('.pdp__policy') || {}).innerText };
})));
await p.screenshot({ path: `${OUT}/02-product.png` });
await p.goto(BASE + '/cart', { waitUntil: 'domcontentloaded' }); await wait(400);
console.log('FAB_CART ' + JSON.stringify(await p.evaluate(() => !!document.querySelector('.whatsapp-fab'))));
await b.close(); srv.kill(); console.log('done');
