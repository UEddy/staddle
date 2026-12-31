#!/usr/bin/env bash
# Builds the app away from the running one, as a user that can touch nothing else, and
# swaps it in only when it worked.
set -euo pipefail
app=/opt/staddle
work=/var/lib/staddle-build/src
rm -rf "$work"
mkdir "$work"
git -C "$app" archive HEAD | tar x -C "$work"
chown -R staddle-build: "$work"
cd "$work"
runuser -u staddle-build -- env HOME=/var/lib/staddle-build NODE_OPTIONS=--max-old-space-size=900 bash -euo pipefail -c '
  npm ci --no-audit --no-fund --silent
  npm ci --prefix web --no-audit --no-fund --silent
  npm run build --prefix web --silent
'
for part in node_modules web/dist; do
  rm -rf "$app/$part.old"
  cp -r "$work/$part" "$app/$part.new"
  [ ! -d "$app/$part" ] || mv "$app/$part" "$app/$part.old"
  mv "$app/$part.new" "$app/$part"
  rm -rf "$app/$part.old"
done
rm -rf "$work"
