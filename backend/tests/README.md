# Backend tests

Jest + Supertest against a **disposable** PostgreSQL database. The suite drops and recreates the
`public` schema of the test database on every run, so it refuses to run unless the database name
ends in `_test`.

```bash
# once: create an empty database for tests
createdb ecommerce_test

# every run
export TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/ecommerce_test
npm test
```

| File | Covers |
|---|---|
| `config.test.ts` | Start-up refuses missing/weak secrets and missing database settings |
| `routes-protection.test.ts` | Every registered route except health and login requires a session; JWT expiry, algorithm, revocation |
| `auth.test.ts` | Generic login errors, audit of logins, forced password change, password policy, login rate limit |
| `users.test.ts` | Role hierarchy, last super admin, user update and deletion |
| `products.test.ts` | SQL-injection regression, detail endpoint, slugs, stock ledger, archive-on-delete |
| `orders.test.ts` | Transactional creation, stock reservation, concurrency, tax/currency, status machine, restock |
| `inventory.test.ts` | Validation, no clamping, signed ledger, concurrent adjustments |
| `analytics.test.ts` | Revenue definition, inclusive dates, currency isolation, real growth figures |
| `uploads.test.ts` | Path traversal, magic-byte checks, allowed types, headers |
| `realtime.test.ts` | Socket authentication and room-scoped events |
| `settings-customers.test.ts` | Persistent settings, stub endpoints, customer anonymisation, error format, body limit |
| `logging.test.ts` | No `console.*`, redaction, no secrets in request logs |
