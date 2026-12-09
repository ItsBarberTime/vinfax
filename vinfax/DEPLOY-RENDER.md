# Deploy to Render (via GitHub)

Yes — connect the repo to GitHub, then point Render at it. Every time you
`git push`, Render rebuilds and redeploys automatically.

## 1. Put the code on GitHub
```
cd vinfax
git init
git add .
git commit -m "VIN Reports site"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/vinfax.git
git push -u origin main
```
(`.gitignore` already keeps `node_modules`, `.env`, and your `data/` folder out of GitHub.)

## 2. Create the service on Render
Easiest way — this repo includes `render.yaml`:
1. Render dashboard → **New +** → **Blueprint**.
2. Pick your GitHub repo. Render reads `render.yaml` and sets everything up.
3. Fill in the environment variables it asks for (see below).

Or do it by hand: **New +** → **Web Service** → your repo, then:
- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/health`

## 3. IMPORTANT — keep your data (add a Disk)
Render wipes a service's files on every deploy. Your database (`db.json`) and the
report PDFs you upload live in files, so **you must add a persistent Disk** or you'll
lose orders and uploaded reports on the next deploy.

- The included `render.yaml` already adds one: a 1 GB disk mounted at `/var/data`,
  with `DATA_DIR=/var/data` so the app writes there.
- A Disk requires the **Starter** instance (or higher) — not the free tier.
- If you ever create the service by hand, add the Disk under **Settings → Disks**
  and set `DATA_DIR` to its mount path.

## 4. Environment variables to set in Render
| Variable | What to put |
|---|---|
| `NODE_ENV` | `production` |
| `DATA_DIR` | `/var/data` (the disk mount) |
| `BASE_URL` | your Render URL, e.g. `https://vinfax.onrender.com` (or your domain) |
| `SITE_NAME` | your site's name |
| `SUPPORT_EMAIL` | the email customers see |
| `ADMIN_EMAILS` | your admin email |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | your first admin login — **use a strong password** |
| `NOTIFY_EMAIL` | where "new payment / new message" alerts go (optional) |
| `MANUAL_FULFILLMENT` | `true` (you deliver reports yourself) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | from your Stripe dashboard |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | your email provider |

## 5. Stripe webhook
After the site is live, in Stripe add a webhook endpoint:
`https://YOUR-RENDER-URL/api/stripe/webhook`
and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

## Render vs. a VPS (AlexHost)
- **Render**: easiest — push to GitHub and it deploys itself, HTTPS is automatic.
  You pay for the Starter plan + the disk. Great to launch fast.
- **AlexHost VPS**: more control and often cheaper at scale, but you manage the
  server yourself. See `DEPLOY-ALEXHOST.md`.

Either way the app is the same; only the hosting differs.
