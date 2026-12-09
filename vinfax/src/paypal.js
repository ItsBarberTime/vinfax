// PayPal Checkout (Orders v2 REST API): create order -> buyer approves on PayPal -> we capture.
const config = require('./config');
const db = require('./db');

const BASE = config.paypal.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
let cachedToken = null;

async function token() {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.value;
  const auth = Buffer.from(`${config.paypal.clientId}:${config.paypal.secret}`).toString('base64');
  const res = await fetch(`${BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(15000),
  });
  const j = await res.json();
  if (!res.ok || !j.access_token) throw new Error('PayPal login failed – check PAYPAL_CLIENT_ID / PAYPAL_SECRET');
  cachedToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
  return cachedToken.value;
}

async function call(method, path, body, idem) {
  const headers = { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' };
  if (idem) headers['PayPal-Request-Id'] = idem;
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(j.details?.[0]?.description || j.message || `PayPal error ${res.status}`);
    e.code = j.details?.[0]?.issue || j.name;
    throw e;
  }
  return j;
}

const amount = (cents) => (cents / 100).toFixed(2);

// Returns the PayPal page the buyer should go to.
async function createOrder(order, description) {
  const back = `${config.baseUrl}/api/paypal/return?o=${order.id}&t=${order.token}`;
  const cancel =
    order.type === 'package' ? `${config.baseUrl}/packages?canceled=1` : `${config.baseUrl}/?vin=${encodeURIComponent(order.vin)}&canceled=1`;
  const j = await call(
    'POST',
    '/v2/checkout/orders',
    {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: order.id,
          custom_id: order.id,
          description: description.slice(0, 127),
          amount: { currency_code: 'USD', value: amount(order.amountCents) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: config.siteName.slice(0, 127),
            shipping_preference: 'NO_SHIPPING',
            user_action: 'PAY_NOW',
            return_url: back,
            cancel_url: cancel,
          },
        },
      },
    },
    `create-${order.id}`
  );
  order.paypalOrderId = j.id;
  db.save();
  const link = (j.links || []).find((l) => l.rel === 'payer-action' || l.rel === 'approve');
  if (!link) throw new Error('PayPal did not return a payment page');
  return link.href;
}

// After the buyer approves: take the money. Returns { paid, captureId, email }.
async function capture(order) {
  let j;
  try {
    j = await call('POST', `/v2/checkout/orders/${order.paypalOrderId}/capture`, null, `capture-${order.id}`);
  } catch (e) {
    if (e.code === 'ORDER_ALREADY_CAPTURED') j = await call('GET', `/v2/checkout/orders/${order.paypalOrderId}`);
    else throw e;
  }
  const cap = j.purchase_units?.[0]?.payments?.captures?.[0];
  const okAmount = cap && cap.amount?.value === amount(order.amountCents) && cap.amount?.currency_code === 'USD';
  return { paid: j.status === 'COMPLETED' && cap?.status === 'COMPLETED' && okAmount, captureId: cap?.id, email: j.payer?.email_address };
}

async function refund(order) {
  if (!order.paypalCaptureId) throw new Error('No PayPal payment found for this order.');
  const j = await call('POST', `/v2/payments/captures/${order.paypalCaptureId}/refund`, {}, `refund-${order.id}`);
  return j.id;
}

module.exports = { createOrder, capture, refund, enabled: config.features.paypal === 'live' };
