# API capability matrix

Prepared on 2026-12-10 for the Agensi readiness review (see `AGENSI_READINESS_REPORT.md`).

This document puts every operation of the application's AI API (`/api/v1/ai`) side by side with
the two editions of the Agensi skill. Each operation was verified against its route, its
authorization and validation, its response and errors, and its tests. All of these live in one
place: the operation registry `backend/src/ai/operations.ts`. The registry also generates the
OpenAPI document and `docs/API_REFERENCE.md`.

The two editions are:

- **Standalone edition (v2.0.1):** what is submitted to Agensi. It works on exports the buyer
  provides, and connects to nothing.
- **Connector edition:** the integration with the buyer's own installation. It is **not
  submitted**, and is kept in `agensi-skill/connector-edition/` until Agensi confirms in writing
  that it is acceptable.

Tests are in `backend/tests/ai-api.test.ts`, unless the table says `business-config` (for
`backend/tests/business-config.test.ts`). Every operation is also covered by the registry and
OpenAPI test ("serves an OpenAPI document covering every operation").

Legend for the edition columns:

- **✓**: supported.
- **≈**: an equivalent analysis of an export (the standalone edition never reads live data).
- **—**: not available.

## AI API operations

| Operation | Route | Permission | Implemented | Behaviour tests | Standalone edition | Connector edition |
|---|---|---|---|---|---|---|
| getStatus | GET /status | any valid key | ✓ | ✓ authentication, expiry, revocation, IP allow-list, rotation, last use, status content | — | ✓ |
| getCapabilities | GET /capabilities | any valid key | ✓ | ✓ "capabilities report what this key may call" | — | ✓ |
| listProducts | GET /products | products:read | ✓ | ✓ pagination and filters; cost hidden without products:read_cost | ≈ analyze-catalogue.js | ✓ |
| getProduct | GET /products/{id} | products:read (+ products:read_cost for cost) | ✓ | ✓ | ≈ analyze-catalogue.js | ✓ |
| createProduct | POST /products | products:create; Idempotency-Key required | ✓ | ✓ idempotent replay, required fields, unknown and stock fields refused, audited | — | ✓ after confirmation |
| updateProduct | PATCH /products/{id} | products:update | ✓ | ✓ including the "read-only key cannot change anything" test | — | ✓ after confirmation |
| deleteProduct | DELETE /products/{id} | products:delete; `confirm=true` | ✓ | ✓ confirmation required; archive instead of delete when the product is in orders | — | ✓ after explicit confirmation |
| listCategories | GET /categories | products:read | ✓ | ✓ (business-config) | ≈ products per category | ✓ |
| listOrders | GET /orders | orders:read | ✓ | ✓ "lists pending orders" | ≈ review-orders.js, analyze-sales.js | ✓ |
| getOrder | GET /orders/{id or number} | orders:read (+ customers:read for phone and address) | ✓ | ✓ "finds an order by number" | ≈ review-orders.js | ✓ |
| updateOrderStatus | PATCH /orders/{id}/status | orders:update; allowed transitions only; `expectedCurrentStatus` conflict check | ✓ | ✓ stale status refused (409); payment status refused; invalid transition refused | — | ✓ after confirmation |
| listCustomers | GET /customers | customers:read | ✓ | ✓ | ≈ distinct customers in analyze-sales.js | ✓ |
| getCustomer | GET /customers/{id} | customers:read | ✓ | ✓ | — | ✓ |
| listCustomerOrders | GET /customers/{id}/orders | customers:read + orders:read | ✓ | ✓ "purchase history needs customers:read and orders:read" | — | ✓ |
| listInventory | GET /inventory | inventory:read | ✓ | ✓ | ≈ analyze-catalogue.js | ✓ |
| listLowStock | GET /inventory/low-stock | inventory:read | ✓ | ✓ "lists products with fewer than N units" | ≈ analyze-catalogue.js (`lowStock`, `outOfStock`) | ✓ |
| getInventoryItem | GET /inventory/{productId} | inventory:read | ✓ | ✓ | ≈ analyze-catalogue.js | ✓ |
| adjustInventory | PATCH /inventory/{productId} | inventory:update; Idempotency-Key required; reason required | ✓ | ✓ never below zero; concurrent retries applied once; `setTo` refused when stock changed (409) | — (proposal list only) | ✓ after confirmation |
| getSalesAnalytics | GET /analytics/sales | analytics:read | ✓ | ✓ | ≈ analyze-sales.js | ✓ |
| getRevenueAnalytics | GET /analytics/revenue | analytics:read | ✓ | ✓ "revenue compares with the previous period" | ≈ analyze-sales.js, compare-periods.js | ✓ |
| getOrderAnalytics | GET /analytics/orders | analytics:read | ✓ | ✓ "top products and order distribution" | ≈ review-orders.js (`byStatus`) | ✓ |
| getTopProducts | GET /analytics/top-products | analytics:read | ✓ | ✓ | ≈ analyze-sales.js (`topProductsByRevenue`) | ✓ |
| getLowStockAnalytics | GET /analytics/low-stock | analytics:read | ✓ | ✓ test added on 2026-12-10: units sold in the period, scope enforced | ≈ plan-restock.js | ✓ |
| getReport | GET /reports/{type} | reports:read | ✓ | ✓ JSON and CSV; malformed dates refused | ≈ analyze-sales.js, compare-periods.js | ✓ |

### Findings from the verification

- All 24 operations are implemented, behind their scope, and validated with `express-validator`.
  The `confirmation` advice the API gives agents is consistent with the tests.
- `getLowStockAnalytics` had no behaviour test; one was added. While writing it, a wrong query
  parameter (`from`/`to` instead of `startDate`/`endDate`) was silently ignored and the default
  period was used. That is the API's documented behaviour (unknown query parameters are ignored),
  not a bug. Agents must use the documented names, which the connector edition takes from
  `/capabilities`.
- The API-key test parsed the key by splitting it on `_`. The secret part is base64url and can
  itself contain `_`, so about 1 run in 64 extracted an empty "secret" and failed. It now parses
  the key with the service's own `KEY_PATTERN` and checks that:
  - the stored hash is the SHA-256 of the whole key;
  - no column of the key's row contains the secret;
  - neither the list nor the detail responses return the key or its hash;
  - each creation returns a new key.

  A deterministic test covers a secret that starts with `_`.

## Capabilities that do not exist, in either edition

| Capability | Status |
|---|---|
| Create orders | **Not supported** by the AI API. Orders can be created only in the dashboard (`POST /api/orders`, staff session) |
| Accept payments, process refunds | **Not supported** anywhere: the application has no payment processing. `refunded` is only an order status label |
| Change payment status | **Refused** by the AI API (test: "payment status is refused"). Possible only for administrators in the dashboard |
| Create or manage users | **Not supported** by the AI API. Dashboard only, administrators |
| Create, rotate or revoke API keys | **Not supported** by the AI API. Dashboard only, administrators (`/api/ai-keys`) |
| Live connection to any other shop system | **Not supported** |

## Standalone edition: script capabilities

| Script | Input | Implemented | Tested |
|---|---|---|---|
| analyze-catalogue.js | product export | ✓ | skill-scripts (5 tests), clean-package, buyer scenarios 1–3, 8 |
| analyze-sales.js | order export | ✓ | skill-scripts (5 tests incl. shared order reader), clean-package, buyer scenarios 4, 5, 9 |
| compare-periods.js | order export | ✓ | skill-scripts, clean-package, buyer scenario 6 |
| review-orders.js | order export with statuses | ✓ | skill-scripts, clean-package |
| plan-restock.js | product and order exports | ✓ | skill-scripts (2 tests), clean-package, buyer scenarios 11, 12 |

None of the scripts can change data: they read the files named on their command line and print
a JSON report. The clean-package test proves this at run time, under Node's permission model with
network and environment access blocked.
