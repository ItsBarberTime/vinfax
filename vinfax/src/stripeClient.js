// Shared Stripe client + refunds.
const config = require('./config');
const db = require('./db');

const stripe = config.stripe.secret ? require('stripe')(config.stripe.secret) : null;

// Refund a paid order in full. Safe to call twice.
async function refund(order, reason = 'requested_by_customer') {
  if (order.refundedAt) return { ok: true, already: true };
  if (order.demoPayment) {
    order.refundedAt = new Date().toISOString();
    order.refundId = 'demo';
    db.save();
    return { ok: true, demo: true };
  }
  if (order.paypalCaptureId) {
    const id = await require('./paypal').refund(order);
    order.refundedAt = new Date().toISOString();
    order.refundId = id;
    db.save();
    return { ok: true, id };
  }
  if (!stripe) throw new Error('Stripe is not set up.');
  let pi = order.paymentIntent;
  if (!pi && order.stripeSessionId) {
    const s = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
    pi = s.payment_intent;
  }
  if (!pi) throw new Error('No Stripe payment found for this order.');
  const r = await stripe.refunds.create({ payment_intent: pi, reason }, { idempotencyKey: `refund-${order.id}` });
  order.refundedAt = new Date().toISOString();
  order.refundId = r.id;
  db.save();
  return { ok: true, id: r.id };
}

module.exports = { stripe, refund };
