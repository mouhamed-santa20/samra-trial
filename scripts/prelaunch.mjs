import fs from 'fs';
const BASE = 'https://samra-trial.onrender.com';
const out = { started: new Date().toISOString(), tests: [], perf: [] };
const T = (name, ok, detail) => { out.tests.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + ' :: ' + (detail || '')); };

function jar() {
  const cookies = {};
  return {
    header: () => Object.entries(cookies).map(([k, v]) => k + '=' + v).join('; '),
    store: (res) => {
      const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      raw.forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); });
    }
  };
}
async function req(url, opts = {}, j) {
  const t0 = Date.now();
  const headers = Object.assign({}, opts.headers || {});
  if (j && j.header()) headers.cookie = j.header();
  const res = await fetch(url.startsWith('http') ? url : BASE + url, { ...opts, headers, redirect: 'manual' });
  const ms = Date.now() - t0;
  if (j) j.store(res);
  const text = await res.text();
  return { status: res.status, text, headers: res.headers, ms, location: res.headers.get('location') || '' };
}
const form = (obj) => new URLSearchParams(obj).toString();

const pages = ['/', '/new', '/best', '/offers', '/search?q=jacket', '/c/jackets', '/c/blazers', '/c/socks', '/p/lorbiana-jacket', '/p/cotton-blazer', '/cart', '/checkout', '/track', '/pages/about', '/pages/contact', '/pages/shipping', '/pages/returns', '/pages/privacy', '/pages/terms', '/pages/size-guide', '/pages/faq', '/sitemap.xml', '/robots.txt', '/admin/login', '/nope-404'];
for (const u of pages) {
  const r = await req(u);
  const okStatus = u === '/nope-404' ? r.status === 404 : (u === '/cart' || u === '/checkout' ? [200, 302].includes(r.status) : r.status === 200);
  T('page ' + u, okStatus, 'status=' + r.status + ' bytes=' + r.text.length + ' ' + r.ms + 'ms');
  if (['/', '/p/lorbiana-jacket', '/c/jackets', '/pages/size-guide'].includes(u)) out.perf.push({ u, ms: r.ms, bytes: r.text.length });
}

const home = await req('/');
const hrefs = [...new Set([...home.text.matchAll(/href="(\/[^"#]*)"/g)].map(m => m[1]))].filter(h => !h.startsWith('/admin'));
const toCheck = hrefs.slice(0, 45);
const broken = [];
for (const h of toCheck) {
  const r = await req(h);
  if (r.status >= 400) broken.push(h + ' -> ' + r.status);
}
T('link crawl (' + toCheck.length + ' links)', broken.length === 0, broken.join(', ') || 'all ok');

const h = home.headers;
const secParts = ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'strict-transport-security'].filter(k => h.get(k));
T('security headers', secParts.length === 5, secParts.join(','));
T('trial noindex', (h.get('x-robots-tag') || '').includes('noindex'), h.get('x-robots-tag'));
const robots = await req('/robots.txt');
T('robots disallow on trial', /Disallow: \//.test(robots.text), robots.text.split('\n')[0]);

const a = jar();
let r = await req('/admin', {}, a);
T('admin redirects when signed out', r.status === 302 && /login/.test(r.location), 'status=' + r.status + ' -> ' + r.location);
r = await req('/admin/login');
const csrf = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
T('login page has csrf field', !!csrf, csrf ? 'present' : 'missing');
const bad = await req('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ email: 'demo@samra.local', password: 'wrong-password', _csrf: csrf }) }, a);
T('wrong password rejected', bad.status >= 400 || /غير صحيحة|خطأ/.test(bad.text), 'status=' + bad.status);

const s = jar();
await req('/', {}, s);
r = await req('/p/lorbiana-jacket', {}, s);
const sizes = [...new Set([...r.text.matchAll(/"size":"([^"]+)"/g)].map(m => m[1]))];
T('lorbiana sizes', sizes.length > 0 && !sizes.includes('S') && !sizes.includes('M'), sizes.join(','));
T('product page variant field', /id="variantId"/.test(r.text), 'present');
r = await req('/cart/add', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ variant_id: 1, qty: 1, back: '/p/lorbiana-jacket' }) }, s);
T('add to cart', r.status === 302 || r.status === 200, 'status=' + r.status);
r = await req('/cart', {}, s);
T('cart shows item', /السلة/.test(r.text) && /ج\.م/.test(r.text), 'bytes=' + r.text.length);

r = await req('/checkout', {}, s);
const token = (r.text.match(/name="form_token" value="([^"]+)"/) || [])[1];
T('checkout has duplicate-order token', !!token, token ? 'present' : 'missing');
const tamper = await req('/checkout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ form_token: token, customer_name: 'اختبار الموقع', customer_phone: '01012345678', governorate_id: 1, city: 'الخانكة', address: 'شارع الجيش 12 الدور التاني الخانكة', payment_method: 'cod', price: 1, total: 1, shipping_total: 0 }) }, s);
const orderPage = tamper.location ? await req(tamper.location) : { text: '' };
const totals = [...orderPage.text.matchAll(/([\d,]+)\s*ج\.م/g)].map(m => m[1].replace(/,/g, ''));
T('server ignores client price', !(totals.length && totals.every(t => t === '1')), 'totals seen: ' + totals.slice(0, 6).join('|'));
const dup = await req('/checkout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ form_token: token, customer_name: 'اختبار الموقع', customer_phone: '01012345678', governorate_id: 1, city: 'الخانكة', address: 'شارع الجيش 12 الدور التاني الخانكة', payment_method: 'cod' }) }, s);
T('duplicate submit returns same order', dup.location.split('&')[0] === tamper.location.split('&')[0], 'first=' + tamper.location.slice(0, 35) + ' second=' + dup.location.slice(0, 35));

const waLink = (orderPage.text.match(/https:\/\/wa\.me\/\d+\?text=([^"]+)/) || [])[1];
const waText = waLink ? decodeURIComponent(waLink.replace(/&amp;/g, '&')) : '';
T('whatsapp order message', /طلب جديد من متجر SAMRA/.test(waText) && /رقم الطلب/.test(waText) && /الإجمالي النهائي/.test(waText), waText.split('\n').filter(Boolean).slice(0, 3).join(' | '));

const orderNo = (orderPage.text.match(/SM-\d{2}-\d+/) || [])[0];
let track = await req('/track', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ order_number: orderNo || '', phone: '01012345678' }) }, jar());
if (track.status === 302 && track.location) track = await req(track.location);
T('order saved and found by track', /SM-/.test(track.text) && /تم استلام|حالة الطلب|التوصيل/.test(track.text), 'order=' + orderNo + ' status=' + track.status);

const ad = jar();
r = await req('/admin/login', {}, ad);
const csrf2 = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
r = await req('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ email: 'demo@samra.local', password: process.env.PW || '', _csrf: csrf2 }) }, ad);
T('admin login works', r.status === 302 && /\/admin/.test(r.location), 'status=' + r.status + ' -> ' + r.location);
const firstOrder = await req('/admin/orders', {}, ad);
const firstId = (firstOrder.text.match(/\/admin\/orders\/(\d+)/) || [])[1];
for (const u of ['/admin', '/admin/products', '/admin/products/13', '/admin/categories', '/admin/attributes', '/admin/orders', '/admin/orders/' + firstId, '/admin/customers', '/admin/coupons', '/admin/shipping', '/admin/reports', '/admin/settings', '/admin/pages', '/admin/users', '/admin/reviews']) {
  const rr = await req(u, {}, ad);
  T('admin ' + u, rr.status === 200, 'status=' + rr.status);
}
const ordersList = await req('/admin/orders?q=SM-', {}, ad);
T('admin order search', ordersList.status === 200 && /SM-/.test(ordersList.text), 'status=' + ordersList.status);

// oversell + csrf on admin action + 404s
const s2 = jar(); await req('/', {}, s2);
const over = await req('/cart/add', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ variant_id: 1, qty: 999, back: '/p/lorbiana-jacket' }) }, s2);
const cart2 = await req('/cart', {}, s2);
const qtyShown = (cart2.text.match(/value="(\d+)"[^>]*name="qty"|name="qty"[^>]*value="(\d+)"/) || []);
T('cannot add more than stock', !/999/.test(cart2.text), 'status=' + over.status + ' cart has 999? ' + /999/.test(cart2.text));
const noCsrf = await req('/admin/orders/' + firstId + '/status', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ status: 'cancelled' }) }, ad);
T('admin POST without csrf blocked', noCsrf.status >= 400 || noCsrf.status === 302, 'status=' + noCsrf.status);
const missingProduct = await req('/p/does-not-exist');
T('unknown product is a clean 404', missingProduct.status === 404, 'status=' + missingProduct.status);
const orderNoToken = await req('/order/' + (orderNo || 'SM-00-0000'));
T('order page needs its token', orderNoToken.status === 302, 'status=' + orderNoToken.status);
const sm = await req('/sitemap.xml');
T('sitemap lists 13 categories', (sm.text.match(/\/c\//g) || []).length === 13, 'count=' + (sm.text.match(/\/c\//g) || []).length);

const leaks = [];
for (const u of ['/', '/p/lorbiana-jacket', '/pages/contact']) {
  const rr = await req(u);
  ['201000000000', '+20100000000', 'SamraDemo', 'lorem ipsum'].forEach(b => { if (rr.text.includes(b)) leaks.push(u + ':' + b); });
}
T('no placeholder numbers/creds in HTML', leaks.length === 0, leaks.join(', ') || 'clean');

fs.writeFileSync('/tmp/prelaunch.json', JSON.stringify(out, null, 2));
const pass = out.tests.filter(t => t.ok).length, fail = out.tests.length - pass;
console.log('\nSUMMARY pass=' + pass + ' fail=' + fail);
