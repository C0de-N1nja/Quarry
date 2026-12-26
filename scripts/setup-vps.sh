#!/usr/bin/env bash
# Generic 1-command Ubuntu 24.04 VPS setup for Quarry (DigitalOcean, Azure, Hetzner, etc.)
# Usage: bash scripts/setup-vps.sh
set -euo pipefail

echo "==> [1/6] Ensuring 4GB swapfile safety net..."
if ! swapon --show | grep -q '/swapfile'; then
  sudo fallocate -l 4G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=4096
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> [2/6] Installing Node.js 22 & PM2..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs build-essential python3 python3-venv
fi
command -v pm2 >/dev/null 2>&1 || sudo npm install -g pm2

echo "==> [3/6] Installing Tailscale (private encrypted phone & laptop access)..."
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi

echo "==> [4/6] Installing Quarry server & client dependencies..."
npm --prefix server install --omit=dev
npm --prefix client install
npm --prefix client run build

echo "==> [5/6] Starting Quarry 24/7 with PM2..."
pm2 start ecosystem.config.js
pm2 save
pm2 startup systemd -u "$USER" --hp "$HOME" | tail -n 1 | bash || true

echo "==> [6/6] Setup complete!"
echo "Next steps:"
echo "  1. Run: sudo tailscale up"
echo "  2. Copy your .env (and optional server/db/hunting.db) to this VPS and run: pm2 restart all"
echo "  3. Open Quarry privately on your phone or laptop at: http://$(tailscale ip -4 2>/dev/null || echo '<tailscale-ip>'):3000"
