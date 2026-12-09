#!/usr/bin/env bash
# =============================================================================
#  VINFAX one-time server setup for an AlexHost (or any) Ubuntu 22.04/24.04 VPS.
#
#  WHAT IT DOES: installs Node 22, PM2, Nginx and a free SSL certificate,
#  turns on a firewall, hardens SSH (key logins only), enables automatic
#  security updates, and sets up a nightly backup of your data folder.
#
#  REQUIREMENTS:
#   - A VPS (NOT shared hosting). On shared hosting a Node app can't run; ask
#     AlexHost to move you to a VPS, or use a Node host like Render.
#   - You can SSH in as root (or a sudo user).
#   - A domain name pointed at this server's IP (an A record).
#
#  HOW TO RUN (on the server, not your PC):
#     sudo bash alexhost-setup.sh yourdomain.com you@email.com
#
#  It does NOT deploy the app itself — see DEPLOY-ALEXHOST.md for that.
#  Nothing here buys or changes your hosting plan.
# =============================================================================
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
APP_USER="vinfax"
APP_DIR="/home/$APP_USER/app"

if [[ -z "$DOMAIN" || -z "$EMAIL" ]]; then
  echo "Usage: sudo bash alexhost-setup.sh <domain> <email-for-ssl>"
  exit 1
fi
if [[ $EUID -ne 0 ]]; then echo "Please run with sudo/root."; exit 1; fi

echo "==> Updating the system"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y && apt-get upgrade -y

echo "==> Installing Node.js 22, Nginx, tools"
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs nginx ufw fail2ban unattended-upgrades
npm install -g pm2

echo "==> Creating the app user '$APP_USER'"
id -u "$APP_USER" &>/dev/null || adduser --disabled-password --gecos "" "$APP_USER"
mkdir -p "$APP_DIR"; chown -R "$APP_USER:$APP_USER" "/home/$APP_USER"

echo "==> Firewall: allow SSH + web only"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "==> Hardening SSH (key logins only — make sure your key works first!)"
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
systemctl restart ssh || systemctl restart sshd || true

echo "==> Automatic security updates"
dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo "==> Nginx reverse proxy for $DOMAIN -> 127.0.0.1:3000"
cat >/etc/nginx/sites-available/vinfax <<NGINX
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;
    client_max_body_size 30m;   # allow report PDF uploads from the admin
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
ln -sf /etc/nginx/sites-available/vinfax /etc/nginx/sites-enabled/vinfax
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "==> Free SSL certificate (Let's Encrypt)"
apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect || \
  echo "!! SSL step failed — check your domain's DNS points here, then run: certbot --nginx -d $DOMAIN"

echo "==> Nightly backup of the data folder (kept 14 days) at 3am"
cat >/etc/cron.daily/vinfax-backup <<CRON
#!/usr/bin/env bash
set -e
mkdir -p /home/$APP_USER/backups
tar czf /home/$APP_USER/backups/data-\$(date +%F).tgz -C "$APP_DIR" data 2>/dev/null || true
ls -1t /home/$APP_USER/backups/data-*.tgz | tail -n +15 | xargs -r rm -f
CRON
chmod +x /etc/cron.daily/vinfax-backup

echo ""
echo "============================================================"
echo " Base server is ready."
echo " Next: deploy the app — see DEPLOY-ALEXHOST.md."
echo "   App should run as user '$APP_USER' in $APP_DIR on port 3000."
echo "============================================================"
