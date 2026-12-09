#!/usr/bin/env bash
# Checks that the installation is up: containers, database, API, dashboard and free disk space.
#
# Usage:
#   ./scripts/health-check.sh            readable report
#   ./scripts/health-check.sh --quiet    prints only problems (for cron or monitoring)
#
# Exit code 0 when everything is fine, 1 when something needs attention.
#
# Every 5 minutes, mailing problems via cron's MAILTO (crontab -e):
#   */5 * * * * cd /opt/schemackozo && ./scripts/health-check.sh --quiet

# Variables in single quotes are expanded inside the container, on purpose.
# shellcheck disable=SC2016
# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

QUIET=0
[ "${1:-}" = "--quiet" ] && QUIET=1
PROBLEMS=0

pass() { [ "$QUIET" -eq 1 ] || ok "$*"; }
fail() { printf '%s✗%s %s\n' "$C_RED" "$C_RESET" "$*"; PROBLEMS=$((PROBLEMS + 1)); }

require_docker
require_env_file

for svc in $(compose config --services); do
  id="$(compose ps -q "$svc" 2>/dev/null || true)"
  if [ -z "$id" ]; then
    fail "$svc: not running"
    continue
  fi
  state="$(docker inspect -f '{{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' "$id")"
  case "$state" in
    "running healthy"|running) pass "$svc: $state" ;;
    *) fail "$svc: $state" ;;
  esac
done

if [ -n "$(compose ps -q db 2>/dev/null)" ]; then
  if compose exec -T db sh -c 'pg_isready -q -U postgres -d "$DB_NAME"'; then
    pass "database: accepting connections"
  else
    fail "database: not accepting connections"
  fi
fi

PORT="$(env_get HTTP_PORT)"; PORT="${PORT:-8080}"
BASE="http://127.0.0.1:$PORT"
if command -v curl >/dev/null 2>&1; then
  if curl -fsS --max-time 5 "$BASE/healthz" >/dev/null; then pass "dashboard: answering on port $PORT"; else fail "dashboard: no answer on $BASE"; fi
  if curl -fsS --max-time 5 "$BASE/api/health" | grep -q '"status":"ok"'; then pass "API: healthy"; else fail "API: /api/health failed"; fi
else
  [ "$QUIET" -eq 1 ] || warn "curl not installed: skipped the HTTP checks"
fi

DOCKER_ROOT="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
USED="$(df -P "$DOCKER_ROOT" 2>/dev/null | awk 'NR==2 { gsub("%", "", $5); print $5 }')"
if [ -n "$USED" ]; then
  if [ "$USED" -ge 90 ]; then fail "disk: ${USED}% used on $DOCKER_ROOT"; else pass "disk: ${USED}% used on $DOCKER_ROOT"; fi
fi

if [ "$PROBLEMS" -gt 0 ]; then
  [ "$QUIET" -eq 1 ] && printf 'SCHEMACKOZO E-Commerce Manager on %s: %d problem(s)\n' "$(hostname)" "$PROBLEMS"
  exit 1
fi
[ "$QUIET" -eq 1 ] || info "All checks passed."
