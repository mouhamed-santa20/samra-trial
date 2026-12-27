import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/sb2.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const OUT = '/downloads/samra-six';
const PORT = 3192, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674', SAMRA_PHONE: '+201015373674' }, stdio: ['ignore','pipe','pipe'] });
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(700);
const y = await p.evaluate(() => { const e = document.querySelector('.wa-ask'); return e ? e.getBoundingClientRect().top + window.scrollY : 0; });
await p.evaluate(v => window.scrollTo(0, Math.max(0, v - 420)), y); await wait(400);
await p.screenshot({ path: `${OUT}/03-product-buy-area.png` });
await b.close(); srv.kill(); console.log('done');
