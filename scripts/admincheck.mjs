const BASE = 'https://samra-trial.onrender.com';
const cookies = {};
const store = res => (res.headers.getSetCookie ? res.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); });
const hdr = () => Object.entries(cookies).map(([k, v]) => k + '=' + v).join('; ');
async function get(u) { const r = await fetch(BASE + u, { headers: { cookie: hdr() }, redirect: 'manual' }); store(r); return { status: r.status, text: await r.text(), location: r.headers.get('location') || '' }; }
async function post(u, body) { const r = await fetch(BASE + u, { method: 'POST', headers: { cookie: hdr(), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), redirect: 'manual' }); store(r); return { status: r.status, text: await r.text(), location: r.headers.get('location') || '' }; }

const login = await get('/admin/login');
const csrf = (login.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
const li = await post('/admin/login', { email: 'demo@samra.local', password: process.env.PW || '', _csrf: csrf });
console.log('login', li.status, li.location);

const checks = [];
const has = (name, text, needles) => checks.push({ name, ok: needles.every(n => text.includes(n)), missing: needles.filter(n => !text.includes(n)) });

const orders = await get('/admin/orders');
has('orders: six statuses in filter', orders.text, ['جديد', 'تم التأكيد', 'قيد التجهيز', 'تم الشحن', 'تم التسليم', 'ملغي']);
has('orders: search box', orders.text, ['name="q"']);
const oid = (orders.text.match(/\/admin\/orders\/(\d+)/) || [])[1];
const od = await get('/admin/orders/' + oid);
has('order page: status form + tracking form', od.text, ['name="status"', 'tracking_number', 'shipping_company']);
const prod = await get('/admin/products/13');
has('product edit: price, stock, images, variants', prod.text, ['name="price"', 'stock', 'images', 'variants']);
const newp = await get('/admin/products/new');
has('new product form', newp.text, ['name="name_ar"', 'name="price"', 'name="category_id"']);
const cats = await get('/admin/categories');
has('categories admin', cats.text, ['/admin/categories', 'بلوفر']);
const attrs = await get('/admin/attributes');
has('colours and sizes admin', attrs.text, ['colors', 'sizes']);
const coup = await get('/admin/coupons');
has('coupons admin', coup.text, ['/admin/coupons/new']);
const ship = await get('/admin/shipping');
has('shipping admin', ship.text, ['governorate', 'cost']);
const rep = await get('/admin/reports');
has('reports page', rep.text, ['الإيراد', 'الربح', 'الشحن']);
const set = await get('/admin/settings');
has('settings: pixel + analytics fields', set.text, ['ga4_id', 'meta_pixel_id', 'whatsapp']);
const usr = await get('/admin/users');
has('users and permissions', usr.text, ['name="email"', 'role']);

for (const c of checks) console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : ' missing: ' + c.missing.join(',')));
console.log('SUMMARY pass=' + checks.filter(c => c.ok).length + ' fail=' + checks.filter(c => !c.ok).length);
