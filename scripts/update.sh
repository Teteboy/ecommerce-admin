#!/usr/bin/env bash
# Updates an installation to the code currently in this folder.
#
# Usage (after replacing the files with the new release, e.g. "git pull" or unpacking the archive):
#   ./scripts/update.sh
#
# Takes a backup first, rebuilds the images with fresh base images, restarts the stack (the API
# applies new database migrations on start) and waits until everything is healthy.
# To go back: restore the backup printed below with the previous release's files.

# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

require_docker
require_env_file

title "Backup before updating"
if service_running db && service_running api; then
  "$ROOT_DIR/scripts/backup.sh"
else
  warn "The stack is not fully running, so no backup was taken."
fi

title "Rebuilding"
compose build --pull
compose up -d --remove-orphans

for svc in api web; do
  wait_healthy "$svc" 300 || { compose logs --tail 50 "$svc" >&2; die "$svc did not become healthy. Restore the backup above if needed."; }
  ok "$svc is healthy"
done
ok "Updated."
