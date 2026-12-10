const express = require('express');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const vinUtil = require('../vin');
const reports = require('../reports');
const orders = require('../orders');
const payments = require('../payments');
const vinaudit = require('../providers/vinaudit');
const plate = require('../providers/plate');
const auction = require('../providers/auction');
const { limit } = require('../ratelimit');
const mailer = require('../mailer');
const packages = require('../packages');
const messages = require('../messages');
const filestore = require('../filestore');
const fs = require('fs');
const crypto = require('crypto');

const router = express.Router();

const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Password policy: 7+ chars, with an uppercase, lowercase, number and symbol.
function passwordProblem(pw) {
  pw = String(pw || '');
  if (pw.length < 7) return 'Password must be at least 7 characters.';
  if (!/[A-Z]/.test(pw)) return 'Password needs an uppercase letter.';
  if (!/[a-z]/.test(pw)) return 'Password needs a lowercase letter.';
  if (!/[0-9]/.test(pw)) return 'Password needs a number.';
  if (!/[^A-Za-z0-9]/.test(pw)) return 'Password needs a symbol (like ! ? # $).';
  return null;
}
const cleanPhone = (p) => String(p || '').replace(/[^\d]/g, '');

function readVin(raw, res) {
  const vin = vinUtil.normalize(raw);
  if (!vinUtil.isValidFormat(vin)) {
    res.status(400).json({ error: 'A VIN is exactly 17 letters and numbers (it never uses I, O or Q).' });
    return null;
  }
  return vin;
}

// ---------- Site config ----------
router.get('/config', (_req, res) => {
  res.json({
    siteName: config.siteName,
    supportEmail: config.supportEmail,
    telegramUrl: config.telegramUrl,
    replyHours: config.replyHours,
    pricing: config.pricing,
    packages: packages.listPublic(),
    packagesEnabled: packages.enabled(),
    manual: config.manualFulfillment,
    reportEta: config.reportEta,
    features: config.features,
    payMethods: [...(config.features.payments !== 'off' ? ['card'] : []), ...(config.features.paypal === 'live' ? ['paypal'] : [])],
    turnstileSiteKey: config.turnstile.siteKey,
    states: STATES,
  });
});

// ---------- Accounts ----------
// Cloudflare Turnstile bot check (only when TURNSTILE_SECRET is set)
async function humanCheck(req) {
  if (!config.turnstile.secret) return true;
  const token = String(req.body?.turnstile || '');
  if (!token) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: config.turnstile.secret, response: token, remoteip: req.ip || '' }),
      signal: AbortSignal.timeout(8000),
    });
    return !!(await r.json()).success;
  } catch {
    return false;
  }
}

function sendVerification(user) {
  const t = db.token();
  user.verifyHash = crypto.createHash('sha256').update(t).digest('hex');
  user.verifySentAt = Date.now();
  db.save();
  return mailer.verifyEmail(user.email, `${config.baseUrl}/api/auth/verify?u=${user.id}&t=${t}`);
}

router.post('/auth/register', limit({ name: 'auth', max: 10 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const email2 = String(req.body?.email2 || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const phone = cleanPhone(req.body?.phone);
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!email.includes('@') || !email.includes('.') || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email (it must include @ and a dot).' });
  if (email2 && email2 !== email) return res.status(400).json({ error: 'The two emails do not match.' });
  if (phone.length < 7) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  const pwProblem = passwordProblem(password);
  if (pwProblem) return res.status(400).json({ error: pwProblem });
  if (!(await humanCheck(req))) return res.status(400).json({ error: 'Please complete the "verify you are human" check.', turnstile: true });
  if (db.data.users.some((u) => u.email === email))
    return res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
  const user = {
    id: db.id('usr'),
    email,
    name,
    phone,
    passwordHash: auth.hashPassword(password),
    credits: 0,
    isAdmin: config.adminEmails.includes(email),
    introUsed: false,
    emailVerified: !config.verifyEmail,
    createdAt: new Date().toISOString(),
  };
  db.data.users.push(user);
  db.save();
  if (config.verifyEmail) {
    await sendVerification(user);
    return res.json({ needsVerification: true, email });
  }
  auth.createSession(res, user.id);
  res.json({ user: auth.publicUser(user) });
});

// Link in the "confirm your email" message
router.get('/auth/verify', (req, res) => {
  const user = db.data.users.find((x) => x.id === req.query.u);
  const hash = crypto.createHash('sha256').update(String(req.query.t || '')).digest('hex');
  if (!user || !user.verifyHash || user.verifyHash !== hash) return res.redirect('/login?verify=bad');
  user.emailVerified = true;
  delete user.verifyHash;
  db.save();
  auth.createSession(res, user.id);
  res.redirect('/?verified=1');
});

router.post('/auth/resend-verification', limit({ name: 'forgot', max: 5 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = db.data.users.find((u) => u.email === email);
  if (user && user.emailVerified === false && !(user.verifySentAt > Date.now() - 60_000)) await sendVerification(user);
  res.json({ ok: true });
});

router.post('/auth/login', limit({ name: 'auth', max: 10 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = db.data.users.find((u) => u.email === email);
  if (!user || !auth.verifyPassword(String(req.body?.password || ''), user.passwordHash))
    return res.status(401).json({ error: 'Wrong email or password.' });
  if (!(await humanCheck(req))) return res.status(400).json({ error: 'Please complete the "verify you are human" check.', turnstile: true });
  if (user.emailVerified === false && config.verifyEmail)
    return res.status(403).json({ error: 'Please confirm your email first. We sent you a link when you registered.', needsVerification: true });
  if (config.adminEmails.includes(email) && !user.isAdmin) {
    user.isAdmin = true;
    db.save();
  }
  auth.createSession(res, user.id);
  res.json({ user: auth.publicUser(user) });
});

router.post('/auth/logout', (req, res) => {
  auth.destroySession(req, res);
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => res.json({ user: auth.publicUser(req.user) }));

// Forgot password: emails a 1-hour reset link. Always answers the same way so emails can't be guessed.
router.post('/auth/forgot', limit({ name: 'forgot', max: 5 }), (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = db.data.users.find((u) => u.email === email);
  if (user) {
    const t = db.token();
    user.resetHash = crypto.createHash('sha256').update(t).digest('hex');
    user.resetExpires = Date.now() + 3600_000;
    db.save();
    mailer.resetEmail(user.email, `${config.baseUrl}/reset-password?u=${user.id}&t=${t}`);
  }
  res.json({ ok: true, emailEnabled: mailer.enabled });
});

router.post('/auth/reset', limit({ name: 'forgot', max: 10 }), (req, res) => {
  const { u, t, password } = req.body || {};
  const user = db.data.users.find((x) => x.id === u);
  const hash = crypto.createHash('sha256').update(String(t || '')).digest('hex');
  if (!user || !user.resetHash || user.resetHash !== hash || user.resetExpires < Date.now())
    return res.status(400).json({ error: 'This reset link is invalid or expired. Ask for a new one.' });
  { const p = passwordProblem(password); if (p) return res.status(400).json({ error: p }); }
  user.passwordHash = auth.hashPassword(String(password));
  user.emailVerified = true;
  delete user.resetHash;
  delete user.resetExpires;
  db.data.sessions = db.data.sessions.filter((s) => s.userId !== user.id); // sign out everywhere
  db.save();
  auth.createSession(res, user.id);
  res.json({ ok: true });
});

router.post('/auth/password', auth.requireUser, limit({ name: 'auth', max: 10 }), (req, res) => {
  const { current, next } = req.body || {};
  if (!auth.verifyPassword(String(current || ''), req.user.passwordHash))
    return res.status(401).json({ error: 'Your current password is wrong.' });
  { const p = passwordProblem(next); if (p) return res.status(400).json({ error: p }); }
  req.user.passwordHash = auth.hashPassword(String(next));
  db.save();
  res.json({ ok: true });
});

// ---------- Search ----------
router.post('/check', limit({ name: 'check', max: 40 }), async (req, res) => {
  const vin = readVin(req.body?.vin, res);
  if (!vin) return;

  const [vehicle, history, auc] = await Promise.all([
    reports.vehicleInfo(vin),
    reports.historyStatus(vin),
    auction.lookup(vin).catch(() => ({ status: 'unavailable', records: [] })),
  ]);

  db.data.searches.push({ vin, userId: req.user?.id || null, at: new Date().toISOString(), history: history.status });
  db.save();

  const a = history.attributes || {};
  const intro = auth.introEligible(req.user);
  const owned = req.user ? reports.findRecentForUser(req.user.id, vin) : null;

  res.json({
    vin,
    checkDigitOk: vinUtil.checkDigitOk(vin),
    vehicle: vehicle || (a.make ? { year: a.year, make: a.make, model: a.model, trim: a.trim || '' } : null),
    reports: {
      history: {
        status: history.status,
        priceCents: intro ? config.pricing.introCents : config.pricing.singleCents,
        intro,
        demo: !!history.demo,
      },
      auction: { status: auc.status, count: auc.records.length, demo: !!auc.demo },
    },
    owned: owned ? { id: owned.id, token: owned.token } : null,
    user: auth.publicUser(req.user),
  });
});

router.post('/plate', limit({ name: 'plate', max: 15 }), async (req, res) => {
  const state = String(req.body?.state || '').toUpperCase();
  const plateNo = String(req.body?.plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!STATES.includes(state)) return res.status(400).json({ error: 'Please choose a state.' });
  if (plateNo.length < 1 || plateNo.length > 8) return res.status(400).json({ error: 'Please enter a valid plate number.' });
  try {
    const vin = await plate.plateToVin(state, plateNo);
    if (!vin) return res.status(404).json({ error: 'No vehicle found for that plate. Try the VIN instead.' });
    res.json({ vin, demo: config.features.plate === 'demo' });
  } catch (e) {
    res.status(502).json({ error: e.message || 'Plate lookup failed. Try the VIN instead.' });
  }
});

router.get('/auction/:vin', limit({ name: 'auction', max: 30 }), async (req, res) => {
  const vin = readVin(req.params.vin, res);
  if (!vin) return;
  try {
    const [r, vehicle] = await Promise.all([auction.lookup(vin), reports.vehicleInfo(vin)]);
    res.json({ vin, vehicle, ...r });
  } catch {
    res.status(502).json({ error: 'Auction lookup failed. Please try again.' });
  }
});

// ---------- Reports ----------
router.post('/reports', auth.requireUser, limit({ name: 'report', max: 20 }), async (req, res) => {
  const vin = readVin(req.body?.vin, res);
  if (!vin) return;
  const user = req.user;

  const existing = reports.findRecentForUser(user.id, vin);
  if (existing) return res.json({ id: existing.id, token: existing.token, reused: true });

  if (config.features.history === 'off') return res.status(503).json({ error: 'Reports are not available right now.' });
  if (user.credits < 1) return res.status(402).json({ error: 'You have no credits left.', needCredits: true });

  user.credits -= 1; // reserve the credit
  db.save();
  try {
    const data = await reports.generate(vin);
    const r = reports.save(vin, data, { userId: user.id, email: user.email });
    res.json({ id: r.id, token: r.token, reused: false });
  } catch (e) {
    user.credits += 1; // give it back
    db.save();
    console.error('[report] failed:', e.message);
    res.status(502).json({ error: 'We could not get this report right now. Your credit was not used.' });
  }
});

router.get('/reports', auth.requireUser, (req, res) => {
  const list = db.data.reports
    .filter((r) => r.userId === req.user.id)
    .reverse()
    .map((r) => ({
      id: r.id,
      token: r.token,
      vin: r.vin,
      createdAt: r.createdAt,
      kind: r.kind || 'data',
      vehicle: r.data?.vehicle || null,
      problemsFound: r.data?.summary?.problemsFound ?? null,
    }));
  res.json({ reports: list });
});

router.get('/reports/:id', (req, res) => {
  const r = db.data.reports.find((x) => x.id === req.params.id);
  if (!r || !reports.canView(r, req.user, req.query.t)) return res.status(404).json({ error: 'Report not found.' });
  res.json({ id: r.id, vin: r.vin, createdAt: r.createdAt, data: r.data });
});

// Secure download of an admin-uploaded report PDF (manual fulfillment).
router.get('/reports/:id/file', (req, res) => {
  const r = db.data.reports.find((x) => x.id === req.params.id);
  if (!r || r.kind !== 'pdf' || !reports.canView(r, req.user, req.query.t)) return res.status(404).send('Report not found.');
  if (reports.linkExpired(r) && !(req.user && (req.user.isAdmin || req.user.id === r.userId)))
    return res.status(410).send('This download link has expired. Please contact support for a fresh link.');
  if (!filestore.exists(r.id)) return res.status(404).send('File not found.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${(r.filename || 'report.pdf').replace(/[^\w.\- ]+/g, '')}"`);
  fs.createReadStream(filestore.pathFor(r.id)).pipe(res);
});

router.get('/reports/:id/pdf', async (req, res) => {
  const r = db.data.reports.find((x) => x.id === req.params.id);
  if (!r || !reports.canView(r, req.user, req.query.t)) return res.status(404).json({ error: 'Report not found.' });
  if (r.data.provider !== 'vinaudit') return res.status(404).json({ error: 'Use the Print button to save this report as a PDF.' });
  try {
    const buf = await vinaudit.pdf(r.vin, r.data.providerReportId, req.query.lang === 'es' ? 'es' : 'en');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${config.siteName}-${r.vin}.pdf"`);
    res.send(buf);
  } catch {
    res.status(502).json({ error: 'PDF is not available. Use the Print button instead.' });
  }
});

// Guests: email me links to every report bought with my email.
router.post('/reports/lookup', limit({ name: 'lookup', max: 5 }), (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
  const list = db.data.reports
    .filter((r) => r.email === email)
    .slice(-50)
    .reverse()
    .map((r) => ({ vin: r.vin, name: [r.data.vehicle?.year, r.data.vehicle?.make, r.data.vehicle?.model].filter(Boolean).join(' ') || 'Vehicle', date: r.createdAt.slice(0, 10), link: reports.link(r) }));
  if (list.length) mailer.reportListEmail(email, list);
  res.json({ ok: true, emailEnabled: mailer.enabled });
});

// ---------- Checkout ----------
router.post('/checkout/single', auth.requireUser, limit({ name: 'checkout', max: 15 }), async (req, res) => {
  const vin = readVin(req.body?.vin, res);
  if (!vin) return;
  if (config.features.history === 'off') return res.status(503).json({ error: 'Reports are not available right now.' });
  const user = req.user;
  const intro = auth.introEligible(user);
  const bodyEmail = String(req.body?.email || '').trim().toLowerCase();
  const email = user?.email || (EMAIL_RE.test(bodyEmail) ? bodyEmail : null);
  const order = orders.create({
    type: 'single',
    userId: user?.id || null,
    email,
    vin,
    amountCents: intro ? config.pricing.introCents : config.pricing.singleCents,
    intro,
  });
  try {
    res.json({ url: await payments.checkoutUrl(order, `Vehicle history report – ${vin}`, req.body?.method) });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.message || 'Checkout failed.' });
  }
});

router.post('/checkout/package', auth.requireUser, limit({ name: 'checkout', max: 15 }), async (req, res) => {
  const pkg = packages.find(req.body?.packageId);
  if (!pkg || pkg.active === false || !packages.enabled()) return res.status(400).json({ error: 'That package is not available.' });
  const order = orders.create({
    type: 'package',
    userId: req.user.id,
    email: req.user.email,
    packageId: pkg.id,
    credits: pkg.credits,
    amountCents: pkg.priceCents,
  });
  try {
    res.json({ url: await payments.checkoutUrl(order, `${config.siteName} ${pkg.name} package – ${pkg.credits} report credits`, req.body?.method) });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.message || 'Checkout failed.' });
  }
});

router.get('/orders', auth.requireUser, (req, res) => {
  const list = db.data.orders
    .filter((o) => o.userId === req.user.id && o.status !== 'pending')
    .reverse()
    .map(orders.publicOrder);
  res.json({ orders: list });
});

router.get('/orders/:id', async (req, res) => {
  const o = orders.find(req.params.id);
  const ok = o && ((req.user && (req.user.id === o.userId || req.user.isAdmin)) || (req.query.t && req.query.t === o.token));
  if (!ok) return res.status(404).json({ error: 'Order not found.' });
  if (o.status === 'pending' && req.query.session_id) await payments.verifyAndFulfill(o, String(req.query.session_id));
  res.json({ order: orders.publicOrder(o) });
});

// ---------- Support ----------
// Quick replies the customer can read instantly, before messaging a person.
router.get('/support/faq', (_req, res) => res.json({ faq: messages.publicCanned(), replyHours: config.replyHours }));

// Start a conversation ("talk to a person"). Alerts the admin by email.
router.post('/support', limit({ name: 'support', max: 5 }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const message = String(req.body?.message || '').trim();
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const subject = String(req.body?.subject || '').trim().slice(0, 140) || 'Support request';
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email so we can reply.' });
  if (message.length < 5) return res.status(400).json({ error: 'Please write a message.' });
  const t = messages.createThread({ name, email, userId: req.user?.id || null, subject, text: message });
  await mailer.adminAlert('✉️ New message', [`From: ${name || 'Customer'} <${email}>`, `Subject: ${subject}`, '', message.slice(0, 500)], `${config.baseUrl}/admin`, 'Open messages');
  res.json({ ok: true, thread: messages.publicThread(t) });
});

// A signed-in customer's conversations.
router.get('/support/threads', auth.requireUser, (req, res) => {
  res.json({ threads: messages.threadsForUser(req.user.id, req.user.email).map(messages.publicThread) });
});

// One conversation (owner, or anyone with the thread token from the email link).
router.get('/support/threads/:id', (req, res) => {
  const t = messages.find(req.params.id);
  const ok = t && ((req.user && (req.user.id === t.userId || req.user.isAdmin)) || (req.query.t && req.query.t === t.token));
  if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ thread: messages.publicThread(t) });
});

// Customer adds a reply to their conversation.
router.post('/support/threads/:id/reply', limit({ name: 'support', max: 20 }), async (req, res) => {
  const t = messages.find(req.params.id);
  const ok = t && ((req.user && (req.user.id === t.userId || req.user.isAdmin)) || (req.body?.t && req.body.t === t.token));
  if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
  const text = String(req.body?.text || '').trim();
  if (text.length < 1) return res.status(400).json({ error: 'Write a message first.' });
  messages.addReply(t, 'customer', text);
  await mailer.adminAlert('✉️ New reply', [`From: ${t.name || t.email}`, `Subject: ${t.subject}`, '', text.slice(0, 500)], `${config.baseUrl}/admin`, 'Open messages');
  res.json({ ok: true, thread: messages.publicThread(t) });
});

module.exports = router;
