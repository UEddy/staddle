#!/usr/bin/env bash
# Turns a fresh Ubuntu 24.04 server into the home of Staddle's test desk. Safe to run
# again: every step checks what is already there. Test networks only.
set -euo pipefail
NODE=v22.24.0
NODE_SHA=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2
. "$(dirname "$0")/tool.env"
app=/opt/staddle
stage() { echo "$(date -u +%T) $*"; }
fetch() { curl -fsSL --retry 5 --retry-delay 5 --retry-all-errors "$1" -o "$2" && echo "$3  $2" | sha256sum -c --quiet; }

stage "updates"
cp "$app"/server/units/* /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q --now staddle-update.timer

stage "memory to spare"
if [ ! -f /swapfile ]; then fallocate -l 1G /swapfile; chmod 600 /swapfile; mkswap -q /swapfile; echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi
swapon -a

stage "node"
if [ "$(node -v 2>/dev/null)" != "$NODE" ]; then
  fetch "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz" /tmp/node.txz "$NODE_SHA"
  tar xJf /tmp/node.txz -C /usr/local --strip-components=1 --exclude='*.md' --exclude='*/LICENSE'
  rm /tmp/node.txz
fi

stage "wallet tool"
if ! echo "$TOOL_SHA  /usr/local/bin/zcash-devtool" | sha256sum -c --quiet 2>/dev/null; then
  fetch "$TOOL_URL" /tmp/devtool "$TOOL_SHA"
  install -m 755 /tmp/devtool /usr/local/bin/zcash-devtool
  rm /tmp/devtool
fi

stage "accounts and folders"
id staddle >/dev/null 2>&1 || useradd --system --home /nonexistent --shell /usr/sbin/nologin staddle
install -d -m 700 -o staddle -g staddle /var/lib/staddle
install -d -m 755 -o staddle -g staddle /var/lib/staddle-public

stage "libraries"
npm ci --prefix "$app" --ignore-scripts --no-audit --no-fund --silent

stage "firewall"
ufw default deny incoming >/dev/null
ufw allow 80/tcp >/dev/null
ufw --force enable >/dev/null
# Nobody signs in to this server. Changes arrive from the repository.
systemctl disable --now ssh.socket ssh.service 2>/dev/null || true

stage "services"
systemctl enable -q staddle-bridge staddle-desk staddle-status
systemctl stop staddle-progress 2>/dev/null || true
systemctl restart staddle-bridge staddle-status
systemctl restart --no-block staddle-desk
stage "ready"
