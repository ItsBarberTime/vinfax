const path = require('path');

const env = process.env;
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
const port = num(env.PORT, 3000);
const isProduction = env.NODE_ENV === 'production';

const config = {
  port,
  isProduction,
  // Demo data / fake payments. Normally only outside production, but you can
  // deliberately turn it on in production for a test launch with DEMO_MODE=true.
  demo: !isProduction || String(env.DEMO_MODE || '').toLowerCase() === 'true',
  baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  siteName: env.SITE_NAME || 'VINFAX',
  supportEmail: env.SUPPORT_EMAIL || 'support@example.com',
  telegramUrl: env.TELEGRAM_URL || '',
  replyHours: num(env.SUPPORT_REPLY_HOURS, 6),
  adminEmails: (env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  // Optional: create an admin login automatically on first run (so you don't
  // have to register it). Change or remove before going live.
  seedAdmin: {
    email: String(env.SEED_ADMIN_EMAIL || '').trim().toLowerCase(),
    password: env.SEED_ADMIN_PASSWORD || '',
  },
  dataDir: env.DATA_DIR || path.join(__dirname, '..', 'data'),

  pricing: {
    singleCents: num(env.PRICE_SINGLE_CENTS, 499),
    introCents: num(env.PRICE_INTRO_CENTS, 99),
  },

  packages: [
    { id: 'lite', name: 'Lite', priceCents: 2500, credits: 6, tagline: 'Good for small quick checks' },
    { id: 'basic', name: 'Basic', priceCents: 5000, credits: 14, tagline: 'Perfect for light users' },
    { id: 'starter', name: 'Starter', priceCents: 10000, credits: 32, tagline: 'Perfect for getting started' },
    { id: 'growth', name: 'Growth', priceCents: 30000, credits: 120, tagline: 'More credits, more savings' },
    { id: 'professional', name: 'Professional', priceCents: 55000, credits: 300, tagline: 'Lower cost per report' },
    { id: 'enterprise', name: 'Enterprise', priceCents: 95000, credits: 950, tagline: 'Best value for high-volume users', popular: true },
  ],

  vinaudit: {
    key: env.VINAUDIT_KEY || '',
    user: env.VINAUDIT_USER || '',
    pass: env.VINAUDIT_PASS || '',
    mode: (env.VINAUDIT_MODE || 'test').toLowerCase(),
  },
  // Which report provider to use: vinaudit | carfax | custom | mock (see src/providers/registry.js)
  reportProvider: (
    env.REPORT_PROVIDER ||
    (env.VINAUDIT_KEY ? 'vinaudit' : env.CUSTOM_REPORT_URL ? 'custom' : env.CARFAX_REPORT_URL ? 'carfax' : '')
  ).toLowerCase(),
  custom: {
    name: env.CUSTOM_PROVIDER_NAME || 'custom',
    checkUrl: env.CUSTOM_CHECK_URL || '',
    reportUrl: env.CUSTOM_REPORT_URL || '',
    method: (env.CUSTOM_METHOD || 'GET').toUpperCase(),
    key: env.CUSTOM_API_KEY || '',
    keyHeader: env.CUSTOM_API_KEY_HEADER || 'Authorization',
    format: (env.CUSTOM_REPORT_FORMAT || 'json').toLowerCase(),
    mapFile: env.CUSTOM_MAP_FILE || path.join(__dirname, '..', 'provider-map.json'),
  },
  // CARFAX adapter. Inert until you supply real values from a signed CARFAX
  // agreement's API docs. See CARFAX-INTEGRATION.md.
  carfax: {
    name: 'carfax',
    checkUrl: env.CARFAX_CHECK_URL || '',
    reportUrl: env.CARFAX_REPORT_URL || '',
    method: (env.CARFAX_METHOD || 'GET').toUpperCase(),
    key: env.CARFAX_API_KEY || '',
    keyHeader: env.CARFAX_API_KEY_HEADER || 'Authorization',
    mapFile: env.CARFAX_MAP_FILE || path.join(__dirname, '..', 'provider-map.carfax.json'),
  },
  autodev: { key: env.AUTODEV_API_KEY || '' },
  auction: {
    url: env.AUCTION_API_URL || '',
    key: env.AUCTION_API_KEY || '',
    header: env.AUCTION_API_KEY_HEADER || 'Authorization',
  },
  paypal: {
    clientId: env.PAYPAL_CLIENT_ID || '',
    secret: env.PAYPAL_SECRET || '',
    mode: (env.PAYPAL_MODE || 'sandbox').toLowerCase(),
  },
  turnstile: { siteKey: env.TURNSTILE_SITE_KEY || '', secret: env.TURNSTILE_SECRET || '' },
  stripe: {
    secret: env.STRIPE_SECRET_KEY || '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: num(env.SMTP_PORT, 587),
    user: env.SMTP_USER || '',
    // Gmail shows app passwords as "abcd efgh ijkl mnop" but auth fails if the
    // spaces are included, so strip all whitespace to be safe.
    pass: String(env.SMTP_PASS || '').replace(/\s+/g, ''),
    from: env.MAIL_FROM || 'no-reply@example.com',
  },
  // Brevo HTTP email API — used instead of SMTP when BREVO_API_KEY is set.
  // (SMTP ports are blocked on Render and many other hosts, so this is the
  // reliable way to send mail in production.)
  brevo: {
    key: env.BREVO_API_KEY || '',
  },
};

// Is the selected report provider configured with real credentials/endpoints?
// (Kept here, as simple checks, so config.js doesn't have to load the modules.)
const providerConfigured = {
  vinaudit: () => !!config.vinaudit.key,
  carfax: () => !!config.carfax.reportUrl,
  custom: () => !!config.custom.reportUrl,
  mock: () => true,
};
// Manual fulfillment: you (the admin) produce each report yourself and deliver it
// from the dashboard. No automatic provider pull. Turned on by REPORT_PROVIDER=manual
// or MANUAL_FULFILLMENT=true.
config.manualFulfillment = config.reportProvider === 'manual' || String(env.MANUAL_FULFILLMENT || '').toLowerCase() === 'true';
// How long you tell customers to expect their report (shown on the site + emails).
config.reportEta = env.REPORT_ETA || '5–30 minutes';
// How long a delivered report download link stays valid.
config.reportLinkDays = Number(env.REPORT_LINK_DAYS || 7);

config.historyConfigured = config.manualFulfillment || (providerConfigured[config.reportProvider] || (() => false))();

// A seeded admin email is always treated as an admin.
if (config.seedAdmin.email && !config.adminEmails.includes(config.seedAdmin.email)) config.adminEmails.push(config.seedAdmin.email);

// Where "you got a payment / a new message" alerts are sent. Defaults to your admin
// emails; set NOTIFY_EMAIL to send them somewhere else (e.g. a phone-friendly inbox).
config.notifyEmails = (env.NOTIFY_EMAIL ? env.NOTIFY_EMAIL.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : config.adminEmails.slice());

config.features = {
  history: config.manualFulfillment ? 'manual' : config.historyConfigured ? 'live' : config.demo ? 'demo' : 'off',
  plate: config.autodev.key ? 'live' : config.demo ? 'demo' : 'off',
  auction: config.auction.url ? 'live' : config.demo ? 'demo' : 'off',
  payments: config.stripe.secret ? 'live' : config.demo ? 'demo' : 'off',
  email: config.brevo.key || config.smtp.host ? 'live' : 'off',
  paypal: config.paypal.clientId && config.paypal.secret ? 'live' : 'off',
};
// New accounts must confirm their email before signing in (only when email sending works).
config.verifyEmail = config.features.email === 'live' && env.REQUIRE_EMAIL_VERIFICATION !== 'false';

module.exports = config;
