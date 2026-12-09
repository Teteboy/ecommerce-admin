# Example: catalogue changes and a missing permission

The figures below are illustrative.

---

**User:** Raise all the shirts by 10 %.

**Agent's call:** `GET /products?search=shirt&limit=100`. It returns 4 products.

**Agent:**

> These 4 products match "shirt". New prices are rounded to whole francs:
>
> | Product | SKU | Price now | New price |
> |---|---|---|---|
> | Blue shirt (M) | SH-BLUE-M | 15 000 XAF | 16 500 XAF |
> | Blue shirt (L) | SH-BLUE-L | 15 000 XAF | 16 500 XAF |
> | White shirt (M) | SH-WHT-M | 14 000 XAF | 15 400 XAF |
> | Shirt hanger | ACC-HANG | 500 XAF | 550 XAF |
>
> "Shirt hanger" is an accessory. Should it be included? Reply "all four", "only the three shirts",
> or adjust the list.

**User:** Only the three shirts.

The agent sends three requests, one per product:

```
PATCH /products/{id}
{"price": 16500}
```

**Agent:**

> Updated: Blue shirt (M) 16 500 XAF, Blue shirt (L) 16 500 XAF, White shirt (M) 15 400 XAF.
> Shirt hanger is unchanged.

---

**User:** Delete the white shirt.

Suppose this key does not have `products:delete`. The agent sees this in `GET /capabilities`, or
from the error.

**Agent:**

> I can't remove products with the API key I'm using: it doesn't have the `products:delete`
> permission. A store administrator can grant it on the **AI integration** page of the dashboard,
> or remove the product there.
>
> If you only want it hidden from sale, I can set it to inactive instead. Do you want that?

**User:** Yes, make it inactive.

**Agent:**

> White shirt (M) (SH-WHT-M): available for sale **yes → no**. Confirm?

**User:** Confirm.

**Agent's call:**

```
PATCH /products/{id}
{"isActive": false}
```

**Agent:**

> White shirt (M) is now inactive. It stays in the catalogue and in past orders.

---

## Points to notice

- The search matched more than intended. The agent showed the matches and asked, instead of
  guessing.
- One confirmation covered an exact, listed set of changes.
- When a permission was missing, the agent said so and offered an alternative the user could
  accept or refuse. It did not use another operation to get the same effect without asking.
