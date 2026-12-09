const db = require('./db');
const reports = require('./reports');
const mailer = require('./mailer');
const config = require('./config');
const filestore = require('./filestore');
const { refund } = require('./stripeClient');

const processing = new Set();

function create({ type, userId = null, email = null, vin = null, packageId = null, credits = 0, amountCents, intro = false }) {
  const o = {
    id: db.id('ord'),
    token: db.token(),
    type, // 'single' | 'package'
    status: 'pending', // pending -> processing -> fulfilled | failed
    userId,
    email,
    vin,
    packageId,
    credits,
    amountCents,
    intro,
    createdAt: new Date().toISOString(),
  };
  db.data.orders.push(o);
  db.save();
  return o;
}

const find = (id) => db.data.orders.find((o) => o.id === id) || null;

// Safe to call many times (webhook + success page): only the first call does the work.
async function fulfill(orderId, { email, sessionId, paymentIntent } = {}) {
  const o = find(orderId);
  if (!o || o.status !== 'pending' || processing.has(o.id)) return o;
  processing.add(o.id);
  o.status = 'processing';
  o.paidAt = new Date().toISOString();
  if (email && !o.email) o.email = String(email).toLowerCase();
  if (sessionId) o.stripeSessionId = sessionId;
  if (paymentIntent) o.paymentIntent = typeof paymentIntent === 'string' ? paymentIntent : paymentIntent.id;
  db.save();

  const user = o.userId ? db.data.users.find((u) => u.id === o.userId) : null;
  try {
    if (o.type === 'package') {
      if (!user) throw new Error('Account not found');
      user.credits += o.credits;
      if (o.email) mailer.receiptEmail(o.email, `${o.credits} report credits`, o.amountCents, user.credits);
      o.status = 'fulfilled';
      o.fulfilledAt = new Date().toISOString();
      mailer.adminAlert('💰 New payment', [`${o.email || 'A customer'} bought ${o.credits} credits for ${(o.amountCents / 100).toFixed(2)} USD.`], `${config.baseUrl}/admin`, 'Open dashboard');
    } else if (config.manualFulfillment) {
      // You produce and deliver the report yourself from the dashboard.
      if (user && o.intro) user.introUsed = true;
      o.status = 'awaiting_report';
      o.awaitingAt = new Date().toISOString();
      if (o.email) mailer.orderReceivedEmail(o.email, o.vin, o.id, config.reportEta);
      mailer.adminAlert('🚗 New report order — send it', [`Paid: ${(o.amountCents / 100).toFixed(2)} USD`, `VIN: ${o.vin || '—'}`, `Customer: ${o.email || 'no email'}`, `Order: ${o.id}`], `${config.baseUrl}/admin`, 'Send the report');
    } else {
      const data = await reports.generate(o.vin);
      const r = reports.save(o.vin, data, { userId: o.userId, orderId: o.id, email: o.email });
      o.reportId = r.id;
      if (user && o.intro) user.introUsed = true;
      if (o.email) mailer.reportEmail(o.email, o.vin, reports.link(r));
      o.status = 'fulfilled';
      o.fulfilledAt = new Date().toISOString();
    }
  } catch (e) {
    console.error('[order] fulfillment failed', o.id, e.message);
    o.status = 'failed';
    o.errorDetail = e.message; // for the admin
    o.error = 'Our data provider could not produce this report right now.';
    if (o.type === 'single' && user) {
      user.credits += 1;
      o.error += ' — 1 credit was added to your account instead.';
    } else {
      // Guest (or package) paid but got nothing: refund automatically.
      try {
        await refund(o, 'requested_by_customer');
        o.error += ' — your payment was refunded automatically.';
        if (o.email) mailer.send({ to: o.email, subject: `Refund for your ${config.siteName} order`, text: `We couldn't deliver your order ${o.id}${o.vin ? ` (VIN ${o.vin})` : ''}, so we refunded your payment in full. It can take 5–10 days to show on your statement. Sorry about that!` });
      } catch (re) {
        console.error('[order] auto-refund failed', o.id, re.message);
        o.error += ' — contact support for a refund.';
      }
    }
  } finally {
    processing.delete(o.id);
    db.save();
  }
  return o;
}

// Admin delivers the report they made: store the PDF, email the customer a link.
async function deliverPdf(orderId, { filename, dataB64 }) {
  const o = find(orderId);
  if (!o) throw new Error('Order not found.');
  if (o.type !== 'single') throw new Error('This order is not a report order.');
  const user = o.userId ? db.data.users.find((u) => u.id === o.userId) : null;
  const r = reports.savePdf(o.vin, { userId: o.userId, orderId: o.id, email: o.email });
  try {
    const { bytes } = filestore.saveBase64(r.id, dataB64);
    r.bytes = bytes;
    r.filename = String(filename || `report-${o.vin || o.id}.pdf`).replace(/[^\w.\- ]+/g, '').slice(0, 120) || 'report.pdf';
  } catch (e) {
    db.data.reports = db.data.reports.filter((x) => x.id !== r.id); // undo the record if the file was bad
    db.save();
    throw e;
  }
  o.reportId = r.id;
  o.status = 'delivered';
  o.deliveredAt = new Date().toISOString();
  db.save();
  if (o.email) await mailer.reportReadyEmail(o.email, o.vin, o.id, reports.fileLink(r), { attachPath: filestore.pathFor(r.id), attachName: r.filename, name: user?.name || '' });
  return o;
}

async function resendReport(orderId) {
  const o = find(orderId);
  const rep = o && o.reportId ? db.data.reports.find((r) => r.id === o.reportId) : null;
  if (!o || !rep) throw new Error('No delivered report to resend.');
  if (!o.email) throw new Error('This order has no email address.');
  const user = o.userId ? db.data.users.find((u) => u.id === o.userId) : null;
  const opts = rep.kind === 'pdf' && filestore.exists(rep.id) ? { attachPath: filestore.pathFor(rep.id), attachName: rep.filename, name: user?.name || '' } : { name: user?.name || '' };
  await mailer.reportReadyEmail(o.email, o.vin, o.id, reports.fileLink(rep), opts);
  o.lastEmailAt = new Date().toISOString();
  db.save();
  return o;
}

function publicOrder(o) {
  if (!o) return null;
  const rep = o.reportId ? db.data.reports.find((r) => r.id === o.reportId) : null;
  return {
    id: o.id,
    type: o.type,
    status: o.status,
    vin: o.vin,
    packageId: o.packageId,
    credits: o.credits,
    amountCents: o.amountCents,
    intro: o.intro,
    createdAt: o.createdAt,
    report: rep ? { id: rep.id, token: rep.token, kind: rep.kind || 'data', filename: rep.filename } : null,
    refunded: !!o.refundedAt,
    deliveredAt: o.deliveredAt,
    error: o.status === 'failed' ? o.error : undefined,
  };
}

module.exports = { create, find, fulfill, deliverPdf, resendReport, publicOrder };
