# Deploy VINFAX on AlexHost

This runs your site 24/7 on an AlexHost VPS so orders come in and you deliver
reports from your phone, even with your computer off.

## 0. First: VPS or shared hosting?

You need a **VPS** (a server you control). A Node app can't run on shared/cPanel
hosting. In your AlexHost client area, your product will say "VPS", "KVM", or
"Cloud". If it says "Shared" or "cPanel", ask AlexHost to switch you to a VPS.
I can't log in to AlexHost to check, so please confirm this first.

## 1. Point your domain at the server

In your domain's DNS, add an **A record** for `yourdomain.com` (and `www`) to the
server's IP address. Give it a few minutes.

## 2. One-time server setup

SSH into the server as root and run the included script. It installs Node 22,
PM2, Nginx, a free SSL certificate, a firewall, SSH hardening, auto security
updates, and nightly backups:

```
scp scripts/alexhost-setup.sh root@YOUR_SERVER_IP:/root/
ssh root@YOUR_SERVER_IP
bash alexhost-setup.sh yourdomain.com you@email.com
```

> Before this, make sure you can SSH in **with an SSH key** — the script turns
> off password login for safety.

## 3. Upload the app

From your PC, in the project folder:

```
scp -r . vinfax@YOUR_SERVER_IP:/home/vinfax/app
```

(Or use `git clone` on the server. Don't upload `node_modules`, `data`, or `.env`.)

## 4. Configure and start it

On the server:

```
ssh vinfax@YOUR_SERVER_IP
cd ~/app
cp .env.example .env
nano .env      # fill in the values below, then Ctrl+O, Enter, Ctrl+X
npm install --omit=dev
pm2 start server.js --name vinfax
pm2 save
pm2 startup    # run the line it prints, so it restarts on reboot
```

### What to put in `.env`

```
NODE_ENV=production
BASE_URL=https://yourdomain.com
SITE_NAME=VINFAX
ADMIN_EMAILS=you@youremail.com          # your admin login email
APP_SECRET=<a long random string>

MANUAL_FULFILLMENT=true                  # you deliver each report yourself
REPORT_ETA=5–30 minutes
REPORT_LINK_DAYS=7

# Payments (Stripe test keys first, then live)
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...          # from the webhook in step 5

# Email (so customers get their reports). Gmail needs an App Password.
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=you@gmail.com
SMTP_PASS=your-app-password
MAIL_FROM="VINFAX <you@gmail.com>"
```

Leave all the CARFAX/VinAudit provider fields blank — in manual mode you supply
the report yourself, so no provider is called.

## 5. Stripe webhook

In the Stripe dashboard → Developers → Webhooks → add endpoint:
`https://yourdomain.com/webhooks/stripe`, event `checkout.session.completed`
(also `checkout.session.async_payment_succeeded`). Copy the signing secret into
`STRIPE_WEBHOOK_SECRET` and `pm2 restart vinfax`.

## 6. Test it (test mode first)

1. Use Stripe **test** keys. Buy a single report on the site with test card
   `4242 4242 4242 4242`.
2. It should land in the admin under **Reports to send**.
3. On your phone, open `https://yourdomain.com/admin`, sign in with your admin
   email, pick the order, upload a sample PDF, and tap **Send report**.
4. Check the buyer email gets the confirmation and then the report link, and that
   the link downloads the PDF.
5. When all good, switch to Stripe **live** keys and `pm2 restart vinfax`.

## Everyday use

- `pm2 logs vinfax` — see what's happening.
- `pm2 restart vinfax` — after changing `.env`.
- Backups land in `/home/vinfax/backups` nightly. Copy them somewhere safe now
  and then.

## Updating the app later

```
scp -r . vinfax@YOUR_SERVER_IP:/home/vinfax/app
ssh vinfax@YOUR_SERVER_IP "cd ~/app && npm install --omit=dev && pm2 restart vinfax"
```

Your `data/` folder (accounts, orders, reports) is kept across updates.
