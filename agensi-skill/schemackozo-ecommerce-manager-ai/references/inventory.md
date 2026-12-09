# Inventory

Permissions: `inventory:read`, and `inventory:update` to change stock.

## How stock works in this store

- `stockQuantity` is the stock **available**.
  - When an order is created, its quantities are subtracted at once. There is no separate
    "reserved" figure.
  - Cancelling an order that has not shipped (`pending`, `confirmed` or `processing`) puts its
    quantities back automatically.
- Stock can never go below zero. A change that would make it negative is refused with
  `INSUFFICIENT_STOCK`.
- Every change is a recorded movement: type, signed change, resulting balance, reason, and
  reference (for example the order). History is never rewritten.
- A product is `low_stock` when its stock is at or below its own `lowStockThreshold`, and
  `out_of_stock` at 0.

## Read stock

| Need | Call |
|---|---|
| Stock list | `GET /inventory?search=&stockStatus=in_stock\|low_stock\|out_of_stock&page=&limit=` (sorted by name) |
| What needs restocking | `GET /inventory/low-stock`: active products at or below their own threshold, lowest first. Add `threshold=<n>` for "fewer than n units", and `limit` (1–500). |
| Restocking with sales speed | `GET /analytics/low-stock?startDate=&endDate=`: adds units sold in the period and estimated days of cover. Needs `analytics:read`. |
| One product with history | `GET /inventory/{productId}?historyLimit=20`: current stock plus the latest movements. |

When asked "what should I reorder?", prefer `/analytics/low-stock`, because days of cover matter
more than the raw count. Explain how the figure is estimated: units sold in the period ÷ days in
the period. Say so when there were no sales in the period.

## Change stock

`PATCH /inventory/{productId}` needs an `Idempotency-Key` header.

Give **exactly one** of:

- `adjustment`: a signed change, for example `+24` for a delivery, or `-2` for breakage;
- `setTo`: an absolute counted stock (≥ 0). Also send `expectedCurrentStock` with the figure you
  just read, so a concurrent change is detected (`CONFLICT`).

Also:

- `reason` is **required** (3–500 characters). Use the user's words, for example "Delivery from
  supplier, invoice 4411".
- `type` is optional: `stock_in`, `stock_out`, `adjustment`, `return` or `damage`. It is derived
  from the sign when omitted. Set it when the user gives the cause (a return, damage).

Before calling:

1. Read the product's current stock.
2. Tell the user the product (name and SKU), the current stock, the change, and the resulting
   stock.
3. Ask for confirmation.

```
node call-api.js PATCH /inventory/37ff929f-2d57-4234-adeb-94381d2ac2b0 --idempotency-key auto \
  --data '{"adjustment":24,"type":"stock_in","reason":"Delivery from supplier, invoice 4411"}'
```

For a stock count of several products, list them all (current stock → counted stock, with the
difference) and get one confirmation. Then send one request per product with `setTo` and
`expectedCurrentStock`, and report any refusals.

If the request times out, repeat it with the **same** idempotency key. Never repeat it with a new
key before checking the product's history with `GET /inventory/{productId}`.
