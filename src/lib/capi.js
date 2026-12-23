const crypto = require('crypto');
const { settingsGet } = require('../db');

function hash(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return null;
  return crypto.createHash('sha256').update(s).digest('hex');
}

/**
 * Meta Conversions API: server-side copy of the browser purchase event.
 * Stays off until the brand owner pastes a token in settings.
 */
async function sendPurchase(order, items) {
  const token = settingsGet('meta_capi_token', '');
  const pixelId = settingsGet('meta_pixel_id', '');
  if (!token || !pixelId) return { skipped: 'no-token' };
  const body = {
    data: [{
      event_name: 'Purchase',
      event_time: Math.floor(Date.now() / 1000),
      event_id: order.order_number,
      action_source: 'website',
      user_data: {
        ph: order.customer_phone ? [hash('20' + String(order.customer_phone).replace(/^0/, ''))] : undefined,
        country: [hash('eg')],
        fn: order.customer_name ? [hash(String(order.customer_name).split(' ')[0])] : undefined,
      },
      custom_data: {
        currency: 'EGP',
        value: (order.total || 0) / 100,
        order_id: order.order_number,
        contents: (items || []).map(i => ({ id: i.sku || String(i.product_id), quantity: i.qty, item_price: (i.unit_price || 0) / 100 })),
      },
    }],
    access_token: token,
  };
  try {
    const r = await fetch(`https://graph.facebook.com/v19.0/${pixelId}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { ok: r.ok, status: r.status };
  } catch (e) {
    console.error('CAPI failed', e.message);
    return { ok: false, error: e.message };
  }
}
module.exports = { sendPurchase, hash };
