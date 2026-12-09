#!/usr/bin/env bash
# SCHEMACKOZO E-Commerce Manager AI — first installation with Docker.
#
# Usage:
#   ./scripts/install.sh                                  interactive
#   ./scripts/install.sh --domain shop.example.com        HTTPS with automatic certificates (Caddy)
#   ./scripts/install.sh --url http://192.0.2.10:8080     plain HTTP (internal networks, or your own proxy)
#
# Options:
#   --domain NAME   serve https://NAME through the bundled Caddy (ports 80 and 443 must be free)
#   --url URL       public address when not using --domain
#   --port N        port for the dashboard without --domain (default 8080)
#   --no-start      only create .env; do not build or start
#   --yes           do not ask questions (uses the options above and the defaults)
#
# What it does: checks Docker, creates .env from .env.example with freshly generated secrets
# (an existing .env is never overwritten), builds the images, starts the stack and waits until it is
# healthy. Secrets are written to .env (mode 600) and never printed.

# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

DOMAIN="" URL="" PORT="" START=1 ASSUME_YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:?--domain needs a value}"; shift 2 ;;
    --url) URL="${2:?--url needs a value}"; shift 2 ;;
    --port) PORT="${2:?--port needs a value}"; shift 2 ;;
    --no-start) START=0; shift ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

ask() { # ask "Question" default -> answer on stdout
  local answer
  if [ "$ASSUME_YES" -eq 1 ] || [ ! -t 0 ]; then printf '%s' "$2"; return; fi
  read -r -p "$1 [$2]: " answer
  printf '%s' "${answer:-$2}"
}

secret() { openssl rand -hex "$1"; }

title "SCHEMACKOZO E-Commerce Manager AI — installation"

require_docker
command -v openssl >/dev/null 2>&1 || die "openssl is required to generate secrets (install the openssl package)."
ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) and $(docker compose version --short 2>/dev/null | sed 's/^/Compose /')"

if [ -f "$ENV_FILE" ]; then
  ok "Keeping the existing .env (secrets are not regenerated)."
else
  [ -f "$ROOT_DIR/.env.example" ] || die ".env.example is missing from $ROOT_DIR"

  # 1. Decide and validate the address first, so a mistake never leaves a half-written .env.
  if [ -z "$DOMAIN" ] && [ -z "$URL" ] && [ "$ASSUME_YES" -eq 0 ] && [ -t 0 ]; then
    info ""
    info "How will people reach the dashboard?"
    info "  1) Through a domain name with HTTPS (recommended; needs ports 80 and 443)"
    info "  2) Through this server's address over plain HTTP (internal network or your own proxy)"
    choice="$(ask "Choose 1 or 2" 1)"
    if [ "$choice" = "1" ]; then
      DOMAIN="$(ask "Domain name (e.g. shop.example.com)" "")"
      [ -n "$DOMAIN" ] || die "A domain name is required for HTTPS."
    else
      PORT="$(ask "Port" "${PORT:-8080}")"
      URL="$(ask "Address people will type" "http://$(hostname -I 2>/dev/null | awk '{print $1}' || echo localhost):$PORT")"
    fi
  fi
  if [ -n "$DOMAIN" ]; then
    [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "Not a valid domain name: $DOMAIN"
  else
    PORT="${PORT:-8080}"
    { [[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ]; } || die "Not a valid port: $PORT"
    URL="${URL:-http://localhost:$PORT}"
    URL="${URL%/}"
    [[ "$URL" =~ ^https?://[^/[:space:]]+$ ]] || die "The address must look like http://host:port or https://host, without a path: $URL"
  fi

  # 2. Write .env with fresh secrets.
  umask 077
  cp "$ROOT_DIR/.env.example" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  env_set POSTGRES_PASSWORD "$(secret 24)"
  env_set DB_PASSWORD "$(secret 24)"
  env_set JWT_SECRET "$(secret 48)"
  ok "Created .env with generated database passwords and session secret."

  if [ -n "$DOMAIN" ]; then
    env_set DOMAIN "$DOMAIN"
    env_set PUBLIC_URL "https://$DOMAIN"
    env_set COMPOSE_PROFILES "https"
    # Only Caddy is published; the dashboard port stays on this machine.
    env_set HTTP_BIND "127.0.0.1"
    ok "HTTPS for https://$DOMAIN (certificate requested on first start)."
  else
    env_set HTTP_PORT "$PORT"
    env_set PUBLIC_URL "$URL"
    ok "Dashboard on port $PORT, public address $URL."
    case "$URL" in https://*) warn "Your own proxy must forward to port $PORT; set NGINX_REAL_IP_FROM=172.28.0.1 in .env (see docs/SELF_HOSTING.md)." ;; esac
  fi
fi

if [ "$START" -eq 0 ]; then
  info ""
  info "Review .env, then start with:  docker compose up -d"
  exit 0
fi

require_env_file
title "Building and starting (the first build takes a few minutes)"
compose build --pull
compose up -d

info "Waiting for the database, the API (migrations) and the dashboard..."
for svc in db api web; do
  if [ -n "$(compose ps -q "$svc" 2>/dev/null)" ]; then
    wait_healthy "$svc" 300 || { compose logs --tail 50 "$svc" >&2; die "The $svc service did not become healthy. Its last log lines are above."; }
    ok "$svc is healthy"
  fi
done

PUBLIC_URL_VALUE="$(env_get PUBLIC_URL)"
title "Installed."
info "Next, create the first administrator account:"
info "  ./scripts/setup-admin.sh"
info ""
info "Then sign in at $PUBLIC_URL_VALUE"
info "Back up regularly:  ./scripts/backup.sh   (see docs/SELF_HOSTING.md for a daily schedule)"
