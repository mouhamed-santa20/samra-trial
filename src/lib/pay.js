/**
 * Payment methods a customer can actually finish.
 * Cash on delivery is always on. A transfer method exists only when the owner
 * has saved the destination (instapay link or vodafone cash number); the store
 * never shows a payment route with no address behind it.
 */
function payInfo(s) {
  const instapay = String((s && s.instapay_handle) || '').trim();
  const vodafone = String((s && s.vodafone_cash_number) || '').trim();
  const methods = ['cod'];
  const line = ['كاش عند الاستلام'];
  if (instapay) { methods.push('instapay'); line.push('إنستاباي'); }
  if (vodafone) { methods.push('vodafone_cash'); line.push('فودافون كاش'); }
  const hasTransfer = methods.length > 1;
  const transferNote = hasTransfer
    ? 'ولو حابب تحوّل قبل الشحن، بيانات التحويل بتظهرلك في صفحة الطلب بعد التأكيد.'
    : 'ولو حابب تحوّل، كلّمنا على واتساب وهنبعتلك بيانات التحويل.';
  return {
    instapay: !!instapay,
    vodafone: !!vodafone,
    hasTransfer,
    methods,
    line: line.join(' · '),
    transferNote,
  };
}

module.exports = { payInfo };
