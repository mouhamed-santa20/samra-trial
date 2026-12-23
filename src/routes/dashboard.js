const express = require('express');
const { db, settingsGet } = require('../db');
const { requireAuth } = require('../lib/auth');
const { OPEN_STATUSES } = require('../lib/fmt');
const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const today = res.locals.today;
  const monthStart = today.slice(0, 7) + '-01';
  const counts = {};
  for (const s of res.locals.STATUS_ORDER) counts[s] = 0;
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status').all()) counts[r.status] = r.n;

  const VOID = `('cancelled','returned','delivery_failed')`;
  const todayAgg = db.prepare(`SELECT COUNT(*) n,
      IFNULL(SUM(CASE WHEN status NOT IN ${VOID} THEN total ELSE 0 END),0) sum,
      IFNULL(SUM(CASE WHEN status IN ${VOID} THEN 1 ELSE 0 END),0) voided
      FROM orders WHERE date(created_at) = date(?)`).get(today);
  const monthAgg = db.prepare(`SELECT COUNT(*) n, IFNULL(SUM(CASE WHEN status='delivered' THEN total ELSE 0 END),0) delivered,
      IFNULL(SUM(CASE WHEN status NOT IN ('cancelled','returned','delivery_failed') THEN total ELSE 0 END),0) gross,
      IFNULL(SUM(CASE WHEN status IN ('cancelled','returned','delivery_failed') THEN 1 ELSE 0 END),0) voided_count
      FROM orders WHERE date(created_at) >= date(?)`).get(monthStart);
  const openCount = db.prepare(`SELECT COUNT(*) n FROM orders WHERE status IN (${OPEN_STATUSES.map(() => '?').join(',')})`).get(...OPEN_STATUSES).n;

  const lowStock = db.prepare(`
    SELECT pv.id, pv.stock_qty, pv.reserved_qty, pv.low_stock_alert, p.name_ar, p.id AS product_id,
           c.name_ar AS color, s.name AS size
    FROM product_variants pv
    JOIN products p ON p.id = pv.product_id
    LEFT JOIN colors c ON c.id = pv.color_id
    LEFT JOIN sizes s ON s.id = pv.size_id
    WHERE p.deleted_at IS NULL AND p.is_active = 1 AND pv.is_active = 1
      AND (pv.stock_qty - pv.reserved_qty) <= pv.low_stock_alert
    ORDER BY (pv.stock_qty - pv.reserved_qty) ASC, p.name_ar ASC LIMIT 8`).all();

  const recent = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 7').all();
  // cancelled / returned / delivery_failed orders are money that never came in: keep them out of the chart
  const series = db.prepare(`SELECT date(created_at) d, COUNT(*) n, IFNULL(SUM(total),0) s FROM orders
      WHERE date(created_at) >= date(?) AND status NOT IN ('cancelled','returned','delivery_failed')
      GROUP BY d ORDER BY d`).all(res.locals.addDays(today, -13));
  const voidedSeries = db.prepare(`SELECT COUNT(*) n FROM orders
      WHERE date(created_at) >= date(?) AND status IN ('cancelled','returned','delivery_failed')`)
    .get(res.locals.addDays(today, -13)).n;
  const byDay = [];
  for (let i = 13; i >= 0; i--) {
    const d = res.locals.addDays(today, -i);
    const hit = series.find(x => x.d === d);
    byDay.push({ d, n: hit ? hit.n : 0, s: hit ? hit.s : 0 });
  }
  const maxS = Math.max(1, ...byDay.map(x => x.s));
  res.render('dashboard', {
    title: 'الرئيسية', counts, todayAgg, monthAgg, openCount, lowStock, recent, byDay, maxS, voidedSeries,
    stats: {
      products: db.prepare('SELECT COUNT(*) n FROM products WHERE deleted_at IS NULL').get().n,
      customers: db.prepare('SELECT COUNT(*) n FROM customers').get().n,
    },
  });
});

module.exports = router;
