# Self-hosting with Docker

This guide installs SCHEMACKOZO E-Commerce Manager AI on your own server with Docker. Everything
runs in containers. Your data stays on your server.

The steps are the ones the automated test runs on every change (`.github/docker-smoke/smoke.sh`):
installation, first administrator, sign-in, backup, restore and update.

## Contents

1. [What gets installed](#1-what-gets-installed)
2. [Requirements](#2-requirements)
3. [Install](#3-install)
4. [Create the first administrator](#4-create-the-first-administrator)
5. [HTTPS](#5-https)
6. [Configuration reference](#6-configuration-reference)
7. [Backups](#7-backups)
8. [Restore](#8-restore)
9. [Updates](#9-updates)
10. [Monitoring](#10-monitoring)
11. [External database](#11-external-database)
12. [Security notes](#12-security-notes)
13. [Everyday commands](#13-everyday-commands)
14. [Troubleshooting](#14-troubleshooting)

## 1. What gets installed

| Service | Image | Role | Reachable from outside |
|---|---|---|---|
| `db` | `postgres:16-alpine` | Database. The API uses a non-superuser role that owns only the application database. | No |
| `api` | built from `backend/` | Node.js API. Applies database migrations when it starts. Runs as an unprivileged user. | No |
| `web` | built from `admin-dashboard/` | Nginx, also unprivileged. Serves the dashboard and forwards `/api`, `/uploads` and `/socket.io` to the API. Adds the security headers. | Yes, `HTTP_PORT` (default 8080) |
| `caddy` | `caddy:2-alpine` | Optional, started with the `https` profile. Gets and renews a Let's Encrypt certificate. | Yes, ports 80 and 443 |

Data is kept in Docker volumes. Stopping or rebuilding containers does not delete them.

| Volume | Contents |
|---|---|
| `db-data` | The database |
| `uploads` | Product images |
| `caddy-data` and `caddy-config` | Certificates (only with HTTPS) |

## 2. Requirements

- **A Linux server.** Ubuntu 22.04 or 24.04 and Debian 12 are tested.
  - Minimum: 2 GB RAM, 2 CPU cores, 10 GB free disk.
  - The first build needs about 1.5 GB of RAM.
- **Docker Engine 24 or later**, with the Compose plugin (the `docker compose` command). Install it
  from the [official instructions](https://docs.docker.com/engine/install/). The `docker.io`
  package of older distributions often lacks Compose v2.
- **`openssl`, `curl` and `git`.** These are present on most servers.
- **For HTTPS:**
  - a domain name (for example `shop.example.com`) whose DNS A or AAAA record points to the server;
  - ports 80 and 443 open in the server's firewall and your provider's firewall.

Check the requirements:

```bash
docker --version && docker compose version && openssl version
```

## 3. Install

```bash
sudo mkdir -p /opt/schemackozo && sudo chown "$USER" /opt/schemackozo
git clone https://github.com/Teteboy/ecommerce-admin.git /opt/schemackozo   # or unpack the release archive there
cd /opt/schemackozo
./scripts/install.sh
```

The installer asks how people will reach the dashboard:

1. **Domain name with HTTPS.** Recommended for anything reachable from the internet.
2. **Server address over plain HTTP.** Use this only on an internal network, or when your own reverse
   proxy provides HTTPS (see [5.2](#52-your-own-reverse-proxy)).

The installer then:

- checks Docker;
- creates `.env` from `.env.example`;
  - it generates the database passwords and the session secret with `openssl rand`;
  - it saves the file with mode 600 and never prints the secrets;
- builds the images and starts the stack;
- waits until the database, the API and the dashboard report healthy.

The first build takes 3 to 10 minutes, depending on the server.

To install without questions, for example from a provisioning tool:

```bash
./scripts/install.sh --yes --domain shop.example.com
./scripts/install.sh --yes --url http://192.0.2.10:8080 --port 8080
./scripts/install.sh --yes --domain shop.example.com --no-start   # only create .env
```

An existing `.env` is never overwritten. To reinstall from scratch, stop the stack with
`docker compose down -v` (this **deletes all data**), then remove `.env`.

## 4. Create the first administrator

There is no default account.

```bash
./scripts/setup-admin.sh
```

The script asks for the email address, the first name and last name, and the password. You type the
password twice and it is not shown. Password rules:

- at least 12 characters;
- not a common password;
- not a single repeated character;
- must not contain the part of the email address before the @.

A long passphrase is a good choice.

The script refuses to run when an administrator already exists. Add further users from the
dashboard, under **Users**.

For an unattended setup, pass the password as an environment variable, never on the command line.
Then unset it:

```bash
read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
./scripts/setup-admin.sh --email owner@example.com --first-name Ada --last-name Owner
unset ADMIN_PASSWORD
```

Sign in at the address in `PUBLIC_URL`. Then open **Settings** to set the store name, currency and tax
rate.

The dashboard is available in English and French. Set the store's default language under
**Settings → Currency & region**. Each user can still pick their own language from the account
menu or the sign-in page, and that choice is remembered in their browser. The AI API always answers
in English.

## 5. HTTPS

### 5.1 Built-in: Caddy with automatic certificates

`./scripts/install.sh --domain shop.example.com` sets up the following in `.env`:

- `DOMAIN=shop.example.com`;
- `PUBLIC_URL=https://shop.example.com`;
- `COMPOSE_PROFILES=https`, so `docker compose up -d` also starts Caddy;
- `HTTP_BIND=127.0.0.1`, so the plain-HTTP port is reachable only from the server itself.

On first start, Caddy requests a certificate from Let's Encrypt and then renews it automatically.
If it fails, see [Troubleshooting](#14-troubleshooting).

To switch an existing HTTP installation to HTTPS:

1. Edit `.env` and set:
   ```
   DOMAIN=shop.example.com
   PUBLIC_URL=https://shop.example.com
   COMPOSE_PROFILES=https
   HTTP_BIND=127.0.0.1
   ```
2. Apply the change:
   ```bash
   docker compose up -d
   ```
3. If AI agents are already connected, update their `SCHEMACKOZO_API_URL`.

### 5.2 Your own reverse proxy

Use this if Nginx, Apache, Traefik or a load balancer already terminates HTTPS on the server.

1. Install with `--url https://shop.example.com --port 8080`, and keep the `https` profile off.
2. Set `HTTP_BIND=127.0.0.1` in `.env` when the proxy runs on the same server.
3. Set `NGINX_REAL_IP_FROM=172.28.0.1`. Connections from the host arrive from the gateway of the
   Docker network, and this tells the dashboard's Nginx to accept the client address your proxy sends
   in `X-Forwarded-For`.
4. Configure the proxy to:
   - forward to `http://127.0.0.1:8080`;
   - set `X-Forwarded-For` (overwriting any value the client sent) and `X-Forwarded-Proto`;
   - pass WebSocket upgrades for `/socket.io/`.

Nginx example:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;   # map $http_upgrade $connection_upgrade { default upgrade; '' close; }
    client_max_body_size 6m;
}
```

If your proxy runs on another machine, set `NGINX_REAL_IP_FROM` to that machine's address as Docker
sees it.

**Why this matters.** The API uses the client address for two things: rate limiting, and the IP
allow-lists of AI API keys. Without these settings, either every request appears to come from the
proxy, or a client could claim any address. The automated test checks that a forged
`X-Forwarded-For` header is ignored.

## 6. Configuration reference

All settings are in `.env`, in the installation folder. After changing a setting, apply it with:

```bash
docker compose up -d
```

| Setting | Default | Meaning |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:8080` | Address people and AI agents use, without a trailing slash. Also used as the allowed browser origin and as the AI API address shown in the dashboard. |
| `HTTP_PORT` | `8080` | Port the dashboard is published on. |
| `HTTP_BIND` | `0.0.0.0` | Interface for that port. `127.0.0.1` means it is reachable from this server only. |
| `DOMAIN` | empty | Domain for the built-in HTTPS (Caddy). |
| `COMPOSE_PROFILES` | empty | `https` starts Caddy. |
| `NGINX_REAL_IP_FROM` | `172.28.0.10` | Address whose `X-Forwarded-For` header is trusted. The default is Caddy. See [5.2](#52-your-own-reverse-proxy). |
| `POSTGRES_PASSWORD` | generated | Password of the database superuser `postgres`, for maintenance only. The API does not use it. |
| `DB_NAME`, `DB_USER` | `ecommerce_manager`, `ecommerce_app` | Application database and role. These are created on first start. |
| `DB_PASSWORD` | generated | Password of the application role. |
| `JWT_SECRET` | generated | Signs dashboard sessions. Changing it signs everyone out. |
| `JWT_EXPIRES_IN` | `8h` | Dashboard session length. |
| `LOGIN_RATE_LIMIT_MAX` | `10` | Failed sign-ins per account per 15 minutes before a pause. |
| `AI_RATE_LIMIT_PER_MINUTE` | `120` | Requests per minute per AI API key. |
| `MAX_FILE_SIZE` | `5242880` | Largest product image, in bytes. |
| `LOG_LEVEL` | `info` | `error`, `warn`, `info` or `debug`. Logs never contain passwords, tokens or API keys. |
| `BACKUP_DIR`, `BACKUP_KEEP` | `./backups`, `14` | Where `backup.sh` writes, and how many backups it keeps. |
| `COMPOSE_FILE` | not set | Set to `docker-compose.yml:docker-compose.external-db.yml` to use an external database. |

The passwords are fixed when the database volume is first created:

- Changing `DB_PASSWORD` or `POSTGRES_PASSWORD` in `.env` later does **not** change them in the
  database. To rotate the application password, see [12](#12-security-notes).

Changing `DB_NAME` or `DB_USER` after installation points the API to a different, empty database.

The API's other settings are described in [ENVIRONMENT_CONFIGURATION.md](ENVIRONMENT_CONFIGURATION.md).

## 7. Backups

```bash
./scripts/backup.sh
```

The script creates `backups/<date and time, UTC>/` containing:

| File | Contents |
|---|---|
| `database.dump` | The whole database, in PostgreSQL custom format. |
| `uploads.tar.gz` | Product images. |
| `manifest.txt` | Date, application version and database name. |
| `SHA256SUMS` | Checksums, which `restore.sh` checks before it changes anything. |

Backup files are readable by their owner only. The script keeps the newest `BACKUP_KEEP` backups,
and `--keep 0` keeps all of them. Options: `--dir /path` and `--keep N`.

**Schedule a daily backup** with `crontab -e`:

```
30 2 * * * cd /opt/schemackozo && ./scripts/backup.sh >> backups/backup.log 2>&1
```

**Copy backups off the server.** A backup on the same disk is lost with the server. For example:

```bash
rsync -a --delete /opt/schemackozo/backups/ backup-user@backup-host:/srv/schemackozo-backups/
```

You can also use your provider's snapshot or object-storage tools. Test a restore from time to time,
on a separate server if possible.

## 8. Restore

```bash
./scripts/restore.sh backups/20261209T023000Z
```

Restoring **replaces all current data**: orders, products, customers, users, settings and images.

The script:

1. checks the checksums, and stops if the backup is damaged;
2. asks you to type `RESTORE`;
3. takes a safety backup of the current data (skip it with `--no-safety-backup`);
4. stops the API and the dashboard;
5. recreates the database from the dump;
6. replaces the images;
7. starts everything again.

If the backup was made with an older version, the API applies newer migrations when it starts.

Use `--yes` to skip the prompt in automation.

**Moving to a new server:**

1. On the new server, run `./scripts/install.sh`.
2. Copy over the backup folder, then run `./scripts/restore.sh <folder>`.
3. The users and passwords from the backup apply, so do not run `setup-admin.sh`.

## 9. Updates

```bash
cd /opt/schemackozo
git pull              # or unpack the new release over the folder, keeping .env and backups/
./scripts/update.sh
```

`update.sh`:

1. takes a backup;
2. rebuilds the images on fresh base images, which also brings in security fixes for Alpine,
   Node.js and Nginx;
3. restarts the stack, and the API applies any new migrations;
4. waits until everything is healthy.

Read `CHANGELOG.md` before updating.

**Rolling back:**

1. Check out the previous release, for example `git checkout <previous tag>`.
2. Run `./scripts/update.sh`.
3. Restore the backup taken before the update.

A release's migrations can change the database structure. That is why the database must be restored
together with the code.

Running `update.sh` monthly is worthwhile even without a new release, because it picks up base-image
security fixes.

## 10. Monitoring

```bash
./scripts/health-check.sh
```

It checks:

- that every container is running and healthy;
- that the database accepts connections;
- that the dashboard and the API answer through Nginx;
- that the disk is less than 90% full.

The exit code is 0 when everything is fine and 1 otherwise. `--quiet` prints problems only, which
suits cron. With `MAILTO` set in the crontab, cron emails you when something fails:

```
MAILTO=you@example.com
*/5 * * * * cd /opt/schemackozo && ./scripts/health-check.sh --quiet
```

External uptime monitors can poll `https://shop.example.com/api/health`. It is public, returns 200
when the API is up, and reveals nothing else.

Logs:

```bash
docker compose logs -f api      # API (JSON lines)
docker compose logs -f web      # Nginx access and error log
```

Container logs are rotated: 5 files of 10 MB per service.

## 11. External database

Use an existing PostgreSQL 14 or later, such as a managed service, instead of the `db` container.

1. Create the role and the database. Use a role that is not a superuser and owns only this database:

   ```sql
   CREATE ROLE ecommerce_app LOGIN PASSWORD '<strong password>';
   CREATE DATABASE ecommerce_manager OWNER ecommerce_app ENCODING 'UTF8' TEMPLATE template0;
   \c ecommerce_manager
   ALTER SCHEMA public OWNER TO ecommerce_app;
   ```

   The migrations create the `uuid-ossp` and `pg_trgm` extensions. Both are "trusted" extensions, so
   the database owner may create them. On some managed services they must first be allowed in the
   provider's settings.

2. In `.env`:

   ```
   COMPOSE_FILE=docker-compose.yml:docker-compose.external-db.yml
   DB_HOST=db.example.internal
   DB_PORT=5432
   DB_NAME=ecommerce_manager
   DB_USER=ecommerce_app
   DB_PASSWORD=<strong password>
   DB_SSL=true                      # for managed services that require TLS
   ```

   Leave `POSTGRES_PASSWORD` set to any value. It is not used.

3. Start the stack and create the first administrator:

   ```bash
   docker compose up -d
   ./scripts/setup-admin.sh
   ```

`backup.sh` and `restore.sh` work only with the bundled database. With an external database:

- back up the database with your provider's tools, or with `pg_dump -Fc`;
- back up the images with:
  ```bash
  docker compose exec -T api tar -C /app/uploads -czf - . > uploads.tar.gz
  ```

## 12. Security notes

- **Keep `.env` private.** Do not commit it or send it by email. It contains the database passwords
  and the session secret.
- **Exposed ports.** Only the dashboard port, or ports 80 and 443 with HTTPS, is published. The
  database and the API are on an internal Docker network.
- **Containers run without root.** Apart from the database container's own init, the API runs as
  `node` and Nginx runs unprivileged.
- **Security headers.** The dashboard is served with:
  - a strict Content-Security-Policy: only this site's scripts, no inline scripts, no third-party
    requests;
  - `X-Frame-Options: DENY`, `nosniff`, a referrer policy and a permissions policy.

  With the `https` profile, `Strict-Transport-Security` is added.
- **Rotating the session secret.** Replace `JWT_SECRET` in `.env` with `openssl rand -hex 48`, then
  run `docker compose up -d`. Everyone has to sign in again. AI API keys are not affected.
- **Rotating the database password.**
  1. Generate a new password:
     ```bash
     NEW=$(openssl rand -hex 24)
     ```
  2. Set it in the database:
     ```bash
     echo "ALTER ROLE ecommerce_app PASSWORD :'pw';" | docker compose exec -T db psql -U postgres -v pw="$NEW"
     ```
  3. Write the same value to `DB_PASSWORD` in `.env`.
  4. Restart the API:
     ```bash
     docker compose up -d api
     ```
- **Firewall.** With HTTPS, allow only ports 22, 80 and 443. For example, with ufw:

  ```bash
  ufw allow OpenSSH && ufw allow 80,443/tcp && ufw enable
  ```

  Docker writes its own firewall rules for published ports. Keep `HTTP_BIND=127.0.0.1` when the
  plain-HTTP port must not be public.
- **Decision on dashboard sessions.** Sessions use a short-lived bearer token. The strict CSP above
  is the main protection against script injection. See decision D7 in `IMPLEMENTATION_PLAN.md`.

## 13. Everyday commands

Run these from the installation folder:

| Task | Command |
|---|---|
| Start, or apply `.env` changes | `docker compose up -d` |
| Stop (data is kept) | `docker compose down` |
| Status | `docker compose ps` or `./scripts/health-check.sh` |
| Logs | `docker compose logs -f api` |
| Back up / restore | `./scripts/backup.sh` / `./scripts/restore.sh <folder>` |
| Update | `./scripts/update.sh` |
| Apply migrations by hand | `docker compose exec api node dist/cli/migrate.js` |
| Database shell | `docker compose exec db psql -U postgres -d ecommerce_manager` |
| Delete everything, including data | `docker compose down -v` |

## 14. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `install.sh`: "Docker is installed but not running" | Start Docker with `sudo systemctl enable --now docker`. Or add your user to the `docker` group with `sudo usermod -aG docker $USER`, then sign out and in. |
| `api` stays unhealthy | Run `docker compose logs api`. "Invalid configuration" names the missing or unsafe setting. "Cannot connect to PostgreSQL" means the database is not ready, or `DB_*` is wrong. |
| "password authentication failed" after editing `DB_PASSWORD` | The password is fixed when the volume is created; see [12](#12-security-notes) to change it in the database too. |
| No certificate, browser warns | The DNS record does not point to this server yet, or ports 80 and 443 are blocked. Check with `docker compose logs caddy`. Caddy retries automatically. |
| Dashboard loads, but "Offline" shows instead of "Live" | Your own proxy does not pass WebSocket upgrades for `/socket.io/`; see [5.2](#52-your-own-reverse-proxy). |
| Sign-in fails with a network error | `PUBLIC_URL` does not match the address in the browser. It must match exactly, including `https` and the port. Fix it in `.env`, then run `docker compose up -d`. |
| The AI integration page warns about the address | `PUBLIC_URL` is not the public address. Set it, then run `docker compose up -d`. |
| Every request appears to come from 172.28.0.1 | Your own proxy is in front, but `NGINX_REAL_IP_FROM` is not set; see [5.2](#52-your-own-reverse-proxy). |
| Network `172.28.0.0/24` clashes with an existing network | Change the subnet, `ip_range`, gateway and Caddy address in `docker-compose.yml` consistently, then set `NGINX_REAL_IP_FROM` to match. |
| Image upload fails with 413 | The image is larger than `MAX_FILE_SIZE` (5 MB), or larger than your own proxy's body limit. |
