const crypto = require('crypto');
const { db } = require('../db');

const SESSION_COOKIE = 'samra_sid';
const CSRF_COOKIE = 'samra_csrf';
const SESSION_HOURS = 12;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `scrypt$${salt}$${h}`;
}
function verifyPassword(pw, stored) {
  try {
    const [alg, salt, h] = String(stored).split('$');
    if (alg !== 'scrypt' || !salt || !h) return false;
    const c = crypto.scryptSync(String(pw), salt, 64).toString('hex');
    const a = Buffer.from(h, 'hex'), b = Buffer.from(c, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function createSession(userId, ip, ua) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('INSERT INTO sessions (token_hash, user_id, csrf, ip, user_agent, expires_at) VALUES (?,?,?,?,?,?)')
    .run(sha(token), userId, crypto.randomBytes(16).toString('hex'), ip || null, (ua || '').slice(0, 200), expires);
  return token;
}
function destroySession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}
function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function currentUser(req) {
  if (req._user !== undefined) return req._user;
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) { req._user = null; return null; }
  const row = db.prepare(`SELECT s.token_hash, s.csrf, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha(token));
  if (!row || row.expires_at < new Date().toISOString().slice(0, 19).replace('T', ' ') || !row.is_active) { req._user = null; return null; }
  req._user = row;
  req._csrf = row.csrf;
  req._sid = token;
  return row;
}

const ROLE_AREAS = {
  owner: ['dashboard', 'products', 'categories', 'orders', 'customers', 'coupons', 'shipping', 'reports', 'settings', 'users'],
  admin: ['dashboard', 'products', 'categories', 'orders', 'customers', 'coupons', 'shipping', 'reports', 'settings'],
  orders: ['dashboard', 'orders', 'customers', 'reports'],
  content: ['dashboard', 'products', 'categories'],
};
function can(user, area) { return !!user && (ROLE_AREAS[user.role] || []).includes(area); }

function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
  next();
}
function requireArea(area) {
  return (req, res, next) => {
    const u = currentUser(req);
    if (!u) return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
    if (!can(u, area)) return res.status(403).render('forbidden', { user: u, title: 'ممنوع الدخول' });
    next();
  };
}
// double-submit cookie csrf
function ensureCsrfCookie(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  let token = cookies[CSRF_COOKIE];
  if (!token || token.length < 20) {
    token = crypto.randomBytes(16).toString('hex');
    res.cookie(CSRF_COOKIE, token, { httpOnly: false, sameSite: 'lax', maxAge: 1000 * 3600 * 12 });
  }
  return token;
}
function verifyCsrf(req, res, next) {
  if (req.method !== 'POST') return next();
  const cookies = parseCookies(req.headers.cookie);
  const body = req.body || {};
  const sent = body._csrf || req.headers['x-csrf-token'] || req.query._csrf;
  if (!sent || sent !== cookies[CSRF_COOKIE]) {
    return res.status(400).render('error', { user: currentUser(req), title: 'طلب غير صالح', message: 'انتهت صلاحية الصفحة، ارجع وحاول تاني.' });
  }
  next();
}

module.exports = { hashPassword, verifyPassword, createSession, destroySession, currentUser, requireAuth, requireArea, can, ROLE_AREAS, ensureCsrfCookie, verifyCsrf, parseCookies, SESSION_COOKIE, CSRF_COOKIE, sha };
