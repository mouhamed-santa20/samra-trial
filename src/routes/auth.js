const express = require('express');
const { db, audit } = require('../db');
const { verifyPassword, createSession, destroySession, currentUser, SESSION_COOKIE } = require('../lib/auth');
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

module.exports = router;
