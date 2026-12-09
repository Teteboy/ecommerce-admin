# Environment configuration

The API reads its configuration from environment variables, usually through `backend/.env`
(copy `backend/.env.example`). Values are validated at start-up; the process stops with a list of
problems when something required is missing or unsafe. Never commit `.env`.

> **Docker installations** use the single `.env` file at the repository root instead, created by
> `scripts/install.sh`; `docker-compose.yml` passes the values below to the API and sets the ones that
> are fixed in a container (`NODE_ENV`, `PORT`, `TRUST_PROXY=1`, `UPLOAD_PATH`, `CORS_ORIGINS` and
> `PUBLIC_API_URL` from `PUBLIC_URL`). See [SELF_HOSTING.md](SELF_HOSTING.md#6-configuration-reference).

## Required

| Variable | Example | Notes |
|---|---|---|
| `JWT_SECRET` | output of `openssl rand -base64 48` | At least 32 bytes. Known placeholders are refused. Changing it signs everyone out. |
| `DATABASE_URL` **or** `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | `postgresql://ecommerce_app:…@db:5432/ecommerce_manager` | Use a dedicated role that owns the database, not the `postgres` superuser. |

## Runtime

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `production` | `development` enables readable logs in a terminal. Stack traces are never sent to clients. |
| `PORT` | `5000` | |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`. Logs are JSON lines; credentials are redacted. |

## Database

| Variable | Default | Notes |
|---|---|---|
| `DB_PORT` | `5432` | |
| `DB_SSL` | `false` | `true` for managed PostgreSQL that requires TLS. |
| `DB_SSL_REJECT_UNAUTHORIZED` | `true` | Only set `false` for a provider with a self-signed certificate you trust. |
| `DB_POOL_MAX` | `20` | |
| `DB_CONNECTION_TIMEOUT_MS` | `10000` | |

The baseline migration creates the `uuid-ossp` extension. On PostgreSQL 13+ the database owner can
do this; on older versions create it once as a superuser: `CREATE EXTENSION "uuid-ossp";`.

## Authentication

| Variable | Default | Notes |
|---|---|---|
| `JWT_EXPIRES_IN` | `8h` | Dashboard session lifetime: `30m`, `8h`, `1d`, … |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `schemackozo-ecommerce-manager` / `schemackozo-dashboard` | Change only if you run several installations with the same secret (you should not). |
| `BCRYPT_ROUNDS` | `12` | 10–15. Higher is slower to sign in and to brute-force. |

## HTTP

| Variable | Default | Notes |
|---|---|---|
| `CORS_ORIGINS` | none in production | Comma-separated dashboard origins, e.g. `https://admin.example.com`. Not needed when the dashboard and API share one origin behind the reverse proxy. |
| `TRUST_PROXY` | `false` | Set `1` behind one reverse proxy so rate limits and audit logs see the real client address. Never `true` when the API is directly exposed. |
| `JSON_BODY_LIMIT` | `100kb` | |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | `900000` / `1000` | Requests per client address per window across the API. |
| `LOGIN_RATE_LIMIT_MAX` | `10` | Failed sign-ins per account per 15 minutes (three times that per address). |

## AI integration API

| Variable | Default | Notes |
|---|---|---|
| `PUBLIC_API_URL` | request address | Public base address (e.g. `https://shop.example.com`), shown on the AI Integration page and in the OpenAPI document. Set it behind a reverse proxy. |
| `AI_RATE_LIMIT_PER_MINUTE` | `120` | Requests per minute per API key. |

## Uploads

| Variable | Default | Notes |
|---|---|---|
| `UPLOAD_PATH` | `./uploads` | Product images. Keep it on persistent storage and include it in backups. |
| `MAX_FILE_SIZE` | `5242880` | Bytes per image. |

## Dashboard (build time)

| Variable | Default | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Leave the default when the reverse proxy serves both on one origin (recommended). |
| `VITE_SOCKET_URL` | page origin | |
| `VITE_DEV_API_TARGET` | `http://localhost:5000` | Development server proxy target only. |

## One-off commands

| Command | Purpose |
|---|---|
| `npm run migrate` | Apply pending database migrations. Safe to repeat. Never touches user accounts. |
| `npm run docs:api` | Regenerate `docs/API_REFERENCE.md` from the code. |
| `npm run setup:admin -- --email you@example.com --first-name Ada --last-name Owner` | Create the first super administrator. Prompts for the password (or reads `ADMIN_PASSWORD` once for unattended installs). Refuses if an active super administrator exists. |
