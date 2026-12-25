const express = require('express');
const { db, audit } = require('../db');
const { verifyPassword, hashPassword, createSession, destroySession, currentUser, requireAuth, SESSION_COOKIE } = require('../lib/auth');
const router = express.Router();

router.get('/login', (req, res) => {
  if (currentUser(req)) return res.redirect('/admin');
  res.render('login', { title: 'تسجيل الدخول', next: req.query.next || '/admin', err: req.query.err || null });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  const next = String(req.body.next || '/admin');
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email || '').trim());
  if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
    return res.status(401).render('login', { title: 'تسجيل الدخول', next, err: 'البريد أو كلمة المرور غير صحيحة' });
  }
  const token = createSession(user.id, req.ip, req.headers['user-agent']);
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
  audit(user, 'login', 'user', user.id, 'تسجيل دخول');
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 3600 * 12, path: '/' });
  res.redirect(next.startsWith('/admin') ? next : '/admin');
});

router.post('/logout', (req, res) => {
  const token = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(SESSION_COOKIE + '='));
  destroySession(token ? decodeURIComponent(token.split('=')[1]) : null);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.redirect('/admin/login');
});

/* ---------- حسابي: تغيير كلمة المرور ---------- */
router.get('/account', requireAuth, (req, res) => {
  res.render('account', { title: 'حسابي', ok: req.query.ok || null, err: req.query.err || null });
});

router.post('/account/password', requireAuth, (req, res) => {
  const user = currentUser(req);
  const current = String(req.body.current_password || '');
  const next = String(req.body.new_password || '');
  const confirm = String(req.body.confirm_password || '');
  if (!user || !verifyPassword(current, user.password_hash)) {
    return res.redirect('/admin/account?err=' + encodeURIComponent('كلمة المرور الحالية غير صحيحة'));
  }
  if (next.length < 8) {
    return res.redirect('/admin/account?err=' + encodeURIComponent('كلمة المرور الجديدة لازم ٨ حروف على الأقل'));
  }
  if (next !== confirm) {
    return res.redirect('/admin/account?err=' + encodeURIComponent('كلمة المرور الجديدة وتأكيدها مش متطابقين'));
  }
  if (next === current) {
    return res.redirect('/admin/account?err=' + encodeURIComponent('اختار كلمة مرور مختلفة عن الحالية'));
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
  /* كل الجلسات التانية تخرج، والجلسة الحالية تفضل شغالة */
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  const token = createSession(user.id, req.ip, req.headers['user-agent']);
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 3600 * 12, path: '/' });
  audit(user, 'password', 'user', user.id, 'تغيير كلمة المرور');
  res.redirect('/admin/account?ok=' + encodeURIComponent('تم تغيير كلمة المرور، وخرجت كل الأجهزة التانية'));
});

module.exports = router;

