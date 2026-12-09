#!/usr/bin/env bash
# Restores a backup made by backup.sh into the bundled stack. REPLACES all current data.
#
# Usage:
#   ./scripts/restore.sh backups/20261209T023000Z
#   ./scripts/restore.sh backups/20261209T023000Z --yes     no confirmation prompt (automation)
#
# Steps: verifies the checksums; asks you to type RESTORE; takes a safety backup of the current
# data (skip with --no-safety-backup); stops the API and dashboard; recreates the database from the
# dump; replaces the uploaded images; starts everything again (pending migrations run on start).

# Variables in single quotes are expanded inside the container, on purpose.
# shellcheck disable=SC2016
# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

SRC="" ASSUME_YES=0 SAFETY=1
while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) ASSUME_YES=1; shift ;;
    --no-safety-backup) SAFETY=0; shift ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "Unknown option: $1 (see --help)" ;;
    *) SRC="$1"; shift ;;
  esac
done
[ -n "$SRC" ] || die "Give the backup folder, e.g. ./scripts/restore.sh backups/20261209T023000Z"
SRC="$(cd "$SRC" 2>/dev/null && pwd)" || die "Backup folder not found."

require_docker
require_env_file

for f in database.dump uploads.tar.gz manifest.txt SHA256SUMS; do
  [ -f "$SRC/$f" ] || die "$SRC/$f is missing; this is not a complete backup."
done
(cd "$SRC" && sha256sum --quiet -c SHA256SUMS) || die "Checksums do not match: the backup is damaged or was changed."
ok "Backup verified"
sed 's/^/  /' "$SRC/manifest.txt"

service_running db || die "The bundled database is not running. Start it with: docker compose up -d db"

if [ "$ASSUME_YES" -ne 1 ]; then
  [ -t 0 ] || die "Run in a terminal to confirm, or pass --yes."
  warn "This replaces ALL current orders, products, customers, users, settings and images."
  read -r -p "Type RESTORE to continue: " answer
  [ "$answer" = "RESTORE" ] || die "Cancelled."
fi

if [ "$SAFETY" -eq 1 ]; then
  if service_running api; then
    title "Safety backup of the current data"
    "$ROOT_DIR/scripts/backup.sh" --keep 0
  else
    warn "The API is not running, so no safety backup could be taken."
  fi
fi

title "Restoring"
compose stop web api >/dev/null
ok "Stopped the dashboard and API"

# Recreate the database empty, owned by the application role, then restore as that role.
compose exec -T db sh -c 'exec psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres -v db="$DB_NAME" -v owner="$DB_USER"' >/dev/null <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'db' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS :"db";
CREATE DATABASE :"db" OWNER :"owner" ENCODING 'UTF8' TEMPLATE template0;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
SQL
compose exec -T db sh -c 'exec psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$DB_NAME" -v owner="$DB_USER"' >/dev/null <<'SQL'
ALTER SCHEMA public OWNER TO :"owner";
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SQL
compose exec -T db sh -c 'exec pg_restore -U "$POSTGRES_USER" --role="$DB_USER" -d "$DB_NAME" --no-owner --no-privileges --exit-on-error' < "$SRC/database.dump"
ok "Database restored"

compose run --rm --no-deps -T --entrypoint sh api -c 'find /app/uploads -mindepth 1 -delete && tar -xzf - -C /app/uploads' < "$SRC/uploads.tar.gz"
ok "Images restored"

compose up -d >/dev/null
for svc in api web; do
  wait_healthy "$svc" 300 || { compose logs --tail 50 "$svc" >&2; die "$svc did not become healthy after the restore."; }
done
ok "Running again. Restore complete."
