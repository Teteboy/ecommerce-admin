# shellcheck shell=bash
# Shared helpers for the SCHEMACKOZO E-Commerce Manager scripts. Sourced, not executed.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"

if [ -t 1 ]; then
  C_BOLD=$'\033[1m'; C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_RESET=$'\033[0m'
else
  C_BOLD=''; C_RED=''; C_GREEN=''; C_YELLOW=''; C_RESET=''
fi

info() { printf '%s\n' "$*"; }
ok()   { printf '%s✓%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s!%s %s\n' "$C_YELLOW" "$C_RESET" "$*" >&2; }
die()  { printf '%s✗ %s%s\n' "$C_RED" "$*" "$C_RESET" >&2; exit 1; }
title() { printf '\n%s%s%s\n' "$C_BOLD" "$*" "$C_RESET"; }

# docker compose, run from the project directory so .env (including COMPOSE_FILE and
# COMPOSE_PROFILES) is picked up exactly as with a manual "docker compose" command.
compose() {
  (cd "$ROOT_DIR" && docker compose --env-file "$ENV_FILE" "$@")
}

require_docker() {
  command -v docker >/dev/null 2>&1 || die "Docker is not installed. See https://docs.docker.com/engine/install/"
  docker info >/dev/null 2>&1 || die "Docker is installed but not running, or this user may not use it (try sudo, or add the user to the docker group)."
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing (the 'docker compose' command). Install the docker-compose-plugin package."
}

require_env_file() {
  [ -f "$ENV_FILE" ] || die "$ENV_FILE not found. Run ./scripts/install.sh first."
  local key missing=()
  # docker-compose.yml passes these by name, so Compose cannot stop on a missing one: check here.
  for key in PUBLIC_URL DB_NAME DB_USER DB_PASSWORD JWT_SECRET POSTGRES_PASSWORD; do
    [ -n "$(env_get "$key")" ] || missing+=("$key")
  done
  [ ${#missing[@]} -eq 0 ] || die "Missing in .env: ${missing[*]}. Compare with .env.example."
}

# Reads one value from .env without executing the file.
env_get() {
  local key="$1"
  [ -f "$ENV_FILE" ] || return 0
  awk -v k="$key" 'index($0, k "=") == 1 { v = substr($0, length(k) + 2) } END { if (v != "") print v }' "$ENV_FILE" \
    | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

# Sets KEY=VALUE in .env: replaces an existing (or commented-out) line, or appends one.
# The value is written literally (awk -v does no shell or regex expansion of it).
env_set() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp "${ENV_FILE}.XXXXXX")"
  awk -v k="$key" -v v="$value" '
    BEGIN { done = 0 }
    (index($0, k "=") == 1 || index($0, "# " k "=") == 1) && !done { print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$ENV_FILE" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

service_running() {
  compose ps --status running --services 2>/dev/null | grep -qx "$1"
}

# Waits until a service reports healthy (or fails after the timeout, in seconds).
wait_healthy() {
  local service="$1" timeout="${2:-180}" waited=0 id state
  while [ "$waited" -lt "$timeout" ]; do
    id="$(compose ps -q "$service" 2>/dev/null || true)"
    if [ -n "$id" ]; then
      state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || true)"
      case "$state" in
        healthy) return 0 ;;
        exited|dead) return 1 ;;
      esac
    fi
    sleep 3
    waited=$((waited + 3))
  done
  return 1
}
