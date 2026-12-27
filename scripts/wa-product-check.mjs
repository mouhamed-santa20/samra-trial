import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
import fs from 'fs';
const DB = '/tmp/wa.db';
for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch {} }
const src = new Database('/workspace/samra/data/seed/samra-demo.db', { readonly: true });
src.exec(`VACUUM INTO '${DB}'`); src.close();
const PORT = 3181, BASE = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/server.js'], { cwd: '/workspace/samra', env: { ...process.env, PORT: String(PORT), SAMRA_DB: DB, SAMRA_WHATSAPP: '201015373674' }, stdio: ['ignore','pipe','pipe'] });
for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/'); if (r.status < 500) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(BASE + '/p/lorbiana-jacket', { waitUntil: 'domcontentloaded' }); await wait(600);
const read = async () => p.evaluate(() => { const a = document.getElementById('waOrder'); return { label: a.textContent.trim(), href: decodeURIComponent(a.href.split('text=')[1] || '') }; });
console.log('DEFAULT ' + JSON.stringify(await read()));
const swatches = await p.$$('.color-btn, .swatch-btn, [data-ci]');
if (swatches.length > 1) { await swatches[1].click(); await wait(300); console.log('AFTER_COLOR ' + JSON.stringify(await read())); }
await p.screenshot({ path: '/tmp/wa-product.png' });
await b.close(); srv.kill(); console.log('done');
