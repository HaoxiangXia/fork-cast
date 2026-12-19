#!/usr/bin/env bash
# Fork-Cast v2.1.0 server updater (pulls latest GHCR image, restarts container, checks health)

set -euo pipefail

APP_DIR="${APP_DIR:-/home/azureuser/fork-cast}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8000/api/health}"

log_info() { echo "[INFO] [$(date '+%Y-%m-%d %H:%M:%S')] $1"; }
log_ok()   { echo "[OK]   [$(date '+%Y-%m-%d %H:%M:%S')] $1"; }
log_err()  { echo "[ERR]  [$(date '+%Y-%m-%d %H:%M:%S')] $1"; }

cd "${APP_DIR}"

log_info "1/3 Pulling latest container image..."
docker compose pull

log_info "2/3 Recreating containers..."
docker compose up -d --remove-orphans

log_info "3/3 Probing ${HEALTH_URL}..."
for i in $(seq 1 15); do
  if resp=$(curl -fsS --connect-timeout 2 "${HEALTH_URL}" 2>/dev/null) && echo "${resp}" | grep -q '"status":"ok"'; then
    log_ok "Service healthy: ${resp}"
    exit 0
  fi
  sleep 1
done

log_err "Health check timed out after 15s"
docker compose logs --tail=30
exit 1
