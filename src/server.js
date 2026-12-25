const path = require('path');
const express = require('express');
const { migrate, settingsAll, db } = require('./db');
const { currentUser, can, ensureCsrfCookie, verifyCsrf } = require('./lib/auth');
const { money, STATUS, STATUS_ORDER, fmtDate, fmtDay, todayCairo, addDays } = require('./lib/fmt');
const nav = require('./lib/nav');

migrate();

/* legacy order statuses folded into the owner's six */
try {
  db.prepare("UPDATE orders SET status = 'shipped' WHERE status = 'out_for_delivery'").run();
  db.prepare("UPDATE orders SET status = 'cancelled' WHERE status IN ('returned','delivery_failed')").run();
  db.prepare("UPDATE order_status_history SET to_status = 'shipped' WHERE to_status = 'out_for_delivery'").run();
  db.prepare("UPDATE order_status_history SET to_status = 'cancelled' WHERE to_status IN ('returned','delivery_failed')").run();
} catch (e) { console.error('status remap skipped', e.message); }

const app = express();
app.set('views', path.join(__dirname, '..', 'views'));
app.set('view engine', 'ejs');
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '4mb' }));
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));

/* ---------- security headers ---------- */
const CSP = [
  "default-src 'self'",
  "img-src 'self' data: https:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://connect.facebook.net",
  "connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://graph.facebook.com",
  "font-src 'self' data:",
  "frame-src https://www.googletagmanager.com https://td.doubleclick.net",
  "form-action 'self' https://wa.me",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
].join('; ');
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  if (req.secure || req.get('x-forwarded-proto') === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});

/* ---------- simple in-memory rate limiting ---------- */
function makeLimiter({ windowMs, max, message, key }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, 5 * 60 * 1000).unref();
  return (req, res, next) => {
    if (req.method !== 'POST') return next();
    const k = (key ? key(req) : (req.ip || req.socket.remoteAddress || 'unknown'));
    const now = Date.now();
    let rec = hits.get(k);
    if (!rec || rec.reset < now) { rec = { n: 0, reset: now + windowMs }; hits.set(k, rec); }
    rec.n += 1;
    if (rec.n > max) {
      res.status(429);
      res.setHeader('Retry-After', String(Math.ceil((rec.reset - now) / 1000)));
      if (req.path.startsWith('/admin')) {
        return res.render('login', { title: 'تسجيل الدخول', error: message, email: '' });
      }
      return res.render('store/error', { title: 'محاولات كتير', message, s: settingsAll(), navCats: [], count: 0 });
    }
    next();
  };
}
app.use('/admin/login', makeLimiter({ windowMs: 15 * 60 * 1000, max: 10, message: 'محاولات دخول كتير من نفس الجهاز. استنى ربع ساعة وجرّب تاني.' }));
app.use('/checkout', makeLimiter({ windowMs: 10 * 60 * 1000, max: 12, message: 'محاولات طلب كتير من نفس الجهاز. استنى شوية وجرّب تاني.' }));
app.use('/order', makeLimiter({ windowMs: 10 * 60 * 1000, max: 20, message: 'محاولات كتير. استنى شوية وجرّب تاني.' }));

app.use((req, res, next) => {
  const user = currentUser(req);
  req.user = user;
  res.locals.user = user;
  res.locals.can = a => can(user, a);
  res.locals.nav = nav.filter(n => can(user, n.area));
  res.locals.settings = settingsAll();
  res.locals.money = money;
  res.locals.STATUS = STATUS;
  res.locals.STATUS_ORDER = STATUS_ORDER;
  res.locals.fmtDate = fmtDate;
  res.locals.fmtDay = fmtDay;
  res.locals.today = todayCairo();
  res.locals.addDays = addDays;
  res.locals.csrf = ensureCsrfCookie(req, res);
  res.locals.path = req.path;
  res.locals.flash = { ok: req.query.ok || null, err: req.query.err || null };
  res.locals.q = req.query;
  next();
});
if (process.env.SAMRA_TRIAL === '1') {
  app.use((req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex, nofollow'); next(); });
}
app.use('/admin', verifyCsrf);

app.use('/admin', require('./routes/auth'));
app.use('/admin', require('./routes/dashboard'));
app.use('/admin', require('./routes/catalog'));
app.use('/admin', require('./routes/orders'));
app.use('/admin', require('./routes/config'));

app.get('/health', (req, res) => res.json({ ok: true, at: new Date().toISOString() }));
app.use('/', require('./routes/store'));

app.use((req, res) => {
  if (req.path.startsWith('/admin')) {
    return res.status(404).render('error', { title: 'الصفحة غير موجودة', message: 'الصفحة اللي بتدور عليها مش موجودة.', user: currentUser(req) });
  }
  res.status(404).render('store/404', { title: 'الصفحة غير موجودة', s: settingsAll(), navCats: [], count: 0 });
});
app.use((err, req, res, next) => {
  console.error(err);
  if (req.path.startsWith('/admin')) {
    return res.status(500).render('error', { title: 'خطأ', message: 'حصل خطأ غير متوقع. جرّب تاني أو ارجع للوحة التحكم.', user: currentUser(req) });
  }
  res.status(500).render('store/error', { title: 'حصل خطأ', message: 'حصل خطأ غير متوقع، جرّب تاني.', s: settingsAll(), navCats: [], count: 0 });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  
/* ---------- طلبات التقييم المستحقة: بتتعلم «مستحق تقييم» بعد ٢٤ ساعة من التسليم. مفيش إرسال تلقائي — الإرسال بيتم من اللوحة على واتساب. ---------- */
try {
  const { queueDueReviewRequests } = require('./lib/reviews');
  const run = () => { try { const n = queueDueReviewRequests(); if (n) console.log('orders marked due for review:', n); } catch (e) { console.error('review queue', e.message); } };
  run();
  setInterval(run, 15 * 60 * 1000).unref();
} catch (e) { console.error('review queue init', e.message); }

app.listen(PORT, '0.0.0.0', () => console.log(`SAMRA admin on http://localhost:${PORT}/admin`));
}
module.exports = app;
