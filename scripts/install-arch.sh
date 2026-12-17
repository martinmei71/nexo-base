#!/usr/bin/env bash
set -euo pipefail
trap 'echo "Erro na instalación"; exit 1' ERR

# Obter o directorio raíz do proxecto, detectando se está dentro de scripts/ ou fóra
if [[ "$(basename "$(pwd)")" == "scripts" ]]; then
  ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
else
  ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

# Instalación como servizo (rede local + autostart):
#  - Código: /opt/holotracking
#  - Datos persistentes: /var/lib/holotracking/database.sqlite
#  - systemd: holotracking.service (habilitado)

APP_NAME="holotracking"
APP_DIR="/opt/holotracking"
DATA_DIR="/var/lib/holotracking"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"
SERVICE_USER="holotracking"

HOST_DEFAULT="0.0.0.0"
PORT_DEFAULT="3000"

# Usuario/HOME real (para gardar logs do instalador)
REAL_USER="${SUDO_USER:-$USER}"
REAL_HOME="$(getent passwd "$REAL_USER" | cut -d: -f6 || true)"
if [[ -z "${REAL_HOME:-}" ]]; then REAL_HOME="$HOME"; fi

LOG_DIR="$REAL_HOME/holotracking-logs"
mkdir -p "$LOG_DIR"
INSTALL_LOG="$LOG_DIR/install.log"

exec > >(tee -a "$INSTALL_LOG") 2>&1

fail() { echo "❌ ERRO: $1"; exit 1; }

echo "=== Instalador: HoloTracking (Servizo) ==="
echo "Data: $(date -Is)"
echo "Fonte: $ROOT_DIR"
echo "Instalación: $APP_DIR"
echo "Datos: $DATA_DIR"
echo "Log: $INSTALL_LOG"

if [[ "${EUID}" -ne 0 ]]; then
  fail "Executa con sudo: sudo bash install.sh"
fi

# OS Detection
if [[ -f /etc/fedora-release ]]; then
  echo "✅ Fedora detectado: $(cat /etc/fedora-release)"
  PKG_MGR="dnf"
  PKG_INSTALL="dnf -y install"
  PKGS="nodejs npm rsync firewalld avahi"
elif [[ -f /etc/arch-release ]] || [[ -f /etc/os-release && $(grep -qi "arch" /etc/os-release && echo "true") == "true" ]]; then
  echo "✅ Arch Linux / CachyOS detectado."
  PKG_MGR="pacman"
  PKG_INSTALL="pacman -Sy --noconfirm"
  PKGS="nodejs npm rsync firewalld psmisc avahi nss-mdns"
elif [[ -f /etc/debian_version ]]; then
  echo "✅ Debian/Ubuntu detectado: $(cat /etc/debian_version)"
  PKG_MGR="apt"
  PKG_INSTALL="apt-get install -y"
  PKGS="nodejs npm rsync firewalld avahi-daemon libnss-mdns"
  apt-get update >/dev/null 2>&1 || true
else
  echo "⚠️ Distribución non soportada oficialmente, pero tentando continuar..."
  PKG_MGR="unknown"
fi

if [[ "$PKG_MGR" != "unknown" ]]; then
  echo "==> Instalando dependencias executando: $PKG_INSTALL $PKGS ..."
  $PKG_INSTALL $PKGS || echo "⚠️ Non se puideron instalar algunhas dependencias, continuando..."
fi

echo "==> Asegurando servizos de sistema (firewalld, avahi)..."
systemctl enable --now firewalld >/dev/null 2>&1 || true
systemctl enable --now avahi-daemon >/dev/null 2>&1 || true

echo "==> Creando usuario de servizo ($SERVICE_USER) se non existe..."
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "/var/lib/${SERVICE_USER}" --shell /usr/sbin/nologin "$SERVICE_USER"
fi

echo "==> Creando directorios..."
mkdir -p "$APP_DIR" "$DATA_DIR"
chown -R "$SERVICE_USER":"$SERVICE_USER" "$DATA_DIR"

echo "==> Copiando proxecto a $APP_DIR (sen node_modules)..."
rsync -a --delete \
  --exclude "node_modules" \
  --exclude "*.log" \
  --exclude ".git" \
  --exclude "scripts" \
  "$ROOT_DIR/" "$APP_DIR/"
chown -R "$SERVICE_USER":"$SERVICE_USER" "$APP_DIR"

# Migración de datos (se existe unha DB no ZIP/instalación antiga)
DB_DEST="$DATA_DIR/database.sqlite"
DB_SRC_1="$ROOT_DIR/data/database.sqlite"
DB_SRC_2="$APP_DIR/data/database.sqlite"

if [[ ! -f "$DB_DEST" ]]; then
  if [[ -f "$DB_SRC_1" ]]; then
    echo "==> Migrando DB existente desde: $DB_SRC_1 -> $DB_DEST"
    install -m 0644 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DB_SRC_1" "$DB_DEST"
  elif [[ -f "$DB_SRC_2" ]]; then
    echo "==> Migrando DB existente desde: $DB_SRC_2 -> $DB_DEST"
    install -m 0644 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DB_SRC_2" "$DB_DEST"
  else
    echo "==> Non hai DB previa. Crearase unha nova en: $DB_DEST"
    touch "$DB_DEST"
    chown "$SERVICE_USER":"$SERVICE_USER" "$DB_DEST"
  fi
else
  echo "✅ DB persistente xa existe, non se toca: $DB_DEST"
fi

HOST="${HOST:-$HOST_DEFAULT}"
PORT="${PORT:-$PORT_DEFAULT}"

echo "==> Instalando dependencias do proxecto (npm) en $APP_DIR..."
cd "$APP_DIR"
if [[ -f package-lock.json ]]; then
  sudo -u "$SERVICE_USER" -H bash -lc "cd '$APP_DIR' && npm ci" || fail "Fallo en npm ci."
else
  sudo -u "$SERVICE_USER" -H bash -lc "cd '$APP_DIR' && npm install" || fail "Fallo en npm install."
fi

echo "==> Xerando vendor (Material Web local)..."
sudo -u "$SERVICE_USER" -H bash -lc "cd '$APP_DIR' && npm run build:vendor" || fail "Fallo xerando vendor."

echo "==> Inicializando/verificando base de datos (se faltan táboas)..."
sudo -u "$SERVICE_USER" -H bash -lc "cd '$APP_DIR' && DB_PATH='$DB_DEST' npm run init-db" || fail "Fallo en init-db."

echo "==> Creando servizo systemd: $SERVICE_FILE"
cat > "$SERVICE_FILE" <<SYSTEMD_UNIT
[Unit]
Description=HoloTracking (Node+Express+SQLite)
After=network.target

[Service]
Type=simple
User=${SERVICE_USER}
WorkingDirectory=${APP_DIR}
Environment=HOST=${HOST}
Environment=PORT=${PORT}
Environment=DB_PATH=${DB_DEST}
Environment=NODE_ENV=production
ExecStart=/usr/bin/node ${APP_DIR}/server.js
Restart=on-failure
RestartSec=2
StartLimitIntervalSec=60
StartLimitBurst=5

StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
SYSTEMD_UNIT

# Se o porto xa está ocupado, paramos o servizo previo (se existe) e liberamos o porto para evitar bucles de reinicio (EADDRINUSE)
systemctl stop "$APP_NAME" >/dev/null 2>&1 || true
if command -v ss >/dev/null 2>&1; then
  if ss -ltnp 2>/dev/null | grep -qE ":[[:space:]]*${PORT}\b|:${PORT}\b"; then
    echo "⚠️  O porto ${PORT} xa estaba en uso; tentando liberar..."
    if command -v fuser >/dev/null 2>&1; then
      fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
    fi
  fi
fi

systemctl daemon-reload
systemctl enable --now "$APP_NAME" || fail "Non se puido habilitar/iniciar o servizo systemd."

echo "==> Abrindo portos no firewall (TCP $PORT e enrutando porto 80)..."
firewall-cmd --add-port="${PORT}/tcp" --permanent >/dev/null 2>&1 || true
firewall-cmd --add-port="80/tcp" --permanent >/dev/null 2>&1 || true
firewall-cmd --add-forward-port=port=80:proto=tcp:toport=${PORT} --permanent >/dev/null 2>&1 || true
firewall-cmd --reload >/dev/null 2>&1 || true

echo "✅ Instalación rematada satisfactoriamente."

IP_LIST="$(hostname -I 2>/dev/null || true)"
IP_FIRST="$(echo "$IP_LIST" | awk '{print $1}')"
HOSTNAME_LOCAL="$(hostname 2>/dev/null || echo 'localhost').local"

echo "➡️  Acceso local:     http://127.0.0.1:${PORT}"
if [[ -n "${IP_FIRST:-}" ]]; then
  echo "➡️  Acceso na rede:   http://${IP_FIRST}"
  echo "                        http://${IP_FIRST}:${PORT}"
fi
echo "➡️  Acceso nome(mDNS): http://${HOSTNAME_LOCAL}"
echo "📌 O servizo arrinca só ao reiniciar: systemctl status ${APP_NAME}"
echo "📜 Logs: journalctl -u ${APP_NAME} -f"
