#!/usr/bin/env bash
# Backs up the database and the uploaded product images of the bundled stack.
#
# Usage:
#   ./scripts/backup.sh                 writes to BACKUP_DIR from .env (default ./backups)
#   ./scripts/backup.sh --dir /srv/backups --keep 30
#
# Creates <dir>/<UTC timestamp>/ containing:
#   database.dump     PostgreSQL custom-format dump (pg_dump -Fc), restorable with restore.sh
#   uploads.tar.gz    product images
#   manifest.txt      date, application version, database name
#   SHA256SUMS        checksums, verified by restore.sh
# Older backups beyond --keep (BACKUP_KEEP, default 14; 0 = keep all) are deleted.
# Credentials are taken from inside the containers and never printed. Files are readable by the
# owner only. Copy backups off this server (another disk, another site): a backup next to the data
# does not survive the loss of the server.
#
# Daily at 02:30 (crontab -e):
#   30 2 * * * cd /opt/schemackozo && ./scripts/backup.sh >> backups/backup.log 2>&1

# Variables in single quotes are expanded inside the container, on purpose.
# shellcheck disable=SC2016
# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

require_docker
require_env_file

DIR="$(env_get BACKUP_DIR)"; DIR="${DIR:-./backups}"
KEEP="$(env_get BACKUP_KEEP)"; KEEP="${KEEP:-14}"
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="${2:?}"; shift 2 ;;
    --keep) KEEP="${2:?}"; shift 2 ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done
[[ "$KEEP" =~ ^[0-9]+$ ]] || die "--keep must be a number"
case "$DIR" in /*) ;; *) DIR="$ROOT_DIR/${DIR#./}" ;; esac

service_running db || die "The bundled database is not running. With an external database, back it up with your provider's tools or pg_dump (see docs/SELF_HOSTING.md)."
service_running api || die "The API container is not running (it holds the uploaded images). Start it with: docker compose up -d"

umask 077
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="$DIR/$STAMP"
PARTIAL="$TARGET.partial"
mkdir -p "$PARTIAL"
trap 'rm -rf "$PARTIAL"' EXIT

title "Backup $STAMP"

compose exec -T db sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$DB_NAME" -Fc --no-owner --no-privileges' > "$PARTIAL/database.dump"
[ -s "$PARTIAL/database.dump" ] || die "The database dump is empty."
ok "Database ($(du -h "$PARTIAL/database.dump" | cut -f1))"

compose exec -T api tar -C /app/uploads -czf - . > "$PARTIAL/uploads.tar.gz"
ok "Uploaded images ($(du -h "$PARTIAL/uploads.tar.gz" | cut -f1))"

VERSION="$(compose exec -T api node -p "require('./package.json').version" 2>/dev/null | tr -d '\r' || echo unknown)"
DBNAME="$(compose exec -T db sh -c 'printf %s "$DB_NAME"')"
{
  echo "created_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "app_version=$VERSION"
  echo "database=$DBNAME"
  echo "format=pg_dump-custom"
} > "$PARTIAL/manifest.txt"

(cd "$PARTIAL" && sha256sum database.dump uploads.tar.gz manifest.txt > SHA256SUMS)
mv "$PARTIAL" "$TARGET"
trap - EXIT
ok "Saved to $TARGET"

if [ "$KEEP" -gt 0 ]; then
  mapfile -t old < <(find "$DIR" -mindepth 1 -maxdepth 1 -type d -name '20*Z' | sort | head -n "-$KEEP")
  for d in "${old[@]}"; do
    rm -rf -- "$d"
    info "Removed old backup $(basename "$d")"
  done
fi
