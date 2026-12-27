/**
 * يضيف بومبر (منتج حقيقي وصله صاحب العلامة) لقاعدة البيانات بشكل آمن ومتكرر بدون تكرار.
 * الحقائق المؤكدة فقط: الاسم، السعر 2500 ج.م، المقاسات M–3XL، الألوان أسود/أبيض/موف.
 * الخامة والبلد والغسيل تفضل فاضية (NULL) لحد ما صاحب العلامة يقولها.
 */
const path = require('path');
const Database = require('better-sqlite3');

const DB = process.argv[2] || path.join(__dirname, '..', 'data', 'samra.db');
const db = new Database(DB);
db.pragma('foreign_keys = ON');

const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

function ensureColor(name_ar, name_en, hex, code, sort) {
  const row = db.prepare('SELECT id FROM colors WHERE name_ar = ?').get(name_ar);
  if (row) return row.id;
  const r = db.prepare('INSERT INTO colors (name_ar, name_en, hex, sort_order, code) VALUES (?,?,?,?,?)')
    .run(name_ar, name_en, hex, sort, code);
  return r.lastInsertRowid;
}

const black = db.prepare("SELECT id FROM colors WHERE name_ar = 'أسود'").get().id;
const white = ensureColor('أبيض', 'white', '#E9E7E3', 'WHT', 5);
const mauve = ensureColor('موف', 'mauve', '#6A6591', 'MVV', 6);

const cat = db.prepare("SELECT id FROM categories WHERE slug = 'jackets'").get().id;

const DESC = 'بومبر بسحّاب كامل، بياقة وأكمام مضلّعة، وجيبين جانبيين. متوفر بخمس مقاسات (M، L، XL، 2XL، 3XL) وبثلاث ألوان: أسود، أبيض، موف.';
const SHORT = 'بومبر بسحّاب كامل وياقة مضلّعة — أسود، أبيض، موف.';

let prod = db.prepare("SELECT id FROM products WHERE slug = 'bomber'").get();
if (prod) {
  db.prepare(`UPDATE products SET name_ar=?, short_desc=?, description=?, category_id=?, price=?,
              material=NULL, care=NULL, origin_country=NULL, is_active=1, is_new=1, updated_at=? WHERE id=?`)
    .run('بومبر', SHORT, DESC, cat, 250000, now, prod.id);
  console.log('updated existing product id', prod.id);
} else {
  const r = db.prepare(`INSERT INTO products (sku, slug, name_ar, name_en, short_desc, description, material, care, origin_country,
      category_id, price, compare_price, cost_price, is_active, is_featured, is_new, views_count, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run('SAMRA-BOMB-01', 'bomber', 'بومبر', 'BOMBER', SHORT, DESC, null, null, null, cat, 250000, null, 0, 1, 0, 1, 0, now, now);
  prod = { id: r.lastInsertRowid };
  console.log('inserted product id', prod.id);
}
const pid = prod.id;

const colours = [[black, 'BLK'], [white, 'WHT'], [mauve, 'MVV']];
const sizes = db.prepare('SELECT id, name FROM sizes ORDER BY sort_order').all().filter(s => s.name !== 'S');
const vIns = db.prepare(`INSERT INTO product_variants (product_id, color_id, size_id, sku, stock_qty, reserved_qty, low_stock_alert, is_active, created_at, updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?)`);
let vAdded = 0;
for (const [cid, code] of colours) {
  for (const s of sizes) {
    const exists = db.prepare('SELECT id FROM product_variants WHERE product_id=? AND color_id=? AND size_id=?').get(pid, cid, s.id);
    if (exists) continue;
    vIns.run(pid, cid, s.id, `SAMRA-BOMB-${code}-${s.name}`, 5, 0, 2, 1, now, now);
    vAdded++;
  }
}

const imgs = [
  ['/img/products/bomber-black.webp', 'بومبر — أسود', 0, black],
  ['/img/products/bomber-white.webp', 'بومبر — أبيض', 1, white],
  ['/img/products/bomber-purple.webp', 'بومبر — موف', 2, mauve],
];
let iAdded = 0;
for (const [p, alt, sort, cid] of imgs) {
  const ex = db.prepare('SELECT id FROM product_images WHERE product_id=? AND path=?').get(pid, p);
  if (ex) continue;
  db.prepare('INSERT INTO product_images (product_id, path, alt, sort_order, color_id, created_at) VALUES (?,?,?,?,?,?)')
    .run(pid, p, alt, sort, cid, now);
  iAdded++;
}

console.log(JSON.stringify({
  db: DB, product_id: pid,
  colours: { black, white, mauve },
  variants_added: vAdded,
  images_added: iAdded,
  total_variants: db.prepare('SELECT COUNT(*) n FROM product_variants WHERE product_id=?').get(pid).n,
  total_images: db.prepare('SELECT COUNT(*) n FROM product_images WHERE product_id=?').get(pid).n,
  sizes: sizes.map(s => s.name),
  material: db.prepare('SELECT material, care, origin_country, price FROM products WHERE id=?').get(pid),
}, null, 1));
db.close();
