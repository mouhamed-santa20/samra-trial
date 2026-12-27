const express = require('express');
const { db, audit, settingsAll } = require('../db');
const { payInfo } = require('../lib/pay');
const { buildXlsx } = require('../lib/xlsx');
const { requireArea } = require('../lib/auth');
const { applyStatusChange, refreshCustomerStats } = require('../lib/orders');
const { str, int } = require('../lib/validate');
const { parseMoney } = require('../lib/fmt');

const { createOrder } = require('../lib/orders');
const { toCsv } = require('../lib/csv');
const router = express.Router();

function buildFilters(qs) {
  const where = ['1=1'];
  const args = [];
  const q = str(qs.q, 60);
  if (q) { where.push('(o.order_number LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (qs.status && qs.status !== 'all') { where.push('o.status = ?'); args.push(qs.status); }
  if (qs.from) { where.push('date(o.created_at) >= date(?)'); args.push(qs.from); }
  if (qs.to) { where.push('date(o.created_at) <= date(?)'); args.push(qs.to); }
  if (qs.confirm === 'pending') { where.push("o.confirm_state = 'pending'"); }
  else if (qs.confirm === 'change') { where.push("o.confirm_state = 'change_requested'"); }
  return { w: where.join(' AND '), args };
}

router.get('/orders', requireArea('orders'), (req, res) => {
  const { w, args } = buildFilters(req.query);
  const page = Math.max(1, int(req.query.page, 1));
  const per = 25;
  const total = db.prepare(`SELECT COUNT(*) n FROM orders o WHERE ${w}`).get(...args).n;
  const rows = db.prepare(`SELECT o.*, (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) items
    FROM orders o WHERE ${w} ORDER BY o.id DESC LIMIT ? OFFSET ?`).all(...args, per, (page - 1) * per);
  const counts = { all: db.prepare('SELECT COUNT(*) n FROM orders').get().n };
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status').all()) counts[r.status] = r.n;
  counts.confirm_pending = db.prepare("SELECT COUNT(*) n FROM orders WHERE confirm_state = 'pending'").get().n;
  counts.confirm_change = db.prepare("SELECT COUNT(*) n FROM orders WHERE confirm_state = 'change_requested'").get().n;
  const sum = db.prepare(`SELECT IFNULL(SUM(total),0) s FROM orders o WHERE ${w}`).get(...args).s;
  res.render('orders/list', { title: 'الطلبات', rows, total, page, per, pages: Math.max(1, Math.ceil(total / per)), counts, sum });
});

/* ---------- manual order (phone / WhatsApp orders) ---------- */
function variantOptions() {
  return db.prepare(`SELECT v.id, v.stock_qty, v.reserved_qty, v.price_override, v.sku, p.name_ar, p.price,
      c.name_ar AS color, s.name AS size
    FROM product_variants v JOIN products p ON p.id = v.product_id
    LEFT JOIN colors c ON c.id = v.color_id LEFT JOIN sizes s ON s.id = v.size_id
    WHERE v.is_active = 1 AND p.is_active = 1 AND p.deleted_at IS NULL
    ORDER BY p.name_ar, c.sort_order, s.sort_order`).all()
    .map(v => ({ ...v, avail: v.stock_qty - v.reserved_qty, unit_price: v.price_override || v.price }));
}

router.get('/orders/new', requireArea('orders'), (req, res) => {
  res.render('orders/new', {
    title: 'طلب جديد (تليفون / واتساب)', variants: variantOptions(),
    pay: payInfo(settingsAll()),
    govs: db.prepare('SELECT * FROM governorates WHERE is_active = 1 ORDER BY sort_order').all(),
  });
});

router.post('/orders/new', requireArea('orders'), (req, res) => {
  const variants = variantOptions();
  const byId = new Map(variants.map(v => [String(v.id), v]));
  const lines = [];
  const ids = [].concat(req.body.variant_id || []);
  const qtys = [].concat(req.body.qty || []);
  ids.forEach((id, i) => {
    const qty = int(qtys[i], 0);
    const v = byId.get(String(id));
    if (!v || qty <= 0) return;
    if (v.avail < qty) return;
    lines.push({ v, qty });
  });
  const name = str(req.body.customer_name, 120);
  const phone = require('../lib/validate').normalizePhone(req.body.customer_phone);
  const gov = req.body.governorate_id ? db.prepare('SELECT * FROM governorates WHERE id = ?').get(int(req.body.governorate_id)) : null;
  if (!lines.length || !name || !phone || !gov) {
    return res.redirect('/admin/orders/new?err=' + encodeURIComponent('لازم عميل ومحافظة ومنتج واحد على الأقل بكمية متاحة'));
  }
  const subtotal = lines.reduce((s, l) => s + l.qty * l.v.unit_price, 0);
  const discount = parseMoney(req.body.discount);
  const shipping = req.body.shipping_total === '' || req.body.shipping_total == null ? gov.shipping_cost : parseMoney(req.body.shipping_total);
  const items = lines.map(l => ({
    variant_id: l.v.id, product_id: null, product_name: l.v.name_ar,
    variant_label: [l.v.color, l.v.size].filter(Boolean).join(' · '), sku: l.v.sku,
    qty: l.qty, unit_price: l.v.unit_price, unit_cost: 0,
  }));
  // product ids + real costs
  for (const it of items) {
    const row = db.prepare(`SELECT p.id AS pid, p.cost_price, v.cost_override FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`).get(it.variant_id);
    it.product_id = row.pid;
    it.unit_cost = row.cost_override || row.cost_price || 0;
  }
  const id = createOrder({
    customer_name: name, customer_phone: phone, governorate_id: gov.id, governorate_name: gov.name_ar,
    city: str(req.body.city, 80), address: str(req.body.address, 400), notes_customer: str(req.body.notes_customer, 400),
    payment_method: payInfo(settingsAll()).methods.includes(req.body.payment_method) ? req.body.payment_method : 'cod',
    subtotal, discount_total: discount, shipping_total: shipping, shipping_cost_actual: Math.round(gov.shipping_cost * 0.75),
    total: subtotal - discount + shipping, items, source: 'manual',
  }, { user: req.user });
  if (req.body.mark_confirmed) applyStatusChange(id, 'confirmed', { user: req.user, note: 'تأكيد عند الإنشاء' });
  audit(req.user, 'create', 'order', id, 'طلب يدوي');
  res.redirect('/admin/orders/' + id + '?ok=' + encodeURIComponent('تم إنشاء الطلب'));
});

router.get('/orders/export.xlsx', requireArea('orders'), (req, res) => {
  const { w, args } = buildFilters(req.query);
  const rows = db.prepare(`SELECT o.*, (SELECT GROUP_CONCAT(product_name || ' ×' || qty, ' | ') FROM order_items i WHERE i.order_id = o.id) items
    FROM orders o WHERE ${w} ORDER BY o.id DESC`).all(...args);
  const data = [['رقم الطلب', 'التاريخ', 'الحالة', 'العميل', 'الهاتف', 'المحافظة', 'المنطقة', 'العنوان', 'المنتجات', 'الإجمالي', 'الخصم', 'الشحن', 'شركة الشحن', 'رقم التتبع']];
  for (const o of rows) {
    data.push([o.order_number, o.created_at, (res.locals.STATUS[o.status] || {}).ar || o.status, o.customer_name, o.customer_phone,
      o.governorate_name || '', o.city || '', o.address || '', o.items || '', Number((o.total / 100).toFixed(2)),
      Number((o.discount_total / 100).toFixed(2)), Number((o.shipping_total / 100).toFixed(2)), o.shipping_company || '', o.tracking_number || '']);
  }
  const buf = buildXlsx({ sheetName: 'الطلبات', rows: data });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="samra-orders-${res.locals.today}.xlsx"`);
  res.send(buf);
});

router.get('/orders/export.csv', requireArea('orders'), (req, res) => {
  const { w, args } = buildFilters(req.query);
  const rows = db.prepare(`SELECT o.*, (SELECT GROUP_CONCAT(product_name || ' ×' || qty, ' | ') FROM order_items i WHERE i.order_id = o.id) items
    FROM orders o WHERE ${w} ORDER BY o.id DESC`).all(...args);
  const head = ['رقم الطلب', 'التاريخ', 'الحالة', 'العميل', 'الهاتف', 'المحافظة', 'العنوان', 'المنتجات', 'الإجمالي', 'الخصم', 'الشحن', 'شركة الشحن', 'رقم التتبع'];
  const lines = [head.join(',')];
  for (const o of rows) {
    const cell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    lines.push([o.order_number, o.created_at, (res.locals.STATUS[o.status] || {}).ar || o.status, o.customer_name, o.customer_phone,
      o.governorate_name || '', o.address || '', o.items || '', (o.total / 100).toFixed(2), (o.discount_total / 100).toFixed(2),
      (o.shipping_total / 100).toFixed(2), o.shipping_company || '', o.tracking_number || ''].map(cell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="samra-orders-${res.locals.today}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

function loadOrder(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return null;
  return {
    order,
    items: db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id),
    history: db.prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id').all(id),
    customer: order.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(order.customer_id) : null,
  };
}

router.get('/orders/:id', requireArea('orders'), (req, res) => {
  const data = loadOrder(int(req.params.id));
  if (!data) return res.status(404).render('error', { title: 'غير موجود', message: 'الطلب غير موجود', user: req.user });
  const o = data.order;
  const waText = [
    `أهلاً ${o.customer_name}، طلبك من سمرة رقم ${o.order_number} بإجمالي ${(o.total / 100).toLocaleString('en-EG')} ج.م.`,
    ...data.items.map(i => `• ${i.product_name}${i.variant_label ? ' (' + i.variant_label + ')' : ''} × ${i.qty}`),
    `حالة الطلب: ${(res.locals.STATUS[o.status] || {}).ar || o.status}`,
    o.shipping_company ? `الشحن: ${o.shipping_company} ${o.tracking_number || ''}` : null,
  ].filter(Boolean).join('\n');
  const rv = require('../lib/reviews');
  const reviewLink = o.review_token ? rv.reviewUrl(o.review_token, req) : null;
  const reviewWa = o.review_token ? rv.waReviewLink(o, o.review_token, req) : null;
  res.render('orders/detail', { title: `طلب ${data.order.order_number}`, waText, reviewLink, reviewWa, ...data });
});

router.get('/orders/:id/print', requireArea('orders'), (req, res) => {
  const data = loadOrder(int(req.params.id));
  if (!data) return res.status(404).send('not found');
  res.render('orders/print', { layout: false, ...data });
});

/* ---------- طلب تقييم من اللوحة ---------- */
router.post('/orders/:id/review-request', requireArea('orders'), (req, res) => {
  const id = int(req.params.id);
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o) return res.redirect('/admin/orders?err=' + encodeURIComponent('الطلب غير موجود'));
  if (o.status !== 'delivered') return res.redirect('/admin/orders/' + id + '?err=' + encodeURIComponent('طلب التقييم بيتاح بعد التسليم بس'));
  require('../lib/reviews').ensureReviewToken(o);
  audit(req.user, 'update', 'order', id, 'إنشاء لينك تقييم');
  res.redirect('/admin/orders/' + id + '?ok=' + encodeURIComponent('لينك التقييم جاهز — ابعته للعميل على واتساب'));
});

router.post('/orders/:id/review-send', requireArea('orders'), (req, res) => {
  const id = int(req.params.id);
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o || o.status !== 'delivered') return res.redirect('/admin/orders/' + id + '?err=' + encodeURIComponent('الطلب غير مسلّم'));
  const rv = require('../lib/reviews');
  const token = rv.ensureReviewToken(o);
  db.prepare("UPDATE orders SET review_sent_at = datetime('now') WHERE id = ?").run(id);
  audit(req.user, 'update', 'order', id, 'إرسال طلب تقييم');
  res.redirect(rv.waReviewLink(o, token, req));
});

router.post('/orders/:id/status', requireArea('orders'), (req, res) => {
  const id = int(req.params.id);
  const status = str(req.body.status, 30);
  const note = str(req.body.note, 300);
  const reason = str(req.body.reason, 300);
  try {
    applyStatusChange(id, status, { note, reason, user: req.user });
    audit(req.user, 'status', 'order', id, `${status} ${note}`);
    res.redirect(`/admin/orders/${id}?ok=` + encodeURIComponent('تم تحديث حالة الطلب'));
  } catch (e) {
    res.redirect(`/admin/orders/${id}?err=` + encodeURIComponent(e.message === 'insufficient stock' ? 'الكمية غير متاحة في المخزون لإعادة الحجز' : e.message));
  }
});

router.post('/orders/:id/tracking', requireArea('orders'), (req, res) => {
  const id = int(req.params.id);
  db.prepare(`UPDATE orders SET shipping_company=?, tracking_number=?, shipping_cost_actual=?, updated_at=datetime('now') WHERE id=?`)
    .run(str(req.body.shipping_company, 80) || null, str(req.body.tracking_number, 60) || null,
      req.body.shipping_cost_actual ? parseMoney(req.body.shipping_cost_actual) : 0, id);
  audit(req.user, 'tracking', 'order', id, req.body.tracking_number);
  res.redirect(`/admin/orders/${id}?ok=` + encodeURIComponent('تم حفظ بيانات الشحن'));
});

router.post('/orders/:id/notes', requireArea('orders'), (req, res) => {
  const id = int(req.params.id);
  db.prepare("UPDATE orders SET notes_internal=?, updated_at=datetime('now') WHERE id=?").run(str(req.body.notes_internal, 2000) || null, id);
  res.redirect(`/admin/orders/${id}?ok=` + encodeURIComponent('تم حفظ الملاحظات الداخلية'));
});

router.post('/orders/:id/shipping-total', requireArea('orders'), (req, res) => {
  const id = int(req.params.id);
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  const shipping = parseMoney(req.body.shipping_total);
  const total = o.subtotal - o.discount_total + shipping;
  db.prepare("UPDATE orders SET shipping_total=?, total=?, updated_at=datetime('now') WHERE id=?").run(shipping, total, id);
  res.redirect(`/admin/orders/${id}?ok=` + encodeURIComponent('تم تعديل قيمة الشحن على الطلب'));
});

/* ======================= CUSTOMERS ======================= */
router.get('/customers', requireArea('customers'), (req, res) => {
  const q = str(req.query.q, 60);
  const sort = str(req.query.sort, 20) || 'recent';
  const where = ['1=1'];
  const args = [];
  if (q) { where.push('(c.name LIKE ? OR c.phone LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  if (req.query.tag) { where.push('c.tag = ?'); args.push(req.query.tag); }
  const order = sort === 'spend' ? 'c.total_spent DESC' : sort === 'orders' ? 'c.orders_count DESC' : 'c.last_order_at DESC';
  const rows = db.prepare(`SELECT c.*, g.name_ar gov FROM customers c LEFT JOIN governorates g ON g.id = c.governorate_id
    WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 200`).all(...args);
  res.render('customers/list', { title: 'العملاء', rows, total: rows.length });
});

router.get('/customers/export.csv', requireArea('customers'), (req, res) => {
  const rows = db.prepare(`SELECT c.*, g.name_ar gov FROM customers c LEFT JOIN governorates g ON g.id = c.governorate_id ORDER BY c.id DESC`).all();
  const head = ['الاسم', 'الهاتف', 'المحافظة', 'المدينة', 'عدد الطلبات', 'طلبات مسلّمة', 'إجمالي المشتريات', 'التصنيف', 'موافقة تسويق', 'أول طلب', 'آخر طلب'];
  const lines = [head.join(',')];
  const cell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  for (const c of rows) lines.push([c.name, c.phone, c.gov || '', c.city || '', c.orders_count, c.delivered_count,
    (c.total_spent / 100).toFixed(2), c.tag || '', c.marketing_opt_in ? 'نعم' : 'لا', c.first_order_at || '', c.last_order_at || ''].map(cell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="samra-customers-${res.locals.today}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

router.get('/customers/:id', requireArea('customers'), (req, res) => {
  const id = int(req.params.id);
  const customer = db.prepare('SELECT c.*, g.name_ar gov FROM customers c LEFT JOIN governorates g ON g.id = c.governorate_id WHERE c.id = ?').get(id);
  if (!customer) return res.status(404).render('error', { title: 'غير موجود', message: 'العميل غير موجود', user: req.user });
  const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC').all(id);
  const agg = db.prepare(`SELECT
      SUM(CASE WHEN status='delivered' THEN 1 ELSE 0 END) delivered,
      SUM(CASE WHEN status IN ('cancelled') THEN 1 ELSE 0 END) cancelled,
      SUM(CASE WHEN status IN ('returned') THEN 1 ELSE 0 END) returned,
      SUM(CASE WHEN status NOT IN ('cancelled','returned','delivery_failed') THEN total ELSE 0 END) spent
    FROM orders WHERE customer_id = ?`).get(id);
  res.render('customers/detail', { title: customer.name, customer, orders, agg });
});

router.post('/customers/:id', requireArea('customers'), (req, res) => {
  const id = int(req.params.id);
  db.prepare(`UPDATE customers SET name=?, email=?, governorate_id=?, city=?, address=?, notes=?, tag=?, marketing_opt_in=?, updated_at=datetime('now') WHERE id=?`)
    .run(str(req.body.name, 120), str(req.body.email, 120) || null, int(req.body.governorate_id, 0) || null, str(req.body.city, 80) || null,
      str(req.body.address, 400) || null, str(req.body.notes, 1000) || null, str(req.body.tag, 20) || 'new', req.body.marketing_opt_in ? 1 : 0, id);
  refreshCustomerStats(id);
  res.redirect(`/admin/customers/${id}?ok=` + encodeURIComponent('تم حفظ بيانات العميل'));
});

module.exports = router;
