import puppeteer from 'puppeteer-core';
const BASE = 'https://samra-trial.onrender.com';
const form = o => new URLSearchParams(o).toString();
const jar = {};
const store = r => (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); });
const hdr = () => Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
const req = async (u, opts = {}) => { const r = await fetch(BASE + u, { ...opts, headers: { ...(opts.headers || {}), cookie: hdr() }, redirect: 'manual' }); store(r); return { status: r.status, text: await r.text(), location: r.headers.get('location') || '' }; };

// ---- end to end order + tracking ----
await req('/');
await req('/cart/add', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ variant_id: 1, qty: 1, back: '/p/lorbiana-jacket' }) });
const co = await req('/checkout');
const token = (co.text.match(/name="form_token" value="([^"]+)"/) || [])[1];
const placed = await req('/checkout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ form_token: token, customer_name: 'مراجعة تتبع', customer_phone: '01098765432', governorate_id: 1, city: 'الخانكة', address: 'شارع الجيش 12 — الدور الثاني', payment_method: 'cod' }) });
const orderUrl = placed.location;
const orderNo = (orderUrl.match(/order\/([^?]+)/) || [])[1];
console.log('order created:', orderNo);

const tracked = await req('/track', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ order_number: orderNo, phone: '01098765432' }) });
const followed = tracked.location ? await req(tracked.location) : tracked;
const okTrack = followed.text.includes(orderNo) && /التوصيل|حالة الطلب|تم استلام/.test(followed.text);
console.log('TRACK ok:', okTrack, '| status', followed.status);
const wrong = await req('/track', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ order_number: orderNo, phone: '01000000000' }) });
console.log('TRACK wrong phone rejected:', wrong.status === 404 || /مفيش طلب/.test(wrong.text));

// ---- performance on a slow connection ----
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true });
const client = await p.target().createCDPSession();
await client.send('Network.enable');
await client.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 400 * 1024 / 8, uploadThroughput: 400 * 1024 / 8 });
for (const path of ['/', '/p/lorbiana-jacket', '/c/jackets']) {
  const t0 = Date.now();
  await p.goto(BASE + path, { waitUntil: 'load', timeout: 90000 });
  const load = Date.now() - t0;
  const metrics = await p.evaluate(() => new Promise(resolve => {
    const out = { bytes: performance.getEntriesByType('resource').reduce((n, r) => n + (r.transferSize || 0), 0) + (performance.getEntriesByType('navigation')[0]?.transferSize || 0), lcp: 0, imgs: document.images.length };
    try {
      new PerformanceObserver(list => { const e = list.getEntries(); out.lcp = Math.round(e[e.length - 1].startTime); resolve(out); }).observe({ type: 'largest-contentful-paint', buffered: true });
      setTimeout(() => resolve(out), 2500);
    } catch (e) { resolve(out); }
  }));
  console.log(`PERF ${path} slow3G load=${load}ms lcp=${metrics.lcp}ms bytes=${Math.round(metrics.bytes / 1024)}KB images=${metrics.imgs}`);
}
await b.close();
