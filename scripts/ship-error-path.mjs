import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/ship-err.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const PORT = 3151, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB }, stdio: ['ignore','pipe','pipe'] });
for (let i = 0; i < 100; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 1 });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.click('.size-btn:not([disabled])'); await wait(120);
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('#addBtn')]);
await p.goto(BASE + '/checkout', { waitUntil: 'domcontentloaded' }); await wait(400);
await p.type('input[name=customer_name]', 'ت');
await p.type('input[name=customer_phone]', '123');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action^="/checkout"] button[type=submit]')]);
await wait(600);
const r = await p.evaluate(() => ({
  errs: [...document.querySelectorAll('.alert--err div')].map(e => e.innerText),
  ship: (document.getElementById('shipCell')||{}).innerText,
  grand: (document.getElementById('grandCell')||{}).innerText,
}));
console.log('ERROR_PATH ' + JSON.stringify(r));
await b.close(); srv.kill();
