const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = process.env.SAMRA_DB || path.join(__dirname, '..', 'data', 'samra.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
// WAL بيحتاج ملف -shm مشترك، وبعض بيئات التشغيل بترفضه بعد إعادة تشغيل فجائية.
// بنجرّب WAL ولو فشل بنرجع لـ journal عادي (نفس الأمان، من غير ملف مشترك).
try {
  const mode = db.pragma('journal_mode = WAL', { simple: true });
  if (String(mode).toLowerCase() !== 'wal') db.pragma('journal_mode = DELETE');
} catch {
  db.pragma('journal_mode = DELETE');
}
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

function migrate() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const dir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  const done = new Set(db.prepare('SELECT version FROM schema_migrations').all().map(r => r.version));
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(f);
    })();
    console.log('migrated', f);
  }
  /* per-image colour link (gallery follows the chosen colour) */
  try { db.exec('ALTER TABLE product_images ADD COLUMN color_id INTEGER REFERENCES colors(id)'); } catch {}
  /* the photo used on cards and the home hero (the gallery keeps its own order) */
  try { db.exec('ALTER TABLE product_images ADD COLUMN is_card INTEGER NOT NULL DEFAULT 0'); } catch {}
  /* order confirmation by the customer: pending | confirmed | change_requested */
  try { db.exec("ALTER TABLE orders ADD COLUMN confirm_state TEXT NOT NULL DEFAULT 'pending'"); } catch {}
  try { db.exec('ALTER TABLE orders ADD COLUMN change_request TEXT'); } catch {}
  try { db.exec('ALTER TABLE orders ADD COLUMN change_request_at TEXT'); } catch {}
}

/* ---------- settings ---------- */
function settingsAll() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) {
    try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
  }
  /* environment wins for contact + analytics keys, so the admin screen shows the live value */
  const envMap = {
    whatsapp: 'SAMRA_WHATSAPP',
    phone: 'SAMRA_PHONE',
    ga4_id: 'GA4_MEASUREMENT_ID',
    meta_pixel_id: 'META_PIXEL_ID',
    tiktok_pixel_id: 'TIKTOK_PIXEL_ID',
    gsc_verification: 'GSC_VERIFICATION',
  };
  for (const [key, env] of Object.entries(envMap)) {
    if (process.env[env]) out[key] = String(process.env[env]).replace(key === 'whatsapp' ? /\D/g : /$^/, '');
  }
  return out;
}
function settingsGet(key, def = null) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!r) return def;
  try { return JSON.parse(r.value); } catch { return r.value; }
}
function settingsSet(key, value) {
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`)
    .run(key, JSON.stringify(value));
}

/* ---------- stock ---------- */
// stock_qty = physical units on hand. reserved_qty = units held for open orders.
function availableOf(v) { return (v.stock_qty || 0) - (v.reserved_qty || 0); }

function logMovement(variantId, delta, stockAfter, reason, ctx = {}) {
  db.prepare(`INSERT INTO inventory_movements (variant_id, delta, stock_after, reason, ref_type, ref_id, note, user_id)
              VALUES (?,?,?,?,?,?,?,?)`)
    .run(variantId, delta, stockAfter, reason, ctx.refType || null, ctx.refId || null, ctx.note || null, ctx.userId || null);
}

function adjustStock(variantId, delta, reason, ctx = {}) {
  const v = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId);
  if (!v) throw new Error('variant not found');
  const after = v.stock_qty + delta;
  if (after < 0) throw new Error('stock cannot go below zero');
  db.prepare(`UPDATE product_variants SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(after, variantId);
  logMovement(variantId, delta, after, reason, ctx);
  return after;
}

function reserveVariant(variantId, qty, ctx = {}) {
  const v = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId);
  if (!v) throw new Error('variant not found');
  if (availableOf(v) < qty) { const e = new Error('insufficient stock'); e.code = 'STOCK'; throw e; }
  db.prepare(`UPDATE product_variants SET reserved_qty = reserved_qty + ?, updated_at = datetime('now') WHERE id = ?`).run(qty, variantId);
  logMovement(variantId, 0, v.stock_qty, 'order_reserve', { ...ctx, note: ctx.note || `حجز ${qty}` });
}
function releaseVariant(variantId, qty, ctx = {}) {
  const v = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId);
  if (!v) return;
  const q = Math.min(qty, v.reserved_qty);
  db.prepare(`UPDATE product_variants SET reserved_qty = reserved_qty - ?, updated_at = datetime('now') WHERE id = ?`).run(q, variantId);
  logMovement(variantId, 0, v.stock_qty, 'order_release', { ...ctx, note: ctx.note || `إلغاء حجز ${q}` });
}
function commitVariant(variantId, qty, ctx = {}) {
  const v = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId);
  if (!v) return;
  const q = Math.min(qty, v.reserved_qty);
  const after = v.stock_qty - q;
  db.prepare(`UPDATE product_variants SET stock_qty = ?, reserved_qty = reserved_qty - ?, updated_at = datetime('now') WHERE id = ?`)
    .run(after, q, variantId);
  logMovement(variantId, -q, after, 'order_commit', { ...ctx, note: ctx.note || `خصم نهائي ${q}` });
}

/* ---------- audit ---------- */
function audit(user, action, entity, entityId, detail) {
  db.prepare(`INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)`)
    .run(user ? user.id : null, user ? user.name : null, action, entity || null, entityId || null, detail ? String(detail).slice(0, 500) : null);
}

module.exports = { db, migrate, settingsAll, settingsGet, settingsSet, adjustStock, reserveVariant, releaseVariant, commitVariant, availableOf, logMovement, audit, DB_PATH };
