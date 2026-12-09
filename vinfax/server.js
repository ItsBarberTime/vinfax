require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const config = require('./src/config');
const { attachUser } = require('./src/auth');
const payments = require('./src/payments');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self)');
  next();
});

// Stripe needs the raw body, so this comes before express.json()
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), payments.webhook);

app.get('/api/paypal/return', payments.paypalReturn);
// Admin may upload report PDFs (base64), so the admin API needs a bigger body limit.
app.use('/api/admin', express.json({ limit: '35mb' }));
app.use(express.json({ limit: '100kb' }));
app.use(attachUser);

// Block cross-site form posts: API writes must be JSON from our own origin.
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!req.is('application/json')) return res.status(415).json({ error: 'JSON required.' });
    const origin = req.headers.origin;
    if (origin) {
      let host = null;
      try {
        host = new URL(origin).host;
      } catch {
        /* "null" or malformed origin */
      }
      if (host !== req.headers.host) return res.status(403).json({ error: 'Bad origin.' });
    }
  }
  next();
});

app.use('/api/admin', require('./src/routes/admin'));
app.use('/api', require('./src/routes/api'));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/robots.txt', (_req, res) =>
  res.type('text/plain').send(`User-agent: *\nDisallow: /api/\nDisallow: /admin\nDisallow: /account\nDisallow: /report\nDisallow: /order\nSitemap: ${config.baseUrl}/sitemap.xml\n`)
);
app.get('/sitemap.xml', (_req, res) => {
  const pages = ['/', '/packages', '/auctions', '/find-report', '/support', '/privacy', '/terms'];
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages
      .map((p) => `<url><loc>${config.baseUrl}${p}</loc></url>`)
      .join('')}</urlset>`
  );
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use((_req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

require('./src/seedAdmin')();

app.listen(config.port, () => {
  const f = config.features;
  console.log(`\n  ${config.siteName} is running at ${config.baseUrl}\n`);
  console.log(`  History reports : ${f.history}`);
  console.log(`  Plate search    : ${f.plate}`);
  console.log(`  Auction history : ${f.auction}`);
  console.log(`  Payments        : ${f.payments}`);
  console.log(`  PayPal          : ${f.paypal}`);
  console.log(`  Email           : ${f.email}${config.verifyEmail ? ' (new accounts must verify email)' : ''}`);
  if (Object.values(f).includes('demo')) console.log(`\n  "demo" = sample data / no real charges. Add keys in .env to go live.`);
  if (config.isProduction) {
    const warn = [];
    if (f.history === 'off') warn.push('VinAudit keys missing – reports are switched OFF');
    if (f.payments === 'off' && f.paypal === 'off') warn.push('No Stripe or PayPal keys – checkout is switched OFF');
    if (f.paypal === 'live' && config.paypal.mode !== 'live') warn.push('PAYPAL_MODE=sandbox – change to live to take real PayPal payments');
    if (!process.env.STRIPE_WEBHOOK_SECRET) warn.push('STRIPE_WEBHOOK_SECRET missing – paid orders only finish when the buyer returns to the site');
    if (f.email === 'off') warn.push('SMTP missing – buyers won\'t get report emails or password resets');
    if (!config.baseUrl.startsWith('https://')) warn.push('BASE_URL should be your https:// address');
    if (!config.adminEmails.length) warn.push('ADMIN_EMAILS is empty – nobody can open the admin panel');
    if (config.vinaudit.key && config.vinaudit.mode === 'test') warn.push('VINAUDIT_MODE=test – change to live to sell real reports');
    for (const w of warn) console.log(`  WARNING: ${w}`);
    if (!warn.length) console.log('  All set for live sales.');
  }
  console.log('');
});
