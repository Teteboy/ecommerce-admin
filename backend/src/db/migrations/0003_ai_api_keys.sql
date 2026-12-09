-- 0003_ai_api_keys
-- Stage 3: credentials and request bookkeeping for the AI integration API (/api/v1/ai).

-- API keys. The full key is shown once at creation and never stored: only its SHA-256 hash.
-- Keys carry 256 bits of randomness, so a fast hash is appropriate (no password-style stretching needed).
CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    prefix VARCHAR(16) NOT NULL UNIQUE,          -- public identifier shown in the dashboard and logs
    key_hash CHAR(64) NOT NULL,                  -- hex SHA-256 of the full key
    scopes TEXT[] NOT NULL CHECK (cardinality(scopes) > 0),
    allowed_ips TEXT[],                          -- optional IP/CIDR allow-list; NULL = any address
    expires_at TIMESTAMP WITH TIME ZONE,         -- NULL = no expiry
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    revoked_reason VARCHAR(200),
    rotated_from UUID REFERENCES api_keys(id) ON DELETE SET NULL,
    last_used_at TIMESTAMP WITH TIME ZONE,
    last_used_ip INET,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_api_keys_active ON api_keys(revoked_at, expires_at);

-- Idempotency: a retried write with the same Idempotency-Key returns the first response instead of
-- creating a second record. Entries expire after 24 hours.
CREATE TABLE IF NOT EXISTS idempotency_keys (
    api_key_id UUID NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(255) NOT NULL,
    request_hash CHAR(64) NOT NULL,              -- method + path + body; a different request with the same key is refused
    status VARCHAR(20) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
    response_status INTEGER,
    response_body JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (api_key_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at ON idempotency_keys(created_at);

-- Search on names/SKUs/e-mails used by agents ("find the product called …") — PERF-03.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON products USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_sku_trgm ON products USING gin (sku gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_email_trgm ON customers USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orders_number_trgm ON orders USING gin (order_number gin_trgm_ops);
