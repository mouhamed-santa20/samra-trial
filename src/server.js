const path = require('path');
const express = require('express');
const { migrate, settingsAll, db } = require('./db');
const { currentUser, can, ensureCsrfCookie, verifyCsrf } = require('./lib/auth');
const { money, STATUS, STATUS_ORDER, fmtDate, fmtDay, todayCairo, addDays } = require('./lib/fmt');
const nav = require('./lib/nav');

migrate();

const app = express();
app.set('views', path.join(__dirname, '..', 'views'));
app.set('view engine', 'ejs');
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '4mb' }));
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));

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
  app.listen(PORT, '0.0.0.0', () => console.log(`SAMRA admin on http://localhost:${PORT}/admin`));
}
module.exports = app;
