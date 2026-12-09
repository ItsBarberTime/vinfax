const config = require('./config');
const db = require('./db');
const orders = require('./orders');
const paypal = require('./paypal');

const { stripe } = require('./stripeClient');

// Returns the URL the browser should go to for payment.
async function checkoutUrl(order, productName, method = 'card') {
  const orderPage = `${config.baseUrl}/order.html?id=${order.id}&t=${order.token}`;

  if (method === 'paypal') {
    if (!paypal.enabled) {
      const e = new Error('PayPal is not set up yet.');
      e.status = 503;
      throw e;
    }
    order.method = 'paypal';
    return paypal.createOrder(order, productName);
  }
  if (config.features.payments === 'demo') {
    // DEMO ONLY (never in production): pretend the payment went through.
    order.demoPayment = true;
    await orders.fulfill(order.id);
    return `${orderPage}&demo=1`;
  }
  if (!stripe) {
    const e = new Error('Card payments are not set up yet.');
    e.status = 503;
    throw e;
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [
      {
        quantity: 1,
        price_data: { currency: 'usd', unit_amount: order.amountCents, product_data: { name: productName } },
      },
    ],
    success_url: `${orderPage}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:
      order.type === 'package'
        ? `${config.baseUrl}/packages.html?canceled=1`
        : `${config.baseUrl}/?vin=${encodeURIComponent(order.vin)}&canceled=1`,
    client_reference_id: order.id,
    metadata: { orderId: order.id },
    payment_intent_data: { metadata: { orderId: order.id } },
    allow_promotion_codes: true,
    ...(order.email ? { customer_email: order.email } : {}),
  });
  order.stripeSessionId = session.id;
  db.save();
  return session.url;
}

// Called from the success page so customers don't wait on the webhook.
async function verifyAndFulfill(order, sessionId) {
  if (!stripe || !sessionId) return;
  if (order.stripeSessionId && order.stripeSessionId !== sessionId) return;
  try {
    const s = await stripe.checkout.sessions.retrieve(sessionId);
    if (s.metadata?.orderId === order.id && s.payment_status === 'paid') {
      await orders.fulfill(order.id, { email: s.customer_details?.email, sessionId: s.id, paymentIntent: s.payment_intent });
    }
  } catch (e) {
    console.error('[stripe] verify failed:', e.message);
  }
}

async function webhook(req, res) {
  if (!stripe || !config.stripe.webhookSecret) return res.status(400).send('Webhook not configured');
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], config.stripe.webhookSecret);
  } catch (e) {
    return res.status(400).send(`Webhook signature error`);
  }
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const s = event.data.object;
    if (s.payment_status === 'paid' && s.metadata?.orderId) {
      await orders.fulfill(s.metadata.orderId, { email: s.customer_details?.email, sessionId: s.id, paymentIntent: s.payment_intent });
    }
  }
  res.json({ received: true });
}

// Buyer comes back from PayPal: capture the payment, deliver, then show the order page.
async function paypalReturn(req, res) {
  const o = orders.find(String(req.query.o || ''));
  if (!o || req.query.t !== o.token || !o.paypalOrderId) return res.redirect('/?canceled=1');
  const page = `/order?id=${o.id}&t=${o.token}`;
  if (o.status !== 'pending') return res.redirect(page);
  try {
    const r = await paypal.capture(o);
    if (!r.paid) return res.redirect(`${page}&pp=unpaid`);
    o.paypalCaptureId = r.captureId;
    await orders.fulfill(o.id, { email: r.email });
  } catch (e) {
    console.error('[paypal] capture failed:', e.message);
    return res.redirect(`${page}&pp=error`);
  }
  res.redirect(page);
}

module.exports = { checkoutUrl, verifyAndFulfill, webhook, paypalReturn };
