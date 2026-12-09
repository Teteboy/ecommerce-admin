# Existing Features — as implemented at commit `10c23d2f`

This inventory describes what the code **actually does**, not what the README claims. Status values:

- **Working** — behaves as intended in the backend and is usable from the dashboard.
- **Backend only** — the API works but the dashboard does not use it correctly.
- **Partial** — works with significant limitations or incorrect results.
- **Broken** — fails at runtime.
- **Stub** — returns success or fixed data without doing the work.
- **Absent** — claimed in the README or UI but not implemented.

Finding IDs (`BUG-`, `DB-`, `SEC-`) refer to [REPOSITORY_AUDIT.md](REPOSITORY_AUDIT.md) and [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

---

## 1. Authentication and session

| Feature | Endpoint / file | Status | Notes |
|---|---|---|---|
| Login with e-mail + password | `POST /api/auth/login` | Working | Returns a JWT with no expiry (SEC-05); reveals deactivated accounts (SEC-12) |
| Current profile | `GET /api/auth/profile` | Working | |
| Update own profile (name, e-mail) | `PUT /api/auth/profile` | Backend only | The store expects `response.data.data`; the API returns no data, so the UI state is not refreshed |
| Change own password | `PUT /api/auth/change-password` | Working | Minimum 6 characters; existing sessions stay valid (SEC-22) |
| Logout | `POST /api/auth/logout` | Partial | Client-side only; token remains valid |
| Route guard | `admin-dashboard/src/main.ts` | Partial | Checks only that a token exists; no role-based routes |
| Password reset by e-mail | — | Absent | Nodemailer is a dependency but unused |
| First-run administrator setup | — | Absent | Replaced by a seeded default account (SEC-03) |
| Login lockout | — | Absent | Advertised in settings defaults |

## 2. Users and roles

Roles: `super_admin`, `admin`, `manager` (database `CHECK` constraint). Guards: `requireSuperAdmin` (defined, never used), `requireAdmin`, `requireManager`.

| Feature | Endpoint | Status | Notes |
|---|---|---|---|
| List users with filters and pagination | `GET /api/users` | Working | |
| Get user | `GET /api/users/:id` | Working | |
| Create user | `POST /api/users` | Working | Admin can create super_admin (SEC-06) |
| Update user (name, e-mail, role, active) | `PUT /api/users/:id` | **Broken** | Invalid SQL (BUG-03) |
| Delete user | `DELETE /api/users/:id` | Partial | Fails with a foreign-key error once the user has any logged activity (BUG-12) |
| Admin password reset | `POST /api/users/:id/reset-password` | Working | No hierarchy check (SEC-06) |
| Bulk activate / deactivate / delete | `POST /api/users/bulk` | Partial | Bulk delete has the same FK problem |
| Users page | `UsersView.vue` | Partial | Uses the endpoints above; edits fail due to BUG-03 |

## 3. Products and catalogue

Schema: `products`, `categories` (hierarchical via `parent_id`), `product_categories`, `product_images`, `product_variants`.

| Feature | Endpoint / file | Status | Notes |
|---|---|---|---|
| List products: pagination, search (name/description/SKU), category filter, active filter, sort | `GET /api/products` | Backend only | Public (SEC-11); `ProductsView` stores the whole `{products, pagination}` object as the list |
| Product detail with images, categories, variants | `GET /api/products/:id` | **Broken** | PostgreSQL error on every call (BUG-02) |
| Create product | `POST /api/products` | Backend only | SQL injection in `categoryIds` (SEC-02); not atomic (BUG-09); the form sends unauthenticated requests with field names the API ignores (BUG-04) |
| Update product | `PUT /api/products/:id` | Backend only | Same as create; can change stock without a ledger entry |
| Delete product | `DELETE /api/products/:id` | Backend only | Hard delete with cascade; UI call sends no token |
| Upload product images | `POST /api/products/:id/images` | Backend only | First image becomes primary on every upload, so several primary images can exist |
| Duplicate product | UI calls `POST /api/products/:id/duplicate` | Absent | |
| Categories list | `GET /api/products/categories/all` | Working | Public; no create/update/delete endpoints |
| Category management | — | Absent | Six automotive categories are seeded by the migration |
| Product variants | schema only | Absent | No endpoints (BUG-23) |
| SEO fields, tags, weight, dimensions | columns + create/update | Backend only | Form sends snake_case names the API does not read |

## 4. Orders

Schema: `orders` (status, payment status, fulfilment status, money columns, `currency`), `order_items` (snapshot of name, SKU, price).

| Feature | Endpoint / file | Status | Notes |
|---|---|---|---|
| List orders: pagination, status, payment status, search (order number, customer e-mail/name), date range, sort | `GET /api/orders` | Working (insecure) | **Public** (SEC-01); `OrdersView` stores the object as a list |
| Order detail with customer, addresses, items | `GET /api/orders/:id` | Working (insecure) | **Public** (SEC-01); UI reads the wrong total field names |
| Order statistics (last 30 days) | `GET /api/orders/stats/overview` | Working (insecure) | Public |
| Change order status / payment status / notes | `PUT /api/orders/:id/status` | Backend only | No transition rules (BUG-22); UI calls `PATCH /api/orders/:id`, which does not exist |
| Manual order creation | `POST /api/orders` | Partial | Not atomic, no stock deduction, forced `confirmed`/`paid`, 19 % VAT, EUR (BUG-08); no UI ("Create order" only logs to console) |
| Fulfilment status | column only | Absent | Never set by any endpoint |
| Shipping cost, discounts | columns only | Absent | Always 0 |
| Order e-mails | UI button | Absent | Logs to console |

## 5. Customers

Schema: `customers` (with denormalised `total_orders`, `total_spent`, `last_order_date`), `customer_addresses` (billing/shipping).

| Feature | Endpoint | Status | Notes |
|---|---|---|---|
| List customers with search and pagination | `GET /api/customers` | Working | |
| Customer detail with addresses | `GET /api/customers/:id` | Working | Returns `c.*` |
| Create customer | `POST /api/customers` | Working | |
| Update customer | `PUT /api/customers/:id` | Backend only | UI uses `PATCH` |
| Delete customer | `DELETE /api/customers/:id` | Partial | Fails when an order references one of the customer's addresses (BUG-11) |
| Purchase history | — | Absent | Must be derived from `orders.customer_id`; no endpoint filters orders by customer |
| Address management | — | Absent | No endpoints |
| Marketing consent flag | `accepts_marketing` | Working | Editable through update |

## 6. Inventory

| Feature | Endpoint | Status | Notes |
|---|---|---|---|
| Inventory overview with stats and full product list | `GET /api/inventory` | Partial | No pagination (PERF-01); inventory value uses selling price, not cost |
| Stock adjustment (`add` / `remove` / `set`) with reason | `POST /api/inventory/adjust` | Partial | No validation, race conditions, not atomic (BUG-10) |
| Reorder point (low-stock threshold) | `POST /api/inventory/reorder-point` | Partial | No UUID or integer validation |
| Low-stock alerts | `GET /api/inventory/alerts` | Working | Threshold per product; no custom threshold parameter |
| Transaction history | `GET /api/inventory/transactions` | Partial | Unbounded/unvalidated `limit`; mixes deltas and absolute values |
| Real-time low-stock notifications | — | Absent | Client listens for an event the server never emits |
| Reserved / available stock | — | Absent | Not modelled |
| Variant stock | — | Absent | |
| Inventory export, bulk stock add, stock history view | UI buttons | Absent | Log to console |

## 7. Analytics

| Feature | Endpoint / file | Status | Notes |
|---|---|---|---|
| Dashboard overview (orders, products, customers, recent orders, top products, 30-day sales) | `GET /api/analytics/dashboard/overview` | Partial | Revenue includes cancelled/refunded orders; mixed currencies |
| Sales analytics by day/week/month with product and category performance | `GET /api/analytics/sales` | Partial | End date excluded; only `delivered` orders count |
| Customer analytics (acquisition, value segments, repeat rate) | `GET /api/analytics/customers` | Partial | Hard-coded currency-less thresholds; not used by the UI |
| Inventory analytics (levels, turnover, alerts) | `GET /api/analytics/inventory` | Partial | Turnover is all-time, labelled "last 30 days"; not used by the UI |
| Comprehensive analytics for the Analytics page | `GET /api/analytics/comprehensive` | **Partial / fabricated** | Growth percentages are constants (12, 8, 5, 3); top products not date-filtered (BUG-13) |
| Client activity tracking | `POST /api/analytics/activity` | Working (insecure) | Accepts arbitrary events (SEC-16) |
| Reports / exports | — | Absent | |

## 8. Settings and system

| Feature | Endpoint | Status | Notes |
|---|---|---|---|
| Read settings | `GET /api/settings` | **Stub** | Hard-coded Hongfa/Berlin values |
| Save settings | `PUT /api/settings` | **Stub** | Returns success, stores nothing (BUG-14) |
| System info | `GET /api/settings/system` | Working | Node version, memory, uptime |
| Database statistics | `GET /api/settings/database` | Working | Row counts and database size |
| Clear cache | `POST /api/settings/cache/clear` | **Stub** | No cache exists |
| Backup | `POST /api/settings/backup` | **Stub** | Reports "backup initiated"; nothing happens |
| Currency/time zone/language selection | `SettingsView.vue` | Stub | UI only; EUR, `Europe/Berlin` hard-coded |

## 9. File uploads

| Feature | Endpoint | Status | Notes |
|---|---|---|---|
| Single / multiple file upload | `POST /api/upload/single`, `/multiple` | Working (insecure) | Images, office documents, text, CSV, ZIP; public serving (SEC-14) |
| Product image upload (unlinked) | `POST /api/upload/product-images` | Working | Files are not linked to a product |
| File info, delete, list | `GET /api/upload/:filename/info`, `DELETE /api/upload/:filename`, `GET /api/upload` | Working (insecure) | Path traversal (SEC-07) |
| Static file serving | `/uploads/*` | Working | No authentication |

## 10. Real-time

| Feature | File | Status | Notes |
|---|---|---|---|
| Socket.IO server | `server.ts` | Working (insecure) | No authentication (SEC-08) |
| Server events: `product-created`, `product-updated`, `product-deleted`, `order-created`, `order-updated` | routes | Working | Broadcast to everyone |
| Dashboard notification centre | `stores/notifications.ts` | **Broken** | Wrong URL/port, mismatched event names, never initialised (BUG-07) |

## 11. Dashboard pages

| Page | Route | Status |
|---|---|---|
| Login | `/login` | Working; displays default credentials (SEC-03); logo image missing |
| Dashboard | `/` | Partial — data loads; currency hard-coded to € |
| Products | `/products` | Broken — list mapping and write calls (BUG-04) |
| Create / edit product | `/products/create`, `/products/:id/edit` | Broken — unauthenticated, wrong fields, detail endpoint broken |
| Orders | `/orders` | Broken — list mapping, status update endpoint missing |
| Order detail | `/orders/:id` | Partial — loads (because public), totals use wrong field names, status update fails |
| Customers | `/customers` | Partial — list works, edit uses wrong method |
| Inventory | `/inventory` | Partial — list and adjustments work, several buttons are placeholders |
| Analytics | `/analytics` | Partial — shows fabricated growth figures |
| Users | `/users` | Partial — list/create/reset work; edit fails |
| Settings | `/settings` | Stub |
| 404 | `*` | Working |

The frontend production build (`npm run build`) currently fails (BUG-05).

## 12. Internationalisation and business configuration

| Aspect | Current state |
|---|---|
| Currency | EUR hard-coded in order creation, schema default, every money display (`€`), and the notification text |
| Tax | 19 % hard-coded (`orders.ts:426`) |
| Country | `customer_addresses.country` defaults to `Germany` |
| Time zone | `Europe/Berlin` in stub settings; SQL date grouping uses the database server time zone |
| Language | English only; no i18n library; strings inline in templates |
| Number/date formats | `toLocaleString()` with the browser locale; `toFixed(2)` everywhere (wrong for XAF) |
| Address/phone formats | Free text; no validation |

## 13. Not present at all

Docker or any deployment configuration · CI · automated tests · ESLint/Prettier configuration · `.gitignore` · Redis usage · e-mail sending · API versioning · API keys · audit log · report generation · data export · i18n · store configuration persistence · idempotency handling · request IDs · structured logging.
