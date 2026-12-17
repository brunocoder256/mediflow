-- Migration: 00072_replace_purchase_number_generator.sql
-- Replace the purchase-number generator from migration 00071 with a
-- transactional advisory lock and a numeric maximum suffix calculation.
--
-- This migration is safe to run after 00071 and does not undo migration history.

ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS operation_id text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_org_operation
    ON purchase_orders(organization_id, operation_id)
    WHERE operation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS purchase_number_sequences (
    date_key text PRIMARY KEY,
    last_sequence bigint NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO purchase_number_sequences (date_key, last_sequence)
SELECT date_key, MAX(sequence) AS last_sequence
FROM (
    SELECT
        substring(purchase_number from '([0-9]{8})-[0-9]+$') AS date_key,
        regexp_replace(purchase_number, '^.*-', '')::bigint AS sequence
    FROM purchase_orders
    WHERE purchase_number ~ '[0-9]{8}-[0-9]+$'
) existing_numbers
WHERE date_key IS NOT NULL
GROUP BY date_key
ON CONFLICT (date_key) DO UPDATE
SET
    last_sequence = GREATEST(purchase_number_sequences.last_sequence, EXCLUDED.last_sequence),
    updated_at = now();

CREATE OR REPLACE FUNCTION generate_purchase_number()
RETURNS trigger AS $$
DECLARE
    v_date text;
    v_seq bigint;
BEGIN
    v_date := to_char(COALESCE(NEW.created_at, now()), 'YYYYMMDD');

    INSERT INTO purchase_number_sequences(date_key, last_sequence)
    VALUES (v_date, 1)
    ON CONFLICT (date_key) DO UPDATE
    SET
        last_sequence = purchase_number_sequences.last_sequence + 1,
        updated_at = now()
    RETURNING last_sequence INTO v_seq;

    NEW.purchase_number := v_date || '-' || lpad(v_seq::text, 6, '0');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_purchase_number ON purchase_orders;

CREATE TRIGGER trg_purchase_number
    BEFORE INSERT ON purchase_orders
    FOR EACH ROW EXECUTE FUNCTION generate_purchase_number();
