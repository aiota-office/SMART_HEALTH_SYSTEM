#!/usr/bin/env bash
# Native install on Raspberry Pi OS (64-bit, Bookworm) without Docker. Run from the project root:
#   sudo ./scripts/raspberry-pi/setup.sh
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Run with sudo"; exit 1; }
DEST=/opt/aiota
DESKTOP_USER=${SUDO_USER:-pi}

apt-get update
apt-get install -y python3-venv python3-dev nodejs npm mosquitto mosquitto-clients nginx chromium-browser curl sqlite3 unclutter

id aiota >/dev/null 2>&1 || useradd --system --home /var/lib/aiota --shell /usr/sbin/nologin aiota
mkdir -p "$DEST" /var/lib/aiota /var/backups/aiota
rsync -a --delete --exclude .venv --exclude node_modules --exclude data --exclude .git ./ "$DEST/"
chown -R aiota:aiota /var/lib/aiota /var/backups/aiota

python3 -m venv "$DEST/.venv"
"$DEST/.venv/bin/pip" install --no-cache-dir -r "$DEST/backend/requirements.txt"
(cd "$DEST/frontend" && npm ci --no-audit --no-fund && npm run build)

if [[ ! -f "$DEST/.env" ]]; then
  cp "$DEST/.env.example" "$DEST/.env"
  MQTT_PW=$(openssl rand -base64 24)
  sed -i "s|^AIOTA_MQTT_HOST=.*|AIOTA_MQTT_HOST=127.0.0.1|; s|^AIOTA_MQTT_PASSWORD=.*|AIOTA_MQTT_PASSWORD=$MQTT_PW|" "$DEST/.env"
  mosquitto_passwd -b -c /etc/mosquitto/passwd aiota-backend "$MQTT_PW"
fi
chmod 640 "$DEST/.env"; chown root:aiota "$DEST/.env"
install -m 644 "$DEST/infrastructure/mosquitto/acl" /etc/mosquitto/acl
cat > /etc/mosquitto/conf.d/aiota.conf <<CONF
listener 1883
allow_anonymous false
password_file /etc/mosquitto/passwd
acl_file /etc/mosquitto/acl
CONF

sed 's#http://backend:8000#http://127.0.0.1:8000#g' "$DEST/infrastructure/nginx/aiota.conf" > /etc/nginx/sites-available/aiota
ln -sf /etc/nginx/sites-available/aiota /etc/nginx/sites-enabled/aiota
rm -f /etc/nginx/sites-enabled/default

install -m 644 "$DEST"/infrastructure/systemd/aiota-{backend,backup}.service "$DEST"/infrastructure/systemd/aiota-backup.timer /etc/systemd/system/
mkdir -p "/home/$DESKTOP_USER/.config/systemd/user"
install -m 644 "$DEST/infrastructure/systemd/aiota-kiosk.service" "/home/$DESKTOP_USER/.config/systemd/user/"
chown -R "$DESKTOP_USER" "/home/$DESKTOP_USER/.config/systemd"
chmod +x "$DEST"/scripts/raspberry-pi/*.sh "$DEST"/scripts/backup/*.sh

systemctl daemon-reload
systemctl enable --now mosquitto aiota-backend aiota-backup.timer
systemctl restart mosquitto nginx
sudo -u "$DESKTOP_USER" XDG_RUNTIME_DIR="/run/user/$(id -u "$DESKTOP_USER")" systemctl --user enable aiota-kiosk.service || true

echo
echo "Installed. Open http://$(hostname -I | awk '{print $1}') from another device on the LAN."
echo "Create the first administrator:  cd /opt/aiota/backend && sudo -u aiota AIOTA_DATA_DIR=/var/lib/aiota ../.venv/bin/python -m app.cli create-admin admin \"Lab Admin\""
echo "Add a device account:  sudo mosquitto_passwd -b /etc/mosquitto/passwd node-001 '<password>' && sudo systemctl restart mosquitto"
