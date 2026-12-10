# Implementation Plan — SCHEMACKOZO E-Commerce Manager AI

**Based on:** Stage 1 audit of `Teteboy/ecommerce-admin` at commit `10c23d2f` (2026-12-09)
**Inputs:** [REPOSITORY_AUDIT.md](REPOSITORY_AUDIT.md), [SECURITY_AUDIT.md](SECURITY_AUDIT.md), [EXISTING_FEATURES.md](EXISTING_FEATURES.md)

This plan keeps the existing stack (Vue 3 / Vuetify 3 / Pinia / Express 4 / TypeScript / PostgreSQL / Socket.IO) and the existing data model. It extracts business logic from route handlers into services so that the dashboard API and the new AI API share one implementation.

---

## 1. Decisions required before or during Stage 2

Each item has a proposed safe default. Work proceeds on the default unless the owner decides otherwise; every default is reversible.

| # | Decision | Why it matters | Proposed default |
|---|---|---|---|
| D1 | **Ownership and licence of the code** (built for Hongfa Factory Germany GmbH; `ISC` vs "proprietary") | Commercial redistribution under SCHEMACKOZO requires the right to do so | Owner confirms in writing before Stage 8. Technical work continues; nothing is published until confirmed |
| D2 | **Credential rotation** (SEC-04) | The committed database password must be considered compromised | Owner rotates immediately; history rewrite optional |
| D3 | **Manual orders: default status and payment status** (today forced to `confirmed` / `paid`) | Changing it changes business behaviour (Development Rule 17) | New orders default to `pending` / `pending`; `paid` only through an explicit permissioned action. Documented as a breaking behaviour change |
| D4 | **Stock deduction on order creation** | Today manual orders do not touch stock | Deduct stock at order creation inside the transaction; return stock on cancel/refund; reject orders exceeding available stock unless `allowBackorder` is set on the product (default false) |
| D5 | **Revenue definition** for analytics | Today three different definitions coexist | Revenue = orders with `payment_status IN ('paid','partially_refunded')` and `status NOT IN ('cancelled','refunded')`, grouped per currency, tax shown separately |
| D6 | **Deletion policy** for customers, users and products | Current hard deletes fail or destroy history | Users: deactivate only. Customers: anonymise (keep orders). Products: archive (`is_active=false`, `archived_at`); hard delete only when no order references the product |
| D7 | **Dashboard session storage** | `localStorage` JWT vs `HttpOnly` cookie | Keep bearer token in Stage 2 but short-lived (8 h) with revocation; revisit cookies in Stage 4 — *revisited in Stage 4, see §11* |
| D8 | **Variants scope** | Schema exists, no feature | Out of scope for the first commercial release; documented as "not supported"; AI API does not expose variants |
| D9 | **Branch / PR workflow** | Large change set | One branch and pull request per stage against `master`; owner reviews and merges |

---

## 2. Stage 2 — Security remediation and foundation

Goal: a secure, working version of the existing application with tests. No new product features.

### 2.1 Change set A — repository hygiene and configuration

1. Add root `.gitignore` (`node_modules/`, `dist/`, `.env`, `uploads/`, coverage, logs, OS files).
2. Remove from the index: both `node_modules/`, both `dist/`, `backend/.env` (REPO-01/02/03, SEC-04 step 4).
3. `backend/src/config/env.ts`: loads `dotenv` first, validates with **zod**, exports a typed config object; refuses to start when `JWT_SECRET` is missing, shorter than 32 bytes or a known placeholder, or when database settings are missing. Imported first by `server.ts` and `migrate.ts` (BUG-01).
4. `database.ts`: no credential fallbacks; optional `DATABASE_URL`; optional SSL; pool size and timeouts from config; `withTransaction(fn)` helper; no SQL text logging.
5. `.env.example` rewritten with placeholders only, `NODE_ENV=production`, comments for every variable.

### 2.2 Change set B — critical vulnerabilities

| Finding | Change |
|---|---|
| SEC-01, SEC-11 | `authenticateToken` + permission on every orders and products route; router-level default-deny; explicit public-route list |
| SEC-02 | Parameterised category inserts with `unnest($2::uuid[])`; `isUUID` validation |
| SEC-03 | Seed user removed; migration no longer touches `users`; first-run setup (`npm run setup:admin` CLI and optional one-time setup token) |
| SEC-05, SEC-22 | `expiresIn`, `algorithms: ['HS256']`, `iss`/`aud`; `users.token_version` checked by middleware; incremented on password change/reset and "log out everywhere" |
| SEC-06 | Role hierarchy enforcement in a `userPolicy` module; last-super-admin protection; fix BUG-03 in the same change |
| SEC-07 | Strict filename regex + resolved-path containment check |
| SEC-08 | Socket.IO JWT middleware; server-side role rooms; emit to rooms; event payloads carry IDs only |
| SEC-09 | pino logger with redaction and request IDs; remove all debug `console.*` from backend and frontend; remove Vite proxy logging |

### 2.3 Change set C — dashboard kept working

Securing the API breaks views that rely on public endpoints. In the same pull request:

1. One `src/api/client.ts` (axios) that attaches the token, handles 401 (logout) and normalises errors; every view switches from raw `fetch` to it.
2. Fix the contract mismatches listed in REPOSITORY_AUDIT BUG-04 (list mapping, PUT vs PATCH, order status endpoint, product form field names, upload endpoint, order total field names).
3. Fix BUG-02 (product detail query) so the edit form works.
4. Upgrade `vue-tsc`/TypeScript and fix the 90 type errors so `npm run build` passes (BUG-05).
5. Remove default credentials from the login page.

### 2.4 Change set D — remaining security and integrity

SEC-10 (dependency upgrades incl. multer 2.x; remove `redis`, `nodemailer`), SEC-12, SEC-13 (`trust proxy`, login limiter keyed by IP + e-mail), SEC-14, SEC-15, SEC-16 (validation schemas on every route; remove client-writable analytics events), SEC-17 (uniform error format, no stacks), SEC-19, SEC-21, plus BUG-08 (order transaction), BUG-09, BUG-10 (inventory service), BUG-11/12 (deletion policy D6), BUG-13 (analytics corrections), BUG-14 (remove stub endpoints until Stage 7 implements settings).

### 2.5 Migrations

- Adopt **node-pg-migrate** (or an equivalent small runner with a `schema_migrations` table).
- `0001_baseline.sql` = the current schema **without** seed users, written idempotently so existing databases can mark it as applied (`--fake` style baseline step documented).
- `0002_security.sql`: `users.token_version`, `audit_log` table, missing indexes (DB-04), `CHECK (low_stock_threshold >= 0)`, FK `ON DELETE` changes for D6.
- Each migration runs in a transaction; no "ignore error by message text".

### 2.6 Tests introduced in Stage 2

- Backend: Jest + Supertest against a dedicated PostgreSQL test database created per run (Docker service in CI, local `TEST_DATABASE_URL`). Never against a production URL — the test bootstrap refuses to run unless the database name ends in `_test`.
- A route-inventory test: every registered route except the public list returns 401 without credentials.
- Regression tests for every runtime-verified finding (SEC-01, 02, 03, 05, 06, 07, 08, 09, 12; BUG-02, 03, 08, 10, 11, 13, 14).
- Log-capture test: no token, password or `Authorization` value in logs.
- Start-up test: production start fails without required secrets.
- Frontend: Vitest for the API client and auth store; type-check and build in CI.
- CI: GitHub Actions running lint, type-check, tests, `npm audit --audit-level=high`, gitleaks.

**Exit criteria:** all Critical and High findings marked *Corrected* with commit and test reference; dashboard pages usable end-to-end; CI green.

---

## 3. Stage 3 — AI integration API (`/api/v1/ai/`)

### 3.1 Architecture

```
routes/v1/ai/*.ts  ──►  services/*.service.ts  ◄──  routes/*.ts (dashboard)
      │                        │
 apiKeyAuth + requireScope     └─► repositories / SQL (parameterised, transactional)
 aiRateLimit + audit + requestId + response envelope
```

- Services (`productService`, `orderService`, `customerService`, `inventoryService`, `analyticsService`, `reportService`) hold all business rules. The dashboard routes are refactored to call them, so the AI API adds no duplicate rules.
- The AI router is mounted separately, accepts **only** API keys (not dashboard JWTs), and never forwards to the legacy routes.

### 3.2 API keys

Table `api_keys`: `id`, `name`, `prefix` (first 8 chars, for display and lookup), `key_hash` (SHA-256 of the full key, or HMAC-SHA-256 with a server pepper from config), `scopes text[]`, `allowed_ips cidr[]` (nullable), `expires_at`, `revoked_at`, `last_used_at`, `last_used_ip`, `created_by`, `created_at`.

- Format: `skz_live_<prefix>_<32 random bytes base64url>`; shown once.
- Lookup by prefix, constant-time hash comparison.
- `last_used_at` updated at most once per minute per key to avoid write amplification.
- Rotation = create new key with the same scopes + revoke old after a grace period chosen by the admin.
- Only `admin`/`super_admin` can manage keys; a key can never hold scopes its creator lacks.

### 3.3 Scopes

`products:read`, `products:create`, `products:update`, `products:delete`, `orders:read`, `orders:update`, `customers:read`, `inventory:read`, `inventory:update`, `analytics:read`, `reports:read`. `orders:payment` is **not** offered in the first release (Phase 6.3: no payment changes by AI without a verified workflow).

### 3.4 Endpoints and the schema they rely on

| Endpoint | Scope | Notes from the audit |
|---|---|---|
| `GET /status`, `GET /capabilities` | any valid key | Version, operations available **to this key**, store currency/time zone; no config secrets |
| `GET /products` (page, limit ≤ 100, search, category, sku, status, minPrice, maxPrice, stockBelow) | products:read | Explicit column list; no `cost_price` unless an additional `products:read_cost` scope is granted |
| `GET /products/:id` | products:read | Rewritten query (BUG-02) |
| `POST /products` | products:create | Transactional; `Idempotency-Key` header required |
| `PATCH /products/:id` | products:update | Stock **not** editable here — inventory endpoint only |
| `DELETE /products/:id` | products:delete | Archive by default (D6); hard delete refused when referenced by orders; requires `confirm=true` body flag in addition to the skill's confirmation rule |
| `GET /orders` (status, paymentStatus, dateFrom, dateTo, customerId, orderNumber, page) | orders:read | Customer fields minimised (name + e-mail; phone and address only on detail) |
| `GET /orders/:id` (UUID or order number) | orders:read | |
| `PATCH /orders/:id/status` | orders:update | State machine (BUG-22); `payment_status` read-only; `expectedCurrentStatus` optimistic check |
| `GET /customers`, `GET /customers/:id` (with order summary) | customers:read | Field minimisation; purchase history via `GET /customers/:id/orders` |
| `GET /inventory`, `/inventory/low-stock?threshold=`, `/inventory/:productId` | inventory:read | Paginated (PERF-01) |
| `PATCH /inventory/:productId` (`adjustment` signed int or `setTo`, `reason` required) | inventory:update | Transaction + row lock; ledger records delta and resulting balance; `Idempotency-Key` |
| `GET /analytics/sales`, `/orders`, `/top-products`, `/revenue`, `/low-stock` | analytics:read | Corrected calculations (BUG-13); per-currency; half-open date ranges in the store time zone |
| `GET /reports/{sales,product-performance,inventory,order-status}?period=` | reports:read | JSON first; CSV via `Accept: text/csv`; no new heavy dependencies |

Response envelope, error codes (`UNAUTHENTICATED`, `INSUFFICIENT_PERMISSION`, `NOT_FOUND`, `VALIDATION_FAILED`, `CONFLICT`, `INVALID_TRANSITION`, `RATE_LIMITED`, `IDEMPOTENCY_CONFLICT`, `INTERNAL_ERROR`) and request IDs as specified in the master prompt §6.4.

### 3.5 Supporting tables

`idempotency_keys` (key, api_key_id, request hash, response, created_at; 24 h retention), `audit_log` (from Stage 2), `order_status_history`.

### 3.6 Tests

Scope enforcement matrix (every endpoint × every scope), revoked/expired/IP-restricted keys, idempotent retries, concurrent stock adjustments, analytics fixtures with known expected totals in two currencies.

---

## 4. Stage 4 — Dashboard: AI Integration section

New route `/ai-integration` (admin+), following the existing Vuetify theme and layout:

- **Overview:** status (calls `/api/v1/ai/status` with a server-side check, not a stored key), base URL (from configured `PUBLIC_API_URL`), API version, active key count, last activity, documentation links.
- **API credentials:** create (name, scopes checklist, expiry, optional IP allow-list) → one-time reveal dialog with copy button and "I have stored this key" confirmation; list with prefix, scopes, last used, expiry; revoke (confirm dialog); rotate.
- **API documentation:** generated from the same OpenAPI document the backend serves (`/api/v1/ai/openapi.json`), so docs cannot drift.
- **Agent setup guide:** step-by-step configuration of the skill (environment variables `SCHEMACKOZO_API_URL`, `SCHEMACKOZO_API_KEY`), with placeholders only.
- Dashboard endpoints for key management live under `/api/ai-keys` (JWT-protected, admin+), not under `/api/v1/ai`.

---

## 5. Stage 5 — Docker and self-hosted deployment

- Multi-stage `backend/Dockerfile` (build → slim runtime, non-root user, `npm ci --omit=dev`), `admin-dashboard/Dockerfile` (build → Nginx serving static files).
- `docker-compose.yml`: `db` (postgres:16, named volume, health check), `api` (depends on healthy db, runs migrations on start via an entrypoint step, health check on `/api/health`), `web` (Nginx: serves SPA, proxies `/api` and `/socket.io`, security headers incl. CSP), optional `redis` profile, `uploads` named volume. `restart: unless-stopped`.
- `docker-compose.external-db.yml` override for customers with their own PostgreSQL.
- HTTPS: documented Caddy or Nginx + Let's Encrypt option; `trust proxy` set accordingly.
- `scripts/`: `install.sh` (checks Docker, copies `.env.example`, generates secrets with `openssl rand`), `setup.sh` (first administrator), `backup.sh` (`pg_dump -Fc` via the container + uploads tarball + checksum; credentials read from the container environment, never printed), `restore.sh` (with confirmation and pre-restore backup), `health-check.sh`.
- Tested on a clean Ubuntu VM from the documented steps only.

---

## 6. Stage 6 — Agensi skill package

### 6.1 Verified Agensi requirements (from agensi.io/docs/packaging, read 2026-12-09)

- One ZIP; Agensi finds every `SKILL.md` at any depth; one `SKILL.md` = one skill.
- Frontmatter must start the file. **Required:** `name` (top-level `SKILL.md`), `description`. **Optional, read by the upload form:** `summary`, `version`, `tags`, `keywords`, `use_cases`.
- Website upload: ZIP ≤ 50 MB, ≤ 1,000 files. Upload from an agent: 100 files, 5 MB, text only.
- What a buyer's agent receives: every `SKILL.md` plus up to 200 other **text** files, within 6 million characters per listing. Images/PDFs are allowed but not readable by agents.
- Executables are rejected (`exe, dll, so, dylib, bin, app, dmg, msi, deb, rpm, wasm, class, jar, war`). Bundled dependencies (`node_modules`, virtualenvs) are not allowed.
- **Scripts run as shipped; each script runs on its own and cannot read other files in the package.** Guideline: keep each script under 20 KB.
- Names are unique across Agensi; packages identical to another creator's are blocked.
- The page does not describe network-access declarations, security scanning beyond file types, or MCP. These must be re-checked against Agensi's documentation and creator guide immediately before Stage 6 starts, and any requirement found then takes precedence over this plan.

### 6.2 Integration mechanism — proposed

**Direct authenticated HTTPS calls described in `SKILL.md`, plus small self-contained Node.js scripts.** Reasons:

- Agensi distributes instructions and text files, not servers; compatible agents (Claude Code, Codex CLI, Cursor, etc.) can make HTTP requests or run a script.
- No MCP server is required, which avoids building and shipping a second backend (master prompt §8.4). An MCP adapter can be added later as a separate, isolated package if a target agent needs it.
- Because scripts cannot read other package files, each script takes configuration from **environment variables** (`SCHEMACKOZO_API_URL`, `SCHEMACKOZO_API_KEY`) and embeds everything else it needs. `config/config.example.json` is documentation for the customer, not an input to scripts.
- Scripts use only Node built-ins (`fetch`, Node ≥ 18): `validate-connection.js` (calls `/status` and `/capabilities`, prints scopes, never prints the key), `check-configuration.js` (checks the variables, HTTPS, key format), and optionally `call-api.js` (generic signed request helper with idempotency key generation).

### 6.3 Package layout (to be validated against 6.1)

```
schemackozo-ecommerce-manager-ai/
  SKILL.md                     frontmatter + operating principles + workflow
  README.md                    customer-facing overview
  LICENSE.txt
  config/config.example.json   placeholders only
  references/                  installation, authentication, api-reference, product-, order-,
                               customer-, inventory-management, analytics, security, troubleshooting
  scripts/validate-connection.js, check-configuration.js
  examples/                    natural-language → API call walkthroughs
```

`tests/` stays in the repository (not in the ZIP) and exercises the scripts against a Stage 5 test deployment.

### 6.4 Validation

A packaging script builds the ZIP from `agensi-skill/`, checks: root `SKILL.md` present, frontmatter parses with `name` and `description`, only text files, no executables, no `node_modules`, file count, total characters < 6,000,000, every script < 20 KB, no string matching an API-key or secret pattern. Then a manual test with at least one compatible agent against a test deployment.

---

## 7. Stage 7 — Business configuration and internationalisation

- `store_settings` table (single row): store name, legal address, country (ISO 3166-1), default currency (ISO 4217), time zone (IANA), default language (`en`/`fr`), contact e-mail/phone, tax mode (`none` / `inclusive` / `exclusive`), tax rates table (`name`, `rate`, `country`, `is_default`).
- Currency metadata: decimal places (XAF 0, EUR 2, USD 2), display formatting via `Intl.NumberFormat`; money columns widened (DB-02).
- Orders keep their own `currency`; analytics never sums across currencies.
- Replace every hard-coded `€`, `EUR`, `0.19`, `Germany`, `Europe/Berlin`.
- Frontend i18n with `vue-i18n`, English complete, French keys scaffolded; backend error codes stable so messages can be translated client-side.
- Seed categories removed from migrations (they belong to Hongfa's catalogue); optional demo-data script for test installations only.

---

## 8. Stage 8 — Commercial release preparation

- Rebrand to **SCHEMACKOZO E-Commerce Manager AI** (package names, UI, docs); remove Hongfa assets and any image without clear rights (REPO-07).
- Licence files for the application and the skill; third-party licence inventory (`license-checker`) attached to the release.
- Deliverable A: clean source package excluding `node_modules`, `.env`, build artefacts, personal data.
- Deliverable B: validated Agensi ZIP (§6.4).
- Documentation set from master prompt §12, release checklist, final technical audit report.

---

## 9. Mapping of audit findings to stages

| Stage | Findings |
|---|---|
| 2 | SEC-01 … SEC-22; BUG-01 … BUG-05, BUG-08 … BUG-14, BUG-17, BUG-19, BUG-21, BUG-22, BUG-24, BUG-25; DB-01, DB-04, DB-06; REPO-01 … REPO-04, REPO-08, REPO-09; PERF-04, PERF-05 |
| 3 | PERF-01 … PERF-03 (service-level pagination and indexes), BUG-23 (documented as unsupported), missing operations in REPOSITORY_AUDIT §5 |
| 4 | BUG-07 (real-time rebuilt on authenticated sockets) |
| 5 | REPO-05; BUG-06 (no committed builds; images built from source) |
| 7 | DB-02, DB-03, DB-05; locale items in EXISTING_FEATURES §12 |
| 8 | REPO-06, REPO-07; PERF-06 |

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Ownership/licence not confirmed (D1) | No public release until confirmed; work stays in a private branch if required |
| Existing installations re-running the old migration reset the admin password | Stage 2 ships the fix before any deployment automation; release notes warn explicitly |
| Behaviour changes (D3, D4, D5) surprise existing users | Documented in a CHANGELOG "Behaviour changes" section; covered by tests |
| Agensi requirements change | Re-verify at the start of Stage 6 and before upload; packaging script encodes the checks |
| Scope size | One pull request per change set; each must pass CI before the next starts |

---

## 11. Progress

### Stage 2 — completed on branch `stage-2/security-remediation` (2026-12-09)

Done as planned in §2, with these decisions applied on their proposed defaults: D3, D4, D5, D6, D7 (bearer token, now expiring and revocable), D8 (variants not supported).

Deviations from the plan, and why:

- **Migration runner:** a small in-house runner (`backend/src/db/migrate.ts`, ~120 lines: `schema_migrations`, checksums, one transaction per migration, advisory lock, automatic baseline of legacy databases) instead of node-pg-migrate. It covers every requirement without a new dependency.
- **Settings:** persisted in a generic `app_settings` table now (instead of waiting for Stage 7) because tax rate and currency were needed to remove the hard-coded 19 % VAT and EUR from order creation. Stage 7 still replaces it with a typed store-settings model.
- **Image validation:** built-in magic-byte detection for JPEG/PNG/GIF/WebP instead of the `file-type` package, which is ESM-only and does not load in the CommonJS backend.

Verification: 144 backend tests against PostgreSQL 16; dashboard type-check, Vitest and production build; deliberate re-introduction of four fixed vulnerabilities, each caught by the suite; a browser walkthrough of the built dashboard against the built API (sign-in, settings, product create/edit, order creation with stock reservation, cancellation with restock, inventory, dashboard, analytics, users, customers) with no server errors and no credentials in the API log.

Remaining before Stage 3: owner actions D1 (ownership/licence), D2 (credential rotation); review and merge of the Stage 1 and Stage 2 pull requests.

### Stage 3 — completed on branch `stage-3/ai-integration-api` (2026-12-09)

Implemented as planned in §3: API keys with hashed storage, scopes, expiry, IP allow-lists, revocation
and rotation; 23 operations under `/api/v1/ai` built from one registry that also produces
`/capabilities`, the OpenAPI document and `docs/API_REFERENCE.md`; per-key rate limiting;
idempotency; data minimisation; audit of every write and denial. The AI API calls the Stage 2
services only.

Decisions taken:

- **Key hashing:** SHA-256 without a pepper. Keys carry 256 bits of randomness, so stretching or a
  pepper adds nothing; a pepper tied to `JWT_SECRET` would also invalidate every key when that secret
  is rotated.
- **Key validity follows the issuer:** a key stops working when its issuing administrator is
  deactivated, deleted or demoted. Safer default for staff departures; documented with the rotation
  procedure.
- **Reserved stock:** not modelled separately. Stage 2 deducts stock when an order is created, so
  `stockQuantity` is already the available quantity; the API documents this.
- **Product variants:** not exposed (decision D8).
- **Order creation by AI:** not exposed. The master prompt lists no such operation; it would need
  customer data entry and payment handling rules that are not defined.

Verification: 235 backend tests (89 new); five deliberate regressions (scope check, revocation,
contact-data gating, idempotent replay, clear-text key storage) each caught by the suite.

### Design system — merged (PR #5, 2026-12-09)

The template look (glass cards, gradients, animations) was replaced by a SCHEMACKOZO design: deep-blue
sidebar with the logo's node network, navigation drawn as a trace with a lit node for the current page,
white hairline panels, IBM Plex Sans bundled locally. Shared `PageHeader`, `StatTile` and
`NetworkPattern` components; about 900 lines of per-view CSS removed.

### Stage 4 — completed on branch `stage-4/ai-integration-page` (2026-12-09)

`/ai-integration` (administrators): API address with a warning when `PUBLIC_API_URL` is not set,
active keys and last agent request; tabs **Keys** (create with presets, grouped permissions, expiry,
validated IP allow-list; one-time reveal with copy and "I have stored the key" confirmation; rotate
with grace period; revoke with reason), **Connect an agent** (numbered setup with the two environment
variables and a connection test), **Operations** (all 23 operations with permission, idempotency,
parameters and a `curl` example) and **Activity**. OpenAPI download.

Decisions and deviations:

- **No server-side status self-check.** The plan suggested calling `/api/v1/ai/status` from the
  server. That would need a stored key, which the design forbids. The page instead shows whether the
  API answers (the page data comes from the same server), the configured address, and the time of the
  last real agent request.
- **Documentation from the registry, not by parsing OpenAPI in the browser.** `GET /api/ai-keys/meta`
  now also returns each operation's parameters and the per-key rate limit; it is built from the same
  registry as the OpenAPI document, so they cannot drift.
- **D7 revisited — bearer token kept.** Moving the session to an `HttpOnly` cookie needs CSRF
  protection and changes to the Socket.IO handshake. The main risk it addresses is script injection
  stealing the token; the dashboard now loads no third-party code (fonts bundled), and Stage 5 adds a
  strict Content-Security-Policy at the Nginx layer, which is the stronger control. Re-evaluate after
  Stage 5.
- **Examples never contain a key.** Every example uses `$SCHEMACKOZO_API_URL` and
  `$SCHEMACKOZO_API_KEY`; the only place a key appears is the one-time reveal dialog.

Verification: backend tests for the new metadata and activity responses (237 total); 14 new Vitest
tests for scope grouping, request examples, IP validation and activity labels; a browser test that
creates a key, copies it, checks the dialog cannot be dismissed before confirmation, calls the API
with it, rotates without grace (old key refused, new key accepted), triggers a permission refusal,
revokes with a reason, checks the activity entries, opens an operation and downloads the OpenAPI
file, and checks that no key remains in the page.

### Stage 5 — completed on branch `stage-5/docker-self-hosting` (2026-12-09)

Implemented as planned in §5: API and dashboard images, compose stack with health checks and
migrations on start, external-database override, Caddy HTTPS profile, and the five planned scripts
plus `update.sh`. Guide: `docs/SELF_HOSTING.md`.

Decisions and deviations:

- **Verification on CI instead of a hand-built VM.** The new `docker` CI job runs on a clean Ubuntu
  runner and uses only the documented commands (`install.sh`, `setup-admin.sh`, `backup.sh`,
  `restore.sh`, `health-check.sh`, `update.sh`), so the installation path is re-tested on every
  change instead of once.
- **No Redis profile.** Nothing in the application uses Redis (rate limits and Socket.IO run in one
  API process). A Redis service would be dead weight; it returns if multi-instance API scaling is
  added.
- **Database role.** The bundled PostgreSQL creates a non-superuser role that owns only the
  application database; `uuid-ossp` and `pg_trgm` are trusted extensions, so migrations work without
  superuser rights. The superuser password is used for maintenance (backup, restore) only.
- **Client addresses.** Nginx accepts `X-Forwarded-For` only from Caddy's fixed address (or a host
  proxy the administrator names) and overwrites it towards the API, which trusts one hop. CI checks
  that a forged header does not pass an IP allow-list and that the real address does.
- **CSP.** `style-src 'unsafe-inline'` is needed because Vuetify sets inline styles; scripts are
  limited to this origin. The dashboard was checked in a browser under this exact policy with no
  violations.
- **Secrets in environment variables** rather than Docker secret files: the API reads its settings
  from the environment and `.env` is mode 600. Docker secrets would require changes to the
  configuration loader; reconsidered in Stage 8 packaging.

### Stage 6 — completed on branch `stage-6/agensi-skill` (2026-12-09)

Implemented as planned in §6.2–6.4. Agensi's packaging page and its security-scan article were
re-read before starting, as §6.1 required. The new findings, now applied:

- one top-level folder with `SKILL.md` at its root;
- readable, commented scripts with no encoded strings;
- network access only when essential, and documented;
- no instruction-override phrasing.

Package, rules mapping and publishing steps: `docs/AGENSI_SKILL.md`.

Deviations from §6.3:

- **`.env.example` instead of `config/config.example.json`.** Agensi allows `.env.example`, and
  environment variables are what the scripts read.
- **`call-api.js` is shipped, not optional.** It keeps the key off command lines and enforces
  "this store only".
- **Reference files are grouped differently:** `analytics-and-reports.md` combines analytics and
  reports, and the API reference is the generated copy.

Verification:

- 16 script tests against a mock API, run on Node 22 and Node 18 (the oldest supported). They cover
  key never printed, address escapes, redirects, idempotency keys, error exits and CSV.
- 12 package tests, including 10 deliberately broken packages that must be refused.
- 6 integration tests against a real API built from the same commit: idempotent replay, stock
  floor, permission refusal, CSV report, immediate effect of revocation.
- 3 deliberate regressions in `call-api.js` (redirects followed, address check removed, idempotency
  key not reported), each caught by the tests.

Remaining for the owner:

- test the skill in an agent of their own;
- confirm the licence text (D1);
- upload to Agensi.

### Stage 7a — business configuration, completed on branch `stage-7/business-config-i18n` (2026-12-10)

Stage 7 is split into two pull requests: 7a (business configuration, this one) and 7b (dashboard
translation, English and French).

Implemented from §7: store identity and address, country, currency rules, tax modes and rates,
orders recording their own tax, wider money columns, removal of the original customer's defaults
and seeded categories. Category management was added: without it, removing the seeded categories
would leave no way to create any.

Decisions and deviations:

- **Settings stay in `app_settings` (JSONB, one row per section)** instead of a new single-row
  `store_settings` table. Each section is validated by a strict zod schema on every write and read,
  which gives the typing the plan asked for. A one-row table would need a migration for every new
  field without adding safety. An invalid stored section now falls back on its own, without
  resetting the others.
- **Tax rates are a list in the `tax` section** rather than a separate table. Orders use the
  default rate. Per-product tax classes (different rates for different products) are not in this
  version; the list is ready for them.
- **Currency decimals come from the runtime's ICU data** (the same data browsers use), not from a
  hand-written table. Currencies with 3 decimals are refused because money columns store 2.
- **Rounding:** tax is rounded once, on the order, to whole minor units (francs for XAF, cents for
  EUR). Inclusive tax is total − total ÷ (1 + rate).
- **Seeded categories** are removed by migration 0004 only when unchanged and unused. Migration 0001
  is not edited, because its checksum protects installed databases.
- **Unique category names per level** are enforced by the application, not by a database index, so
  installations that already have duplicates can still upgrade.

Verification:

- backend: 270 tests (20 new in `business-config.test.ts`, plus updated settings and order tests);
- dashboard: 32 Vitest tests (8 new);
- 4 deliberate regressions caught: minor units, the price-decimals check, the category cycle check,
  the inclusive-tax formula;
- a browser test of store settings, tax mode with its worked example, the order tax note,
  categories (create, nest, refuse deleting one in use, deactivate) and the product form refusing
  1 500.50 XAF;
- migration 0004 run on a development database that already had a 19.25 % rate: it became the
  default rate with prices excluding tax, as designed.

Was next: Stage 7b — dashboard translation (vue-i18n, English and French).

### Stage 7b — dashboard translation, completed on branch `stage-7b/i18n` (2026-12-10)

Implemented from §7: `vue-i18n` with English and French complete (the plan asked for French keys
scaffolded only), translated server errors on the client, and locale-aware formatting.

Decisions:

- **vue-i18n 11.** Version 10 is affected by advisories GHSA-83rm-6c8r-g728, GHSA-786j-gfwp-vhm5 and
  GHSA-9qc3-h48f-7h96, which the CI dependency audit refuses. The dashboard never renders translated
  HTML (`v-html`), so it was not exposed, but it uses the fixed release.
- **French is complete, not scaffolded.** The main market is francophone Central and West Africa, so
  a half-translated dashboard would not be sellable there.
- **Translations live in typed TypeScript files** (`src/i18n/locales/en.ts`, `fr.ts`). `fr` is typed
  as the shape of `en`, so a missing or extra key fails `vue-tsc`, and therefore the build and CI.
- **The API stays English.** Agents and logs need one stable language, and the error codes were
  already stable. The dashboard translates in two steps: first known messages, matched by pattern
  with their values (`src/i18n/serverMessages.ts`), then the error code. If the server's wording
  changes, the pattern stops matching and the code's translation is shown, so nothing breaks.
- **Which language wins:** the user's own choice, saved in the browser, then the store default, then
  the browser's language before sign-in. A per-user language saved on the server would need a schema
  change. It is left for a later version.
- **The AI integration helpers stay framework-free.** They take a translator function, so their unit
  tests still run without Vue.
- **Not translated:** API operation summaries and field descriptions on the AI integration page,
  which come from the API registry and are English for agents. The page says so in French.

Verification:

- dashboard: 43 Vitest tests (11 new in `src/i18n/i18n.spec.ts`), `vue-tsc`, ESLint and the build;
- 2 deliberate regressions caught: a French placeholder renamed, and the AI translator unregistered;
- a browser test in French covering:
  - the sign-in error and the show-password label;
  - all 13 routes scanned for English leftovers, none found;
  - tab titles;
  - tax and currency texts in settings;
  - the AI key dialog, guide and operations;
  - Vuetify's table footer;
  - switching back to English, remembered after reload;
  - no console errors besides the deliberate failed sign-in.

Next: Stage 8 — commercial packaging.

### Agensi readiness review, 2026-12-10 (branch `agensi-readiness`, not committed)

Done at the owner's request, before Stage 8. Agensi's current rules were read on 2026-12-10. They
say that a skill must work with only its own files and well-known software the buyer already uses,
that it must not depend on a service or app the creator runs, and that a package must not promote
products sold outside Agensi.

Decisions:

- **Submitted package:** a new standalone edition (v2.0.0, then v2.0.1 after the buyer test on unseen exports). It analyses the buyer's own exports
  with five read-only scripts, and has no network access, no environment variables and no store
  connection.
- **Connector skill (v1.1.0):** moved to `agensi-skill/connector-edition/`, outside the
  submission. It is marked BLOCKED until Agensi confirms in writing that it may depend on the
  buyer's own installation.
- **Tests:** the flaky API-key test was fixed by parsing the key with its documented format, and
  the low-stock analytics operation got its missing test.

Status: READY WITH CONDITIONS. See `docs/AGENSI_READINESS_REPORT.md`.

Next: Stage 8, commercial packaging (application licence, `THIRD_PARTY_NOTICES`, source package),
once the owner approves.

Owner decision D1 (2026-12-10): the owner states that the Hongfa branding in the first commit was
test content only, and that the application was not built for Hongfa Factory Germany GmbH. The
historical references stay in the audit documents. The application's licence and third-party
notices are left for Stage 8.
