# Authentication and permissions

## The API key

- Format: `skz_` + 12 characters (public prefix) + `_` + 43 characters (secret), 61 characters in
  total. The prefix identifies the key in the dashboard and in the activity log. The full key is a
  secret.
- Send it on every request: `Authorization: Bearer <key>`. The `X-API-Key: <key>` header is also
  accepted.
- The store keeps only a fingerprint of the key and cannot show it again.
- Dashboard sign-in tokens are **not** accepted by the AI API, and API keys are not accepted by the
  dashboard.

## Permissions (scopes)

Each key carries a set of permissions. `GET /status` lists them, and `GET /capabilities` marks every
operation as allowed or not.

| Permission | Allows |
|---|---|
| `products:read` | List and read products (without cost prices). |
| `products:read_cost` | Also see cost prices and margins. |
| `products:create` | Create products. |
| `products:update` | Change product details (not stock). |
| `products:delete` | Archive or delete products (confirmation required). |
| `orders:read` | List and read orders. Phone numbers and addresses also need `customers:read`. |
| `orders:update` | Change order status (not payment status). |
| `customers:read` | Read customer records and purchase history. |
| `inventory:read` | Read stock levels, low-stock lists and stock history. |
| `inventory:update` | Adjust stock with a reason. |
| `analytics:read` | Read sales, revenue, order and product analytics. |
| `reports:read` | Generate sales, product-performance, inventory and order-status reports. |

### Typical sets

| The agent should… | Permissions |
|---|---|
| answer questions only | `products:read`, `orders:read`, `inventory:read`, `analytics:read`, `reports:read` |
| also maintain the catalogue | add `products:create`, `products:update`, `inventory:update` |
| process orders | `orders:read`, `orders:update`, `customers:read`, `products:read`, `inventory:read` |
| remove products | add `products:delete` (each deletion still needs the user's confirmation) |
| discuss margins | add `products:read_cost` |

## Other limits the store may set

- **Expiry date:** after it, every request returns `UNAUTHENTICATED`.
- **IP allow-list:** the key works only from the listed addresses or ranges. From anywhere else,
  every request returns `UNAUTHENTICATED`.
- **Rate limit:** a set number of requests per minute per key, 120 by default. Every response
  carries `RateLimit` headers. Beyond the limit, the API answers `RATE_LIMITED` (429).

## What the store records

The store's activity log records:

- every change made with a key;
- every refused attempt (wrong key, wrong address, missing permission);
- the creation, rotation and revocation of keys.

Administrators see it on the AI integration page, under **Activity**.
