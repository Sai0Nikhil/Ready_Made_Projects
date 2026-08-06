#!/usr/bin/env bash
# Dump the MongoDB database and copy the archive to ./backups/.
#
#   scripts/backup.sh
#
# Restore manually with:
#   docker compose --profile backup run --rm --entrypoint bash mongodb-backup -c \
#     'mongorestore --host mongodb -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" \
#      --authenticationDatabase admin --db course_project_platform \
#      --archive=/backups/mongodb-<timestamp>.gz --gzip --drop'
set -euo pipefail
cd "$(dirname "$0")/.."

echo ">> Running mongodump via the backup profile..."
docker compose --profile backup run --rm mongodb-backup

vol="$(docker volume ls -q --filter label=com.docker.compose.volume=mongodb_backup | head -n1)"
[ -n "$vol" ] || { echo "!! mongodb_backup volume not found"; exit 1; }

mkdir -p backups
# Uses the already-pulled mongo image as a file shuttle; no extra pulls.
docker run --rm -v "$vol":/backups:ro -v "$PWD/backups":/out \
  mongo:7@sha256:35a5926f71f8b6cb19206bee928c5a85f241a8be99f20c81abe35ae78a73415d \
  bash -c 'latest=$(ls -t /backups/mongodb-*.gz | head -1) && cp "$latest" /out/ && echo ">> Saved: backups/$(basename "$latest")"'

echo ">> Done. Keep ./backups/ off the host (object storage / offsite) for real DR."
