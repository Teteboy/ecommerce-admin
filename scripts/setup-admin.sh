#!/usr/bin/env bash
# Creates the first administrator (super admin) of a new installation.
#
# Usage:
#   ./scripts/setup-admin.sh                                       asks for the details
#   ./scripts/setup-admin.sh --email owner@example.com --first-name Ada --last-name Owner
#
# The password is asked twice with hidden input. For unattended installs, export ADMIN_PASSWORD
# before running; it is passed to the container by name, never on the command line, and should be
# unset afterwards. Refuses to run when an active super admin already exists: add further users
# from the dashboard (Users).

# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

EMAIL="" FIRST="" LAST=""
while [ $# -gt 0 ]; do
  case "$1" in
    --email) EMAIL="${2:?}"; shift 2 ;;
    --first-name) FIRST="${2:?}"; shift 2 ;;
    --last-name) LAST="${2:?}"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

require_docker
require_env_file
service_running api || die "The API is not running. Start it with: docker compose up -d"

if [ -t 0 ]; then
  [ -n "$EMAIL" ] || read -r -p "Email address: " EMAIL
  [ -n "$FIRST" ] || read -r -p "First name: " FIRST
  [ -n "$LAST" ] || read -r -p "Last name: " LAST
fi
[ -n "$EMAIL" ] && [ -n "$FIRST" ] && [ -n "$LAST" ] || die "Email, first name and last name are required (see --help)."

args=(node dist/cli/setupAdmin.js --email "$EMAIL" --first-name "$FIRST" --last-name "$LAST")
if [ -n "${ADMIN_PASSWORD:-}" ]; then
  compose exec -T -e ADMIN_PASSWORD api "${args[@]}"
elif [ -t 0 ]; then
  compose exec api "${args[@]}"
else
  die "No terminal to ask for the password. Export ADMIN_PASSWORD for an unattended setup."
fi
