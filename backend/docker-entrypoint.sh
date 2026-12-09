#!/bin/sh
# Applies pending database migrations, then starts the given command (the API by default).
# Migrations take an advisory lock, so several API containers starting together are safe.
# Set SKIP_MIGRATIONS=true to start without migrating (e.g. a read replica setup).
set -eu

if [ "${SKIP_MIGRATIONS:-false}" != "true" ] && [ "${1:-}" = "node" ] && [ "${2:-}" = "dist/server.js" ]; then
  echo "Applying database migrations..."
  node dist/cli/migrate.js
fi

exec "$@"
