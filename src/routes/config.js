const express = require('express');
const { db, audit, settingsAll, settingsSet } = require('../db');
const { requireArea, hashPassword } = require('../lib/auth');
const { str, int, isEgyptPhone, normalizePhone } = require('../lib/validate');
const { parseMoney } = require('../lib/fmt');
const { OPEN_STATUSES } = require('../lib/fmt');

const router = express.Router();

/* ======================= COUPONS ======================= */
router.get('/coupons', requireArea('coupons'), (req, res) => {
  const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM coupon_redemptions r WHERE r.coupon_id = c.id) redemptions,
      (SELECT IFNULL(SUM(r.amount),0) FROM coupon_redemptions r WHERE r.coupon_id = c.id) saved
    FROM coupons c ORDER BY c.id DESC`).all();
  res.render('coupons/list', { title: 'الكوبونات', rows });
});

function couponFormData() {
  return {
    cats: db.prepare('SELECT id, name_ar FROM categories ORDER BY name_ar').all(),
    products: db.prepare('SELECT id, name_ar FROM products WHERE deleted_at IS NULL ORDER BY name_ar LIMIT 500').all(),
  };
}

router.get('/coupons/new', requireArea('coupons'), (req, res) => {
  res.render('coupons/form', { title: 'كوبون جديد', coupon: null, targets: [], isNew: true, ...couponFormData() });
});

router.get('/coupons/:id', requireArea('coupons'), (req, res) => {
  const coupon = db.prepare('SELECT * FROM coupons WHERE id = ?').get(int(req.params.id));
  if (!coupon) return res.status(404).render('error', { title: 'غير موجود', message: 'الكوبون غير موجود', user: req.user });
  const targets = db.prepare('SELECT * FROM coupon_targets WHERE coupon_id = ?').all(coupon.id);
  res.render('coupons/form', { title: coupon.code, coupon, targets, isNew: false, ...couponFormData() });
});

function saveCoupon(req, id) {
  const b = req.body;
  const data = {
    code: str(b.code, 30).toUpperCase(),
    description: str(b.description, 200) || null,
    type: ['percent', 'fixed', 'free_shipping'].includes(b.type) ? b.type : 'percent',
    value: b.type === 'percent' ? int(b.value, 0) : parseMoney(b.value),
    min_order_total: parseMoney(b.min_order_total),
    max_discount: b.max_discount ? parseMoney(b.max_discount) : null,
    starts_at: str(b.starts_at, 20) || null,
    ends_at: str(b.ends_at, 20) || null,
    usage_limit: b.usage_limit ? int(b.usage_limit, 0) : null,
    per_customer_limit: int(b.per_customer_limit, 1),
    first_order_only: b.first_order_only ? 1 : 0,
    applies_to: ['all', 'categories', 'products'].includes(b.applies_to) ? b.applies_to : 'all',
    is_active: b.is_active ? 1 : 0,
  };
  let couponId = id;
  if (id) {
    db.prepare(`UPDATE coupons SET code=@code, description=@description, type=@type, value=@value, min_order_total=@min_order_total,
      max_discount=@max_discount, starts_at=@starts_at, ends_at=@ends_at, usage_limit=@usage_limit, per_customer_limit=@per_customer_limit,
      first_order_only=@first_order_only, applies_to=@applies_to, is_active=@is_active WHERE id=@id`).run({ ...data, id });
  } else {
    const info = db.prepare(`INSERT INTO coupons (code, description, type, value, min_order_total, max_discount, starts_at, ends_at,
      usage_limit, per_customer_limit, first_order_only, applies_to, is_active)
      VALUES (@code,@description,@type,@value,@min_order_total,@max_discount,@starts_at,@ends_at,@usage_limit,@per_customer_limit,
      @first_order_only,@applies_to,@is_active)`).run(data);
    couponId = Number(info.lastInsertRowid);
  }
  db.prepare('DELETE FROM coupon_targets WHERE coupon_id = ?').run(couponId);
  if (data.applies_to === 'categories') for (const c of [].concat(b.category_ids || [])) db.prepare("INSERT INTO coupon_targets (coupon_id, target_type, target_id) VALUES (?,?,?)").run(couponId, 'category', int(c));
  if (data.applies_to === 'products') for (const p of [].concat(b.product_ids || [])) db.prepare("INSERT INTO coupon_targets (coupon_id, target_type, target_id) VALUES (?,?,?)").run(couponId, 'product', int(p));
  return couponId;
}

router.post('/coupons', requireArea('coupons'), (req, res) => {
  if (!str(req.body.code, 30)) return res.redirect('/admin/coupons/new?err=' + encodeURIComponent('كود الكوبون مطلوب'));
  const id = saveCoupon(req, null);
  audit(req.user, 'create', 'coupon', id, req.body.code);
  res.redirect('/admin/coupons?ok=' + encodeURIComponent('تم إنشاء الكوبون'));
});

router.post('/coupons/:id', requireArea('coupons'), (req, res) => {
  const id = int(req.params.id);
  saveCoupon(req, id);
  audit(req.user, 'update', 'coupon', id, req.body.code);
  res.redirect('/admin/coupons?ok=' + encodeURIComponent('تم حفظ الكوبون'));
});

router.post('/coupons/:id/delete', requireArea('coupons'), (req, res) => {
  db.prepare('DELETE FROM coupons WHERE id = ?').run(int(req.params.id));
  res.redirect('/admin/coupons?ok=' + encodeURIComponent('تم حذف الكوبون'));
});

/* ======================= SHIPPING ======================= */
router.get('/shipping', requireArea('shipping'), (req, res) => {
  const rows = db.prepare('SELECT * FROM governorates ORDER BY sort_order, id').all();
  const areas = {};
  for (const a of db.prepare('SELECT governorate_id, name_ar FROM governorate_areas ORDER BY name_ar').all()) {
    (areas[a.governorate_id] = areas[a.governorate_id] || []).push(a.name_ar);
  }
  res.render('shipping/list', { title: 'الشحن والمحافظات', rows, areas, s: settingsAll() });
});

router.post('/shipping', requireArea('shipping'), (req, res) => {
  const ids = [].concat(req.body.gov_id || []);
  db.transaction(() => {
    for (const id of ids) {
      db.prepare(`UPDATE governorates SET shipping_cost=?, delivery_days_min=?, delivery_days_max=?, is_active=? WHERE id=?`)
        .run(parseMoney(req.body[`cost_${id}`]), int(req.body[`dmin_${id}`], 2), int(req.body[`dmax_${id}`], 4), req.body[`active_${id}`] ? 1 : 0, int(id));
      if (req.body[`areas_${id}`] !== undefined) {
        const names = String(req.body[`areas_${id}`]).split(/[,،\n]/).map(x => x.trim()).filter(Boolean).slice(0, 60);
        db.prepare('DELETE FROM governorate_areas WHERE governorate_id = ?').run(int(id));
        for (const n of names) db.prepare('INSERT OR IGNORE INTO governorate_areas (governorate_id, name_ar) VALUES (?,?)').run(int(id), n);
      }
    }
    settingsSet('free_shipping_threshold', parseMoney(req.body.free_shipping_threshold));
    settingsSet('courier_cost_default', parseMoney(req.body.courier_cost_default));
    settingsSet('shipping_note', str(req.body.shipping_note, 500));
    settingsSet('return_policy_note', str(req.body.return_policy_note, 500));
  })();
  audit(req.user, 'update', 'shipping', null, 'أسعار الشحن');
  res.redirect('/admin/shipping?ok=' + encodeURIComponent('تم حفظ إعدادات الشحن'));
});

router.post('/shipping/:id/new', requireArea('shipping'), (req, res) => {
  db.prepare('INSERT INTO governorates (name_ar, name_en, shipping_cost, delivery_days_min, delivery_days_max, sort_order) VALUES (?,?,?,?,?,?)')
    .run(str(req.body.name_ar, 80), str(req.body.name_en, 80) || null, parseMoney(req.body.shipping_cost), int(req.body.delivery_days_min, 2), int(req.body.delivery_days_max, 4), int(req.body.sort_order, 99));
  res.redirect('/admin/shipping?ok=' + encodeURIComponent('تم إضافة منطقة شحن'));
});

/* ======================= REPORTS ======================= */
function rangeOf(qs, today) {
  const preset = str(qs.range, 20) || 'month';
  let from = str(qs.from, 10), to = str(qs.to, 10);
  if (preset === 'today') { from = today; to = today; }
  else if (preset === 'yesterday') { from = res0(today, -1); to = from; }
  else if (preset === '7d') { from = res0(today, -6); to = today; }
  else if (preset === '30d') { from = res0(today, -29); to = today; }
  else if (preset === 'month') { from = today.slice(0, 7) + '-01'; to = today; }
  else if (preset === 'last_month') {
    const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
    from = d.toISOString().slice(0, 10); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); to = d.toISOString().slice(0, 10);
  }
  if (!from) from = today.slice(0, 7) + '-01';
  if (!to) to = today;
  return { from, to, preset };
}
function res0(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

router.get('/reports', requireArea('reports'), (req, res) => {
  const { from, to, preset } = rangeOf(req.query, res.locals.today);
  const base = `FROM orders o WHERE date(o.created_at) BETWEEN date(?) AND date(?)`;
  const agg = db.prepare(`SELECT COUNT(*) orders_count,
      SUM(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END) delivered_count,
      IFNULL(SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END),0) revenue_delivered,
      IFNULL(SUM(CASE WHEN o.status NOT IN ('cancelled','returned','delivery_failed') THEN o.total ELSE 0 END),0) revenue_gross,
      IFNULL(SUM(CASE WHEN o.status IN ('cancelled') THEN 1 ELSE 0 END),0) cancelled_count,
      IFNULL(SUM(CASE WHEN o.status IN ('returned') THEN 1 ELSE 0 END),0) returned_count,
      IFNULL(SUM(CASE WHEN o.status IN ('delivery_failed') THEN 1 ELSE 0 END),0) failed_count,
      IFNULL(SUM(o.discount_total),0) discount_total,
      IFNULL(SUM(CASE WHEN o.status='delivered' THEN o.shipping_total ELSE 0 END),0) shipping_collected,
      IFNULL(SUM(CASE WHEN o.status='delivered' THEN o.shipping_cost_actual ELSE 0 END),0) shipping_actual
      ${base}`).get(from, to);
  const cogs = db.prepare(`SELECT IFNULL(SUM(i.qty * i.unit_cost),0) v FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE date(o.created_at) BETWEEN date(?) AND date(?) AND o.status='delivered'`).get(from, to).v;
  // shipping we already paid on orders that came back or never reached the customer
  const lost = db.prepare(`SELECT IFNULL(SUM(o.shipping_cost_actual),0) v,
      SUM(CASE WHEN o.status IN ('returned','delivery_failed') THEN 1 ELSE 0 END) n
      ${base} AND o.status IN ('returned','delivery_failed')`).get(from, to);
  const lostShipping = lost.v || 0;
  const profit = agg.revenue_delivered - cogs - agg.shipping_actual - lostShipping;
  const aov = agg.delivered_count ? Math.round(agg.revenue_delivered / agg.delivered_count) : 0;

  const byDay = db.prepare(`SELECT date(o.created_at) d, COUNT(*) n,
      IFNULL(SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END),0) rev
      ${base} GROUP BY d ORDER BY d`).all(from, to);
  const maxRev = Math.max(1, ...byDay.map(x => x.rev));

  const byStatus = db.prepare(`SELECT o.status, COUNT(*) n, IFNULL(SUM(o.total),0) total ${base} GROUP BY o.status`).all(from, to);

  const topProducts = db.prepare(`SELECT i.product_name, SUM(i.qty) qty,
      IFNULL(SUM(i.line_total),0) revenue, IFNULL(SUM(i.qty * i.unit_cost),0) cost,
      IFNULL(SUM(i.line_total - i.qty * i.unit_cost),0) profit
      FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE date(o.created_at) BETWEEN date(?) AND date(?) AND o.status NOT IN ('cancelled')
      GROUP BY i.product_name ORDER BY qty DESC LIMIT 12`).all(from, to);

  const orderProfit = db.prepare(`SELECT o.id, o.order_number, o.created_at, o.status, o.total, o.discount_total, o.shipping_total,
      o.shipping_cost_actual, IFNULL((SELECT SUM(i.qty * i.unit_cost) FROM order_items i WHERE i.order_id = o.id),0) cogs,
      IFNULL((SELECT SUM(i.line_total) FROM order_items i WHERE i.order_id = o.id),0) items_total
      ${base} ORDER BY o.id DESC LIMIT 25`).all(from, to).map(o => ({ ...o, profit: o.total - o.cogs - o.shipping_cost_actual }));

  const pending = db.prepare(`SELECT COUNT(*) n, IFNULL(SUM(total),0) s FROM orders WHERE status IN (${OPEN_STATUSES.map(() => '?').join(',')})`).get(...OPEN_STATUSES);
  const missingCost = db.prepare("SELECT COUNT(*) n FROM products WHERE deleted_at IS NULL AND (cost_price IS NULL OR cost_price = 0)").get().n;

  res.render('reports/index', {
    title: 'التقارير والأرباح', from, to, preset, agg, cogs, profit, aov, byDay, maxRev, byStatus, topProducts, orderProfit, pending,
    marginPct: agg.revenue_delivered ? (profit / agg.revenue_delivered * 100) : 0, lostShipping, lostCount: lost.n || 0, missingCost,
  });
});

router.get('/reports/export.csv', requireArea('reports'), (req, res) => {
  const { from, to } = rangeOf(req.query, res.locals.today);
  const rows = db.prepare(`SELECT date(o.created_at) d, COUNT(*) n,
      IFNULL(SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END),0) rev,
      IFNULL(SUM(o.discount_total),0) disc,
      IFNULL(SUM(CASE WHEN o.status='delivered' THEN o.shipping_cost_actual ELSE 0 END),0) ship
    FROM orders o WHERE date(o.created_at) BETWEEN date(?) AND date(?) GROUP BY d ORDER BY d`).all(from, to);
  const cogsByDay = db.prepare(`SELECT date(o.created_at) d, IFNULL(SUM(i.qty*i.unit_cost),0) c FROM order_items i JOIN orders o ON o.id=i.order_id
    WHERE date(o.created_at) BETWEEN date(?) AND date(?) AND o.status='delivered' GROUP BY d`).all(from, to);
  const lines = ['"التاريخ","عدد الطلبات","إيراد المسلّم","الخصومات","تكلفة الشحن الفعلية","تكلفة البضاعة","الربح التقديري"'];
  for (const r of rows) {
    const c = (cogsByDay.find(x => x.d === r.d) || { c: 0 }).c;
    lines.push([r.d, r.n, (r.rev / 100).toFixed(2), (r.disc / 100).toFixed(2), (r.ship / 100).toFixed(2), (c / 100).toFixed(2), ((r.rev - c - r.ship) / 100).toFixed(2)].join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="samra-report-${from}_${to}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

/* ======================= SETTINGS ======================= */
const SETTING_FIELDS = ['store_name_ar', 'store_name_en', 'tagline', 'phone', 'whatsapp', 'email', 'address',
  'instagram', 'facebook', 'tiktok', 'telegram', 'whatsapp_channel', 'ga4_id', 'meta_pixel_id', 'shipping_note', 'return_policy_note',
  'tiktok_pixel_id', 'gsc_verification', 'meta_capi_token', 'instapay_handle', 'vodafone_cash_number', 'payment_note',
  'hours_note', 'map_url'];

router.get('/settings', requireArea('settings'), (req, res) => {
  res.render('settings/index', { title: 'إعدادات المتجر', s: settingsAll() });
});
router.post('/settings', requireArea('settings'), (req, res) => {
  for (const f of SETTING_FIELDS) {
    if (f === 'meta_capi_token') {
      const v = str(req.body[f], 400);
      if (v && !/^[•*]+$/.test(v)) settingsSet(f, v);   // masked value keeps the stored token
      continue;
    }
    settingsSet(f, str(req.body[f], 400));
  }
  settingsSet('free_shipping_threshold', parseMoney(req.body.free_shipping_threshold));
  settingsSet('stock_policy_note', str(req.body.stock_policy_note, 500));
  audit(req.user, 'update', 'settings', null, 'إعدادات المتجر');
  res.redirect('/admin/settings?ok=' + encodeURIComponent('تم حفظ الإعدادات'));
});

/* ======================= PAGES ======================= */
router.get('/pages', requireArea('settings'), (req, res) => {
  const rows = db.prepare('SELECT id, slug, title_ar, is_published, updated_at FROM pages ORDER BY id').all();
  res.render('pages/list', { title: 'صفحات الموقع', rows });
});

router.get('/pages/:id', requireArea('settings'), (req, res) => {
  const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(int(req.params.id));
  if (!page) return res.status(404).render('error', { title: 'غير موجود', message: 'الصفحة غير موجودة', user: req.user });
  res.render('pages/form', { title: page.title_ar, page });
});

router.post('/pages/:id', requireArea('settings'), (req, res) => {
  const id = int(req.params.id);
  db.prepare(`UPDATE pages SET title_ar=?, body_html=?, is_published=?, seo_title=?, seo_description=?, updated_at=datetime('now') WHERE id=?`)
    .run(str(req.body.title_ar, 160), String(req.body.body_html || '').slice(0, 40000), req.body.is_published ? 1 : 0,
      str(req.body.seo_title, 160) || null, str(req.body.seo_description, 300) || null, id);
  audit(req.user, 'update', 'page', id, req.body.title_ar);
  res.redirect('/admin/pages?ok=' + encodeURIComponent('تم حفظ الصفحة'));
});

router.post('/pages', requireArea('settings'), (req, res) => {
  const slug = str(req.body.slug, 60).toLowerCase().replace(/[^a-z0-9\-]/g, '-');
  if (!slug || db.prepare('SELECT 1 FROM pages WHERE slug = ?').get(slug)) {
    return res.redirect('/admin/pages?err=' + encodeURIComponent('الرابط مطلوب أو مستخدم بالفعل'));
  }
  db.prepare('INSERT INTO pages (slug, title_ar, body_html, is_published) VALUES (?,?,?,1)')
    .run(slug, str(req.body.title_ar, 160) || slug, '<p></p>');
  res.redirect('/admin/pages?ok=' + encodeURIComponent('تمت إضافة الصفحة'));
});

/* ======================= USERS ======================= */
router.get('/users', requireArea('users'), (req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY id').all();
  res.render('settings/users', { title: 'المستخدمون والصلاحيات', rows, roles: require('../lib/auth').ROLE_AREAS });
});

router.post('/users', requireArea('users'), (req, res) => {
  const email = str(req.body.email, 120).toLowerCase();
  const name = str(req.body.name, 80);
  const password = String(req.body.password || '');
  if (!email || !name || password.length < 8) return res.redirect('/admin/users?err=' + encodeURIComponent('الاسم والبريد وكلمة مرور ٨ حروف على الأقل مطلوبة'));
  if (db.prepare('SELECT id FROM users WHERE lower(email)=?').get(email)) return res.redirect('/admin/users?err=' + encodeURIComponent('البريد مستخدم بالفعل'));
  const role = ['owner', 'admin', 'orders', 'content'].includes(req.body.role) ? req.body.role : 'orders';
  const info = db.prepare('INSERT INTO users (name, email, phone, password_hash, role) VALUES (?,?,?,?,?)')
    .run(name, email, str(req.body.phone, 20) || null, hashPassword(password), role);
  audit(req.user, 'create', 'user', Number(info.lastInsertRowid), email);
  res.redirect('/admin/users?ok=' + encodeURIComponent('تم إضافة المستخدم'));
});

router.post('/users/:id', requireArea('users'), (req, res) => {
  const id = int(req.params.id);
  const role = ['owner', 'admin', 'orders', 'content'].includes(req.body.role) ? req.body.role : 'orders';
  db.prepare('UPDATE users SET name=?, role=?, is_active=?, phone=? WHERE id=?')
    .run(str(req.body.name, 80), role, req.body.is_active ? 1 : 0, str(req.body.phone, 20) || null, id);
  if (req.body.password && String(req.body.password).length >= 8) {
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(String(req.body.password)), id);
  }
  audit(req.user, 'update', 'user', id, role);
  res.redirect('/admin/users?ok=' + encodeURIComponent('تم حفظ المستخدم'));
});

router.post('/users/:id/delete', requireArea('users'), (req, res) => {
  const id = int(req.params.id);
  if (id === req.user.id) return res.redirect('/admin/users?err=' + encodeURIComponent('مش هينفع تحذف حسابك'));
  const owners = db.prepare("SELECT COUNT(*) n FROM users WHERE role='owner' AND is_active=1").get().n;
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (target && target.role === 'owner' && owners <= 1) return res.redirect('/admin/users?err=' + encodeURIComponent('لازم يفضل مالك واحد على الأقل'));
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  audit(req.user, 'delete', 'user', id, '');
  res.redirect('/admin/users?ok=' + encodeURIComponent('تم حذف المستخدم'));
});

module.exports = router;
