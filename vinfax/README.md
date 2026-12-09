# VINFAX website

A complete vehicle history report website:

- VIN search, license plate search (by state) and a phone-camera VIN barcode scanner
- Free availability check, showing **Available / Not available / Disabled** for each report type
- Vehicle history reports (titles, brands, accidents, salvage, theft, odometer, liens, sales) with print/PDF
- Free auction history page
- Accounts, credits and 6 credit packages (Lite to Enterprise)
- $4.99 single report, $0.99 first report for new accounts
- Stripe checkout and webhook (guest checkout works too)
- "My Reports" account page and an admin panel (revenue, orders, users, credit adjustments, support messages, searches)
- Support/feedback form, Telegram link, privacy and terms templates
- Password reset by email, and "Find my report" so guests can get their report links again
- Free NHTSA safety recalls in every report, plus English and Spanish PDF downloads
- Automatic full refund if a guest pays and the report can't be delivered (account holders get a credit back instead)
- Refund button in the admin panel (takes package credits back)
- **PayPal** as a second way to pay (single reports and packages), with refunds
- New accounts confirm their email before signing in (turns on automatically once email is set up)
- Optional Cloudflare "verify you are human" box on sign up / sign in (free Turnstile)
- Dark blue look like vinfax.com: VIN and plate search stacked, then a result card with **Pay $4.99**, **PayPal** and **Search again**
- Promo codes at checkout (create them in Stripe → Coupons), Apple Pay / Google Pay automatically through Stripe
- Email receipts, robots.txt and sitemap.xml, and a /health check for hosting

**Data sources (all licensed):**

| Feature | Provider | Notes |
|---|---|---|
| History reports | **VinAudit** (NMVTIS-approved) | `query` is free, `pullreport` costs one VinAudit credit |
| Vehicle specs | **NHTSA vPIC** | Free US-government VIN decoder, no key |
| Plate → VIN | **auto.dev** | Bearer API key, usage-based pricing |
| Auction history | Any JSON API you choose | Set `AUCTION_API_URL` |

Without keys the site runs in **demo mode** with sample data and fake payments, so you can try everything first.
Demo mode is automatically **disabled when `NODE_ENV=production`**, so the live site never shows fake data or gives out free reports.

---

## 1. Run it on Windows

1. Install **Node.js 20 or newer** (LTS) from https://nodejs.org
2. Unzip this folder, for example to `C:\vinfax`
3. Open **Command Prompt** and run:

```
cd C:\vinfax
copy .env.example .env
npm install
npm start
```

4. Open http://localhost:3000

Or just **double-click `start.bat`**. It installs and starts everything for you.

To make yourself admin: put your email in `ADMIN_EMAILS` in `.env`, restart (`Ctrl+C` then `npm start`), then register or sign in with that email. The **Admin** button appears in the header.

## 2. Go live

1. **VinAudit**: sign up at https://www.vinaudit.com/vehicle-history-api. Put `VINAUDIT_KEY`, `VINAUDIT_USER` and `VINAUDIT_PASS` in `.env`.
   Keep `VINAUDIT_MODE=test` while testing (only VinAudit's test VINs work), then change it to `live`.
2. **Stripe**: get your secret key from https://dashboard.stripe.com/apikeys and put it in `STRIPE_SECRET_KEY`.
   In Stripe, go to Developers, then Webhooks, and add an endpoint:
   `https://YOURDOMAIN.com/api/stripe/webhook` with events `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
   Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
3. **PayPal** (optional): at https://developer.paypal.com/dashboard/applications create an app, then put `PAYPAL_CLIENT_ID` and `PAYPAL_SECRET` in `.env`. Test with `PAYPAL_MODE=sandbox` and a sandbox buyer account, then switch to `live` keys and `PAYPAL_MODE=live`. No webhook needed: the payment is taken when the buyer returns from PayPal.
   **Bot check** (optional, free): Cloudflare dashboard → Turnstile → Add site → put `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` in `.env`.
4. **auto.dev** (plate search): get an API key at https://www.auto.dev/plate-to-vin and put it in `AUTODEV_API_KEY`.
5. **Auction history** (optional): set `AUCTION_API_URL` to your provider's URL with `{vin}` where the VIN goes, plus `AUCTION_API_KEY`.
   The site reads common field names (`sale_date`, `lot_number`, `odometer`, `primary_damage`, `final_bid`, `images`...). If your provider names things differently, edit `normalizeLot` in `src/providers/auction.js`.
6. **Email** (needed for live sales): fill in the `SMTP_*` settings so guests get their report link by email.
7. Set `BASE_URL=https://yourdomain.com` and `NODE_ENV=production`.

The console shows `live / demo / off` for each feature when the server starts.

## 3. Hosting

**Easiest: Render.com (about $7/month + $0.25/GB disk)**
1. Put this folder in a GitHub repository (private is fine). Don't upload `.env`.
2. On Render: **New + → Blueprint →** pick the repo. It reads `render.yaml` and sets everything up, including a disk for your data.
3. Fill in the blank values it asks for (your keys, `BASE_URL=https://yourdomain.com`, `ADMIN_EMAILS`).
4. In Render → Settings → Custom Domains, add `yourdomain.com` and follow the DNS steps. HTTPS is automatic.
5. Watch the logs: when everything is set it prints **"All set for live sales."** Otherwise it lists exactly what's missing.

A `Dockerfile` is included too, if you prefer another host.

Any Node host works: Render, Railway, a DigitalOcean droplet or a VPS.

- Start command: `npm start`
- Add your `.env` values as environment variables in the host's dashboard
- **Persistent disk:** data is saved in `data/db.json`. On Render or Railway, attach a persistent disk/volume and set `DATA_DIR` to its path, or you'll lose data on each deploy.
- Point vinfax.com at the host and turn on HTTPS (most hosts do this for you)
- Back up `data/db.json` regularly

The JSON database is fine for launch and moderate traffic. If the site gets busy, move to Postgres. Every database call is in `src/db.js` and the routes.

## 4. Change prices and packages

- Single and intro price: `PRICE_SINGLE_CENTS` and `PRICE_INTRO_CENTS` in `.env` (`PRICE_INTRO_CENTS=0` turns the offer off)
- Packages: edit the `packages` list in `src/config.js`

**Check your margins:** VinAudit charges per report pulled. Compare your VinAudit per-report cost with the cheapest package (Enterprise is $1.00 per report) and Stripe's fees before launch.

## 5. Files

```
server.js                  Starts the web server
.env.example               All settings (copy to .env)
src/config.js              Prices, packages, feature switches
src/db.js                  JSON-file database
src/auth.js                Accounts, passwords (scrypt), sessions
src/vin.js                 VIN cleanup and check-digit validation
src/reports.js             Availability check, report building, summary
src/orders.js              Orders and fulfillment (adds credits / delivers report)
src/payments.js            Stripe Checkout + webhook
src/mailer.js              Optional emails
src/ratelimit.js           Basic abuse protection
src/providers/vinaudit.js  VinAudit history API
src/providers/nhtsa.js     NHTSA VIN decoder
src/providers/plate.js     auto.dev plate to VIN
src/providers/auction.js   Auction history adapter
src/providers/mock.js      Demo data (development only)
src/routes/api.js          Public API
src/routes/admin.js        Admin API
public/                    Website pages, CSS and JS
```

## 6. Before launch checklist

- [ ] Real keys in `.env`, `NODE_ENV=production`, `VINAUDIT_MODE=live`
- [ ] Stripe webhook added and tested with a real $0.99 purchase
- [ ] PayPal live keys tested with a real $0.99 purchase (if you use PayPal)
- [ ] Your own logo in `public/img/logo.svg` (don't reuse vinfax's fox)
- [ ] `SUPPORT_EMAIL`, `TELEGRAM_URL` and `ADMIN_EMAILS` set
- [ ] Privacy Policy and Terms reviewed by a lawyer (they're templates)
- [ ] Persistent storage and backups for `data/`
- [ ] Don't use the CARFAX or AutoCheck names or logos in marketing. Reports come from VinAudit, not CARFAX.
