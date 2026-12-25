import puppeteer from 'puppeteer-core';
const BASE = 'https://samra-trial.onrender.com';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true });
const client = await p.target().createCDPSession();
await client.send('Network.enable');
await client.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 400 * 1024 / 8, uploadThroughput: 400 * 1024 / 8 });
for (let i = 1; i <= 2; i++) {
  const t0 = Date.now();
  await p.goto(BASE + '/', { waitUntil: 'load', timeout: 90000 });
  const load = Date.now() - t0;
  const m = await p.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const res = performance.getEntriesByType('resource');
    return {
      ttfb: Math.round(nav.responseStart || 0),
      domReady: Math.round(nav.domContentLoadedEventEnd || 0),
      kb: Math.round((res.reduce((n, r) => n + (r.transferSize || 0), 0) + (nav.transferSize || 0)) / 1024),
      imgs: document.images.length,
      lazy: [...document.images].filter(i => i.loading === 'lazy').length,
      css: res.filter(r => r.name.endsWith('.css')).length,
      js: res.filter(r => r.name.endsWith('.js')).length
    };
  });
  console.log(`HOME run${i} load=${load}ms ttfb=${m.ttfb}ms domReady=${m.domReady}ms ${m.kb}KB imgs=${m.imgs} lazy=${m.lazy} css=${m.css} js=${m.js}`);
}
await b.close();
