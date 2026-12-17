#!/usr/bin/env bash
set -euo pipefail

APP_NAME="holotracking"
APP_DIR="/opt/holotracking"
DATA_DIR="/var/lib/holotracking"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"

REAL_USER="${SUDO_USER:-$USER}"
REAL_HOME="$(getent passwd "$REAL_USER" | cut -d: -f6 || true)"
if [[ -z "${REAL_HOME:-}" ]]; then REAL_HOME="$HOME"; fi

LOG_DIR="$REAL_HOME/holotracking-logs"
mkdir -p "$LOG_DIR"
UNINSTALL_LOG="$LOG_DIR/uninstall.log"
exec > >(tee -a "$UNINSTALL_LOG") 2>&1

fail() { echo "❌ ERRO: $1"; exit 1; }

echo "=== Desinstalador: HoloTracking (servizo) ==="
echo "Data: $(date -Is)"
echo "Log: $UNINSTALL_LOG"

if [[ "${EUID}" -ne 0 ]]; then
  fail "Executa con sudo: sudo bash uninstall.sh"
fi

PURGE=0
if [[ "${1:-}" == "--purge" ]]; then
  PURGE=1
fi

echo "==> Parando e deshabilitando o servizo (se existe)..."
systemctl disable --now "$APP_NAME" >/dev/null 2>&1 || true

echo "==> Eliminando unidade systemd..."
rm -f "$SERVICE_FILE" || true
systemctl daemon-reload || true

echo "==> Eliminando código instalado en $APP_DIR ..."
rm -rf "$APP_DIR" || true

if [[ "$PURGE" -eq 1 ]]; then
  echo "⚠️  PURGE activo: borrando datos en $DATA_DIR ..."
  rm -rf "$DATA_DIR" || true
else
  echo "✅ Mantéñense os datos para non perder nada: $DATA_DIR"
  echo "   (se queres borrar tamén os datos: sudo bash uninstall.sh --purge)"
fi

echo "✅ Desinstalación rematada."
