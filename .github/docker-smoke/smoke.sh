#!/usr/bin/env bash
# End-to-end check of the Docker installation, run by CI on a clean runner.
# Exercises the documented commands only: install.sh, setup-admin.sh, backup.sh, restore.sh,
# health-check.sh and update.sh, then checks the running stack over HTTP like a user would.
#
# Test credentials are generated here for this run only; nothing is a real secret.

# Single-quoted bash -c snippets receive their values as arguments, on purpose.
# shellcheck disable=SC2016
set -euo pipefail
cd "$(dirname "$0")/../.."

BASE="http://127.0.0.1:8080"
EMAIL="owner@example.com"
ADMIN_PASSWORD="Ci-$(openssl rand -hex 12)-Aa1!"
export ADMIN_PASSWORD

step() { printf '\n== %s\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
check() { local what="$1"; shift; if "$@"; then echo "ok   $what"; else fail "$what"; fi; }

api_login() {
  curl -fsS -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg e "$EMAIL" --arg p "$ADMIN_PASSWORD" '{email:$e,password:$p}')" | jq -r .data.token
}
product_count() { # $1 token, $2 sku
  curl -fsS "$BASE/api/products?search=$2" -H "Authorization: Bearer $1" | jq '.data.pagination.total'
}
create_product() { # $1 token, $2 sku
  curl -fsS -X POST "$BASE/api/products" -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg s "$2" '{name:("Smoke " + $s), sku:$s, price:12.5, stockQuantity:3}')" >/dev/null
}

step "install.sh (build, start, wait for health)"
./scripts/install.sh --yes --url http://localhost:8080
check ".env is private" test "$(stat -c %a .env)" = 600
check "no placeholder left in .env" bash -c '! grep -q REPLACE_WITH .env'

step "setup-admin.sh"
./scripts/setup-admin.sh --email "$EMAIL" --first-name Ci --last-name Owner
check "a second super admin is refused" bash -c '! ./scripts/setup-admin.sh --email other@example.com --first-name A --last-name B'

step "Containers"
check "API runs as a non-root user" test "$(docker compose exec -T api id -u)" != 0
check "web runs as a non-root user" test "$(docker compose exec -T web id -u)" != 0
published() { docker inspect -f '{{range $port, $b := .HostConfig.PortBindings}}{{$port}} {{end}}' "$(docker compose ps -q "$1")"; }
check "database port is not published" test -z "$(published db)"
check "API port is not published" test -z "$(published api)"
check "web publishes only its port" test "$(published web)" = "8080/tcp "
check "app role is not a superuser" test "$(docker compose exec -T db psql -U postgres -tAc "SELECT rolsuper FROM pg_roles WHERE rolname='ecommerce_app'")" = f

step "HTTP through Nginx"
headers="$(curl -fsSI "$BASE/login")"
check "SPA route answers"          grep -qi '^HTTP/1.1 200' <<<"$headers"
check "CSP header"                 grep -qi "^content-security-policy: default-src 'self'; script-src 'self'" <<<"$headers"
check "frame protection"           grep -qi '^x-frame-options: DENY' <<<"$headers"
check "nosniff"                    grep -qi '^x-content-type-options: nosniff' <<<"$headers"
check "index.html is not cached"   grep -qi '^cache-control: no-cache' <<<"$headers"
check "server version hidden"      bash -c '! grep -qiE "^server: nginx/[0-9]" <<<"$1"' _ "$headers"
asset="$(curl -fsS "$BASE/" | grep -o '/assets/index-[^"]*\.js' | head -1)"
check "assets cached for a year"   bash -c 'curl -fsSI "$1$2" | grep -qi "^cache-control: public, max-age=31536000, immutable"' _ "$BASE" "$asset"
check "dotfiles are not served"    test "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/.env")" = 404
check "API health via proxy"       bash -c 'curl -fsS "$1/api/health" | jq -e ".data.status == \"ok\"" >/dev/null' _ "$BASE"
check "Socket.IO handshake"        bash -c 'curl -fsS "$1/socket.io/?EIO=4&transport=polling" | grep -q "\"sid\""' _ "$BASE"

step "Sign-in and data through the proxy"
TOKEN="$(api_login)"
check "admin can sign in" test -n "$TOKEN" -a "$TOKEN" != null
create_product "$TOKEN" SMOKE-KEEP
check "product created" test "$(product_count "$TOKEN" SMOKE-KEEP)" = 1

step "Client address cannot be faked with X-Forwarded-For"
key="$(curl -fsS -X POST "$BASE/api/ai-keys" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"smoke","scopes":["products:read"],"allowedIps":["203.0.113.9"]}' | jq -r .data.key)"
code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/v1/ai/status" -H "Authorization: Bearer $key" -H 'X-Forwarded-For: 203.0.113.9')"
check "spoofed allowed address is refused (got $code)" test "$code" = 401
key_ok="$(curl -fsS -X POST "$BASE/api/ai-keys" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"smoke-gateway","scopes":["products:read"],"allowedIps":["172.28.0.0/24"]}' | jq -r .data.key)"
code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/v1/ai/status" -H "Authorization: Bearer $key_ok" -H 'X-Forwarded-For: 203.0.113.9')"
check "the real client address reaches the API (got $code)" test "$code" = 200
meta_url="$(curl -fsS "$BASE/api/ai-keys/meta" -H "Authorization: Bearer $TOKEN" | jq -r .data.baseUrl)"
check "AI API address uses PUBLIC_URL ($meta_url)" test "$meta_url" = "http://localhost:8080/api/v1/ai"

step "Browser: dashboard under the production headers"
python3 .github/docker-smoke/browser_check.py "$BASE" "$EMAIL"

step "health-check.sh"
./scripts/health-check.sh

step "backup.sh, change data, restore.sh"
./scripts/backup.sh
backup="$(find backups -mindepth 1 -maxdepth 1 -type d -name '20*Z' | sort | tail -1)"
check "backup has checksums" test -s "$backup/SHA256SUMS"
check "backup files are private" test "$(stat -c %a "$backup/database.dump")" = 600
create_product "$TOKEN" SMOKE-AFTER-BACKUP
check "product added after the backup" test "$(product_count "$TOKEN" SMOKE-AFTER-BACKUP)" = 1
cp "$backup/manifest.txt" /tmp/manifest.orig
echo "tampered=1" >> "$backup/manifest.txt"
check "a damaged backup is refused" bash -c '! ./scripts/restore.sh "$1" --yes' _ "$backup"
cp /tmp/manifest.orig "$backup/manifest.txt"
check "data unchanged after the refused restore" test "$(product_count "$TOKEN" SMOKE-AFTER-BACKUP)" = 1
./scripts/restore.sh "$backup" --yes
TOKEN="$(api_login)"
check "data from the backup is back" test "$(product_count "$TOKEN" SMOKE-KEEP)" = 1
check "later data is gone" test "$(product_count "$TOKEN" SMOKE-AFTER-BACKUP)" = 0
check "a safety backup was taken" test "$(find backups -mindepth 1 -maxdepth 1 -type d -name '20*Z' | wc -l)" -ge 2

step "update.sh"
./scripts/update.sh
TOKEN="$(api_login)"
check "data survives an update" test "$(product_count "$TOKEN" SMOKE-KEEP)" = 1

printf '\nAll Docker installation checks passed.\n'
