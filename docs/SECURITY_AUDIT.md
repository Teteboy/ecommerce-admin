# Security Audit — SCHEMACKOZO E-Commerce Manager AI

**Stage:** 1 — Repository understanding
**Repository:** `Teteboy/ecommerce-admin` at commit `10c23d2f`
**Audit date:** 2026-12-09
**Status (updated at the end of Stage 2, 2026-12-09):** 19 of 22 findings are corrected in code and covered by automated tests; SEC-03 and SEC-04 also need owner actions (password change, credential rotation); SEC-20 is accepted with mitigation. A finding is only marked *Corrected* when the code changed **and** a test proving the fix ran. Commits are on branch `stage-2/security-remediation`.

Severity: **Critical** — exploitable now with direct impact on customer data, credentials or integrity · **High** — exploitable with some precondition (a low-privilege account, network position) or serious exposure · **Medium** — weakens defences or leaks limited information · **Low** — hardening.

Evidence: **Runtime** = reproduced against a disposable PostgreSQL 16 database with test data · **Code** = established by reading the code · **Audit** = `npm audit`.

---

## 1. Summary

| ID | Severity | Title | Evidence | Status |
|---|---|---|---|---|
| SEC-01 | Critical | Orders and customer personal data readable without authentication | Runtime | Corrected |
| SEC-02 | Critical | SQL injection through `categoryIds` in product create/update | Runtime | Corrected |
| SEC-03 | Critical | Known default super-admin password, re-applied on every migration and published on the login page | Runtime | Corrected in code — owner action remains |
| SEC-04 | Critical | Database password and `.env` committed to public git history | Code | Partly corrected — owner action remains |
| SEC-05 | High | JWT: default-secret fallback, no expiry, no revocation, production start-up does not enforce a secret | Runtime | Corrected |
| SEC-06 | High | Vertical privilege escalation: `admin` can create `super_admin` and take over the super-admin account | Runtime | Corrected |
| SEC-07 | High | Path traversal: arbitrary file delete / stat through upload routes | Runtime | Corrected |
| SEC-08 | High | Socket.IO unauthenticated; business events broadcast to every connected client | Runtime | Corrected |
| SEC-09 | High | Credentials and personal data written to logs (server, dev proxy, browser console) | Runtime | Corrected |
| SEC-10 | High | Vulnerable and deprecated dependencies (backend: 1 critical, 10 high) | Audit | Corrected for production dependencies |
| SEC-11 | Medium | Product endpoints public: cost prices and inactive products exposed | Runtime | Corrected |
| SEC-12 | Medium | Account-state disclosure at login before password check | Runtime | Corrected |
| SEC-13 | Medium | No brute-force protection; one global rate limit; no `trust proxy` | Code | Corrected |
| SEC-14 | Medium | Upload validation trusts client MIME type; uploads served publicly | Code | Corrected |
| SEC-15 | Medium | Weak and inconsistent password policy | Code | Corrected |
| SEC-16 | Medium | Missing input validation on inventory, analytics activity and settings | Runtime | Corrected |
| SEC-17 | Medium | Stack traces returned to clients in the shipped default configuration | Code | Corrected |
| SEC-18 | Medium | No audit trail for security-relevant actions; audit data is deletable/mutable | Code | Corrected |
| SEC-19 | Low | CORS hard-codes a development origin; credentials allowed | Code | Corrected |
| SEC-20 | Low | JWT stored in `localStorage` | Code | Open — accepted with mitigation |
| SEC-21 | Low | Oversized request bodies (10 MB JSON) | Code | Corrected |
| SEC-22 | Low | Session not invalidated after password change or admin reset | Code | Corrected |

---

## 2. Findings

### SEC-01 — Orders and customer personal data readable without authentication · Critical · Runtime

- **Location:** `backend/src/routes/orders.ts:10` (`GET /api/orders`), `:149` (`GET /api/orders/:id`), `:500` (`GET /api/orders/stats/overview`). None of these routes has `authenticateToken`.
- **Explanation:** Anyone who can reach the API receives every order with the customer's name, e-mail, phone and company; the detail route adds full billing and shipping addresses. Search is supported, so an attacker can query by e-mail. Statistics expose revenue. Verified: an unauthenticated `curl` returned HTTP 200 with `customer.{email, firstName, lastName, phone, company}`.
- **Impact:** Personal-data breach (GDPR in the EU; Cameroon's Law No. 2024/017 on personal data protection), commercial data leak.
- **Recommended correction:** add `authenticateToken` + an explicit role/permission to every orders route; add a router-level default-deny guard so a new route cannot be public by accident; list deliberately public routes (`/api/health`, `/api/auth/login`, first-run setup) in one place; add a test that enumerates all registered routes and asserts 401 without credentials. The frontend `OrdersView` and `OrderDetailView` must start sending the token in the same change (see REPOSITORY_AUDIT BUG-04).
- **Status:** Corrected. Evidence: d76be093; tests/routes-protection.test.ts (every route asserted 401 without a session).

### SEC-02 — SQL injection through `categoryIds` · Critical · Runtime

- **Location:** `backend/src/routes/products.ts:284-291` (create) and `:487-494` (update).
- **Explanation:** `categoryIds` is only checked with `isArray()`; each element is concatenated into `VALUES ('${product.id}', '${categoryId}')` and sent without parameters. Because no parameters are passed, `pg` uses the simple query protocol, which allows **stacked statements**. Verified: as a non-super-admin user, a crafted `categoryIds` element executed `UPDATE products SET price = 0.01 WHERE sku = 'DT-1'`; the price changed and the API answered "Product created successfully". With stacked statements an attacker can read or modify any table, including `users.password_hash` and `role`.
- **Precondition:** any account with role `manager` or higher.
- **Recommended correction:** validate `categoryIds.*` with `isUUID()`, insert with `INSERT … SELECT $1, unnest($2::uuid[])`, and run the whole operation in a transaction. Add a repository-wide rule (lint or review checklist) forbidding string-built SQL values; dynamic identifiers (sort columns) must stay on strict allow-lists, as `sortBy`/`sortOrder` already are. Least-privilege database role for the application (no `CREATE`, no superuser) to limit blast radius.
- **Status:** Corrected. Evidence: d76be093; tests/products.test.ts "SQL injection through categoryIds".

### SEC-03 — Known default super-admin password · Critical · Runtime

- **Location:** `backend/src/scripts/createTables.sql:227-239`; `admin-dashboard/src/views/LoginView.vue:96-97`; `README.md` ("Default Login"); `backend/src/routes/settings.ts:299`.
- **Explanation:**
  1. The migration seeds `admin@hongfagmbh.de` / `admin123` as `super_admin`.
  2. It uses `ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = …`, so **every run of `npm run migrate` resets the super-admin password to `admin123` and the role to `super_admin`**, even after the owner changed it. Verified: password hash changed manually → migration re-run → hash reset to the default.
  3. The login page prints the e-mail and password to every visitor; the compiled bundle in `admin-dashboard/dist` contains them too.
- **Impact:** Full administrative takeover of any installation that ever re-runs migrations (which Stage 5's deployment will do on each upgrade unless fixed).
- **Recommended correction:** remove the seed user entirely; implement a first-run setup (CLI command or one-time setup token printed to the server console) that creates the first administrator with a password chosen by the customer; remove credentials from the login page, README and settings defaults. Document for existing installations: change the password and confirm no other `super_admin` exists.
- **Status:** Corrected in code — owner action remains. Evidence: d76be093; seed removed, `npm run setup:admin`, migration 0002 forces a password change for accounts still on the published hash; tests/auth.test.ts "forced password change". Existing installations must still change that password.

### SEC-04 — Secrets in public git history · Critical · Code

- **Location:** `backend/.env` (tracked since commit `ae50140e`, 2025-11-13); `backend/.env.example:6`; `backend/src/config/database.ts:8` (password fallback in source).
- **Explanation:** `.env` is committed and is byte-identical to `.env.example`. Both contain a real-looking 8-character PostgreSQL password for the `postgres` superuser, and `database.ts` uses the same value as a fallback, so the password is also in every build from source. The JWT secret in both files is the placeholder `your_super_secret_jwt_key_here`, which `auth.ts` also uses as a fallback (SEC-05). SMTP values are placeholders. The repository is public, so these values must be treated as **compromised**. Deleting the file in a new commit does not remove it from history, forks or clones.
- **Remediation steps (to be done by the owner — cannot be completed from code alone):**
  1. Change the PostgreSQL password on **every** machine where it was used (development, staging, any server) and check whether it is reused anywhere else (other databases, accounts).
  2. Confirm no internet-exposed PostgreSQL instance accepts that password (`listen_addresses`, `pg_hba.conf`, firewall).
  3. Treat any token signed with the placeholder JWT secret as forgeable: set a new random secret (≥ 32 bytes) everywhere.
  4. Remove `backend/.env` from the index, add `.gitignore`, keep `.env.example` with placeholders only, delete the fallback from `database.ts`.
  5. Optional, coordinated: rewrite history (`git filter-repo`) and force-push. This only helps if done together with steps 1–3, and existing clones keep the old data.
  6. Add secret scanning (e.g. gitleaks) to CI.
- **Status:** Partly corrected — owner action remains. Evidence: d76be093 and the hygiene commit: `.env` untracked, `.gitignore`, no credential fallbacks, start-up refuses missing/weak secrets (tests/config.test.ts), gitleaks in CI. **The password in git history must still be rotated by the owner.**.

### SEC-05 — JWT weaknesses · High · Runtime

- **Location:** `backend/src/routes/auth.ts:77-84`; `backend/src/middleware/auth.ts:31`; `backend/src/server.ts:108-110`; `.env.example` (`JWT_EXPIRES_IN`).
- **Explanation:**
  1. Tokens are signed with `process.env.JWT_SECRET || 'your_super_secret_jwt_key_here'`. Anyone can forge tokens on an installation without a secret.
  2. **No `expiresIn`**: `JWT_EXPIRES_IN=24h` is never read. Verified: the decoded token has only `id`, `email`, `role`, `iat`. A stolen token is valid forever.
  3. No algorithm pinning in `jwt.verify` (defaults are safe in jsonwebtoken 9, but should be explicit: `algorithms: ['HS256']`), no `iss`/`aud`.
  4. With no secret set, `server.ts` only prints a warning and keeps running in production.
  5. The `role` claim is trusted at login time but `authenticateToken` correctly reloads role and `is_active` from the database on each request — this part is sound and should be kept.
- **Recommended correction:** central config module that refuses to start (all environments except `test`) without a secret of at least 32 random bytes and not equal to a known placeholder; `expiresIn` (e.g. 8 h) plus refresh flow or re-login; `algorithms`, `issuer`, `audience`; a `token_version` (or `password_changed_at`) column checked in middleware to revoke sessions (see SEC-22).
- **Status:** Corrected. Evidence: d76be093; tests/routes-protection.test.ts "JWT handling", tests/config.test.ts.

### SEC-06 — Privilege escalation from `admin` to `super_admin` · High · Runtime

- **Location:** `backend/src/routes/users.ts` — create `:147`, update `:210`, delete `:324`, reset password `:383`, bulk `:441`; all guarded only by `requireAdmin`.
- **Explanation:** An `admin` can create a `super_admin` (verified), reset the password of an existing `super_admin` (verified — then log in as them), promote themselves or others, deactivate or delete super-admins, and bulk-delete them. The role hierarchy exists in name only.
- **Recommended correction:** enforce "an actor may only create/modify/delete users with a role strictly lower than their own" and "only `super_admin` may grant `super_admin`"; forbid removing or demoting the last active `super_admin`; forbid self role change; require re-authentication for password resets of privileged users; audit-log every change (SEC-18). Note: user update is currently broken anyway (REPOSITORY_AUDIT BUG-03); fixing that bug without this check would open the promotion path.
- **Status:** Corrected. Evidence: d76be093; tests/users.test.ts "role hierarchy".

### SEC-07 — Path traversal in upload routes · High · Runtime

- **Location:** `backend/src/routes/upload.ts:174-204` (`DELETE /api/upload/:filename`), `:207-242` (`GET /api/upload/:filename/info`).
- **Explanation:** `path.join(uploadsDir, filename)` with a URL-decoded parameter. Express decodes `%2F`, so `..%2F..%2F<path>` escapes the upload folder. Verified: `DELETE /api/upload/..%2Fcanary.txt` deleted a file outside the upload directory. Any manager can delete or probe any file the Node process can write (application code, `.env`, database files on a single-host install). The `info` route discloses existence, size and timestamps.
- **Recommended correction:** accept only names matching `^[0-9a-f-]{36}\.(jpg|jpeg|png|gif|webp)$`; resolve with `path.resolve` and verify the result starts with the resolved upload root; track uploads in a table and delete by ID; run the container as a non-root user with a read-only application filesystem (Stage 5).
- **Status:** Corrected. Evidence: d76be093; tests/uploads.test.ts "blocks the path traversal used in the audit".

### SEC-08 — Unauthenticated Socket.IO and global broadcasts · High · Runtime

- **Location:** `backend/src/server.ts:30-35, 83-98`; `io.emit(...)` in `routes/products.ts:301, 505, 559` and `routes/orders.ts:319, 479`.
- **Explanation:** No connection authentication; any client can `emit('join-admin')` and join `admin-room`; events are sent with `io.emit` to **every** connected socket, not to the room. Verified: an anonymous client connected without a token and received `product-updated`. `order-updated` includes the user ID of the staff member; `order-created` includes order numbers. The client sends `auth: { token }` but the server ignores it. Socket CORS also hard-codes a development origin.
- **Recommended correction:** `io.use()` middleware verifying the JWT (same rules as HTTP, including `is_active`); join rooms server-side by role (`role:manager`, …) instead of trusting client `join-*` events; emit to rooms only; validate any client-sent payloads; payloads carry IDs only, no personal data; disconnect sockets when a user is deactivated or a token is revoked.
- **Status:** Corrected. Evidence: d76be093; tests/realtime.test.ts.

### SEC-09 — Sensitive data in logs · High · Runtime

- **Location and content:**

| File:line | Logged |
|---|---|
| `backend/src/middleware/auth.ts:21` | The full `Authorization` header (bearer token) on **every** authenticated request — verified in the server log |
| `backend/src/middleware/auth.ts:32, 51, 69` | User ID, e-mail, role per request |
| `backend/src/routes/auth.ts:16, 29` | Login e-mail and **password length** |
| `backend/src/routes/auth.ts:40, 48, 51, 63` | Whether an e-mail exists, user IDs, active state |
| `backend/src/config/database.ts:44` | Full text of every SQL statement |
| `backend/src/config/database.ts:47`, route `console.error`s | Raw `pg` errors (may contain row values in constraint messages) |
| `backend/src/middleware/logger.ts:6` | Full URL including query strings (search terms such as customer e-mails) and IP |
| `backend/src/scripts/migrate.ts` | SQL statements including the seeded password hash |
| `admin-dashboard/vite.config.ts:17-19` | All request headers including `Authorization` (dev proxy) |
| `admin-dashboard/src/stores/auth.ts:55, 64, 67, 78` | Password length, full login response **including the token**, the `Authorization` header |
| `admin-dashboard/src/views/DashboardView.vue:397` | First 20 characters of the token |

- **Recommended correction:** structured logger (pino) with a redaction list (`authorization`, `cookie`, `password*`, `token`, `apiKey`, `x-api-key`, `secret`, `email` in query strings); per-request ID; log level from config; remove all `console.*` debug statements from source; no query text logging in production (duration and query name only); remove the proxy and store logging; a test asserting that a login and an authenticated request produce no secret in captured log output.
- **Status:** Corrected. Evidence: d76be093 (backend) and 4f0514b2 (dashboard); tests/logging.test.ts; ESLint `no-console` in both packages.

### SEC-10 — Vulnerable and deprecated dependencies · High · Audit

- **Backend (`npm audit --omit=dev`, 14 findings):** critical — `proxy-addr` (IP spoofing via IPv4-mapped IPv6 in trust subnets); high — `body-parser`, `express`, `path-to-regexp` (ReDoS), `jws` (HMAC verification flaw, via `jsonwebtoken`), `engine.io`, `socket.io-parser`, `ws` (DoS / memory disclosure), `validator` (via `express-validator`), `nodemailer` (unused), `lodash`; moderate — `qs`, `socket.io-adapter`, `uuid`.
- **Multer:** `1.4.5-lts.2` is deprecated upstream; npm reports that 1.x is affected by vulnerabilities fixed only in 2.x.
- **Frontend (`npm audit --omit=dev`):** high — `axios` (prototype-pollution gadgets leading to credential theft/MITM), `form-data` (CRLF injection), `socket.io-parser`, `nanoid`, `postcss`, `source-map-js`, `@vue/server-renderer`; moderate — `follow-redirects` (auth headers leaked across redirects).
- **Recommended correction:** `npm audit fix` for in-range fixes; upgrade multer to 2.x; remove `redis` and `nodemailer` until used; upgrade `vue-tsc`/TypeScript (also fixes the build); weekly automated dependency updates (Dependabot/Renovate) and `npm audit --audit-level=high` in CI. Major-version upgrades (Express 5) are not required for this release and should be evaluated separately.
- **Status:** Corrected for production dependencies. Evidence: d76be093, 4f0514b2: `npm audit --omit=dev` reports 0 vulnerabilities in both packages; multer 2.x; unused redis/nodemailer/uuid removed. Development-only tooling (ESLint 8, ts-node-dev) still has advisories; upgrade planned, not shipped to customers.

### SEC-11 — Public product endpoints expose internal data · Medium · Runtime

- **Location:** `backend/src/routes/products.ts:42` (list), `:151` (detail), `:640` (`/categories/all`).
- **Explanation:** No authentication; `SELECT p.*` returns `cost_price` (margin data — verified), inactive/unpublished products and internal tags. This is an admin API, not a storefront API.
- **Recommended correction:** require authentication. If a public catalogue is needed later, build a separate storefront endpoint returning an explicit field list of active products only. Replace `SELECT p.*` with explicit columns throughout.
- **Status:** Corrected. Evidence: d76be093; product routes require a session (route-protection test).

### SEC-12 — Account-state disclosure at login · Medium · Runtime

- **Location:** `backend/src/routes/auth.ts:39-68`.
- **Explanation:** For a deactivated account the API answers "Account is deactivated" **before** checking the password (verified with a wrong password), revealing that the e-mail exists and its state. Unknown e-mails return immediately without a bcrypt comparison, so response time also distinguishes existing from non-existing accounts. `POST /api/users` and customer creation return "Email already exists" (acceptable for authenticated admins).
- **Recommended correction:** always run a bcrypt comparison (against a dummy hash when the user is missing); return one generic "Invalid credentials" for unknown user, wrong password and deactivated account; log the real reason server-side without the password.
- **Status:** Corrected. Evidence: d76be093; tests/auth.test.ts "same generic error".

### SEC-13 — Brute-force protection and rate limiting · Medium · Code

- **Location:** `backend/src/server.ts:45-50`.
- **Explanation:** One global limiter (100 requests per 15 minutes per IP) covers all of `/api`. There is no stricter login limit, no per-account lockout, and `app.set('trust proxy', …)` is missing, so behind Nginx every visitor shares the proxy's IP — one attacker can lock everyone out, and per-client limiting is meaningless. The settings page advertises "maxLoginAttempts: 5 / lockoutDuration: 30" but nothing implements it.
- **Recommended correction:** `trust proxy` configured from an environment variable; a strict limiter on `/api/auth/login` keyed by IP **and** normalised e-mail (e.g. 5 / 15 min) with progressive back-off; a separate limiter for `/api/v1/ai` keyed by API key; normal API limits sized for dashboard usage; optional Redis store for multi-instance deployments.
- **Status:** Corrected. Evidence: d76be093; `TRUST_PROXY`, per-IP and per-account login limits; tests/auth.test.ts "rate limiting".

### SEC-14 — Upload validation and exposure · Medium · Code

- **Location:** `backend/src/routes/upload.ts:27-44`, `routes/products.ts:23-39`, `server.ts:60`.
- **Explanation:** File acceptance relies on the client-supplied MIME type and an **unanchored** regex (`/jpeg|jpg|png|…/`) tested against both the extension and MIME string; content is never inspected. The general upload route accepts `pdf, doc, docx, xls, xlsx, txt, csv, zip`. Every uploaded file is then served publicly and without authentication from `/uploads`. The original client filename is stored as image alt text and echoed back. Helmet's `nosniff` header reduces content-sniffing XSS, but there is no `Content-Disposition` for non-images.
- **Recommended correction:** images only for product media; verify magic bytes (e.g. `file-type`), optionally re-encode with `sharp` to strip metadata and payloads; anchored allow-lists; size and count limits; generated names only; serve with `Content-Disposition` and a restrictive CSP; remove or restrict the generic upload endpoint (documents are not part of the product scope); multer 2.x.
- **Status:** Corrected. Evidence: d76be093; images only, magic-byte check, CSP/nosniff on served files; tests/uploads.test.ts.

### SEC-15 — Password policy · Medium · Code

- **Location:** `routes/auth.ts:13, 232-233` (minimum 6), `routes/users.ts:151, 387` (minimum 8); bcrypt cost 10.
- **Explanation:** Inconsistent minimums, no maximum length (bcrypt silently truncates at 72 bytes), no check against common/breached passwords. The settings page claims special-character and number requirements that do not exist.
- **Recommended correction:** one shared policy: minimum 12 characters, maximum 72 bytes, reject a list of common passwords and passwords containing the e-mail; bcrypt cost 12; same rule on create, change and reset; reflect the real policy in the UI.
- **Status:** Corrected. Evidence: d76be093; lib/password.ts single policy, bcrypt cost 12; tests/auth.test.ts "password policy".

### SEC-16 — Missing input validation · Medium · Runtime

- **Location:** `routes/inventory.ts:68-195, 237-280`; `routes/analytics.ts:531-554`; `routes/settings.ts:343-378`.
- **Explanation:** Inventory adjust accepts any types (verified: string quantity produced stock `"105"` from 10 + "5"; non-UUID ID → 500). `POST /api/analytics/activity` stores arbitrary `eventType` and arbitrary-size `eventData` from the client, so any manager can forge audit-looking events. Settings `PUT` echoes the arbitrary body. Express-validator errors echo submitted values back (including passwords on failed password validation).
- **Recommended correction:** a validation schema on every route (express-validator or zod), strict types, numeric ranges, `isUUID` on every ID; strip unknown fields; remove client-writable analytics events or restrict them to an allow-listed UI-telemetry type that is never shown as an audit trail; never echo password fields in validation errors.
- **Status:** Corrected. Evidence: d76be093; validators on every route, `/analytics/activity` removed, password values never echoed; tests/inventory.test.ts, tests/auth.test.ts.

### SEC-17 — Stack traces returned to clients · Medium · Code

- **Location:** `backend/src/middleware/errorHandler.ts:51-55`; `.env.example` (`NODE_ENV=development`).
- **Explanation:** In `development` mode the error handler returns `err.stack`. The committed `.env`/`.env.example` default is `development`, so an installation that copies the example as documented leaks stack traces and internal paths. The handler also contains Mongoose-specific branches irrelevant to this stack.
- **Recommended correction:** never include stacks in responses; return `{ success:false, error:{ code, message }, meta:{ requestId } }`; log details server-side with the request ID; `.env.example` defaults to `production`.
- **Status:** Corrected. Evidence: d76be093; middleware/errorHandler.ts; tests/settings-customers.test.ts "error responses".

### SEC-18 — No reliable audit trail · Medium · Code

- **Explanation:** `analytics_events` mixes business analytics, admin actions and client-submitted events (SEC-16). Logins (successful and failed), role changes, password resets, logouts and settings changes are not all recorded, there is no IP/user-agent capture, entries are not protected against modification, and some entries are skipped when a request fails part-way (no transactions).
- **Recommended correction:** dedicated `audit_log` table (actor type user / API key, actor ID, action, target, outcome, request ID, IP, timestamp, no secrets), written in the same transaction as the change; no update/delete route; retention policy. Required anyway for the AI API (Phase 6.1).
- **Status:** Corrected. Evidence: d76be093; append-only `audit_log` (database trigger blocks UPDATE/DELETE) written in the same transaction as the change.

### SEC-19 — CORS configuration · Low · Code

- **Location:** `backend/src/server.ts:30-42`.
- **Explanation:** `http://localhost:3002` is always allowed, including in production, together with `credentials: true`. The token is sent in a header (not a cookie), so the risk is limited today, but the rule is wrong for production.
- **Recommended correction:** origins only from configuration (`CORS_ORIGINS`, comma-separated), no development origins when `NODE_ENV=production`; same list for Socket.IO; the AI API does not need browser CORS at all.
- **Status:** Corrected. Evidence: d76be093; origins from `CORS_ORIGINS`, no development origin in production (tests/config.test.ts).

### SEC-20 — JWT in `localStorage` · Low · Code

- **Location:** `admin-dashboard/src/stores/auth.ts:73`, `main.ts:26`.
- **Explanation:** Any XSS can read the token. No XSS sink was found in the current views (no `v-html`), so this is defence-in-depth.
- **Recommended correction:** short-lived tokens (SEC-05) plus a strict Content-Security-Policy on the dashboard (Stage 5 Nginx). An `HttpOnly` cookie session with CSRF protection is the stronger option; decide in Stage 2.
- **Status:** Open — accepted with mitigation. Evidence: Tokens now expire (8 h default) and are revoked on logout/password change; a strict CSP is part of the Stage 5 reverse proxy. Moving to HttpOnly cookies is decision D7.

### SEC-21 — Request size limits · Low · Code

- **Location:** `backend/src/server.ts:53-54`.
- **Explanation:** 10 MB JSON and URL-encoded bodies on every route; no route needs more than a few kilobytes of JSON.
- **Recommended correction:** 100 kB default; larger limits only on upload routes (handled by multer limits).
- **Status:** Corrected. Evidence: d76be093; 100 kB default (`JSON_BODY_LIMIT`); tests/settings-customers.test.ts "oversized JSON".

### SEC-22 — Sessions survive password changes · Low · Code

- **Location:** `routes/auth.ts:230-292`, `routes/users.ts:383-438`.
- **Explanation:** After a password change or an admin reset, existing tokens stay valid (and never expire, SEC-05). A user who changes their password because of a suspected compromise does not lock the attacker out. Logout is client-side only.
- **Recommended correction:** `token_version` incremented on password change/reset/logout-all and checked in `authenticateToken`.
- **Status:** Corrected. Evidence: d76be093; `users.token_version`; tests/routes-protection.test.ts "revokes existing sessions".

---

## 3. Authorization matrix as implemented

Reviewed route by route. ✗ = no authentication.

| Route | Auth | Roles | Issue |
|---|---|---|---|
| `GET /api/health` | ✗ | — | Public by design (acceptable; exposes uptime only) |
| `POST /api/auth/login` | ✗ | — | Public by design; SEC-12, SEC-13 |
| `GET/PUT /api/auth/profile`, `PUT /api/auth/change-password`, `POST /api/auth/logout` | ✓ | any | — |
| `/api/users/*` | ✓ | admin+ | SEC-06 |
| `GET /api/products`, `GET /api/products/:id`, `GET /api/products/categories/all` | **✗** | — | **SEC-11** |
| `POST/PUT/DELETE /api/products…`, `POST /api/products/:id/images` | ✓ | manager+ | SEC-02 |
| `GET /api/orders`, `GET /api/orders/:id`, `GET /api/orders/stats/overview` | **✗** | — | **SEC-01** |
| `PUT /api/orders/:id/status`, `POST /api/orders` | ✓ | manager+ | Payment status freely settable |
| `/api/customers/*` | ✓ | manager+ | — |
| `/api/inventory/*` | ✓ | manager+ | SEC-16 |
| `/api/analytics/*` | ✓ | manager+ | SEC-16 (`/activity`) |
| `/api/upload/*` | ✓ | manager+ | SEC-07, SEC-14 |
| `/api/settings/*` | ✓ | admin+ | Stubs (BUG-14) |
| `/uploads/*` (static) | **✗** | — | SEC-14 |
| Socket.IO | **✗** | — | **SEC-08** |

Record-level scope: the application is single-store; every authorised staff user sees all records of their permitted domains. There is no multi-tenant isolation requirement for the self-hosted model, but managers currently see customer PII everywhere (orders, customers). Field-level minimisation is planned for the AI API (Phase 6).

---

## 4. Items reviewed and found acceptable

- Passwords are hashed with bcrypt (cost 10 — raise to 12) and never returned by the API.
- `authenticateToken` reloads the user from the database and rejects inactive users on every request.
- All list endpoints use parameterised values for filters; `sortBy`/`sortOrder` are allow-listed before interpolation (`products.ts:48-49`, `orders.ts:18-19`); analytics `groupBy` and `period` map to fixed SQL fragments.
- Helmet is enabled with defaults.
- Upload filenames are regenerated with UUIDs on write.
- `DELETE /api/users` prevents self-deletion.
- No `v-html` or other obvious XSS sink in the Vue views.

---

## 5. Remediation order

1. **Immediately (owner action, outside the code):** SEC-04 rotation steps 1–3; on any running installation change the `admin@hongfagmbh.de` password and do not run `npm run migrate` again until SEC-03 is fixed; restrict network access to the API until SEC-01 is fixed.
2. **Stage 2, first change set:** SEC-01, SEC-02, SEC-03, SEC-05, SEC-06, SEC-07, SEC-08, SEC-09, plus the configuration loader (REPOSITORY_AUDIT BUG-01) and the frontend API client so the dashboard keeps working.
3. **Stage 2, second change set:** SEC-10 to SEC-22.
4. **Stage 3:** AI-API-specific controls (API keys, scopes, audit log, AI rate limits) built on the corrected foundation.

Each correction ships with an automated test; this document will be updated with *Corrected — commit, test name* per finding.
