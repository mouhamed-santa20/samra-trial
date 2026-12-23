const STATUS = {
  new: { ar: 'جديد', cls: 'new' },
  confirmed: { ar: 'تم التأكيد', cls: 'confirmed' },
  preparing: { ar: 'قيد التجهيز', cls: 'preparing' },
  shipped: { ar: 'تم الشحن', cls: 'shipped' },
  out_for_delivery: { ar: 'خرج للتوصيل', cls: 'out' },
  delivered: { ar: 'تم التسليم', cls: 'delivered' },
  cancelled: { ar: 'ملغي', cls: 'cancelled' },
  returned: { ar: 'مرتجع', cls: 'returned' },
  delivery_failed: { ar: 'فشل التسليم', cls: 'failed' },
};
const STATUS_ORDER = ['new', 'confirmed', 'preparing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'returned', 'delivery_failed'];
const OPEN_STATUSES = ['new', 'confirmed', 'preparing', 'shipped', 'out_for_delivery'];

function money(p, opts = {}) {
  const n = Number(p || 0) / 100;
  const s = n.toLocaleString('en-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return opts.plain ? s : `${s} ج.م`;
}
function parseMoney(v) {
  if (v === null || v === undefined || v === '') return 0;
  const cleaned = String(v).replace(/[^\d.\-]/g, '');
  const n = parseFloat(cleaned);
  if (!isFinite(n)) return 0;
  return Math.round(n * 100);
}
const TZ = 'Africa/Cairo';
function fmtDate(ts, withTime = true) {
  if (!ts) return '—';
  const d = new Date(String(ts).replace(' ', 'T') + (String(ts).includes('T') ? '' : 'Z'));
  if (isNaN(d)) return String(ts);
  const opts = withTime
    ? { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
    : { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' };
  const parts = new Intl.DateTimeFormat('en-GB', opts).formatToParts(d);
  const g = k => (parts.find(p => p.type === k) || {}).value || '';
  const date = `${g('day')}/${g('month')}/${g('year')}`;
  const txt = withTime ? `${date} · ${g('hour')}:${g('minute')}` : date;
  return '\u2066' + txt + '\u2069'; // LTR isolation so dates never flip inside RTL text
}
function fmtDay(ts) { return fmtDate(ts, false); }
function todayCairo() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
module.exports = { STATUS, STATUS_ORDER, OPEN_STATUSES, money, parseMoney, fmtDate, fmtDay, todayCairo, addDays, TZ };
