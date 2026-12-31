#!/bin/bash
# Paste this as the startup script of a new Ubuntu 24.04 server. It holds no secrets.
# Until the site is up, http://<address>/index.txt shows how far it has got.
mkdir -p /run/progress && cd /run/progress
exec > >(tee index.txt) 2>&1
systemd-run --unit=staddle-progress --working-directory=/run/progress python3 -m http.server 80
export DEBIAN_FRONTEND=noninteractive
# Installed programs wait until they are set up.
printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d && chmod +x /usr/sbin/policy-rc.d
for i in 1 2 3 4 5; do
  apt-get -o DPkg::Lock::Timeout=300 update -q >/dev/null && apt-get -o DPkg::Lock::Timeout=300 install -yq git caddy ufw curl xz-utils >/dev/null && break
  sleep 15
done
rm /usr/sbin/policy-rc.d
[ -d /opt/staddle ] || git clone -q https://github.com/UEddy/staddle /opt/staddle
/opt/staddle/server/update.sh || echo "stopped here"
