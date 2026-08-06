#!/bin/sh
# Ops scheduler: daily MongoDB backup (with retention and optional S3 sync)
# and periodic certbot renewal + nginx reload.
#
# Runs inside the ops-scheduler container (compose profile "ops") and drives
# the host daemon through the mounted docker socket. All image references and
# host paths are discovered at runtime via docker inspect — nothing about the
# deploy host is hardcoded here.
set -eu

BACKUP_TIME="${BACKUP_TIME:-03:17}"                 # daily, HH:MM container-local
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_ON_START="${BACKUP_ON_START:-true}"
RENEW_INTERVAL_HOURS="${RENEW_INTERVAL_HOURS:-12}"
BACKUP_S3_BUCKET="${BACKUP_S3_BUCKET:-}"            # empty = no off-site sync

CERTBOT_IMAGE="certbot/certbot:v2.11.0@sha256:ddf9e5d226a56e886986838fa0ebedc0237511c78664352e8d0f4346ee022cd8"
AWS_CLI_IMAGE="amazon/aws-cli:2.31.37@sha256:a33574ec60204d37f7421c38a3a53a8e00dce44c9cecbabc746d60387c1da69b"

BACKUP_DIR=/backups
STATE=/tmp/ops-scheduler.state
MONGO_CONTAINER=rmp-mongodb
NGINX_CONTAINER=rmp-nginx

log() { echo "[ops-scheduler] $(date +%Y-%m-%dT%H:%M:%S) $*"; }

do_backup() {
    ts=$(date +%Y%m%d-%H%M%S)
    out="$BACKUP_DIR/mongodb-$ts.gz"
    log "backup starting -> $out"
    # mongodump streams the archive to stdout; the mongo container's own env
    # holds the credentials, so they never enter this container.
    if docker exec "$MONGO_CONTAINER" sh -c \
        'mongodump --quiet --host localhost -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db course_project_platform --archive --gzip' \
        > "$out" && [ -s "$out" ]; then
        log "backup complete ($(du -h "$out" | cut -f1))"
    else
        log "backup FAILED"
        rm -f "$out"
        return 1
    fi

    deleted=$(find "$BACKUP_DIR" -name 'mongodb-*.gz' -mtime +"$BACKUP_RETENTION_DAYS" -print -delete | wc -l)
    [ "$deleted" -gt 0 ] && log "retention: pruned $deleted archive(s) older than ${BACKUP_RETENTION_DAYS}d"

    if [ -n "$BACKUP_S3_BUCKET" ]; then
        # Resolve this container's own /backups mount to its host path so the
        # aws-cli container (a sibling on the daemon) can mount the same files.
        src=$(docker inspect "$(hostname)" --format '{{range .Mounts}}{{if eq .Destination "/backups"}}{{.Source}}{{end}}{{end}}')
        if [ -n "$src" ]; then
            log "syncing to s3://$BACKUP_S3_BUCKET/mongodb/"
            if docker run --rm -v "$src":/backups:ro \
                -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
                "$AWS_CLI_IMAGE" s3 sync /backups "s3://$BACKUP_S3_BUCKET/mongodb/" \
                --exclude '*' --include 'mongodb-*.gz'; then
                log "s3 sync complete"
            else
                log "s3 sync FAILED"
            fi
        else
            log "could not resolve host path of /backups; skipping s3 sync"
        fi
    fi
}

do_renew() {
    certs_src=$(docker inspect "$NGINX_CONTAINER" --format '{{range .Mounts}}{{if eq .Destination "/etc/nginx/certs"}}{{.Source}}{{end}}{{end}}' 2>/dev/null || true)
    webroot_src=$(docker inspect "$NGINX_CONTAINER" --format '{{range .Mounts}}{{if eq .Destination "/var/www/certbot"}}{{.Source}}{{end}}{{end}}' 2>/dev/null || true)
    if [ -z "$certs_src" ] || [ -z "$webroot_src" ]; then
        log "nginx cert mounts not found; skipping renew"
        return 0
    fi
    log "certbot renew (no-op until certificates are issued)"
    if docker run --rm -v "$certs_src":/etc/letsencrypt -v "$webroot_src":/var/www/certbot \
        "$CERTBOT_IMAGE" renew; then
        # Reload even when nothing changed: cheap and always safe.
        docker exec "$NGINX_CONTAINER" nginx -s reload && log "nginx reloaded"
    else
        log "certbot renew FAILED"
        return 1
    fi
}

last_backup_day=""
last_renew_epoch=0
# shellcheck disable=SC1090
[ -f "$STATE" ] && . "$STATE"

save_state() {
    printf 'last_backup_day=%s\nlast_renew_epoch=%s\n' "$last_backup_day" "$last_renew_epoch" > "$STATE"
}

log "started (backup at $BACKUP_TIME daily, renew every ${RENEW_INTERVAL_HOURS}h, retention ${BACKUP_RETENTION_DAYS}d, s3=${BACKUP_S3_BUCKET:-off})"

if [ "$BACKUP_ON_START" = "true" ]; then
    do_backup && last_backup_day=$(date +%Y%m%d) || true
    save_state
fi

while :; do
    today=$(date +%Y%m%d)
    hm=$(date +%H:%M)
    now=$(date +%s)

    if [ "$hm" = "$BACKUP_TIME" ] && [ "$last_backup_day" != "$today" ]; then
        do_backup && last_backup_day=$today || true
        save_state
    fi

    if [ $((now - last_renew_epoch)) -ge $((RENEW_INTERVAL_HOURS * 3600)) ]; then
        do_renew && last_renew_epoch=$now || true
        save_state
    fi

    sleep 60
done
