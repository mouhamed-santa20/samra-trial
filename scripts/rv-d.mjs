import puppeteer from 'puppeteer-core';
import fs from 'fs';
const OUT = '/downloads/samra-reviews-live';
const B = 'https://samra-trial.onrender.com';

const log = (k, v) => { console.log(k + ': ' + v); fs.appendFileSync(OUT+'/log.txt', k+': '+v+'\n'); };
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 900, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
await p.goto(B + '/review', { waitUntil: 'domcontentloaded', timeout: 60000 }); await wait(400);
await p.type('input[name=order_number]', 'SM-26-0071');
await p.type('input[name=phone]', '01055554444');
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(()=>{}), p.click('form[action="/review"] button')]);
await wait(500);
log('not_delivered', await p.evaluate(() => { const e = document.querySelector('.alert--err'); return e ? e.innerText.trim() : 'NO ERROR'; }));
await p.screenshot({ path: `${OUT}/10-not-delivered.png` });
await b.close(); console.log('done');
