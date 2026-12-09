# Repository Audit — SCHEMACKOZO E-Commerce Manager AI

**Stage:** 1 — Repository understanding
**Repository:** `Teteboy/ecommerce-admin` (branch `master`, commit `10c23d2f`)
**Audit date:** 2026-12-09
**Audit branch:** `audit/stage-1-repository-audit`
**Status of code changes in this stage:** none. This stage only adds documents under `docs/`. Every issue below is **open** unless stated otherwise.

Companion documents:

- [EXISTING_FEATURES.md](EXISTING_FEATURES.md) — what each feature actually does today
- [SECURITY_AUDIT.md](SECURITY_AUDIT.md) — security findings `SEC-xx`
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — staged plan for Stages 2–8

---

## 1. How this audit was performed

The README was not taken as the source of truth. Every claim below comes from one of three methods, and each finding says which:

| Method | What it means |
|---|---|
| **Code-read** | Line-by-line reading of every tracked source file (49 non-dependency files, ~12,100 lines). |
| **Built** | Dependencies installed from the lock files into a scratch copy with `npm ci --ignore-scripts`; backend type-checked with `tsc`; frontend type-checked with `vue-tsc` and built with `vite build`; `npm audit` run on both. |
| **Verified at runtime** | The backend was compiled and run against a throwaway PostgreSQL 16 database using test data only. Endpoints were called with `curl` and a Socket.IO client to confirm behaviour. The database and server were deleted afterwards. No production data was touched. |

Git history was fetched in full (2 commits) to check for committed secrets.

---

## 2. What the repository actually is

### 2.1 Origin and branding

The code was built as **"Hongfa Admin" for Hongfa Factory Germany GmbH**. That branding appears in package names (`hongfa-admin-backend`, `hongfa-admin-dashboard`), the package `author` field, the database name (`hongfa_admin`), the seeded administrator e-mail, the login page, the settings page, the sidebar and the seeded automotive-parts categories.

The backend `package.json` declares `"license": "ISC"`; the README says "proprietary software". **Before SCHEMACKOZO redistributes this code commercially, ownership and licence must be confirmed in writing** (see REPO-07). This audit does not assume SCHEMACKOZO owns it.

### 2.2 Git history

| Commit | Date | Author | Content |
|---|---|---|---|
| `ae50140e` | 2025-11-13 | Teteboy | Initial commit — whole application including `node_modules`, `dist` and `backend/.env` |
| `10c23d2f` | 2025-12-19 | Tama Eugene Legrand | README update |

Because `backend/.env` and a hard-coded database password were in the **first** commit, they are in the public history permanently. Deleting the file now does not remove that exposure (see SEC-04).

### 2.3 Layout (tracked files, excluding `node_modules` and `dist`)

```
README.md
admin-dashboard/                 Vue 3 + Vuetify 3 + Pinia + Vite frontend
  index.html, env.d.ts, vite.config.ts, tsconfig*.json, package.json, package-lock.json
  src/main.ts                    app bootstrap, Vuetify theme, router guard
  src/App.vue
  src/router/index.ts            11 routes
  src/layouts/AdminLayout.vue    sidebar + top bar
  src/stores/auth.ts             Pinia auth store (axios instance)
  src/stores/notifications.ts    Socket.IO client store (never initialised)
  src/style.css
  src/views/                     12 views (Dashboard, Products, ProductForm, Orders,
                                 OrderDetail, Customers, Inventory, Analytics,
                                 Users, Settings, Login, NotFound)
backend/                         Node.js + Express 4 + TypeScript API
  .env                           committed (identical to .env.example)
  .env.example
  package.json, package-lock.json, tsconfig.json
  src/server.ts                  Express app, Socket.IO, middleware, route mounting
  src/config/database.ts         pg Pool + query helper
  src/middleware/auth.ts         JWT verification + role guards
  src/middleware/errorHandler.ts
  src/middleware/logger.ts
  src/routes/                    auth, users, products, orders, customers,
                                 inventory, analytics, settings, upload
  src/scripts/createTables.sql   full schema + seed data
  src/scripts/migrate.ts         custom SQL splitter / runner
```

Not present although the README lists them: `admin-dashboard/src/components/`, `admin-dashboard/public/`, `backend/uploads/`, any test files, any ESLint or Prettier configuration, any `.gitignore`, any Docker or deployment files.

### 2.4 Verified technology stack

| Layer | Declared | Installed from lock file | Notes |
|---|---|---|---|
| Runtime | Node ≥ 18 | tested on Node 22.23 | |
| API | Express 4 | express 4.21.2 | |
| Language | TypeScript | backend TS 5.x, frontend TS 5.2.2 | backend `strict: true` |
| DB driver | pg | pg 8.16.3 | raw SQL, no ORM, no query builder |
| Auth | jsonwebtoken, bcryptjs | jsonwebtoken 9.0.2, bcryptjs | |
| Validation | express-validator | 7.3.0 | used in most but not all routes |
| Security | helmet, cors, express-rate-limit | helmet 7.2.0, rate-limit 7.5.1 | |
| Uploads | multer | **1.4.5-lts.2 (deprecated, known vulnerabilities)** | |
| Real-time | socket.io | 4.8.1 | |
| Redis | redis 4.x | installed | **never imported** |
| E-mail | nodemailer | installed | **never imported** |
| Frontend | Vue 3, Vuetify 3, Pinia, Vue Router 4 | vue 3.4+, vuetify 3.10.8 | |
| HTTP client | axios | 1.x | used only in the auth store; all views use raw `fetch` |
| Charts | chart.js + vue-chartjs | 4.x / 5.x | |
| Tests | Jest (backend) | installed | **no tests, no Jest config** |

### 2.5 Build and quality results

| Check | Command | Result |
|---|---|---|
| Backend type-check | `tsc --noEmit` | **Passes** |
| Backend tests | `npm test` | **Fails** — Jest finds no tests |
| Backend lint | `npm run lint` | No ESLint configuration in the repository |
| Frontend type-check | `npm run build` → `vue-tsc --build --force` | **Fails** — vue-tsc 1.8.27 crashes with "js emit is not supported" on the installed TypeScript |
| Frontend type-check (no emit) | `vue-tsc --noEmit -p tsconfig.app.json` | **90 type errors** (mostly `never`-typed refs in views, missing `NodeJS` namespace, Vuetify `SortItem` types) |
| Frontend bundle only | `vite build` | Builds; single chunk > 500 kB warning |
| Backend dependencies | `npm audit --omit=dev` | **14 vulnerabilities: 1 critical, 10 high, 3 moderate** |
| Frontend dependencies | `npm audit --omit=dev` | High findings in axios, form-data, socket.io-parser, nanoid, postcss, source-map-js, @vue/server-renderer; moderate in follow-redirects |

Consequence: **the documented production build command for the frontend does not work today**, and the committed `admin-dashboard/dist` cannot be reproduced from source with the documented command.

---

## 3. Architecture as implemented

```
Browser (Vue SPA, port 3002 in dev)
   │  fetch('/api/...')  — Vite dev proxy → http://localhost:5000
   │  JWT in localStorage, sent manually per request (some views omit it)
   ▼
Express app (port 5000)
   helmet → cors → global rate limit (100 req / 15 min / IP on /api)
   → json body 10 MB → console logger → static /uploads (public)
   → /api/auth | users | analytics | upload | products | orders
     | customers | inventory | settings
   → errorHandler
   Socket.IO on same HTTP server (no authentication)
   ▼
PostgreSQL (single pg Pool, max 20) — raw SQL in route handlers
```

Key structural facts:

- **No service layer.** All business logic and SQL live inside route handlers. Reusing logic for the AI API (Stage 3) requires first extracting services; see the implementation plan.
- **No transactions anywhere.** `getClient()` exists in `database.ts` but is never called. Every multi-step operation runs as separate auto-committed statements.
- **No migration tracking.** One SQL file is re-run in full every time; errors containing "already exists", "does not exist" or "duplicate key" are swallowed.
- **Circular import.** `routes/products.ts` and `routes/orders.ts` import `io` from `server.ts`, which imports those routes. It works only because `io` is read lazily at request time.
- **Configuration load order bug.** `dotenv.config()` runs after the route imports, so `database.ts` builds its pool before `.env` is read (BUG-01).

---

## 4. Findings — functional, data and operational

Severity scale: **Critical** (data loss, security breach or application unusable), **High** (major feature broken or incorrect business data), **Medium** (incorrect behaviour with a workaround, or a significant operational risk), **Low** (quality, maintainability, documentation).

All items are **Status: open — not corrected** at the end of Stage 1. Security findings are in [SECURITY_AUDIT.md](SECURITY_AUDIT.md) and are only cross-referenced here.

### 4.1 Configuration and start-up

**BUG-01 — `.env` is ignored by the database pool and by the migration script** — *Critical — verified at runtime*
- Location: `backend/src/server.ts:10-26`; `backend/src/config/database.ts:3-12`; `backend/src/scripts/migrate.ts` (no `dotenv` import at all). Also visible in the compiled `backend/dist/server.js:15-22`.
- Explanation: ES `import` statements are hoisted. The routes import `database.ts`, which creates the `Pool` from `process.env` **before** `dotenv.config()` on line 26 runs. The pool therefore uses hard-coded fallbacks (`localhost`, `5432`, `hongfa_admin`, `postgres`, and a hard-coded password). `migrate.ts` never loads `.env`. Verified: with `.env` pointing to port 5433, `npm run migrate` tried `127.0.0.1:5432` and failed. The README instructions only work when the database happens to match the hard-coded defaults.
- Correction: load configuration first (`import 'dotenv/config'` as the first line of the entry points, or a dedicated `config/env.ts` that validates and exports typed settings), remove all credential fallbacks, and fail start-up when required values are missing.

**BUG-06 — Committed backend `dist/` is stale and incomplete** — *High — code-read*
- Location: `backend/dist/`.
- Explanation: `dist/` has no `customers`, `inventory` or `settings` routes and `dist/server.js` does not mount them. `npm start` runs `dist/server.js`, so a deployment that skips `npm run build` serves a different, older API than the source.
- Correction: stop committing build output; build in CI / Docker.

**BUG-05 — Frontend production build fails** — *High — built*
- Location: `admin-dashboard/package.json` (`build`, `type-check`, `vue-tsc ^1.8.19`, `typescript ~5.2.0`); 90 type errors across `src/views/*.vue`.
- Correction: upgrade `vue-tsc` to a version matching the TypeScript version, type the view state properly, then fix the remaining errors. Do not disable type-checking to make the build pass.

**BUG-17 — No tests, no lint configuration** — *Medium — built*
- Location: both packages.
- Explanation: `npm test` exits with "No tests found". `npm run lint` refers to ESLint but no configuration exists.
- Correction: add Jest + Supertest for the backend with an isolated test database, Vitest for the frontend, and ESLint configurations (Stage 2 onward).

### 4.2 Products

**BUG-02 — Product detail endpoint always fails** — *High — verified at runtime*
- Location: `backend/src/routes/products.ts:167-180`.
- Explanation: `json_agg(DISTINCT pi.*)` and `json_agg(DISTINCT json_build_object(...))` make PostgreSQL raise "could not identify an equality operator for type json". `GET /api/products/:id` returns `500 Failed to get product` for every product. The product edit form (`ProductFormView.vue:358`) depends on it, so editing a product from the dashboard is impossible.
- Correction: aggregate each relation in its own sub-query (`SELECT json_agg(...) FROM product_images WHERE product_id = p.id`) instead of `DISTINCT` over JSON.

**BUG-09 — Product creation/update is not atomic and has unhandled conflicts** — *Medium — verified at runtime (orphan product)*
- Location: `backend/src/routes/products.ts:251-292`, `:361-496`.
- Explanation:
  1. Product insert and category insert are separate statements. When the category insert fails, the product stays (verified: an orphan product remained after a failed request that returned "Failed to create product").
  2. Slugs are generated from the name without a uniqueness check; two products whose names slugify identically cause a unique-violation 500. Renaming a product silently changes its slug.
  3. `stockQuantity` can be changed through `PUT /api/products/:id`, bypassing `inventory_transactions`, so the stock ledger and the stock figure can diverge.
  4. `categoryIds` are not validated as UUIDs and are concatenated into SQL (security: SEC-02).
- Correction: wrap in a transaction; parameterise; generate unique slugs; route stock changes only through the inventory service.

### 4.3 Orders

**BUG-08 — Manual order creation is not transactional and applies hidden business rules** — *High — verified at runtime*
- Location: `backend/src/routes/orders.ts:340-497`.
- Explanation (each point verified):
  1. A new customer is inserted **before** items are validated. An order with an inactive product fails but leaves the new customer behind.
  2. Order, items and customer totals are separate statements; a failure part-way leaves an order without items or totals that do not match.
  3. **Stock is not reduced** and no `inventory_transactions` row is written. Stock before and after a 3-unit order was identical.
  4. Every manually created order is stored as `status = confirmed` and **`payment_status = paid`** with no payment evidence.
  5. Tax is a hard-coded **19 % German VAT** (`orders.ts:426`) and currency a hard-coded **EUR** (`:442`).
  6. Money is computed with JavaScript floats on string `DECIMAL` values; the API returned `"total": 24.990000000000002`.
  7. Order numbers use `Date.now()` + `Math.random()`; collisions are unlikely but not prevented, and there is no idempotency key, so a retried request creates a duplicate order.
- Correction: order service in one transaction with row locks on products; configurable tax and currency (Stage 7); integer minor units or `numeric` arithmetic in SQL; default `pending`/`pending` unless the caller supplies verified payment data through an explicit, permissioned workflow; idempotency keys. Changing the paid/confirmed default is a business-rule change and must be documented and agreed (Development Rule 17).

**BUG-22 — Order status changes have no state machine** — *Medium — code-read*
- Location: `backend/src/routes/orders.ts:246-337`.
- Explanation: any status can move to any other (for example `delivered` → `pending`), and `paymentStatus` can be set to `paid` by any manager in the same call. Stock is not returned on cancellation or refund.
- Correction: define allowed transitions; separate payment-status changes behind their own permission; record status history.

### 4.4 Customers

**BUG-11 — Deleting a customer with addressed orders fails** — *Medium — verified at runtime*
- Location: `backend/src/routes/customers.ts:342-390`; schema `createTables.sql:145-146`.
- Explanation: `orders.billing_address_id` / `shipping_address_id` reference `customer_addresses` without `ON DELETE`. Deleting the customer cascades to addresses, which are still referenced by orders, so PostgreSQL rejects the delete and the API returns 500. The code comment says deleting cascades to orders; the schema actually sets `orders.customer_id` to `NULL`.
- Correction: decide the retention policy (soft delete / anonymise customers but keep order records with an address snapshot), then implement it explicitly.

**BUG-12 — Deleting a user who has done anything fails** — *Medium — code-read (schema)*
- Location: `createTables.sql:178, 187`; `routes/users.ts:361`, `:481`.
- Explanation: `inventory_transactions.created_by` and `analytics_events.user_id` reference `users` with no `ON DELETE`. Once a user has created an event (every create/update logs one), `DELETE /api/users/:id` raises a foreign-key error.
- Correction: deactivate users instead of deleting them, or `ON DELETE SET NULL` on audit references while keeping an actor e-mail snapshot.

### 4.5 Users

**BUG-03 — Updating a user always fails** — *High — verified at runtime*
- Location: `backend/src/routes/users.ts:296`.
- Explanation: the SET clause is built as `${updates[key]}` (only the placeholder) instead of `${key} = ${updates[key]}`, producing `UPDATE users SET $1, updated_at = …`, which is invalid SQL. Every `PUT /api/users/:id` returns `500 Failed to update user`. Role and activation changes from the Users page therefore never work.
- Correction: fix the SET clause and add a test. Combine with the role-hierarchy fix in SEC-06.

### 4.6 Inventory

**BUG-10 — Stock adjustments are unsafe** — *High — verified at runtime*
- Location: `backend/src/routes/inventory.ts:68-154`, `:157-195`, `:237-280`.
- Explanation:
  1. No input validation. Sending `"quantity": "5"` (a string) to an `add` adjustment on stock 10 stored **105** (string concatenation) and reported success. A non-UUID `productId` returns 500.
  2. Read-modify-write with no transaction or row lock: two concurrent adjustments lose one update.
  3. Stock update and ledger insert are separate statements.
  4. For `set`, the absolute value is stored in `quantity` while for `add`/`remove` it is a delta, so the ledger cannot be summed reliably.
  5. `remove` silently clamps to 0 and the ledger still records the requested amount.
  6. `GET /transactions` passes an unvalidated `limit` to SQL (`NaN` → 500) and has no upper bound.
- Correction: validated inventory service; `UPDATE … SET stock_quantity = stock_quantity + $1 … RETURNING` inside a transaction with `CHECK` protection; store signed deltas plus resulting balance; reject over-removal instead of clamping.

**BUG-23 — Product variants have stock but no API** — *Medium — code-read*
- Location: schema `product_variants`; no routes write it.
- Explanation: variants exist in the schema and are read in product detail (which is broken, BUG-02) but cannot be created, edited, stocked or ordered. Inventory screens only consider `products.stock_quantity`.
- Correction: either implement variant management end-to-end or document variants as not yet supported. The AI API must not advertise variant operations until they exist.

### 4.7 Analytics

**BUG-13 — Analytics returns fabricated and incorrectly calculated figures** — *High — verified at runtime (fabricated values), code-read (calculations)*
- Location: `backend/src/routes/analytics.ts`.
- Explanation:
  1. **Hard-coded growth percentages**: `orderGrowth: 12`, `revenueGrowth: 8`, `customerGrowth: 5`, `aovGrowth: 3` (`:435-438`) are shown on the Analytics page as real numbers. Verified in the API response.
  2. **Top products and inventory turnover are not date-filtered** (`:442-454`, `:331-348`): the date condition sits in the `ON` clause of a `LEFT JOIN orders`, so `order_items` from all time (and all statuses, including cancelled) are summed. The column `sold_last_30_days` is not what it says.
  3. **End date excluded**: `created_at <= $2::date` compares with midnight at the start of the end date, so the last day of every range is dropped (`:177`, `:197`, `:418`, `:462`, `:473`, `:484`).
  4. **Inconsistent revenue definitions**: the dashboard "total revenue" sums every order including cancelled and refunded ones, while sales charts sum only `delivered` orders.
  5. **Mixed currencies**: totals sum `orders.total` regardless of `orders.currency`.
  6. Customer value segments use hard-coded thresholds (100 / 500 / 1000) with no currency.
  7. `confirmed` and `refunded` statuses are dropped from the status distribution.
- Correction: one analytics service with documented revenue rules (which statuses count, gross vs net, tax inclusion), half-open date ranges `[start, end+1day)`, per-currency aggregation, and real period-over-period growth or no growth figure at all.

### 4.8 Settings

**BUG-14 — Settings, backup and cache endpoints are stubs that report success** — *High — verified at runtime*
- Location: `backend/src/routes/settings.ts`.
- Explanation: `GET /api/settings` returns a hard-coded object (Hongfa name, `Europe/Berlin`). `PUT /api/settings` returns success but stores nothing (verified: the value was unchanged on the next read). `POST /backup` says "Database backup initiated successfully" and does nothing; `POST /cache/clear` likewise. These are fake responses in production code (Development Rule 11) and would mislead an AI agent.
- Correction: a `store_settings` table (Stage 7) with validated updates; remove or implement backup and cache endpoints (real backups belong to `scripts/backup.sh`, Stage 5).

### 4.9 Uploads

**BUG-24 — Upload destination and static serving can diverge** — *Low — code-read*
- Location: `routes/upload.ts:11`, `routes/products.ts:15`, `server.ts:60`.
- Explanation: uploads go to `UPLOAD_PATH` (default `./uploads` or `uploads/`), but files are served from a relative `'uploads'` folder resolved against the current working directory. The product image route does not create the folder. Product images are written to disk before the product's existence is checked, so a request for an unknown product leaves orphan files.
- Correction: one absolute, validated upload root used by every route and by the static handler. Security aspects are in SEC-07 and SEC-13.

### 4.10 Real-time

**BUG-07 — Real-time notifications do not work** — *Medium — code-read*
- Location: `admin-dashboard/src/stores/notifications.ts:24-70`; `backend/src/server.ts:83-98`; emitters in `products.ts` and `orders.ts`.
- Explanation: the client connects to `http://localhost:3001` (the API is on 5000); the client listens for `new_order`, `order_status_update`, `low_stock_alert`, `user_activity`, while the server emits `product-created`, `product-updated`, `product-deleted`, `order-created`, `order-updated`. Low-stock alerts are never emitted. Security aspects are in SEC-08.
- *Correction to the Stage 1 text:* the first version of this audit also said the notification store was never initialised. That was wrong — `AdminLayout.vue` calls `notificationStore.initialize()` on mount. The other points stand.
- Correction: authenticated socket connection to the API origin, a single shared event contract, and emitters scoped to authorised rooms.

### 4.11 Frontend ↔ backend contract

**BUG-04 — Most dashboard write actions call endpoints that do not exist or omit the token** — *High — code-read*

| View | Call | Backend reality | Effect |
|---|---|---|---|
| `ProductsView.vue:286` | `GET /api/products`, assigns `data.data` to the list | API returns `{ products, pagination }` | Products table receives an object, not an array |
| `ProductsView.vue:301` | `POST /api/products/:id/duplicate` | Route does not exist | 404 |
| `ProductsView.vue:317` | `PATCH /api/products/:id` (no token) | Only `PUT` exists, and it requires a token | Fails |
| `ProductsView.vue:342` | `DELETE /api/products/:id` (no token) | Requires token | 401 |
| `ProductFormView.vue:358` | `GET /api/products/:id` | Endpoint broken (BUG-02) | Edit form never loads |
| `ProductFormView.vue:386` | `POST /api/upload` (no token) | Only `/single`, `/multiple`, `/product-images` exist | 404/401 |
| `ProductFormView.vue:408` | `POST/PUT /api/products` (no token); sends `category`, `status`, `stock_quantity`, `seo_title`, `seo_description`, `brand`, `supplier`, `image` | Requires token; expects `categoryIds`, `isActive`, `stockQuantity`, `seoTitle`, `seoDescription`; has no brand/supplier/image columns | 401; even with a token, stock, status, category and SEO fields would be silently ignored |
| `OrdersView.vue:410` | `GET /api/orders` (no token), assigns `data.data` | Returns `{ orders, pagination }` | Works only because the endpoint is public (SEC-01); list receives an object |
| `OrdersView.vue:348, 389`; `OrderDetailView.vue:347, 367` | `PATCH /api/orders/:id` (no token) | Only `PUT /api/orders/:id/status` | 404 |
| `OrderDetailView.vue:192-205` | reads `shipping_cost`, `tax` | Columns are `shipping_amount`, `tax_amount` | Blank totals |
| `CustomersView.vue:383` | `PATCH /api/customers/:id` | Only `PUT` | 404 |
| `CustomersView.vue:446` | reads `data.data.stats` | Not returned | Stats stay at defaults |

Additional frontend issues:

- **BUG-19 — Missing static assets** (*Low*): `/logo-placeholder.png`, `/placeholder-product.png` and `/photo_5776284057808342202_y.jpg` are referenced but there is no `public/` folder in the repository.
- **BUG-21 — No route-level role gating** (*Low*): every authenticated role sees Users and Settings; the backend rejects the calls (correctly), producing error toasts.
- **BUG-25 — Prices rendered with `.toFixed()` on string values** (*Medium*): PostgreSQL `DECIMAL` arrives as a string, so `item.price.toFixed(2)` throws in templates. All money is prefixed with a hard-coded `€`.
- **Unimplemented buttons** that only `console.log` (`OrdersView.vue:366, 376`; `InventoryView.vue:435, 514, 519, 524`; `AnalyticsView.vue:465`; `SettingsView.vue:446`): create order, send e-mail, view product, stock history, bulk add stock, export inventory, export analytics, browser notifications.

**Consequence for the project:** securing the backend (Stage 2) will break the views that currently rely on public endpoints. Stage 2 must fix the frontend API layer in the same change set (see the implementation plan).

### 4.12 Database

**DB-01 — No migration system** — *High — verified at runtime*
- Location: `backend/src/scripts/migrate.ts`, `createTables.sql`.
- Explanation: one file is re-executed in full; errors are suppressed by message text; there is no record of what has been applied; triggers are non-idempotent and only "work" because the error is swallowed; every statement is printed to the console. Re-running it **resets the administrator password** (security: SEC-03, verified).
- Correction: versioned, forward-only migrations with a `schema_migrations` table (for example `node-pg-migrate`), each migration in a transaction. The existing schema becomes migration `0001_baseline` so existing installations can adopt it without data loss.

**DB-02 — Money stored as `DECIMAL(10,2)`** — *Medium*
- Explanation: maximum value 99,999,999.99. Acceptable for EUR/USD, but tight for XAF, whose amounts are typically much larger (an order of a few thousand euros is a few million XAF; a year of revenue in XAF can exceed the limit for `customers.total_spent`). XAF also has no minor unit in practice.
- Correction: `NUMERIC(14,2)` or larger, plus currency metadata (decimal places) in store settings (Stage 7).

**DB-03 — Denormalised customer totals** — *Medium*
- Explanation: `customers.total_orders`, `total_spent`, `last_order_date` are only incremented on manual order creation and never adjusted on cancellation, refund or deletion, so they drift. They mix currencies.
- Correction: compute from orders in analytics, or maintain them transactionally with clear rules.

**DB-04 — Missing indexes and constraints** — *Low*
- Missing indexes: `order_items(product_id)`, `product_categories(category_id)`, `product_images(product_id)`, `customer_addresses(customer_id)`, `inventory_transactions(created_at)`, `customers(created_at)`, `orders(payment_status)`. No partial unique index guaranteeing a single `is_primary` image per product. No trigram index for the `ILIKE '%…%'` searches. `low_stock_threshold` has no `CHECK (>= 0)`.

**DB-05 — Hard-coded locale defaults** — *Medium*
- `customer_addresses.country DEFAULT 'Germany'`, `orders.currency DEFAULT 'EUR'`. To be replaced by store-level configuration (Stage 7).

**DB-06 — Pool behaviour** — *Low*
- `pool.on('error')` calls `process.exit(-1)`; `connectionTimeoutMillis: 2000` is short for remote databases; no SSL option for managed PostgreSQL; `getClient()` logs a warning after 5 s but never forces release.

### 4.13 Performance

- **PERF-01** (*Medium*): `GET /api/inventory` returns **every product** with no pagination.
- **PERF-02** (*Medium*): Product and order list queries join images, categories and items and aggregate with `json_agg(DISTINCT …)`, then a second `COUNT(*)` query; with no `order_items(product_id)` index, analytics queries scan all items.
- **PERF-03** (*Medium*): `'%term%'` `ILIKE` searches cannot use B-tree indexes.
- **PERF-04** (*Low*): Every SQL statement is logged with its full text on every request.
- **PERF-05** (*Medium*): The single global rate limit of 100 requests / 15 minutes per IP is lower than normal dashboard usage (the dashboard alone issues several requests per page), and behind a reverse proxy every user shares one IP because `trust proxy` is not set.
- **PERF-06** (*Low*): Frontend ships one chunk over 500 kB because all Vuetify components are registered globally (`import * as components`).

### 4.14 Repository hygiene and deployment

| ID | Severity | Finding | Location | Correction |
|---|---|---|---|---|
| REPO-01 | High | `node_modules` committed for both packages: 28,718 files, including Windows-only binaries (`esbuild.exe`, `rollup.win32-x64-*.node`). Will not run on Linux/Docker and inflates the repository (59 MB `.git`). | `backend/node_modules`, `admin-dashboard/node_modules` | Remove from the index, add `.gitignore`, install from lock files |
| REPO-02 | High | Build output committed and stale (BUG-06). | `backend/dist`, `admin-dashboard/dist` | Remove; build in CI/Docker |
| REPO-03 | Critical | `backend/.env` committed (see SEC-04). | `backend/.env` | Remove, ignore, rotate |
| REPO-04 | High | No `.gitignore` at any level. | root | Add |
| REPO-05 | High | No deployment configuration: no Dockerfile, Compose, reverse proxy, health check beyond `/api/health`, backup scripts or process manager. | — | Stage 5 |
| REPO-06 | Medium | README is inaccurate: wrong endpoint paths (`/api/analytics/dashboard`, `PUT /api/orders/:id`), env variables that the code does not read (`DATABASE_URL`, `EMAIL_*`, `REDIS_URL`), folders that do not exist, publishes default credentials. | `README.md` | Rewrite in Stage 9 |
| REPO-07 | High (commercial) | Third-party branding and unclear licence: "Hongfa Factory Germany GmbH" throughout; `ISC` in `package.json` vs "proprietary" in README; login photo of unknown origin. | many | Confirm ownership in writing; rebrand to SCHEMACKOZO in Stage 8; remove assets without clear rights |
| REPO-08 | Medium | Declared but unused dependencies: `redis`, `nodemailer` (each with its own advisories). | `backend/package.json` | Remove, or implement with a documented purpose |
| REPO-09 | Medium | No CI. | — | Add a pipeline running type-check, lint, tests, audit |

---

## 5. Missing API operations

Compared against the operations the AI layer and the dashboard need:

| Domain | Missing |
|---|---|
| Products | Working detail endpoint; categories CRUD (only a public list exists); variants CRUD; image delete/reorder/set-primary; duplicate (called by UI); filter by SKU, price range, stock level; soft delete/archive |
| Orders | Order lookup by `order_number`; status transition rules; status history; cancellation with stock return; filter by customer; order creation with stock deduction; payment status workflow |
| Customers | Purchase history (orders by customer); addresses CRUD; safe deletion / anonymisation; field-level minimisation for AI use |
| Inventory | Single-item endpoint; low-stock with a custom threshold; paginated list; variant stock; reserved/available stock (not modelled) |
| Analytics | Revenue by period with currency; order-count analytics; top products by revenue *and* quantity with correct filters; real growth figures |
| Reports | No report or export endpoint exists (UI buttons are placeholders) |
| Settings | Persistent store configuration (name, address, country, currency, time zone, tax, language) |
| Auth | First-run administrator setup; password reset by e-mail; token revocation/session invalidation; login lockout |
| AI | Everything under `/api/v1/ai/` — API keys, scopes, audit log, capability discovery |

---

## 6. Features reusable for the AI integration

Reusable **after** extraction into services and the fixes above:

- Product list query (filters, sorting allow-list, pagination) — `products.ts:42-148`
- Order list/detail queries — `orders.ts:10-243` (must be protected first)
- Customer list/detail — `customers.ts:9-160`
- Low-stock alert query — `inventory.ts:198-234`
- Sales analytics structure — `analytics.ts:134-239` (after BUG-13 fixes)
- Role middleware pattern — `middleware/auth.ts:95-117` (extended to scopes)
- `analytics_events` table as a starting point for an audit log (a dedicated `audit_log` table is preferable for AI actions)
- express-validator usage pattern

Not reusable as-is: the order creation handler (BUG-08), inventory adjustment (BUG-10), settings (BUG-14), product detail (BUG-02), the `comprehensive` analytics endpoint (BUG-13).

---

## 7. Stage 1 summary

| Item | Detail |
|---|---|
| Files inspected | All 49 tracked source/config files; `backend/.env`, `.env.example`; compiled `backend/dist`; `admin-dashboard/dist` (for leaked strings); git history |
| Files created | `docs/REPOSITORY_AUDIT.md`, `docs/EXISTING_FEATURES.md`, `docs/SECURITY_AUDIT.md`, `docs/IMPLEMENTATION_PLAN.md` |
| Files modified | None |
| Features implemented | None (audit stage) |
| Security issues corrected | None — all findings are open |
| Tests executed | Backend `tsc`; frontend `vue-tsc` and `vite build`; `npm audit` × 2; migration runs × 3; 19 runtime probes against a disposable database |
| Test results | See §2.5 and the "verified at runtime" markers; every runtime-verified finding reproduced |
| Remaining issues | All findings in this document and SECURITY_AUDIT.md |
| Next-stage requirements | See IMPLEMENTATION_PLAN.md §2 (Stage 2) and the decisions listed in §1 of that plan |

**The repository is not production-ready and not ready for commercial distribution.**

---

## 8. Status after Stage 2 (2026-12-09)

Branch `stage-2/security-remediation`. Each item below was changed in code and is covered by an automated test (backend: 144 Jest tests against PostgreSQL; dashboard: Vitest, type-check and build) and by a browser walkthrough of the built dashboard against the built API.

| Finding | Status | Where |
|---|---|---|
| BUG-01 `.env` ignored | Corrected | `config/env.ts` loaded first, validated, no fallbacks |
| BUG-02 product detail | Corrected | `services/productService.ts#getProduct` |
| BUG-03 user update SQL | Corrected | `routes/users.ts` |
| BUG-04 dashboard ↔ API contract | Corrected | `admin-dashboard/src/api/client.ts`, all views |
| BUG-05 frontend build | Corrected | vue-tsc 2 / TS 5.8 / Vite 6, 0 type errors |
| BUG-06 stale `dist/` | Corrected | build output no longer tracked |
| BUG-07 real-time | Corrected | `backend/src/realtime.ts`, `admin-dashboard/src/stores/notifications.ts` |
| BUG-08 order creation | Corrected (behaviour change, see CHANGELOG) | `services/orderService.ts` |
| BUG-09 product writes | Corrected | `services/productService.ts` |
| BUG-10 stock adjustments | Corrected | `services/inventoryService.ts` |
| BUG-11 customer delete | Corrected (anonymise) | `routes/customers.ts` |
| BUG-12 user delete | Corrected | migration 0002 |
| BUG-13 analytics | Corrected; per-currency reporting UI is Stage 7 | `services/analyticsService.ts` |
| BUG-14 settings stubs | Corrected | `services/settingsService.ts`; backup/cache answer 501 |
| BUG-17 tests / lint | Corrected | Jest, Vitest, ESLint, CI |
| BUG-19 missing assets | Corrected | references to missing images removed |
| BUG-21 role gating | Corrected | router `meta.role`, navigation filtered |
| BUG-22 status machine | Corrected | `orderService.TRANSITIONS`, `order_status_history` |
| BUG-23 variants | Open — documented as not supported (D8) | — |
| BUG-24 upload paths | Corrected | `lib/uploads.ts` |
| BUG-25 money formatting | Corrected | `admin-dashboard/src/utils/format.ts` |
| DB-01 migrations | Corrected | `db/migrate.ts`, `db/migrations/` |
| DB-02 money width | Open — Stage 7 | — |
| DB-03 customer totals | Corrected (computed from orders) | `routes/customers.ts` |
| DB-04 indexes/constraints | Corrected | migration 0002 |
| DB-05 locale defaults | Partly corrected: currency/tax from settings; column defaults remain until Stage 7 | — |
| DB-06 pool | Corrected | `config/database.ts` |
| PERF-01 inventory pagination | Corrected | `routes/inventory.ts` |
| PERF-02/03 query shape, search indexes | Partly corrected (sub-queries, indexes); trigram search is Stage 3 | — |
| PERF-04 SQL logging | Corrected | — |
| PERF-05 rate limit / proxy | Corrected | `TRUST_PROXY`, `RATE_LIMIT_MAX` |
| PERF-06 bundle | Corrected | vendor/vuetify/chart chunks |
| REPO-01..04 hygiene | Corrected | `.gitignore`, untracked `node_modules`, `dist`, `.env` |
| REPO-05 deployment | Open — Stage 5 | — |
| REPO-06 README | Partly corrected (setup and login sections); full rewrite Stage 9 | — |
| REPO-07 branding / licence | Open — owner decision D1; Hongfa branding removed from the UI | — |
| REPO-08 unused deps | Corrected | — |
| REPO-09 CI | Corrected | `.github/workflows/ci.yml` |

Two defects were found during Stage 2 verification and fixed with regression tests: the customer list failed without a search term, and a global CSS rule in the original `style.css` blurred the whole page whenever a tooltip or menu existed.
