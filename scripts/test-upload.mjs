import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
const BASE = 'http://localhost:3021';
await sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 242, g: 232, b: 217 } } })
  .png().toFile('/tmp/upload-test.png');
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 900 });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(BASE + '/admin/login', { waitUntil: 'domcontentloaded' });
await p.type('#email', 'demo@samra.local');
await p.type('#password', process.env.PW || '');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}), p.click('button[type=submit]')]);
await wait(800);
await p.goto(BASE + '/admin/products/13', { waitUntil: 'domcontentloaded' });
await wait(600);
const input = await p.$('input[type=file]');
if (!input) { console.log('NO FILE INPUT'); await b.close(); process.exit(1); }
await input.uploadFile('/tmp/upload-test.png');
await wait(400);
const formAction = await p.evaluate(() => {
  const f = document.querySelector('input[type=file]').closest('form');
  return f ? f.getAttribute('action') : 'none';
});
console.log('upload form action:', formAction);
await Promise.all([
  p.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}),
  p.evaluate(() => document.querySelector('input[type=file]').closest('form').submit())
]);
await wait(800);
const after = await p.evaluate(() => ({ url: location.pathname + location.search, imgs: [...document.images].map(i => i.getAttribute('src')).filter(s => /uploads|webp/.test(s || '')) }));
console.log('after upload:', JSON.stringify(after));
await b.close();
