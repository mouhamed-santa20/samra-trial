import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/g3.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const PORT = 3193, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674', SAMRA_PHONE: '+201015373674' }, stdio: ['ignore','pipe','pipe'] });
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 600));
console.log(JSON.stringify(await p.evaluate(() => {
  const wide = [];
  document.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) wide.push({ t: el.tagName + '.' + (el.className || '').toString().slice(0, 28), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) });
  });
  return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, sx: window.scrollX, bodySW: document.body.scrollWidth, wide: wide.slice(0, 8) };
}), null, 1));
await b.close(); srv.kill();
