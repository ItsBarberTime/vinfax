const express = require('express');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const orders = require('../orders');
const packages = require('../packages');
const messages = require('../messages');
const mailer = require('../mailer');
const { refund } = require('../stripeClient');

const router = express.Router();
router.use(auth.requireAdmin);

function audit(req, action, detail) {
  db.data.audit.push({ at: new Date().toISOString(), admin: req.user?.email || '?', action, detail: detail || '' });
  db.save();
}

const PAID = new Set(['processing', 'fulfilled', 'failed']);

router.get('/stats', (_req, res) => {
  const d = db.data;
  const today = new Date().toISOString().slice(0, 10);
  const paid = d.orders.filter((o) => PAID.has(o.status) && !o.refundedAt);
  res.json({
    users: d.users.length,
    paidOrders: paid.length,
    revenueCents: paid.reduce((s, o) => s + (o.amountCents || 0), 0),
    revenueTodayCents: paid.filter((o) => (o.paidAt || '').startsWith(today)).reduce((s, o) => s + o.amountCents, 0),
    reports: d.reports.length,
    searchesToday: d.searches.filter((s) => s.at.startsWith(today)).length,
    failedOrders: d.orders.filter((o) => o.status === 'failed').length,
    awaitingReports: d.orders.filter((o) => o.status === 'awaiting_report').length,
    deliveredReports: d.orders.filter((o) => o.status === 'delivered').length,
    openMessages: d.messages.filter((m) => m.unreadForAdmin || m.status === 'open').length,
    manual: config.manualFulfillment,
    features: config.features,
  });
});

router.get('/users', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const list = db.data.users
    .filter((u) => !q || u.email.includes(q))
    .slice()
    .reverse()
    .slice(0, 500)
    .map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name || '',
      phone: u.phone || '',
      credits: u.credits,
      isAdmin: !!u.isAdmin,
      createdAt: u.createdAt,
      reports: db.data.reports.filter((r) => r.userId === u.id).length,
    }));
  res.json({ users: list });
});

router.post('/users/:id/credits', (req, res) => {
  const u = db.data.users.find((x) => x.id === req.params.id);
  const delta = Math.trunc(Number(req.body?.delta));
  if (!u) return res.status(404).json({ error: 'User not found.' });
  if (!Number.isFinite(delta) || Math.abs(delta) > 10000) return res.status(400).json({ error: 'Enter a number of credits.' });
  u.credits = Math.max(0, u.credits + delta);
  db.save();
  res.json({ credits: u.credits });
});

router.get('/orders', (req, res) => {
  const status = String(req.query.status || '');
  const list = db.data.orders
    .filter((o) => (status ? o.status === status : o.status !== 'pending'))
    .slice()
    .reverse()
    .slice(0, 500)
    .map((o) => ({ ...orders.publicOrder(o), email: o.email, error: o.errorDetail ? `${o.error} [${o.errorDetail}]` : o.error, paidAt: o.paidAt }));
  res.json({ orders: list });
});

router.post('/orders/:id/refund', async (req, res) => {
  const o = orders.find(req.params.id);
  if (!o || !PAID.has(o.status)) return res.status(404).json({ error: 'Paid order not found.' });
  try {
    await refund(o);
    // Take back package credits that haven't been used yet
    if (o.type === 'package' && o.status === 'fulfilled' && !o.creditsRemoved) {
      const u = db.data.users.find((x) => x.id === o.userId);
      if (u) u.credits = Math.max(0, u.credits - o.credits);
      o.creditsRemoved = true;
      db.save();
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: `Refund failed: ${e.message}` });
  }
});

// ---- Manual report delivery (you made the report; upload & send it) ----
router.post('/orders/:id/deliver', async (req, res) => {
  try {
    const o = await orders.deliverPdf(req.params.id, { filename: req.body?.filename, dataB64: req.body?.dataB64 });
    audit(req, 'deliver_report', `${o.id} ${o.vin || ''} -> ${o.email || 'no email'}`);
    res.json({ ok: true, order: orders.publicOrder(o) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/orders/:id/resend', async (req, res) => {
  try {
    await orders.resendReport(req.params.id);
    audit(req, 'resend_report', req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- Packages (add / edit / remove, all from the phone) ----
router.get('/packages', (_req, res) => res.json({ packages: packages.all(), enabled: packages.enabled() }));

router.post('/packages', (req, res) => {
  try {
    const p = packages.create(req.body || {});
    audit(req, 'package_create', p.id);
    res.json({ package: p });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/packages/:id', (req, res) => {
  try {
    const p = packages.update(req.params.id, req.body || {});
    audit(req, 'package_update', p.id);
    res.json({ package: p });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.delete('/packages/:id', (req, res) => {
  try {
    packages.remove(req.params.id);
    audit(req, 'package_delete', req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/packages/toggle', (req, res) => {
  const on = packages.setEnabled(!!req.body?.enabled);
  audit(req, 'packages_enabled', String(on));
  res.json({ enabled: on });
});

router.get('/audit', (_req, res) => res.json({ audit: db.data.audit.slice(-300).reverse() }));

// ---- Email template (report-ready email) ----
router.get('/settings/email', (_req, res) => res.json({ email: db.data.settings.email }));

router.put('/settings/email', (req, res) => {
  const b = req.body || {};
  const s = db.data.settings.email;
  const str = (v, max) => String(v ?? '').slice(0, max);
  if (b.logoUrl !== undefined) {
    const url = str(b.logoUrl, 500).trim();
    if (url && !/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'The logo must be a full web address starting with http(s)://' });
    s.logoUrl = url;
  }
  if (b.subject !== undefined) s.subject = str(b.subject, 200);
  if (b.heading !== undefined) s.heading = str(b.heading, 200);
  if (b.body !== undefined) s.body = str(b.body, 4000);
  if (b.buttonLabel !== undefined) s.buttonLabel = str(b.buttonLabel, 60);
  if (b.signoff !== undefined) s.signoff = str(b.signoff, 400);
  if (b.attachPdf !== undefined) s.attachPdf = !!b.attachPdf;
  db.save();
  audit(req, 'email_template_update', '');
  res.json({ email: s });
});

// Live preview of the report-ready email (no send).
router.post('/settings/email/preview', (req, res) => {
  res.json(mailer.previewReportReady(req.body || db.data.settings.email));
});

// ---- Quick replies (canned responses) ----
router.get('/canned', (_req, res) => res.json({ canned: messages.allCanned() }));
router.post('/canned', (req, res) => {
  try { const c = messages.createCanned(req.body || {}); audit(req, 'canned_create', c.title); res.json({ canned: c }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.put('/canned/:id', (req, res) => {
  try { const c = messages.updateCanned(req.params.id, req.body || {}); audit(req, 'canned_update', c.title); res.json({ canned: c }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
router.delete('/canned/:id', (req, res) => {
  try { messages.removeCanned(req.params.id); audit(req, 'canned_delete', req.params.id); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// ---- Message threads ----
router.get('/messages', (_req, res) => {
  const list = db.data.messages
    .slice()
    .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
    .slice(0, 500)
    .map((t) => ({ ...messages.publicThread(t), name: t.name, email: t.email, unread: !!t.unreadForAdmin, done: t.status === 'closed' }));
  res.json({ messages: list });
});

router.post('/messages/:id/reply', async (req, res) => {
  const t = messages.find(req.params.id);
  const text = String(req.body?.text || '').trim();
  if (!t) return res.status(404).json({ error: 'Conversation not found.' });
  if (text.length < 1) return res.status(400).json({ error: 'Write a reply first.' });
  messages.addReply(t, 'admin', text);
  if (t.email) await mailer.supportReplyEmail(t.email, t.name, t.subject, text, `${config.baseUrl}/support?thread=${t.id}&t=${t.token}`);
  audit(req, 'message_reply', `${t.id} -> ${t.email}`);
  res.json({ ok: true, thread: { ...messages.publicThread(t), name: t.name, email: t.email, unread: false, done: t.status === 'closed' } });
});

router.post('/messages/:id/done', (req, res) => {
  const m = messages.find(req.params.id);
  if (!m) return res.status(404).json({ error: 'Not found.' });
  const close = req.body?.done !== false;
  m.status = close ? 'closed' : 'open';
  m.unreadForAdmin = close ? false : m.unreadForAdmin;
  db.save();
  res.json({ ok: true });
});

router.get('/searches', (_req, res) => {
  res.json({ searches: db.data.searches.slice(-200).reverse() });
});

module.exports = router;
