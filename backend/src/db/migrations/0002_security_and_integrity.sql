-- 0002_security_and_integrity
-- Stage 2 schema changes. See docs/SECURITY_AUDIT.md and docs/REPOSITORY_AUDIT.md.

-- SEC-05 / SEC-22: session revocation. Incremented on password change, admin reset,
-- deactivation and "log out everywhere"; tokens carrying an older version are rejected.
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP WITH TIME ZONE;

-- SEC-03: accounts must change their password before using the dashboard when
-- (a) an administrator reset it, or (b) it is still the publicly known default seeded by the
-- original createTables.sql (admin123). Existing sessions of those accounts are revoked.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
UPDATE users
   SET must_change_password = true, token_version = token_version + 1
 WHERE password_hash = '$2a$10$cNEw0/kxqcbusRqYtDz.kueuCLM5NpR..pnV3E0Hs69GCFRA49G4C';

-- SEC-18: dedicated, append-only audit log. Never stores secrets.
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('user', 'api_key', 'system', 'anonymous')),
    actor_id UUID,
    actor_label VARCHAR(255),          -- e-mail or key name snapshot, kept if the actor is deleted
    action VARCHAR(100) NOT NULL,      -- e.g. auth.login.success, user.role.changed
    target_type VARCHAR(50),
    target_id VARCHAR(100),
    outcome VARCHAR(20) NOT NULL DEFAULT 'success' CHECK (outcome IN ('success', 'failure', 'denied')),
    request_id VARCHAR(64),
    ip_address INET,
    user_agent VARCHAR(500),
    details JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_audit_log_occurred_at ON audit_log(occurred_at);
CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log(actor_type, actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);

-- The audit log is append-only at the database level.
CREATE OR REPLACE FUNCTION audit_log_block_changes()
RETURNS TRIGGER AS
$BODY$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only';
END;
$BODY$
LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_log_no_update ON audit_log;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_block_changes();

-- BUG-12: users referenced by history can be deleted; history keeps a NULL actor.
ALTER TABLE analytics_events DROP CONSTRAINT IF EXISTS analytics_events_user_id_fkey;
ALTER TABLE analytics_events ADD CONSTRAINT analytics_events_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE inventory_transactions DROP CONSTRAINT IF EXISTS inventory_transactions_created_by_fkey;
ALTER TABLE inventory_transactions ADD CONSTRAINT inventory_transactions_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

-- BUG-10: the ledger stores a signed delta and the resulting balance.
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS balance_after INTEGER;
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS ledger_version INTEGER NOT NULL DEFAULT 1;
-- Rows written before this migration (ledger_version 1) may hold an absolute value for
-- 'adjustment'. New rows use ledger_version 2: quantity is always the signed change.
ALTER TABLE inventory_transactions ALTER COLUMN ledger_version SET DEFAULT 2;
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_created_at ON inventory_transactions(created_at);

-- BUG-22: order status history.
CREATE TABLE IF NOT EXISTS order_status_history (
    id BIGSERIAL PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status VARCHAR(50),
    to_status VARCHAR(50) NOT NULL,
    from_payment_status VARCHAR(50),
    to_payment_status VARCHAR(50),
    changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    note TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_order_status_history_order_id ON order_status_history(order_id);

-- Decision D6: archive instead of destroying referenced records.
ALTER TABLE products ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMP WITH TIME ZONE;

-- BUG-14: persistent application settings (replaces the hard-coded stub).
-- Stage 7 will move business settings to a typed store_settings table.
CREATE TABLE IF NOT EXISTS app_settings (
    key VARCHAR(50) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- DB-04: constraints and indexes.
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_low_stock_threshold_check;
ALTER TABLE products ADD CONSTRAINT products_low_stock_threshold_check CHECK (low_stock_threshold >= 0);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_product_categories_category_id ON product_categories(category_id);
CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON product_images(product_id);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id ON customer_addresses(customer_id);
CREATE INDEX IF NOT EXISTS idx_customers_created_at ON customers(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders(payment_status);
