#!/usr/bin/env bash
# Runs the desk. The first time, it makes the desk's test keys and shielded wallet, and
# publishes their addresses. The wallet's phrase stays in its folder, sealed.
set -euo pipefail
cd "$(dirname "$0")/.."
home=${DESK_HOME:-/var/lib/staddle}
shown=${PUBLIC_DIR:-/var/lib/staddle-public}
export ZCASH_WALLET=$home/wallet ZCASH_IDENTITY=$home/wallet.age
export ZCASH_SERVER=${ZCASH_SERVER:-127.0.0.1:9067}
tool=${ZCASH_DEVTOOL:-zcash-devtool}
[ -f "$home/desk.env" ] || node server/keys.mjs "$home" "$shown"
if [ ! -f "$home/wallet-ready" ]; then
  rm -rf "$ZCASH_WALLET" "$ZCASH_IDENTITY"
  # An empty line asks for a new phrase.
  echo | "$tool" wallet -w "$ZCASH_WALLET" init --name desk -i "$ZCASH_IDENTITY" -n test -s "$ZCASH_SERVER" > /dev/null
  touch "$home/wallet-ready"
fi
"$tool" wallet -w "$ZCASH_WALLET" list-addresses --receiver orchard 2>/dev/null | grep -oE 'utest1[a-z0-9]+' > "$shown/zcash.txt"
set -a; . "$home/desk.env"; set +a
exec node desk/desk.mjs --every=25
