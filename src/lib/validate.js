function normalizePhone(v) {
  let s = String(v || '').replace(/[^\d+]/g, '');
  if (s.startsWith('+20')) s = '0' + s.slice(3);
  else if (s.startsWith('0020')) s = '0' + s.slice(4);
  else if (s.startsWith('20') && s.length === 12) s = '0' + s.slice(2);
  return s;
}
function isEgyptPhone(v) { return /^01[0125]\d{8}$/.test(normalizePhone(v)); }
function slugify(v) {
  return String(v || '').trim().toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9\u0621-\u064a\-]/g, '')
    .replace(/-+/g, '-').replace(/^-|-$/g, '');
}
function str(v, max = 2000) { return String(v == null ? '' : v).trim().slice(0, max); }
function int(v, def = 0) { const n = parseInt(v, 10); return isFinite(n) ? n : def; }
module.exports = { normalizePhone, isEgyptPhone, slugify, str, int };
