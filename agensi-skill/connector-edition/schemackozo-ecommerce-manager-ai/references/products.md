# Products

Permissions: `products:read` to read, `products:create`, `products:update` and `products:delete` to
change, and `products:read_cost` to see cost prices.

## Find products

- `GET /products?search=<text>` finds the text in the name, description or SKU (case-insensitive).
- `GET /products?sku=<SKU>` finds an exact SKU.
- Filters:
  - `status=active|inactive`;
  - `minPrice`, `maxPrice`;
  - `stockBelow=<n>` (stock strictly below n);
  - `category=<category id>`;
  - `includeArchived=true`.
- Sorting: `sortBy=name|price|created_at|stock_quantity|sku`, `sortOrder=asc|desc`.
- Pages: `page`, `limit` (1–100, default 20). `meta.pagination.total` is the full count.

Each product has:

- `id`, `name`, `sku`, `slug`, `shortDescription`, `description`;
- `price`, `compareAtPrice`, `costPrice`, and `currency`. `costPrice` is `null` without
  `products:read_cost`. The `currency` is the store currency;
- `stockQuantity`, `lowStockThreshold`, and `stockStatus` (`in_stock`, `low_stock` or
  `out_of_stock`);
- `isActive`, `isFeatured`, `archived`, `tags`, `categories`, `imageUrl`, `createdAt`,
  `updatedAt`.

`GET /products/{id}` returns one product, with its categories and image URLs.

When the user names a product loosely ("the blue shirt"), search first. If several products match,
show them (name, SKU, price, stock) and ask which one is meant. Never pick one silently.

## Categories

`GET /categories` lists the active categories: `id`, `name`, `slug`, `parentId` (for
sub-categories) and `productCount`. Use the IDs in `categoryIds` when creating or updating a product.
Categories are created and organised by staff in the dashboard (**Categories**); the API does not
change them. If the user names a category that does not exist, say so and suggest creating it in the
dashboard.

## Prices and the store currency

Prices are in the store currency (`GET /status` → `store.currency`). They may not have more decimal
places than the currency (`store.currencyDecimals`): XAF and XOF prices are whole numbers, EUR and
USD prices have at most two decimals. A price like 1 500.50 XAF is refused with `VALIDATION_FAILED`.

## Create a product

`POST /products` needs an `Idempotency-Key` header.

**Required fields:**

- `name` (1–255 characters);
- `sku` (unique, 1–100 characters);
- `price` (≥ 0, in the store currency).

**Optional fields:**

- `compareAtPrice`, `costPrice`;
- `shortDescription` (up to 500 characters), `description` (up to 20 000 characters);
- `categoryIds` (IDs from `GET /categories`), `tags` (up to 50);
- `lowStockThreshold` (default: the store's own default), `isActive` (default true), `isFeatured`;
- `initialStock` (≥ 0). It is recorded as the product's first stock movement.

Before calling:

1. Show name, SKU, price with currency, and initial stock.
2. Ask for confirmation.
3. If the SKU is already in use, the API answers `CONFLICT`. Search for the existing product and
   ask the user what to do.

```
node call-api.js POST /products --idempotency-key auto \
  --data '{"name":"Blue shirt (M)","sku":"SH-BLUE-M","price":15000,"initialStock":20,"lowStockThreshold":5}'
```

## Change product details

`PATCH /products/{id}`: send only the fields that change.

- Stock is **not** changed here. Use `PATCH /inventory/{productId}` (see `inventory.md`).
- Show `old → new` for every field and ask for confirmation. This is especially important for
  prices. For a percentage change, show the resulting amount, rounded the way the store currency
  is shown (XAF has no decimals).
- For changes to many products, list every product with its old and new value, and get one
  confirmation for that exact list. Then update them one by one and report each result.

## Remove a product

`DELETE /products/{id}?confirm=true`

- Ask for explicit confirmation naming the product and its SKU. Add `confirm=true` only after the
  user has said yes.
- If the product appears in any order, it is **archived** (hidden and inactive) so order history
  stays correct. Otherwise it is **deleted**.
- The response field `result` says which happened (`archived` or `deleted`). Tell the user which
  one it was.
- Archived products still appear with `includeArchived=true`.
