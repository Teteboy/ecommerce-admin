# Analytics and reports

Permissions: `analytics:read` for `/analytics/*`, and `reports:read` for `/reports/*`.

## Shared rules

- **Periods:** `startDate` and `endDate` are `YYYY-MM-DD`, whole days in the **store time zone**,
  both inclusive.
  - Default: the last 30 days, that is today and the 29 days before.
  - Turn the user's words into dates using the store time zone from `GET /status`. "This month" is
    the 1st to today, and "last month" is the whole previous month.
  - Repeat the dates in your answer.
- **Revenue** means orders whose payment status is `paid` or `partially_refunded` and whose status
  is not `cancelled` or `refunded`. It is the sum of order totals, so it **includes tax**; the tax
  part is reported separately as `tax`. For revenue before tax, subtract `tax` from `revenue`.
- **One currency at a time.** The default is the store currency; pass `currency=EUR` to analyse
  another one.
  - Amounts in other currencies are never converted. They are listed in `excludedCurrencies`, and
    you should mention them.
  - Never add amounts across currencies.
- **Percentage changes are `null`** when the previous value was 0. Say "no sales in the previous
  period", not 0 % or "infinite".

## Calls

| Question | Call | Main fields |
|---|---|---|
| How are sales going? | `GET /analytics/sales?startDate&endDate&groupBy=day\|week\|month&currency` | `revenue`, `revenueOrders`, `orders`, `averageOrderValue`, `tax`, `uniqueCustomers`, `series[]`, `excludedCurrencies` |
| Better or worse than before? | `GET /analytics/revenue?startDate&endDate&currency` | `current` and `previous` (same length, immediately before), each with `revenue`, `paidOrders`, `averageOrderValue`, `tax`; `change.*Percent` |
| Order counts | `GET /analytics/orders?startDate&endDate` | counts by status and by payment status, for all currencies |
| Best sellers | `GET /analytics/top-products?startDate&endDate&by=revenue\|quantity&limit&currency` | ranked products with units and revenue |
| What to reorder | `GET /analytics/low-stock?startDate&endDate&threshold` | low or out-of-stock products, units sold in the period, estimated days of cover |

## Reports

`GET /reports/{type}` with `type` one of:

- `sales`, which also accepts `period=daily` (last 30 days), `weekly` (12 weeks) or `monthly`
  (12 months);
- `product-performance`;
- `inventory`;
- `order-status`.

Also accepted: `startDate`, `endDate`, and `format=json|csv`.

The JSON answer contains `title`, `period`, `currency`, `columns`, `rows`, `summary`, `notes` and
`generatedAt`.

- Summarise the `summary` and the most important rows.
- Mention the `notes`, which explain exclusions.
- Offer the full table.

`format=csv` returns a CSV file, which the user can open in a spreadsheet. With the script:

```
node call-api.js GET /reports/product-performance --query format=csv --query startDate=2026-11-01 --query endDate=2026-11-30 --raw
```

Save it to a file only if the user asks. It may contain business data they consider confidential.

## Presenting figures

- Always say the currency and the period.
- Round the way the currency is shown, for example XAF without decimals and EUR with 2.
- When a number looks surprising (a large drop, zero sales), say what it is based on before
  interpreting it: the period, the orders counted, the excluded currencies.
- Do not forecast or extrapolate unless asked. If asked, say clearly that it is an estimate and how
  it was calculated.
