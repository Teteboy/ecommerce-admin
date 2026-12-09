# Example: stock questions and a delivery

The figures below are illustrative. In a real session every number comes from the API.

---

**User:** What's running low?

**Agent's calls:**

1. `GET /status` (once per session). The store currency is XAF and the time zone Africa/Douala.
2. `GET /analytics/low-stock`. It covers the last 30 days by default.

**Agent:**

> Four products are at or below their restocking threshold (sales over 10 Nov – 9 Dec, store time):
>
> | Product | SKU | Stock | Sold in 30 days | Days of cover |
> |---|---|---|---|---|
> | Premium Rice 5 kg | RICE-5KG | 3 | 41 | about 2 |
> | Palm oil 1 L | OIL-1L | 0 | 18 | out of stock |
> | Sugar 1 kg | SUG-1KG | 6 | 12 | about 15 |
> | Tomato paste 400 g | TOM-400 | 8 | 2 | about 120 |
>
> Days of cover = stock ÷ average daily sales over the period. Rice and palm oil are urgent.

---

**User:** 24 bags of rice just arrived, invoice 4411.

**Agent's calls:**

1. `GET /products?sku=RICE-5KG` finds the product ID.
2. `GET /inventory/{productId}?historyLimit=3` checks the current stock.

**Agent:**

> I'll record this delivery:
>
> - Premium Rice 5 kg (RICE-5KG): **3 → 27** (+24)
> - Type: stock in. Reason: "Delivery, invoice 4411"
>
> Shall I record it?

**User:** yes

**Agent's call:**

```
PATCH /inventory/{productId}
Idempotency-Key: <new random value>
{"adjustment": 24, "type": "stock_in", "reason": "Delivery, invoice 4411"}
```

**Agent:**

> Done. Premium Rice 5 kg is now at 27 units. That is about 20 days of cover at the current sales
> rate.

---

## Points to notice

- The agent read the stock before proposing the change, and showed old → new.
- It waited for "yes" before writing.
- It used a new idempotency key for this delivery. If the call had timed out, it would have
  retried with the **same** key.
- The reason uses the user's own words, so the stock history explains itself.
