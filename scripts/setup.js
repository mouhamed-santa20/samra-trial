/**
 * First-run setup: baseline lookups, settings defaults and the owner account.
 * Safe to re-run: it only fills what is missing.
 * Nothing here is catalog data — products, prices and categories are managed from the panel.
 */
const crypto = require('crypto');
const { db, migrate, settingsSet } = require('../src/db');
const { hashPassword } = require('../src/lib/auth');

migrate();

const GOVS = [
  ['القاهرة', 'Cairo', 80], ['الجيزة', 'Giza', 80], ['القليوبية', 'Qalyubia', 80], ['الإسكندرية', 'Alexandria', 80],
  ['الدقهلية', 'Dakahlia', 80], ['الغربية', 'Gharbia', 80], ['المنوفية', 'Menoufia', 80], ['الشرقية', 'Sharqia', 80],
  ['البحيرة', 'Beheira', 80], ['كفر الشيخ', 'Kafr El Sheikh', 80], ['دمياط', 'Damietta', 80], ['بورسعيد', 'Port Said', 80],
  ['الإسماعيلية', 'Ismailia', 80], ['السويس', 'Suez', 80], ['الفيوم', 'Fayoum', 80], ['بني سويف', 'Beni Suef', 80],
  ['المنيا', 'Minya', 80], ['أسيوط', 'Assiut', 80], ['سوهاج', 'Sohag', 80], ['قنا', 'Qena', 80],
  ['الأقصر', 'Luxor', 80], ['أسوان', 'Aswan', 80], ['البحر الأحمر', 'Red Sea', 80], ['مطروح', 'Matrouh', 80],
  ['الوادي الجديد', 'New Valley', 80], ['شمال سيناء', 'North Sinai', 80], ['جنوب سيناء', 'South Sinai', 80],
];
// flat 80 EGP base for every governorate; the owner can price each one from the panel
if (db.prepare('SELECT COUNT(*) n FROM governorates').get().n === 0) {
  const ins = db.prepare('INSERT INTO governorates (name_ar, name_en, shipping_cost, delivery_days_min, delivery_days_max, sort_order) VALUES (?,?,?,?,?,?)');
  db.transaction(() => GOVS.forEach((g, i) => ins.run(g[0], g[1], g[2] * 100, 2, 4, i)))();
  console.log('seeded governorates:', GOVS.length);
}

if (db.prepare('SELECT COUNT(*) n FROM sizes').get().n === 0) {
  const ins = db.prepare('INSERT INTO sizes (name, sort_order) VALUES (?,?)');
  ['M', 'L', 'XL', '2XL', '3XL'].forEach((s, i) => ins.run(s, i));
  console.log('seeded sizes');
}

const defaults = {
  store_name_ar: 'سمرة', store_name_en: 'SAMRA', tagline: 'هدوم. تدوم.',
  phone: '+201015373674', whatsapp: '201015373674', email: '',
  address: 'أبو زعبل — القليوبية',
  facebook: 'https://www.facebook.com/samra.official.eg',
  instagram: 'https://www.instagram.com/samra.official.eg/',
  tiktok: 'https://www.tiktok.com/@samra5854',
  telegram: 'https://t.me/SAMRA_EGYPT',
  whatsapp_channel: 'https://whatsapp.com/channel/0029VbAFcodDTkK5Q4XmbI1m',
  free_shipping_threshold: 0,
  shipping_note: 'الشحن لكل محافظات مصر خلال ٢–٥ أيام عمل',
  return_policy_note: 'الاستبدال والاسترجاع خلال ١٤ يوم بشرط عدم الاستخدام',
  stock_policy_note: 'الحجز عند إنشاء الطلب · الخصم النهائي عند التسليم · الإرجاع عند الإلغاء أو فشل التسليم',
  ga4_id: '', meta_pixel_id: '',
  instapay_handle: '', vodafone_cash_number: '',
  payment_note: '',
  hours_note: 'يوميًا من ١٢ الظهر لـ١٢ بالليل',
  map_url: '',
  site_url: 'https://samraegypt.com',
};
for (const [k, v] of Object.entries(defaults)) {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(k)) continue;
  settingsSet(k, v);
}

if (db.prepare('SELECT COUNT(*) n FROM users').get().n === 0) {
  const email = (process.env.SAMRA_OWNER_EMAIL || 'owner@samra.local').toLowerCase();
  const pw = process.env.SAMRA_OWNER_PASSWORD || crypto.randomBytes(9).toString('base64url');
  db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)')
    .run('صاحب العلامة', email, hashPassword(pw), 'owner');
  console.log('owner created:', email);
  if (!process.env.SAMRA_OWNER_PASSWORD) console.log('generated password:', pw);
}
/* ---- static pages (editable content, seeded once) ---- */
const STORY = [
  'بعض الحكايات لا تنتهي برحيل أصحابها.. بل تبدأ من جديد على أيدي من يحملون إرثهم.',
  'في عام 1995، وضع والدي رحمه الله أول حجر في حكاية «سمره».. لم يكن مجرد بداية تجارة، بل كان تأسيس اسم صنعه بجهده، وترك به أثرًا في قلوب من عرفوه.',
  'ومع مرور السنين، أصبح الاسم حكاية نفخر بها، وذكرى لا تغيب.',
  'واليوم، نحمل الراية ونكمل الطريق تحت اسم SAMRA.. وفاءً لمن بدأ، وإيمانًا بأن الأسماء العظيمة لا ترحل برحيل أصحابها.',
];
const PAGES = [
  ['about', 'عن سمرة', `<div class="story">${STORY.map(p => `<p>${p}</p>`).join('')}</div>
<p>سمرة شركة ملابس أسسها الحاج اسماعيل عبده اسماعيل ابوجبل سنة 1995، وفضلت شغل عيلة في تجارة الملابس بجودة عالية وسعر مناسب.</p>
<p>نؤمن أن الأناقة مش مجرد مظهر.. لكنها اختيار يعكس شخصيتك وثقتك بنفسك. أهلاً بيك في سمرة، وجهتك لاكتشاف أحدث موديلات الملابس الرجالي وأحدث الإصدارات والعروض. الشحن لجميع محافظات مصر. المكان: أبو زعبل — القليوبية، جنب سمرة كيدز للأطفال وعيادة الدكتور سليم قاسم.</p>`],
  ['contact', 'اتصل بنا', `<p>واتساب واتصال: <a href="tel:{{phone}}" dir="ltr">{{phone}}</a> · <a href="{{whatsapp}}" target="_blank" rel="noopener">واتساب</a></p>
<p>فيسبوك: <a href="{{facebook}}" target="_blank" rel="noopener">SAMRA</a> · إنستجرام: <a href="{{instagram}}" target="_blank" rel="noopener">samra.official.eg</a></p>
<p>المكان: أبو زعبل — القليوبية، جنب سمرة كيدز للأطفال وعيادة الدكتور سليم قاسم.</p>
<h3>طرق الدفع</h3>
<p>{{pay_line}}.</p>
<p>{{pay_transfer}}</p>`],
  ['shipping', 'سياسة الشحن والتوصيل', `<p>بنشحن لكل محافظات مصر. مدة التوصيل من ٢ لـ ٥ أيام عمل حسب المحافظة، وتكلفة الشحن بتظهر بوضوح قبل تأكيد الطلب.</p><p>لو طلبك فوق الحد المعلن، الشحن مجاني.</p>`],
  ['returns', 'سياسة الاستبدال والاسترجاع', `<p>الاستبدال أو الاسترجاع خلال ١٤ يوم من الاستلام، بشرط إن القطعة ما اتستخدمتش وبتيكتها الأصلية موجودة.</p><p>للتواصل بخصوص استبدال أو مرتجع، كلّمنا على واتساب ورقم الطلب معاك.</p>`],
  ['privacy', 'سياسة الخصوصية', `<p>بنجمع بيانات التواصل والعنوان بس عشان ننفّذ الطلب ونتواصل معاك بخصوصه. مش بنشارك بياناتك مع أي طرف تالت غير شركة الشحن.</p><p>لو وافقت على رسائل تسويقية، تقدر توقفها في أي وقت.</p>`],
  ['terms', 'الشروط والأحكام', `<p>الأسعار بالجنيه المصري وشاملة الضريبة إن وجدت. الطلب بيتأكد بعد التواصل معاك على الهاتف.</p><p>بنحتفظ بحق إلغاء أي طلب لو المنتج نفد من المخزون، وبنرجّع أي مبلغ مدفوع بالكامل.</p>`],
  ['size-guide', 'دليل المقاسات', `<p>المقاسات بالمقارنة مع مقاسات الجسم بالسنتيمتر:</p>
<table class="size-table"><thead><tr><th>المقاس</th><th>الصدر</th><th>الطول</th></tr></thead><tbody>
<tr><td>M</td><td>94–98</td><td>68</td></tr><tr><td>L</td><td>100–104</td><td>70</td></tr>
<tr><td>XL</td><td>106–110</td><td>72</td></tr><tr><td>2XL</td><td>112–116</td><td>74</td></tr><tr><td>3XL</td><td>118–122</td><td>76</td></tr>
</tbody></table><p>لو بين مقاسين، خد الأكبر للقصّات الواسعة.</p>`],
  ['faq', 'الأسئلة الشائعة', `<h3>الشحن بياخد قد إيه؟</h3><p>من ٢ لـ ٥ أيام عمل حسب المحافظة.</p>
<h3>أقدر أدفع إزاي؟</h3><p>{{pay_line}}. {{pay_transfer}}</p>
<h3>المقاس مش مناسب، أعمل إيه؟</h3><p>الاستبدال خلال ١٤ يوم بشرط عدم الاستخدام.</p>`],
];
const insPage = db.prepare('INSERT OR IGNORE INTO pages (slug, title_ar, body_html, is_published) VALUES (?,?,?,1)');
PAGES.forEach(([slug, title, body]) => insPage.run(slug, title, body));

console.log('setup done');
