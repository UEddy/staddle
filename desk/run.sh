#!/usr/bin/env bash
# One or more passes of the test desk from nothing but its keys. The shielded wallet is
# rebuilt from its phrase when there is no saved copy, because everything the desk needs to
# know is on the two chains.
#   ZCASH_MNEMONIC  the desk's test phrase     OPERATOR_KEY, SIGNER_KEY  its BNB testnet keys
#   DESK_STATE      folder for the wallet      PASSES                    how many (default 3)
set -euo pipefail
cd "$(dirname "$0")/.."
state=${DESK_STATE:-.desk}
mkdir -p "$state"
export ZCASH_WALLET="$state/wallet" ZCASH_IDENTITY="$state/wallet.age" ZCASH_SERVER=127.0.0.1:${BRIDGE_PORT:-9067}
export ZCASH_DEVTOOL=${ZCASH_DEVTOOL:-zcash-devtool} NODE_NO_WARNINGS=1

node desk/bridge.mjs & bridge=$!
trap 'kill $bridge' EXIT
sleep 2

if [ ! -f "$ZCASH_WALLET/data.sqlite" ]; then
  from=$(node -p 'JSON.parse(require("fs").readFileSync("contracts/deployments/97.json")).zcashFrom')
  echo "$ZCASH_MNEMONIC" | "$ZCASH_DEVTOOL" wallet -w "$ZCASH_WALLET" restore-mnemonic --name desk -i "$ZCASH_IDENTITY" -n test --birthday "$from" -s "$ZCASH_SERVER" > /dev/null
fi
for ((i = 1; i <= ${PASSES:-3}; i++)); do
  node desk/desk.mjs
  [ "$i" = "${PASSES:-3}" ] || sleep 25
done
