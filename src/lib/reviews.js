/**
 * تقييمات العملاء: كل تقييم لازم وراءه طلب حقيقي بحالة «تم التسليم».
 * مفيش أي تقييم بيتكتب من عندنا، ومفيش تقييم بيظهر قبل موافقة صاحب البراند.
 */
const crypto = require('crypto');
const { db, settingsGet } = require('../db');

const ANON_NAME = 'عميل SAMRA';
const DAY_MS = 24 * 60 * 60 * 1000;

function newToken() {
  return crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, '').slice(0, 8);
}

function ensureReviewToken(order) {
  if (order.review_token) return order.review_token;
  let token = newToken();
  for (let i = 0; i < 5; i++) {
    const clash = db.prepare('SELECT 1 FROM orders WHERE review_token = ?').get(token);
    if (!clash) break;
    token = newToken();
  }
  db.prepare("UPDATE orders SET review_token = ?, review_requested_at = COALESCE(review_requested_at, datetime('now')), updated_at = datetime('now') WHERE id = ?")
    .run(token, order.id);
  return token;
}

function siteBase() {
  return String(settingsGet('site_url', '') || '').replace(/\/+$/, '');
}

function reviewUrl(token, req) {
  const base = siteBase();
  if (base) return base + '/review/' + token;
  const proto = (req && (req.secure || req.get('x-forwarded-proto') === 'https')) ? 'https' : 'http';
  const host = req ? req.get('host') : 'localhost';
  return proto + '://' + host + '/review/' + token;
}

function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  return d.startsWith('0') ? '20' + d.slice(1) : d;
}

function waReviewLink(order, token, req) {
  const url = reviewUrl(token, req);
  const msg = 'شكرًا لطلبك من SAMRA 🌿\n'
    + 'طلبك ' + order.order_number + ' اتسلّم. رأيك بيهمنا — دقيقة واحدة:\n'
    + url;
  return 'https://wa.me/' + waNumber(order.customer_phone) + '?text=' + encodeURIComponent(msg);
}

/** أول منتج في الطلب — بيتعرض في صفحة التقييم كعنوان */
function orderProducts(orderId) {
  return db.prepare(`SELECT DISTINCT p.id, p.slug, p.name_ar,
      (SELECT i.path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS img
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ? ORDER BY p.id`).all(orderId);
}

function deliveredAt(order) {
  return order.delivered_at || null;
}

/** الطلبات المسلّمة من أكتر من ٢٤ ساعة واللي لسه مطلبهاش تقييم */
function dueForReview(limit = 50) {
  return db.prepare(`SELECT o.* FROM orders o
    WHERE o.status = 'delivered' AND o.review_token IS NULL
      AND o.delivered_at IS NOT NULL
      AND datetime(o.delivered_at) <= datetime('now', '-24 hours')
    ORDER BY o.delivered_at ASC LIMIT ?`).all(limit);
}

/** بينشئ طلبات التقييم المستحقة (بيتنده من المؤقت ومن اللوحة) */
function queueDueReviewRequests() {
  const rows = dueForReview();
  let n = 0;
  for (const o of rows) {
    ensureReviewToken(o);
    db.prepare("UPDATE orders SET review_requested_at = datetime('now') WHERE id = ?").run(o.id);
    n++;
  }
  return n;
}

/** الطلبات اللي مستنية تبعتلها لينك التقييم (اتعملها توكن ومتبعتتش) */
function pendingReviewSends(limit = 50) {
  return db.prepare(`SELECT * FROM orders
    WHERE status = 'delivered' AND review_token IS NOT NULL
      AND review_submitted_at IS NULL AND review_sent_at IS NULL
    ORDER BY review_requested_at ASC LIMIT ?`).all(limit);
}

function ratingOf(productId) {
  const r = db.prepare("SELECT COUNT(*) n, AVG(rating) avg FROM reviews WHERE product_id = ? AND status = 'published'").get(productId);
  return { count: r.n || 0, avg: r.n ? Math.round(r.avg * 10) / 10 : 0 };
}

function displayName(review) {
  return review.show_name ? review.author_name : ANON_NAME;
}

module.exports = {
  ANON_NAME, DAY_MS, ensureReviewToken, reviewUrl, waReviewLink, orderProducts,
  dueForReview, queueDueReviewRequests, pendingReviewSends, ratingOf, displayName, waNumber,
};
