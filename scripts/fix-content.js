/**
 * محتوى صفحات الموقع + تصنيف المنتجات + ضبط الشحن.
 * بيشغّل مرة واحدة وبيعدّل اللي في الداتابيز مباشرة (مش بيمسح أي حاجة العميل كتبها من اللوحة غير السطور التجريبية).
 */
const { db, settingsSet } = require('../src/db');
const { ensureSkus } = require('../src/lib/sku');

function setPage(slug, html) {
  db.prepare("UPDATE pages SET body_html = ?, updated_at = datetime('now') WHERE slug = ?").run(html, slug);
}

/* سياسة الاستبدال: شيلنا سطور المراجعة التجريبية وكتبنا النص كامل */
setPage('returns', `
<p>الاستبدال أو الاسترجاع خلال <strong>١٤ يوم</strong> من يوم استلام الطلب.</p>
<p>الشرط الأساسي إن القطعة ما اتستخدمتش وبتيكتها الأصلية موجودة، ومعاها رقم الطلب.</p>
<p>لو القطعة فيها عيب من عندنا، إحنا اللي بنتحمّل شحن الاستبدال. لو الاستبدال بسبب تغيير المقاس أو الرأي، شحن الإرجاع على العميل.</p>
<p>للتواصل بخصوص استبدال أو مرتجع، كلّمنا على واتساب ورقم الطلب معاك، وهنرد عليك خلال يوم عمل.</p>
`.trim());

/* سياسة الشحن: من غير وعد بشحن مجاني لأنه موقوف حاليًا */
setPage('shipping', `
<p>بنشحن لكل محافظات مصر. سعر الشحن <strong>٨٠ جنيه</strong> لكل المحافظات، وبيظهر بوضوح في صفحة الطلب قبل التأكيد.</p>
<p>مدة التوصيل من ٢ لـ ٥ أيام عمل حسب المحافظة، وبتظهرلك في صفحة الدفع بعد ما تختار المحافظة.</p>
<p>الدفع عند الاستلام متاح لكل المحافظات، وكذلك التحويل على إنستاباي أو فودافون كاش قبل الشحن.</p>
`.trim());

/* دليل المقاسات: بدون مقاس S (مش موجود عندنا) + جدول البناطيل */
setPage('size-guide', `
<p>المقاسات بالمقارنة مع مقاسات الجسم بالسنتيمتر. المقاسات المتاحة من M لـ 3XL.</p>
<table class="size-table"><thead><tr><th>المقاس</th><th>الصدر</th><th>الطول</th></tr></thead><tbody>
<tr><td>M</td><td>94–98</td><td>68</td></tr><tr><td>L</td><td>100–104</td><td>70</td></tr>
<tr><td>XL</td><td>106–110</td><td>72</td></tr><tr><td>2XL</td><td>112–116</td><td>74</td></tr><tr><td>3XL</td><td>118–122</td><td>76</td></tr>
</tbody></table>
<p><strong>البناطيل</strong> — المقاس بالمقارنة مع محيط الوسط وطول الساق:</p>
<table class="size-table"><thead><tr><th>المقاس</th><th>الوسط (سم)</th><th>طول الساق (سم)</th></tr></thead><tbody>
<tr><td>M</td><td>76–80</td><td>100</td></tr><tr><td>L</td><td>81–86</td><td>102</td></tr>
<tr><td>XL</td><td>87–92</td><td>104</td></tr><tr><td>2XL</td><td>93–98</td><td>106</td></tr><tr><td>3XL</td><td>99–104</td><td>108</td></tr>
</tbody></table>
<p>لو بين مقاسين، خد الأكبر للقصّات الواسعة. أي سؤال عن المقاس، كلّمنا على واتساب قبل ما تطلب.</p>
`.trim());

/* تصنيف: البلوفير مكانها سويت شيرت مش بولو */
const knit = db.prepare("SELECT id FROM categories WHERE slug = 'sweatshirts'").get();
const polo = db.prepare("SELECT id FROM categories WHERE slug = 'polo-shirts'").get();
if (knit && polo) {
  db.prepare("UPDATE products SET category_id = ? WHERE category_id = ? AND name_ar LIKE '%بلوفر%'").run(knit.id, polo.id);
}

/* الشحن المجاني موقوف لحد قرار صاحب البراند */
settingsSet('free_shipping_threshold', 0);
if (db.prepare("SELECT 1 FROM settings WHERE key = 'courier_cost_default'").get() === undefined) {
  settingsSet('courier_cost_default', 0);
}

/* أكواد إنجليزية لكل منتج ومتغير */
for (const r of db.prepare('SELECT id FROM products WHERE deleted_at IS NULL').all()) ensureSkus(r.id);

/* مناطق كل محافظة: المحافظة نفسها + مراكزها المسجلة عند صاحب البراند */
for (const g of db.prepare('SELECT id, name_ar FROM governorates').all()) {
  db.prepare('INSERT OR IGNORE INTO governorate_areas (governorate_id, name_ar) VALUES (?,?)').run(g.id, g.name_ar);
}

console.log('content fixed');
