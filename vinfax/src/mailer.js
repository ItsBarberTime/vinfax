const config = require('./config');
const db = require('./db');

let transport = null;
if (config.smtp.host) {
  const nodemailer = require('nodemailer');
  transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    // Port 587 uses STARTTLS; require it so we never fall back to plaintext.
    requireTLS: config.smtp.port !== 465,
    // Fail fast instead of hanging if the host blocks outbound SMTP (e.g. Render).
    connectionTimeout: 10000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
  });
}

// Many hosts (Render included) block outbound SMTP ports to stop spam, which makes
// Gmail/SMTP time out. Brevo sends over plain HTTPS, so it works anywhere. If
// BREVO_API_KEY is set we use it and skip SMTP entirely.
async function sendViaBrevo({ to, subject, text, html, attachments }) {
  const body = {
    sender: { email: config.smtp.from, name: config.siteName },
    to: [{ email: to }],
    subject,
    htmlContent: html || wrap(`<p>${esc(text).replace(/\n/g, '<br>')}</p>`),
    textContent: text || subject,
  };
  if (Array.isArray(attachments) && attachments.length) {
    const fs = require('fs');
    const att = attachments
      .filter((a) => a.path && fs.existsSync(a.path))
      .map((a) => ({ name: a.filename || 'attachment', content: fs.readFileSync(a.path).toString('base64') }));
    if (att.length) body.attachment = att;
  }
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': config.brevo.key, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  return true;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (c) => `$${(c / 100).toFixed(2)}`;
// Fill {{vin}}, {{name}}, {{orderId}}, {{site}}, {{email}}, {{eta}} in admin-written text.
const fill = (str, vars) => String(str || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''));

function wrap(inner) {
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#142033;max-width:560px">
    <div style="background:#0b1f3a;color:#fff;padding:14px 18px;border-radius:10px 10px 0 0;font-weight:bold;font-size:18px">${esc(config.siteName)}</div>
    <div style="border:1px solid #e3e8f0;border-top:0;padding:18px;border-radius:0 0 10px 10px">${inner}
    <p style="color:#5b6b82;font-size:13px;margin-top:22px">Questions? Contact ${esc(config.supportEmail)}.</p></div></div>`;
}
const button = (href, label) =>
  `<p><a href="${esc(href)}" style="background:#1e88f0;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block">${esc(label)}</a></p>`;

async function send({ to, subject, text, html, attachments }) {
  if (!to) return false;
  // Prefer the HTTP API (Brevo) when configured — it works on hosts that block SMTP.
  if (config.brevo.key) {
    try {
      await sendViaBrevo({ to, subject, text, html, attachments });
      return true;
    } catch (e) {
      console.error('[mail] failed:', e.message);
      return false;
    }
  }
  if (!transport) {
    // Email isn't set up: print it so you can still see it while testing.
    if (!config.isProduction) console.log(`\n[mail – not sent, SMTP not set up] To: ${to}\nSubject: ${subject}\n${text}\n`);
    return false;
  }
  try {
    const info = await transport.sendMail({ from: config.smtp.from, to, subject, text, html: html || wrap(`<p>${esc(text).replace(/\n/g, '<br>')}</p>`), attachments });
    console.log('[mail] sent:', subject, '->', to, info && info.response ? `(${info.response})` : '');
    return true;
  } catch (e) {
    console.error('[mail] failed:', e.code || '', e.message, e.response || '');
    return false;
  }
}

function reportEmail(to, vin, link) {
  return send({
    to,
    subject: `Your ${config.siteName} report for ${vin}`,
    text: `Thanks for your order!\n\nYour vehicle history report for VIN ${vin} is ready:\n${link}\n\nKeep this email so you can open the report again.`,
    html: wrap(`<p>Thanks for your order!</p><p>Your vehicle history report for VIN <b>${esc(vin)}</b> is ready.</p>${button(link, 'View your report')}<p style="color:#5b6b82">Keep this email so you can open the report again.</p>`),
  });
}

function orderReceivedEmail(to, vin, orderId, eta) {
  return send({
    to,
    subject: `We got your order${vin ? ` for ${vin}` : ''} — ${config.siteName}`,
    text: `Thanks for your order!\n\nOrder number: ${orderId}\n${vin ? `VIN: ${vin}\n` : ''}\nYour report is being prepared and will be emailed to you within ${eta}.`,
    html: wrap(`<p>Thanks for your order!</p><p><b>Order number:</b> ${esc(orderId)}${vin ? `<br><b>VIN:</b> ${esc(vin)}` : ''}</p><p>Your report is being prepared and will be emailed to you within <b>${esc(eta)}</b>.</p>`),
  });
}

// The "your report is ready" email. Uses the template you set in Admin → Email,
// fills in the placeholders, and (by default) attaches the PDF you uploaded.
function reportReadyEmail(to, vin, orderId, link, opts = {}) {
  const t = (db.data.settings && db.data.settings.email) || {};
  const vars = { vin: vin || '', orderId: orderId || '', site: config.siteName, name: opts.name || '', email: to || '', eta: config.reportEta };

  const subject = fill(t.subject, vars).trim() || `Your report is ready${vin ? ` — ${vin}` : ''}`;
  const heading = fill(t.heading, vars).trim() || 'Your vehicle history report is ready';
  const bodyRaw = fill(t.body, vars).trim() || `Thanks for your order! Your report for VIN ${vin} is ready.`;
  const label = (t.buttonLabel || '').trim() || 'Download your report';
  const signoffRaw = fill(t.signoff, vars).trim();

  const logo = t.logoUrl ? `<p style="margin:0 0 14px"><img src="${esc(t.logoUrl)}" alt="${esc(config.siteName)}" style="max-height:56px;max-width:230px"></p>` : '';
  const signoff = signoffRaw ? `<p style="color:#5b6b82;margin-top:16px">${esc(signoffRaw).replace(/\n/g, '<br>')}</p>` : '';
  const html = wrap(`${logo}<h2 style="margin:0 0 10px;font-size:18px;color:#0b1f3a">${esc(heading)}</h2><p>${esc(bodyRaw).replace(/\n/g, '<br>')}</p>${button(link, label)}<p style="color:#5b6b82;font-size:13px">If the button doesn't work, open: ${esc(link)}</p>${signoff}`);
  const text = `${heading}\n\n${bodyRaw}\n\nDownload: ${link}${signoffRaw ? `\n\n${signoffRaw}` : ''}`;

  const attachments = opts.attachPath && t.attachPdf !== false ? [{ filename: opts.attachName || `report-${vin || orderId}.pdf`, path: opts.attachPath, contentType: 'application/pdf' }] : [];
  return send({ to, subject, text, html, attachments });
}

// Build a preview (subject + html) of the report-ready email without sending it, for the admin editor.
function previewReportReady(template, sample = {}) {
  const prev = db.data.settings.email;
  db.data.settings.email = template; // temporarily use the draft
  const vars = { vin: sample.vin || '1HGCM82633A004352', orderId: sample.orderId || 'ord_0001', site: config.siteName, name: sample.name || 'Alex', email: sample.email || 'customer@email.com', eta: config.reportEta };
  const t = template || {};
  const subject = fill(t.subject, vars).trim() || `Your report is ready — ${vars.vin}`;
  const heading = fill(t.heading, vars).trim() || 'Your vehicle history report is ready';
  const bodyRaw = fill(t.body, vars).trim() || `Thanks for your order! Your report for VIN ${vars.vin} is ready.`;
  const label = (t.buttonLabel || '').trim() || 'Download your report';
  const signoffRaw = fill(t.signoff, vars).trim();
  const logo = t.logoUrl ? `<p style="margin:0 0 14px"><img src="${esc(t.logoUrl)}" alt="${esc(config.siteName)}" style="max-height:56px;max-width:230px"></p>` : '';
  const signoff = signoffRaw ? `<p style="color:#5b6b82;margin-top:16px">${esc(signoffRaw).replace(/\n/g, '<br>')}</p>` : '';
  const html = wrap(`${logo}<h2 style="margin:0 0 10px;font-size:18px;color:#0b1f3a">${esc(heading)}</h2><p>${esc(bodyRaw).replace(/\n/g, '<br>')}</p>${button('#', label)}${t.attachPdf !== false ? '<p style="color:#5b6b82;font-size:13px">📎 report.pdf (attached)</p>' : ''}${signoff}`);
  db.data.settings.email = prev;
  return { subject, html };
}

function receiptEmail(to, item, amountCents, creditsNow) {
  return send({
    to,
    subject: `Your ${config.siteName} receipt`,
    text: `Thanks for your purchase!\n\n${item} – ${money(amountCents)}\nYou now have ${creditsNow} credits. Credits never expire.\n\nRun a report: ${config.baseUrl}`,
    html: wrap(`<p>Thanks for your purchase!</p><p><b>${esc(item)}</b> – ${money(amountCents)}</p><p>You now have <b>${creditsNow}</b> credits. Credits never expire.</p>${button(config.baseUrl, 'Run a report')}`),
  });
}

function resetEmail(to, link) {
  return send({
    to,
    subject: `Reset your ${config.siteName} password`,
    text: `Someone asked to reset the password for this email.\n\nReset it here (link works for 1 hour):\n${link}\n\nIf this wasn't you, ignore this email.`,
    html: wrap(`<p>Someone asked to reset the password for this email.</p>${button(link, 'Reset password')}<p style="color:#5b6b82">The link works for 1 hour. If this wasn't you, ignore this email.</p>`),
  });
}

function reportListEmail(to, list) {
  const lines = list.map((r) => `${r.name} (VIN ${r.vin}) – ${r.date}\n${r.link}`).join('\n\n');
  return send({
    to,
    subject: `Your ${config.siteName} reports`,
    text: `Here are the reports bought with this email:\n\n${lines}`,
    html: wrap(`<p>Here are the reports bought with this email:</p>${list
      .map((r) => `<p><b>${esc(r.name)}</b><br><span style="color:#5b6b82">VIN ${esc(r.vin)} · ${esc(r.date)}</span><br><a href="${esc(r.link)}">Open report</a></p>`)
      .join('')}`),
  });
}

function verifyEmail(to, link) {
  return send({
    to,
    subject: `Confirm your ${config.siteName} email`,
    text: `Welcome to ${config.siteName}!\n\nConfirm your email to finish creating your account:\n${link}`,
    html: wrap(`<p>Welcome to ${esc(config.siteName)}!</p><p>Confirm your email to finish creating your account.</p>${button(link, 'Confirm email')}`),
  });
}

// A reply you (admin) send to a customer's support message.
function supportReplyEmail(to, name, subject, replyText, threadLink) {
  return send({
    to,
    subject: `Re: ${subject || 'your message'} — ${config.siteName}`,
    text: `Hi ${name || 'there'},\n\n${replyText}\n\n${threadLink ? `See the full conversation: ${threadLink}\n\n` : ''}— ${config.siteName} support`,
    html: wrap(`<p>Hi ${esc(name || 'there')},</p><p style="white-space:pre-wrap">${esc(replyText)}</p>${threadLink ? button(threadLink, 'View conversation') : ''}<p style="color:#5b6b82">— ${esc(config.siteName)} support</p>`),
  });
}

// Email YOU (the admin) when something needs attention: a payment or a new message.
function adminAlert(subject, lines, link, linkLabel) {
  const to = config.notifyEmails.join(',');
  if (!to) return false;
  const text = (Array.isArray(lines) ? lines : [lines]).join('\n');
  const html = wrap(`${(Array.isArray(lines) ? lines : [lines]).map((l) => `<p style="margin:4px 0">${esc(l)}</p>`).join('')}${link ? button(link, linkLabel || 'Open dashboard') : ''}`);
  return send({ to, subject: `[${config.siteName}] ${subject}`, text, html });
}

module.exports = {
  send,
  reportEmail,
  orderReceivedEmail,
  reportReadyEmail,
  previewReportReady,
  receiptEmail,
  resetEmail,
  reportListEmail,
  verifyEmail,
  supportReplyEmail,
  adminAlert,
  enabled: !!transport,
};
