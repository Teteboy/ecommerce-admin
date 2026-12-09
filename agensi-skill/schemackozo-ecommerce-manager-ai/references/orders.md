# Orders

Permissions: `orders:read`, and `orders:update` to change status. Customer phone numbers and
addresses on orders are included only when the key also has `customers:read`.

## Find orders

`GET /orders` returns orders newest first. Filters:

- `status`: `pending`, `confirmed`, `processing`, `shipped`, `delivered`, `cancelled` or
  `refunded`;
- `paymentStatus`: `pending`, `paid`, `failed`, `refunded` or `partially_refunded`;
- `orderNumber` (exact), `customerId`, and `search` (order number, customer email or name);
- `dateFrom`, `dateTo`: `YYYY-MM-DD` (whole days in the store time zone) or ISO 8601;
- `sortBy=created_at|total|order_number`, `sortOrder`, `page`, `limit` (1–100).

Each order in the list has:

- `id`, `orderNumber`, `status`, `paymentStatus`;
- `currency`, `subtotal`, `tax`, `shipping`, `discount`, `total`;
- `itemCount`, `customer` (id, name, email), `createdAt`, `updatedAt`.

`GET /orders/{id}` accepts the order ID **or** the order number, for example
`ORD-20261209-1A2B3C4D`. It also returns:

- `items`: product ID, name, SKU, quantity, unit price, total;
- `statusHistory`: from, to, payment status, note, time;
- `allowedNextStatuses`: the statuses this order may move to now;
- `taxRate` and `pricesIncludeTax`: the tax applied when the order was created. When
  `pricesIncludeTax` is true, `tax` is the part of the total that is tax, not an amount added on
  top. Both are `null` for orders created before version 1.3;
- addresses and notes. Addresses need `customers:read`.

## Status rules

| From | Can move to |
|---|---|
| `pending` | `confirmed`, `processing`, `cancelled` |
| `confirmed` | `processing`, `cancelled` |
| `processing` | `shipped`, `cancelled` |
| `shipped` | `delivered` |
| `delivered` | `refunded` |
| `cancelled`, `refunded` | nothing (final) |

- **Cancelling** a `pending`, `confirmed` or `processing` order returns its items to stock. The
  response lists them in `stockReturned`.
- **Refunded** marks the order as refunded. It does not return goods to stock: if items came back,
  record them separately with an inventory adjustment of type `return`.
- **Payment status cannot be changed** through this API. If the user wants to record a payment or a
  refund of money, tell them to do it in the store dashboard.

## Change the status

`PATCH /orders/{id}/status` with:

- `status`: the new status;
- `expectedCurrentStatus` (recommended): the status you just read;
- `note` (optional): up to 1000 characters, saved in the order's history.

Before calling:

1. Read the order.
2. Check that the target is in `allowedNextStatuses`.
3. Tell the user the order number, the customer, the total with currency, and the change
   (current → new status). For a cancellation, also say whether stock will be returned.
4. Ask for confirmation. **Always** confirm cancellations and refunds.

```
node call-api.js PATCH /orders/ORD-20261209-1A2B3C4D/status \
  --data '{"status":"shipped","expectedCurrentStatus":"processing","note":"Sent with DHL, tracking 1Z999"}'
```

If the API answers `INVALID_TRANSITION`, explain and offer the allowed statuses. If it answers
`CONFLICT`, someone changed the order meanwhile: re-read it and ask again.

## Things the API does not do

- **No order creation, editing of items or prices, or deletion.** These are done in the dashboard.
- **No payment status changes.**
