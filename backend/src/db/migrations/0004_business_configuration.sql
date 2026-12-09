-- 0004 — Business configuration (Stage 7)
--
-- 1. Money columns widened from DECIMAL(10,2) (max 99 999 999.99) to NUMERIC(15,2), so stores
--    selling in currencies such as XAF do not hit the ceiling on order totals or customer
--    lifetime spend (DB-02).
-- 2. Orders record the tax rate and whether prices included tax when the order was created.
-- 3. Tax settings move from the "orders" settings section to a "tax" section with a mode
--    (none / exclusive / inclusive) and a list of rates. An existing rate above 0 keeps working
--    exactly as before: it becomes the default rate in "exclusive" mode (tax added to prices).
-- 4. Defaults inherited from the original customer are removed: customer addresses no longer
--    default to 'Germany', orders no longer default to 'EUR' (the application always sets the
--    currency from the store settings).
-- 5. The six automotive-parts categories seeded for the original customer are removed when they
--    are unchanged and no product uses them. Categories are now managed in the dashboard.
--    (Unique names among sibling categories are enforced by the application, not by an index,
--    so existing installations with duplicate names can still upgrade.)

-- 1. Money columns --------------------------------------------------------------------------
ALTER TABLE products
    ALTER COLUMN price TYPE NUMERIC(15,2),
    ALTER COLUMN compare_price TYPE NUMERIC(15,2),
    ALTER COLUMN cost_price TYPE NUMERIC(15,2);
ALTER TABLE product_variants ALTER COLUMN price_modifier TYPE NUMERIC(15,2);
ALTER TABLE customers ALTER COLUMN total_spent TYPE NUMERIC(15,2);
ALTER TABLE orders
    ALTER COLUMN subtotal TYPE NUMERIC(15,2),
    ALTER COLUMN tax_amount TYPE NUMERIC(15,2),
    ALTER COLUMN shipping_amount TYPE NUMERIC(15,2),
    ALTER COLUMN discount_amount TYPE NUMERIC(15,2),
    ALTER COLUMN total TYPE NUMERIC(15,2);
ALTER TABLE order_items
    ALTER COLUMN price TYPE NUMERIC(15,2),
    ALTER COLUMN total TYPE NUMERIC(15,2);

-- 2. Tax recorded on each order (NULL for orders created before this version) ---------------
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(6,3) CHECK (tax_rate IS NULL OR (tax_rate >= 0 AND tax_rate <= 100)),
    ADD COLUMN IF NOT EXISTS tax_inclusive BOOLEAN;

-- 3. Tax settings ---------------------------------------------------------------------------
INSERT INTO app_settings (key, value, updated_by, updated_at)
SELECT 'tax',
       jsonb_build_object(
         'mode', CASE WHEN COALESCE((value->>'defaultTaxRate')::numeric, 0) > 0 THEN 'exclusive' ELSE 'none' END,
         'label', COALESCE(NULLIF(value->>'taxLabel', ''), 'Tax'),
         'rates', CASE WHEN COALESCE((value->>'defaultTaxRate')::numeric, 0) > 0
                       THEN jsonb_build_array(jsonb_build_object(
                              'name', COALESCE(NULLIF(value->>'taxLabel', ''), 'Tax'),
                              'rate', (value->>'defaultTaxRate')::numeric,
                              'isDefault', true))
                       ELSE '[]'::jsonb END),
       updated_by, CURRENT_TIMESTAMP
FROM app_settings
WHERE key = 'orders'
ON CONFLICT (key) DO NOTHING;
DELETE FROM app_settings WHERE key = 'orders';

-- 4. Defaults from the original customer ----------------------------------------------------
ALTER TABLE customer_addresses ALTER COLUMN country DROP DEFAULT;
ALTER TABLE orders ALTER COLUMN currency DROP DEFAULT;

-- 5. Seeded categories ----------------------------------------------------------------------
DELETE FROM categories c
USING (VALUES
    ('engine-components', 'Engine Components', 'High-performance engine parts and components'),
    ('transmission-parts', 'Transmission Parts', 'Gearboxes, clutches, and transmission components'),
    ('brake-systems', 'Brake Systems', 'Brake pads, rotors, and braking systems'),
    ('suspension-components', 'Suspension Components', 'Springs, shocks, and suspension parts'),
    ('electrical-systems', 'Electrical Systems', 'Batteries, alternators, and electrical components'),
    ('hydraulic-parts', 'Hydraulic Parts', 'Pumps, valves, and hydraulic components')
) AS seed(slug, name, description)
WHERE c.slug = seed.slug
  AND c.name = seed.name
  AND c.description = seed.description
  AND c.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.category_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM categories child WHERE child.parent_id = c.id);
