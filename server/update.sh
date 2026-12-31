#!/usr/bin/env bash
# Every few minutes: if the main branch moved, take it, build it and restart.
set -euo pipefail
exec 9> /run/staddle-update.lock
flock -n 9 || exit 0
cd /opt/staddle
git fetch -q origin main
new=$(git rev-parse origin/main)
[ "$(cat /var/lib/staddle-public/commit 2>/dev/null)" = "$new" ] && exit 0
git reset -q --hard "$new"
echo "taking ${new:0:7}" > /var/lib/staddle-public/setup.txt 2>/dev/null || true
if server/setup.sh 9>&- > /run/staddle-setup.txt 2>&1; then done=yes; else done=no; fi
cat /run/staddle-setup.txt
{ echo "${new:0:7}, worked: $done"; cat /run/staddle-setup.txt; } > /var/lib/staddle-public/setup.txt 2>/dev/null || true
[ $done = yes ]
echo "$new" > /var/lib/staddle-public/commit
