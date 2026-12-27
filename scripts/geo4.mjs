import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/g4.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const PORT = 3194, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB }, stdio: ['ignore','pipe','pipe'] });
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 500));
const before = await p.evaluate(() => ({ bodySW: document.body.scrollWidth, sx: window.scrollX, dpr: devicePixelRatio }));
const noDrawer = await p.evaluate(() => { const d = document.querySelector('.drawer'); if (d) d.style.display = 'none'; return { bodySW: document.body.scrollWidth, sx: window.scrollX }; });
const noFab = await p.evaluate(() => { const f = document.querySelector('.whatsapp-fab'); if (f) f.style.display = 'none'; return { bodySW: document.body.scrollWidth }; });
console.log(JSON.stringify({ before, noDrawer, noFab }));
await b.close(); srv.kill();
