# Customers

Permission: `customers:read`. The API can read customers but cannot create, change or delete them.

## Calls

- `GET /customers?search=<name, email or company>&page=&limit=` returns a list. Each entry has:
  - `id`, `email`, `firstName`, `lastName`, `phone`, `company`, `acceptsMarketing`;
  - `orderCount`, and `totalSpent` with `currency`. Only paid orders in the store currency count
    toward `totalSpent`;
  - `lastOrderAt`, `createdAt`.
- `GET /customers/{id}` returns one customer with addresses and order totals.
- `GET /customers/{id}/orders?page=&limit=` returns the customer's orders, newest first. It needs
  `orders:read` as well.

## Handling personal data

- Customer records contain personal data: names, email addresses, phone numbers and addresses. Use
  them only for the task the user asked for.
- Do not show phone numbers or addresses unless the task needs them, for example to check a
  delivery address.
- Do not copy customer lists into other tools, files or messages unless the user explicitly asks
  for that transfer and it is their decision to make.
- `acceptsMarketing` tells you whether the customer agreed to receive marketing. Do not suggest
  marketing to customers for whom it is `false`.
- For questions about many customers ("who are my best customers?"), answer with the minimum
  needed: name and total, in the store currency.
