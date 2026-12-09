// Tiny JSON-file database. Zero setup, works on Windows/Mac/Linux.
// Good for launch and moderate traffic. Swap for Postgres/MySQL later if you grow.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const FILE = path.join(config.dataDir, 'db.json');
const EMPTY = { users: [], sessions: [], orders: [], reports: [], messages: [], searches: [], packages: [], audit: [], cannedResponses: [] };

const DEFAULT_EMAIL = {
  logoUrl: '',
  subject: 'Your report is ready — {{vin}}',
  heading: 'Your vehicle history report is ready',
  body: 'Thanks for your order! Your full report for VIN {{vin}} is attached to this email and can also be downloaded with the button below.',
  buttonLabel: 'Download your report',
  signoff: 'Thank you,\n{{site}}',
  attachPdf: true,
};

// Starter quick replies so you begin with examples you can edit or delete.
const DEFAULT_CANNED = [
  { title: 'How long does my report take?', body: 'After you pay, I prepare your full report myself and email it to you, usually within 5–30 minutes during business hours.' },
  { title: "What's included in the report?", body: 'Title history, odometer readings, accident and salvage records, open recalls, past sales and more — a complete vehicle history.' },
  { title: "I paid but haven't received my report", body: "Sorry about that! Reply with your order number and I'll resend it to you right away." },
  { title: 'Do you offer refunds?', body: "If I can't produce your report, you get a full refund or a free credit. Just reach out with your order number." },
];

let data;

function load() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (fs.existsSync(FILE)) {
    data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const k of Object.keys(EMPTY)) if (!Array.isArray(data[k])) data[k] = [];
  } else {
    data = structuredClone(EMPTY);
    save();
  }
  // Settings object (not an array): site-wide admin-editable flags.
  if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) data.settings = {};
  if (data.settings.packagesEnabled === undefined) data.settings.packagesEnabled = true;
  // Seed packages from config on first run so the admin starts with the defaults.
  if (!data.packages.length && !data.settings.packagesSeeded) {
    data.packages = (config.packages || []).map((p, i) => ({ ...p, active: true, sort: i }));
    data.settings.packagesSeeded = true;
  }
  // Report-ready email template (admin-editable in the dashboard).
  if (!data.settings.email || typeof data.settings.email !== 'object') data.settings.email = { ...DEFAULT_EMAIL };
  else for (const k of Object.keys(DEFAULT_EMAIL)) if (data.settings.email[k] === undefined) data.settings.email[k] = DEFAULT_EMAIL[k];
  // Seed quick replies once.
  if (!data.cannedResponses.length && !data.settings.cannedSeeded) {
    data.cannedResponses = DEFAULT_CANNED.map((c, i) => ({ id: id('faq'), ...c, sort: i }));
    data.settings.cannedSeeded = true;
  }
  // Upgrade any old flat support messages into conversation threads.
  for (const m of data.messages) {
    if (!Array.isArray(m.messages)) {
      m.messages = [{ from: 'customer', text: m.message || '', at: m.createdAt || new Date().toISOString() }];
      m.subject = m.subject || 'Support request';
      m.status = m.done ? 'closed' : 'open';
      m.token = m.token || token();
      m.lastFrom = m.lastFrom || 'customer';
      if (m.unreadForAdmin === undefined) m.unreadForAdmin = !m.done;
      delete m.message;
    }
  }
}

function save() {
  if (data.searches.length > 5000) data.searches = data.searches.slice(-5000);
  if (data.audit && data.audit.length > 5000) data.audit = data.audit.slice(-5000);
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
}

const id = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const token = () => crypto.randomBytes(24).toString('base64url');

load();

module.exports = {
  get data() {
    return data;
  },
  save,
  id,
  token,
};
