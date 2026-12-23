const { db } = require('../db');

const ARABIC = /[\u0600-\u06FF]/;

/** SKU must be latin/uppercase: BLK, NVY-01, SM-SWT-003 ... */
function cleanSku(v, max = 40) {
  const raw = String(v == null ? '' : v).trim().toUpperCase();
  if (!raw) return '';
  return raw.replace(/[^A-Z0-9\-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, max);
}
function hasArabic(v) { return ARABIC.test(String(v == null ? '' : v)); }

/** short latin code for a colour: stored code, else 3 letters of the english name, else C<id> */
function colorCode(color) {
  if (!color) return 'DEF';
  if (color.code) return cleanSku(color.code, 6) || 'DEF';
  const en = cleanSku(color.name_en || '', 3);
  if (en) return en;
  return 'C' + String(color.id || 0);
}
function categoryCode(category) {
  if (!category) return 'GEN';
  const en = String(category.name_en || category.slug || '').toUpperCase().replace(/[^A-Z]/g, '');
  return (en.slice(0, 3) || 'GEN');
}

/**
 * Gives every product a latin SKU and every variant "<product-sku>-<COLOR>-<SIZE>".
 * Runs after create/update/import so the panel, the storefront, print and CSV all share one code.
 */
function ensureSkus(productId) {
  const p = db.prepare('SELECT p.*, c.name_en AS cat_en, c.slug AS cat_slug FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?').get(productId);
  if (!p) return null;
  let base = cleanSku(p.sku, 40);
  if (!base) base = `SM-${categoryCode({ name_en: p.cat_en, slug: p.cat_slug })}-${String(p.id).padStart(3, '0')}`;
  if (base !== p.sku) db.prepare("UPDATE products SET sku = ?, updated_at = datetime('now') WHERE id = ?").run(base, p.id);
  const variants = db.prepare(`SELECT v.*, c.name_ar AS cname, c.name_en AS cen, c.code AS color_code, c.hex, s.name AS size
    FROM product_variants v LEFT JOIN colors c ON c.id = v.color_id LEFT JOIN sizes s ON s.id = v.size_id
    WHERE v.product_id = ?`).all(p.id);
  for (const v of variants) {
    const cc = colorCode({ code: v.color_code, name_en: v.cen, id: v.color_id, name_ar: v.cname });
    const parts = [base];
    if (v.color_id) parts.push(cc);
    if (v.size) parts.push(cleanSku(v.size, 6));
    const want = parts.join('-').slice(0, 60);
    if (!v.sku || hasArabic(v.sku) || v.sku !== want) db.prepare("UPDATE product_variants SET sku = ? WHERE id = ?").run(want, v.id);
  }
  return base;
}
module.exports = { cleanSku, hasArabic, colorCode, categoryCode, ensureSkus };
