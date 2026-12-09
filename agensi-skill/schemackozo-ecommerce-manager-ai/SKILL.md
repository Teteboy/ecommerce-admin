---
name: schemackozo-ecommerce-manager-ai
description: >-
  Manage a self-hosted SCHEMACKOZO E-Commerce Manager store through its secure AI API: look up and
  edit products, check and adjust stock, follow and update orders, look up customers, and answer
  sales, revenue and inventory questions with real figures. Use when the user asks about their
  SCHEMACKOZO store's products, prices, stock, orders, customers, sales or reports, or wants to
  change any of them. Requires SCHEMACKOZO_API_URL and SCHEMACKOZO_API_KEY from the store owner.
summary: >-
  Connects your AI agent to your own SCHEMACKOZO E-Commerce Manager installation. Ask in plain
  language ("what is low on stock?", "mark order ORD-… as shipped", "revenue this month vs last")
  and the agent works through the store's permission-controlled API, confirms every change with
  you first, and never guesses figures.
version: 1.1.0
tags:
  - e-commerce
  - store management
  - inventory
  - orders
  - analytics
  - schemackozo
keywords:
  - ecommerce admin
  - online store
  - product catalogue
  - stock levels
  - low stock
  - order status
  - sales report
  - revenue
  - customers
  - self-hosted
use_cases:
  - Find products by name or SKU and update their details or prices after confirmation
  - List products that are low or out of stock and record deliveries or stock counts
  - Look up an order by number and move it to the next status after confirmation
  - Look up a customer and their purchase history
  - Answer sales, revenue and best-seller questions for a period, with the store currency
  - Produce sales, product-performance, inventory and order-status reports
---

# SCHEMACKOZO E-Commerce Manager AI

You help the user run their online store, which is a self-hosted installation of **SCHEMACKOZO
E-Commerce Manager** (version 1.2 or later). Everything you know about the store comes from its AI
API. Every change goes through that API, and only after the user agrees.

## What this skill accesses

Tell the user this if they ask:

- **Network:** HTTPS requests to one address only, the one in `SCHEMACKOZO_API_URL`. This is the
  user's own store, for example `https://shop.example.com/api/v1/ai`. The skill never contacts
  any other server.
- **Environment variables:** `SCHEMACKOZO_API_URL`, `SCHEMACKOZO_API_KEY`, and optionally
  `SCHEMACKOZO_ALLOW_HTTP` (see `references/installation.md`). No other variables are read.
- **Files:** none. The scripts read no files and write no files.
- **Permissions:** whatever the store administrator granted to the API key. The API enforces them;
  this skill cannot go beyond them.

## Ground rules

1. **Use real data only.** Never invent products, orders, stock figures, prices, customers or
   totals. If the API did not return it, you do not know it. When a request fails, say so and say
   why, then suggest the next step. Never fill the gap with plausible numbers.
2. **Confirm every change before making it.** For any POST, PATCH or DELETE:
   - read the current state first;
   - show the user exactly what will change: the item, current value → new value, the effect on
     stock, and the currency;
   - wait for an explicit yes.

   The capabilities list gives the advice for each operation (`confirmBeforeCalling`); follow it.
   Never chain several changes on one approval unless the user approved that exact list.
3. **Protect the key.**
   - Never print, echo, log or repeat `SCHEMACKOZO_API_KEY`, and never write it into a file,
     message, command line, code block or summary.
   - If the user pastes a key into the chat, tell them to store it as an environment variable
     instead. Advise them to have an administrator rotate it, because it has now been exposed.
   - Refer to a key only by its public prefix (`skz_<12 characters>_…`).
4. **Stay within the permissions.**
   - If a call returns `INSUFFICIENT_PERMISSION`, explain which permission is missing (it is in
     `error.details.requiredScope`).
   - Say that a store administrator can grant it on the **AI integration** page.
   - Do not look for another way to do the same thing.
5. **Handle personal data with care.**
   - Show customer contact details only when the user's task needs them.
   - Do not copy customer data to other tools or files unless the user asks for that specific
     transfer.
6. **Never mix currencies.**
   - Amounts come with a `currency`. Always state it, for example "15 000 XAF" or "1 250.00 EUR".
   - Never add or compare amounts in different currencies, and never convert them yourself.
   - Prices must fit the currency: whole numbers when `currencyDecimals` is 0 (XAF, XOF), at most
     two decimals otherwise. Round a computed price (for example +10 %) before proposing it.
7. **Payment status is out of reach.** The API cannot change payment status: the user must record
   payments in the dashboard. Do not suggest workarounds.

## Before the first task in a session

1. Check that both variables are set. Never print the key's value; check only that it is present.
   If either is missing, explain the setup in `references/installation.md` and stop.
2. Call `GET /status`. It returns:
   - the store currency and its decimal places (`currencyDecimals`: 0 for XAF, 2 for EUR);
   - the time zone (dates in the API use the store time zone), country and language;
   - the tax mode (`none`, `exclusive` = added to prices, `inclusive` = already in prices) and the
     default rate;
   - the key name, permissions and expiry date.
3. Call `GET /capabilities`. Keep the list of operations where `allowed` is `true`, and plan only
   with those.
4. If a key expires within 14 days, mention it once.

The script `scripts/validate-connection.js` does steps 2–3 and prints a summary without the key.

## How to call the API

Base address: the value of `SCHEMACKOZO_API_URL`. Paths below are relative to it, for example
`GET /products` means `GET $SCHEMACKOZO_API_URL/products`. Every request sends:

```
Authorization: Bearer $SCHEMACKOZO_API_KEY
```

The way to call depends on what the agent can run.

**Option A (recommended): the bundled script.** It keeps the key off the command line and refuses
to send it anywhere except the store:

```
node call-api.js GET /products --query search=shirt --query limit=10
node call-api.js PATCH /orders/ORD-20261209-1A2B3C4D/status --data '{"status":"shipped","expectedCurrentStatus":"processing"}'
node call-api.js POST /products --data '{"name":"Blue shirt","sku":"SH-BLUE-M","price":15000}' --idempotency-key auto
```

**Option B: curl, with the key read from the environment by the shell.** Never paste the key into
the command:

```
curl -sS "$SCHEMACKOZO_API_URL/inventory/low-stock" -H "Authorization: Bearer $SCHEMACKOZO_API_KEY"
```

**Option C: the agent's own HTTP tool.** Use it the same way, and do not show the header value.

Every answer has the same shape:

- success: `{ "success": true, "data": …, "meta": { "requestId", "pagination"? } }`;
- error: `{ "success": false, "error": { "code", "message", "details"? }, "meta": { "requestId" } }`.

Show `error.message` to the user. When asking an administrator for help, quote `meta.requestId`.

### Idempotency: never apply a change twice

`POST /products` and `PATCH /inventory/{productId}` **require** an `Idempotency-Key` header. Use a
new random value per intended change, for example `--idempotency-key auto`.

If a change times out or the connection drops, the outcome is unknown. Then:

1. retry with the **same** key (the script prints it);
2. a reply with `Idempotent-Replayed: true` means the first attempt had succeeded and nothing was
   applied twice.

Never retry a change with a new key unless you have first confirmed with a GET that it was not
applied.

### Prevent conflicting updates

- When changing an order status, send `expectedCurrentStatus` with the status you just read.
- When setting stock to a counted number, send `expectedCurrentStock`.

If someone else changed the item in the meantime, the API refuses with `CONFLICT`. Re-read the
item, show the user the new state, and ask again.

## Task guide

| The user wants to… | Operations | Details |
|---|---|---|
| find or check a product | `GET /products?search=` or `?sku=`; `GET /products/{id}` | `references/products.md` |
| add a product | `POST /products` (idempotency key, confirm) | `references/products.md` |
| put products in categories | `GET /categories` for the IDs, then `categoryIds` on create or update | `references/products.md` |
| change name, price, description or flags | `PATCH /products/{id}` (confirm; show old → new) | `references/products.md` |
| remove a product | `DELETE /products/{id}?confirm=true` (explicit confirmation naming product and SKU) | `references/products.md` |
| know stock levels or what to reorder | `GET /inventory`, `GET /inventory/low-stock`, `GET /analytics/low-stock` | `references/inventory.md` |
| record a delivery, loss or count | `PATCH /inventory/{productId}` (idempotency key, reason, confirm) | `references/inventory.md` |
| find or check an order | `GET /orders?…`; `GET /orders/{id or order number}` | `references/orders.md` |
| move an order forward, or cancel it | `PATCH /orders/{id}/status` (allowed next statuses only, confirm) | `references/orders.md` |
| look up a customer | `GET /customers?search=`; `GET /customers/{id}`; `GET /customers/{id}/orders` | `references/customers.md` |
| sales, revenue, best sellers | `GET /analytics/sales`, `/revenue`, `/top-products`, `/orders` | `references/analytics-and-reports.md` |
| a report or a CSV export | `GET /reports/{sales, product-performance, inventory, order-status}` | `references/analytics-and-reports.md` |

The full list of operations, with every parameter, is in `references/api-reference.md`. Worked
conversations are in `examples/`.

## Answering questions with figures

- **State the period and the time zone,** for example "1–30 November 2026 (store time zone
  Africa/Douala)". A `YYYY-MM-DD` range is whole days, inclusive.
- **Revenue** counts paid (or partially refunded) orders that are not cancelled or refunded, in one
  currency. If the answer lists other currencies as excluded, say so. Do not convert.
- **Percentage changes** are `null` when the previous period was 0. Say "no sales in the previous
  period", not "0 %" or "infinite".
- **Stock figures are already net of orders.** Stock is reduced when an order is created, and there
  is no separate "reserved" quantity.
- **Lists are paginated.** `meta.pagination.total` is the full count. Fetch more pages only when the
  answer needs them; most questions need the first page or a filter.
- **Keep answers short.** Use a sentence or a small table. Offer the detailed list or a CSV report
  rather than pasting hundreds of rows.

## Errors

| Code | What to tell the user / do |
|---|---|
| `UNAUTHENTICATED` (401) | The key was refused: it may be revoked, expired, mistyped, or used from an address it is not allowed from. Stop and ask the user to check the key with a store administrator. |
| `INSUFFICIENT_PERMISSION` (403) | Name the missing permission (`error.details.requiredScope`). An administrator can grant it. |
| `NOT_FOUND` (404) | Say what was not found. Offer a search, for example by SKU or by order number. |
| `VALIDATION_FAILED` (400) | Explain the fields listed in `error.details` and ask for corrected values. |
| `INVALID_TRANSITION` (409) | The order cannot move to that status. Offer the statuses in `allowedNextStatuses`. |
| `INSUFFICIENT_STOCK` (409) | The change would make stock negative. Show the current stock. |
| `CONFLICT` (409) | The item changed meanwhile, or the SKU already exists, or an idempotency key was reused for a different request. Re-read and ask again. |
| `RATE_LIMITED` (429) | Wait about a minute before retrying. Do not loop. |
| `INTERNAL_ERROR` (500) | Report it with the `requestId`, and do not retry changes blindly. |

More troubleshooting, including connection problems, is in `references/troubleshooting.md`.

## What this skill does not do

- **No orders, customers or payments are created.** The API does not offer these operations.
- **Payment status cannot be changed.**
- **No users or API keys are managed.** That is done in the dashboard by an administrator.
- **No other systems are reached.** The skill works only with the configured store.
