# Changelog

## Skill 2.0.1 (unreleased)

- Buyer testing on unseen Shopify and French WooCommerce-style exports found two problems:
  their column names were not recognised, and a French order number column was missed, which
  made every order line count as an order.
- Fixes:
  - added the common names, matched in order of priority;
  - refunded or voided payments are no longer sales;
  - blank continuation lines are not conflicts.
- Four regression tests, including one that keeps the column tables in `data-formats.md` in sync
  with the scripts.

## Agensi readiness — skill 2.0.0 (unreleased)

### Added
- Standalone edition of the skill (`agensi-skill/schemackozo-ecommerce-manager-ai/`, v2.0.0): the
  package submitted to Agensi. It analyses the buyer's own product and order exports (CSV or JSON,
  English or French columns) with five read-only Node.js scripts:
  - `analyze-catalogue.js`: stock alerts, stock value, margins, catalogue errors;
  - `analyze-sales.js`: revenue, average order value, best sellers, revenue over time;
  - `compare-periods.js`: two periods, with product gains and falls;
  - `review-orders.js`: open orders, orders waiting too long, status mix, data quality;
  - `plan-restock.js`: days of stock left, suggested reorder quantities.

  The scripts use no network and no environment variables, write no files, and never change a store.
- `agensi-skill/build.js`: deterministic ZIP, written to
  `dist/agensi/schemackozo-ecommerce-manager-ai.zip`, with SKILL.md at its root and a `.sha256` file.
- `agensi-skill/validate.js`: the 17 submission checks, run on the ZIP itself.
- `agensi-skill/sync-shared.js`: keeps the shared code in the self-contained scripts identical.
- Tests:
  - `skill-scripts`: 15 tests;
  - `validator`: 18 tests (one planted fault per check);
  - `clean-package`: 5 tests (each script run alone from the extracted ZIP under Node's permission
    model, with network and environment access trapped);
  - `buyer-scenarios`: 12 tests.
- Reports: `docs/AGENSI_READINESS_REPORT.md`, `docs/API_CAPABILITY_MATRIX.md`,
  `docs/AGENSI_SECURITY_REVIEW.md`, `docs/OWNERSHIP_AND_LICENSING.md`, `docs/AGENSI_TEST_REPORT.md`.
- Backend test for `GET /api/v1/ai/analytics/low-stock`.

### Changed
- The connector skill (v1.1.0) moved to `agensi-skill/connector-edition/`. It is not submitted
  until Agensi confirms in writing that a skill may depend on the buyer's own installation. Its
  checker is now `connector-edition/check.js`, and its tests are `tests/connector-*.test.js`.
- CI `skill` job: builds and validates the submission ZIP, runs the four new suites and the
  connector suites (including against a real API), and runs the scripts on Node 18.
- README: ownership declaration and history, and the two skill editions.

### Fixed
- The API-key test parsed the secret by splitting the key on `_`. The secret is base64url and may
  contain `_`, so about 1 run in 64 failed. It now parses with the service's `KEY_PATTERN` and
  checks that:
  - only the SHA-256 hash of the whole key is stored;
  - no column holds the secret;
  - neither the list nor the detail responses contain the key or its hash;
  - each creation returns a new key.

  A deterministic test covers secrets that contain underscores.

## Skill 1.1.0 — Stage 7a (unreleased)

- Documents `GET /categories`, the store details in `GET /status` (currency decimals, country,
  language, tax mode), prices that must fit the currency, and the tax applied to each order.
- Corrects the revenue explanation: revenue is the sum of order totals and includes tax.

## Skill 1.0.0 — Stage 6: Agensi skill package (unreleased)

### Added
- `agensi-skill/schemackozo-ecommerce-manager-ai/`: the agent skill sold on Agensi. It contains:
  - `SKILL.md` with frontmatter, operating rules (real data only, confirmation before every change,
    key protection, permissions, currencies), session start, calling options, idempotency and
    conflict handling, a task table, and error handling;
  - nine reference files and four example conversations;
  - a generated API reference.
- Three standalone Node.js scripts (built-in modules only, no file access):
  - `check-configuration.js` checks the settings offline;
  - `validate-connection.js` shows the store, the key and the allowed operations;
  - `call-api.js` makes one request. It refuses other addresses, path escapes and redirects, and
    keeps the key off the command line.

  None of them ever prints the key.
- `agensi-skill/build.js`: validates the package against Agensi's packaging and security-scan
  rules, and writes a deterministic ZIP with its checksum.
- Tests:
  - 16 script tests against a mock API;
  - 12 package tests, 10 of them deliberately broken packages that must be refused;
  - 6 integration tests against a real API.
- CI job `skill`. The ZIP is kept as a build artifact.
- `docs/AGENSI_SKILL.md`: layout, build, how each Agensi rule is met, publishing and update steps,
  open points.


## 1.3.0 — Stages 5 and 7: self-hosting, business configuration (unreleased)

### Dashboard in English and French (Stage 7b)
- **Every screen is translated:** sign-in, navigation, dashboard, orders, products, categories,
  stock, customers, analytics, AI integration, users, settings, password change, notifications,
  CSV column headers and the browser tab title. Vuetify's own texts (table paging, "no data") follow
  the same language.
- **Choosing the language:**
  - a language menu in the account menu and on the sign-in page, remembered in the browser;
  - otherwise the store's default language from Settings;
  - before sign-in, French when the browser prefers it.
- **Numbers, money and dates** are formatted for the language and the store's country, for example
  "1 500 FCFA" and "9 déc. 2026" for French in Cameroon.
- **Server messages:** the API keeps answering in English. The dashboard shows its own translation of
  the messages a user meets in normal use: wrong password, password rules one by one, order status
  steps, stock shortages, duplicate SKU or e-mail, category rules and similar. Any other error is
  shown by its error code's translation. Operation summaries on the AI integration page stay in
  English, which the page says.
- **Type-checked translations:** the French file must have exactly the English keys, so a missing
  translation fails the build. Tests check placeholders, that every message renders in both
  languages, and the translation of statuses, errors and AI activity.

### Changed
- On a key rotation, the replacement-key dialog shows when the old key stops working as a local date
  instead of a raw timestamp.
- The password field's show/hide button on the sign-in page has its own label for screen readers.

### Business configuration (Stage 7a)
- **Store settings:** legal name, contact phone, postal address and country (ISO 3166-1, names in
  the user's language) next to the store name, e-mail and website.
- **Tax modes and rates:**
  - "No tax", "Prices exclude tax" (added to the total) or "Prices include tax" (tax part shown,
    total unchanged);
  - a list of named rates with one default;
  - a worked example in the store currency on the settings screen.

  An existing tax rate keeps working: the upgrade turns it into the default rate with prices
  excluding tax.
- **Orders record the tax they were created with** (`tax_rate`, `tax_inclusive`), shown on the
  order page and in the AI API (`taxRate`, `pricesIncludeTax`).
- **Currency rules:**
  - amounts are calculated in the currency's own units, so XAF, XOF and other currencies without
    decimals get whole francs;
  - prices with more decimals than the currency allows are refused, both in the form and on the
    server;
  - the six currencies with 3 decimals are refused as store currency rather than rounded;
  - the currency list covers every ISO 4217 currency, with names, African currencies first;
  - a warning explains that changing the currency converts nothing.
- **Categories** (new page): create, rename, nest up to three levels, deactivate and delete.
  - Deleting a category in use is refused, with an offer to deactivate it instead.
  - Names are unique per level, slugs are generated, ordering is language-aware, and every change
    is audited.
  - Products can be filtered by category from this page.
- **AI API:**
  - new operation `GET /api/v1/ai/categories`;
  - `GET /status` also reports the currency's decimal places, country, language and tax mode;
  - skill 1.1.0 documents all of these.
- **New products** take the store's default low-stock threshold.
- **Money columns** widened from DECIMAL(10,2) to NUMERIC(15,2). The old limit was about 100 million,
  which a busy XAF store can reach (DB-02).

### Fixed
- Orders in XAF stored fractional francs. A 13 500 XAF order with 19.25 % tax had 2 598.75 XAF of
  tax; it is now 2 599 XAF.
- Leftovers from the original customer:
  - customer addresses defaulted to "Germany" and orders to EUR in the database;
  - the six automotive-parts categories seeded for that customer are removed when unchanged and
    unused.


### Added
- Docker images for the API (Node.js 22, production dependencies only, non-root, migrations on
  start, health check) and the dashboard (unprivileged Nginx serving the build and proxying the API,
  live updates and images).
- `docker-compose.yml`: PostgreSQL 16 with a non-superuser application role, API, dashboard, and an
  optional `https` profile with Caddy for automatic Let's Encrypt certificates. Only the dashboard
  port (or 80/443) is published; logs are rotated.
- `docker-compose.external-db.yml` to use an existing PostgreSQL server.
- Scripts: `install.sh` (checks Docker, generates secrets into a private `.env`, builds, starts,
  waits for health), `setup-admin.sh`, `backup.sh` (database dump, images, manifest, checksums,
  retention), `restore.sh` (verifies checksums, asks for confirmation, safety backup first),
  `health-check.sh` (cron-friendly), `update.sh` (backup, rebuild on fresh base images, restart).
- Security headers on the dashboard, including a strict Content-Security-Policy (no inline or
  third-party scripts), `X-Frame-Options: DENY`, referrer and permissions policies; HSTS with HTTPS.
- Client addresses cannot be faked through `X-Forwarded-For`: Nginx believes the header only from the
  trusted front proxy and the API trusts exactly one hop. Rate limits and AI key IP allow-lists rely
  on this.
- `docs/SELF_HOSTING.md`: installation, HTTPS, settings, backups, restore, updates and rollback,
  monitoring, external database, security, troubleshooting.
- CI job that installs the stack with the scripts on a clean runner and checks headers, proxying,
  sign-in, live updates in a browser, address handling, backup, restore and update.

### Changed
- `.env.example` at the repository root for Docker installations; `backend/.env.example` remains for
  running without Docker.
- README: Docker installation first; development server port corrected (3002).

### Fixed
- The dashboard crashed with "Incorrect locale information provided" when the browser reported a
  language Intl does not accept (seen with system locales such as `C`). Number, money and date
  formatting now use the first valid browser language, or English. Found by the new Docker CI
  browser check.


## 1.2.0 — Stages 3 and 4: AI integration API and dashboard page (unreleased)

### AI integration page (Stage 4)
- New **AI integration** page for administrators: API address, active keys, last agent request.
- Create API keys with permission presets, grouped permissions marked when they change or expose
  sensitive data, expiry (default 90 days) and an IP allow-list validated as you type.
- New keys and replacement keys are shown once, with copy buttons and the two environment variables;
  the dialog closes only after you confirm the key is stored.
- Rotate keys with a grace period of 0 hours to 7 days; revoke with an optional reason.
- Setup guide for agents, documentation of all 23 operations with `curl` examples, activity log of
  agent changes, refusals and key events, OpenAPI download.
- `GET /api/ai-keys/meta` also returns each operation's parameters and the per-key rate limit.
- Notifications use the brand colours.

### SCHEMACKOZO design system
- New interface design built on the brand rather than on the original template. The deep-blue
  sidebar carries a node network drawn from the logo's sphere; the navigation is a trace line with
  a node per page, and the current page's node lights up in sky blue. Content sits on a quiet
  light canvas with white, hairline-bordered panels (no glass, gradients or hover lifts).
- Sign-in page rebuilt as two panels: brand panel (logo, product, what it does) and the form.
- IBM Plex Sans, bundled with the app (`@fontsource/ibm-plex-sans`); Google Fonts removed, so the
  dashboard makes no third-party requests and works offline or behind a firewall.
- New components: `PageHeader` (title, subtitle, actions, back link), `StatTile` (figure with a
  coloured node for its meaning: live, ok, warning, danger; clickable where it filters),
  `NetworkPattern` (deterministic SVG).
- Action colour `#0066B8` (brand blue darkened for 4.5:1 contrast with white text); chart colours
  aligned to the brand; order-status chart uses meaningful colours.
- Rewritten 404 page. Removed per-view decorative CSS (≈900 lines).
- Fixed: the sign-in redirect accepted protocol-relative addresses (`//other.site`).

### SCHEMACKOZO branding
- SCHEMACKOZO logo on the sign-in page and in the sidebar; favicon, Apple touch icon and web-app
  manifest generated from the logo (`admin-dashboard/public/brand/`).
- Colour theme taken from the logo: deep blue `#00336F` (primary), electric blue `#0088E0`
  (accent), sky blue `#50C0F0` (info), red `#C8102E` (brand accent), graphite `#2B2F36`.
  Leftover purple/indigo styling from the original template replaced.
- Page titles "… · SCHEMACKOZO E-Commerce Manager"; footer link to www.schemackozo.com.
- The store name set in Settings is shown under the SCHEMACKOZO wordmark.
- README with logo and product name.

- New `/api/v1/ai` API for AI agents, authenticated with API keys (`skz_…`) and permission scopes.
  23 operations across status, products, orders, customers, inventory, analytics and reports.
  See `docs/AI_INTEGRATION.md`, `docs/API_REFERENCE.md`, `docs/API_SECURITY.md`.
- New `/api/ai-keys` endpoints for administrators: create, list, revoke, rotate, activity.
- Migration 0003: `api_keys`, `idempotency_keys`, `pg_trgm` search indexes (the extension is
  trusted on PostgreSQL 13+; on older versions create it once as a superuser).
- New settings: `PUBLIC_API_URL`, `AI_RATE_LIMIT_PER_MINUTE`.
- Node.js 22 LTS is now required (Node 20 reached end of life in April 2026).
- Fixed: `/uploads` answered 500 for a missing file or a dotfile (now 404 / 403).
- Fixed: accounts that must change their password could still open a live-updates connection.

## 1.1.0 — Stage 2: security remediation (unreleased)

See `docs/SECURITY_AUDIT.md` and `docs/REPOSITORY_AUDIT.md` §8 for every finding and its test.

### Action required when upgrading an existing installation

1. **Rotate the database password.** The previous `backend/.env`, `.env.example` and `database.ts`
   contained a real PostgreSQL password that is in the public git history.
2. **Create a new `backend/.env`** from `backend/.env.example`. The API now refuses to start without
   `JWT_SECRET` (at least 32 random bytes: `openssl rand -base64 48`) and database settings.
   `NODE_ENV` defaults to `production`.
3. **Run `npm run migrate`.** Existing databases are detected automatically; nothing is dropped.
   Migration 0002 signs out every account that still uses the old published default password
   (`admin123`) and forces it to choose a new one at the next sign-in.
4. **Set `CORS_ORIGINS`** to the dashboard address, and `TRUST_PROXY=1` behind a reverse proxy.
5. All users must sign in again (tokens are now signed differently and expire).

### Behaviour changes (business rules)

| Area | Before | Now | Why |
|---|---|---|---|
| Manual orders | Saved as `confirmed` / **`paid`** | Saved as `pending` / `pending` | No payment evidence existed (D3) |
| Stock on orders | Not touched | Reserved when the order is created; returned when an unshipped order is cancelled; orders exceeding stock are refused | D4 |
| Tax on orders | Fixed 19 % German VAT | Rate and label from Settings → Orders & tax; default 0 % | Multi-country support |
| Currency on orders | Always EUR | Store currency from Settings; upgraded installations keep the currency their orders already use | No currency is assumed |
| Order status | Any status to any status | Allowed transitions only (`pending → confirmed/processing/cancelled`, …); history recorded | BUG-22 |
| Payment status | Any manager could set `paid` | Administrators only | Payment integrity |
| Revenue in analytics | Mixed definitions, included cancelled orders, all currencies summed, last day of a range dropped | Paid, non-cancelled orders in one currency, whole days in the store time zone | D5, BUG-13 |
| Growth percentages | Constant 12 / 8 / 5 / 3 % | Real change vs. the previous period of equal length, or "no earlier data" | Fabricated numbers removed |
| Deleting a product in orders | Deleted with history | Archived (inactive, hidden) | D6 |
| Deleting a customer with orders | Failed with a server error | Personal data anonymised, orders kept | D6 |
| Deleting a user with history | Failed with a server error | Deleted; history keeps a null actor and an e-mail snapshot in the audit log | BUG-12 |
| Stock edits on the product form | Not recorded | Recorded in the inventory ledger | BUG-09 |
| Removing more stock than available | Silently clamped to 0 | Refused | BUG-10 |
| Uploads | Images, office documents, archives, text | Images only (JPEG, PNG, GIF, WebP), content-checked | SEC-14 |
| Settings save | Discarded | Persisted | BUG-14 |
| Backup / clear cache buttons | Reported success, did nothing | Removed from the dashboard; API answers 501 | No fake responses |
| Passwords | 6–8 characters | At least 12; common passwords refused | SEC-15 |
| Sessions | Never expired | Expire after `JWT_EXPIRES_IN` (8 h); end on sign-out and password change | SEC-05 |

### API changes

- Every `/api` route except `GET /api/health` and `POST /api/auth/login` requires a session.
- Error responses: `{ success:false, message, error:{ code, message, details? }, meta:{ requestId } }`.
- New: `GET /api/customers/:id/orders`, `GET /api/inventory/:productId`, `GET /api/settings/business`,
  `PATCH` for products and customers, order lookup by order number, filters on product and order lists.
- Removed: `POST /api/analytics/activity`.
- `POST /api/auth/change-password` returns a new token; `POST /api/auth/logout` ends every session.
- Socket.IO requires `auth.token`; event names are `product:*`, `order:*`, `inventory:low-stock`.

### Tooling

- Versioned migrations (`npm run migrate`), first-run admin (`npm run setup:admin`).
- Tests: backend Jest + Supertest (144), dashboard Vitest; ESLint in both packages; GitHub Actions CI.
- `node_modules`, build output and `.env` are no longer tracked.
