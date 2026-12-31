#!/usr/bin/env bash
# Runs the desk. The first time, it makes the desk's shielded test wallet and publishes
# its address. The phrase stays in the wallet folder, sealed.
set -euo pipefail
cd "$(dirname "$0")/.."
export ZCASH_WALLET=/var/lib/staddle/wallet ZCASH_IDENTITY=/var/lib/staddle/wallet.age ZCASH_SERVER=127.0.0.1:9067
if [ ! -f /var/lib/staddle/ready ]; then
  rm -rf "$ZCASH_WALLET" "$ZCASH_IDENTITY"
  # An empty line asks for a new phrase.
  echo | zcash-devtool wallet -w "$ZCASH_WALLET" init --name desk -i "$ZCASH_IDENTITY" -n test -s "$ZCASH_SERVER" > /dev/null
  touch /var/lib/staddle/ready
fi
zcash-devtool wallet -w "$ZCASH_WALLET" list-addresses --receiver orchard 2>/dev/null | grep -oE 'utest1[a-z0-9]+' | head -1 > /var/lib/staddle-public/zcash
exec node desk/desk.mjs --every=25
