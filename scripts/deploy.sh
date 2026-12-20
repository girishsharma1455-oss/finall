#!/usr/bin/env bash
set -euo pipefail

cd /opt/finall

echo "--- Logging into GHCR ---"
echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin

echo "--- Pulling latest images ---"
docker compose pull

echo "--- Starting services ---"
docker compose up -d --remove-orphans

echo "--- Pruning old images ---"
docker image prune -f

echo "--- Health checks ---"
sleep 5
curl -sf http://localhost:4000/health && echo " Backend OK" || echo " Backend FAILED"
curl -sf http://localhost:3000 > /dev/null && echo " Frontend OK" || echo " Frontend FAILED"

echo "--- Deploy complete ---"
