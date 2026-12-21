ALTER TABLE goods_receipts ADD COLUMN IF NOT EXISTS operation_id text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_goods_receipts_org_operation
  ON goods_receipts(organization_id, operation_id)
  WHERE operation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_goods_receipts_operation
  ON goods_receipts(operation_id);

CREATE OR REPLACE FUNCTION receive_purchase(
  p_purchase_order_id uuid,
  p_items jsonb,
  p_operation_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile_id uuid;
  v_org_id uuid;
  v_operation_id text := NULLIF(BTRIM(p_operation_id), '');
  v_po purchase_orders%ROWTYPE;
  v_updated_po purchase_orders%ROWTYPE;
  v_pi purchase_items%ROWTYPE;
  v_batch product_batches%ROWTYPE;
  v_grn goods_receipts%ROWTYPE;
  v_existing_grn goods_receipts%ROWTYPE;
  v_item jsonb;
  v_ord integer;
  v_idx integer;
  v_group_idx integer;
  v_raw text;
  v_purchase_item_id uuid;
  v_product_id uuid;
  v_supplier_id uuid;
  v_quantity integer;
  v_unit_cost numeric;
  v_selling_price numeric;
  v_batch_number text;
  v_batch_key text;
  v_expiry_date date;
  v_manufacturing_date date;
  v_expiry_raw text;
  v_selling_raw text;
  v_supplier_raw text;
  v_key text;
  v_current_received numeric;
  v_ordered numeric;
  v_target_total numeric;
  v_all_received boolean;
  v_any_received boolean;
  v_new_status text;
  v_total_quantity numeric := 0;
  v_total_value numeric := 0;
  v_is_new boolean;
  v_default_cost numeric;
  v_default_selling numeric;
  v_purchase_item_ids uuid[] := '{}'::uuid[];
  v_batch_ids uuid[] := '{}'::uuid[];
  v_product_ids uuid[] := '{}'::uuid[];
  v_supplier_ids uuid[] := '{}'::uuid[];
  v_quantities integer[] := '{}'::integer[];
  v_unit_costs numeric[] := '{}'::numeric[];
  v_selling_prices numeric[] := '{}'::numeric[];
  v_batch_numbers text[] := '{}'::text[];
  v_batch_keys text[] := '{}'::text[];
  v_expiry_dates date[] := '{}'::date[];
  v_manufacturing_dates date[] := '{}'::date[];
  v_requested_by_item numeric[] := '{}'::numeric[];
  v_group_index_by_line integer[] := '{}'::integer[];
  v_variances jsonb[] := '{}'::jsonb[];
  v_batches jsonb[] := '{}'::jsonb[];
  v_new_batch_flags boolean[] := '{}'::boolean[];
  v_batches_json jsonb;
  v_variances_json jsonb;
  v_result jsonb;
BEGIN
  SELECT p.id, p.organization_id INTO v_profile_id, v_org_id
  FROM profiles p
  JOIN organizations o ON o.id = p.organization_id
  WHERE p.auth_user_id = auth.uid()
    AND p.is_active = true
    AND COALESCE(p.status, 'active') NOT IN ('inactive', 'suspended', 'locked')
    AND o.status = 'active'
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT (
    COALESCE(has_permission_in_org('purchases.receive', v_org_id), false)
    OR COALESCE(has_permission_in_org('inventory.receive', v_org_id), false)
  ) THEN
    RAISE EXCEPTION 'Forbidden: missing permission purchases.receive';
  END IF;

  IF p_purchase_order_id IS NULL THEN
    RAISE EXCEPTION 'Purchase order not found';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'No items to receive';
  END IF;

  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No items to receive';
  END IF;

  IF v_operation_id IS NOT NULL AND length(v_operation_id) > 100 THEN
    RAISE EXCEPTION 'operation_id is too long';
  END IF;

  IF v_operation_id IS NOT NULL THEN
    SELECT * INTO v_existing_grn
    FROM goods_receipts
    WHERE organization_id = v_org_id AND operation_id = v_operation_id
    FOR UPDATE;

    IF FOUND THEN
      IF v_existing_grn.purchase_order_id IS DISTINCT FROM p_purchase_order_id THEN
        RAISE EXCEPTION 'Operation id already used for a different purchase';
      END IF;

      SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY gi.created_at), '[]'::jsonb)
      INTO v_batches_json
      FROM goods_receipt_items gi
      JOIN product_batches b ON b.id = gi.batch_id
      WHERE gi.goods_receipt_id = v_existing_grn.id;

      SELECT * INTO v_updated_po FROM purchase_orders WHERE id = p_purchase_order_id;

      RETURN jsonb_build_object(
        'purchase', to_jsonb(v_updated_po),
        'grn', to_jsonb(v_existing_grn),
        'batches', v_batches_json,
        'variances', '[]'::jsonb,
        'duplicate', true
      );
    END IF;
  END IF;

  SELECT * INTO v_po
  FROM purchase_orders
  WHERE id = p_purchase_order_id AND organization_id = v_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase order not found';
  END IF;

  IF NOT COALESCE(user_has_branch_access(v_po.branch_id), false) THEN
    RAISE EXCEPTION 'Unauthorized branch access';
  END IF;

  IF NOT COALESCE(branch_is_active(v_po.branch_id), false) THEN
    RAISE EXCEPTION 'Branch is inactive';
  END IF;

  IF v_po.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Cannot receive cancelled purchase';
  END IF;

  IF v_po.status = 'RECEIVED' THEN
    RAISE EXCEPTION 'Purchase already fully received';
  END IF;

  FOR v_item, v_ord IN
    SELECT value, ordinality
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(value, ordinality)
    ORDER BY ordinality
  LOOP
    v_raw := NULLIF(BTRIM(COALESCE(v_item->>'purchase_item_id', '')), '');
    IF v_raw IS NULL OR v_raw !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'Invalid purchase_item_id %', COALESCE(v_raw, '');
    END IF;
    v_purchase_item_id := v_raw::uuid;

    v_raw := NULLIF(BTRIM(COALESCE(v_item->>'product_id', '')), '');
    IF v_raw IS NULL OR v_raw !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'Invalid product_id %', COALESCE(v_raw, '');
    END IF;
    v_product_id := v_raw::uuid;

    SELECT * INTO v_pi
    FROM purchase_items
    WHERE id = v_purchase_item_id AND purchase_order_id = p_purchase_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid purchase_item_id %', v_purchase_item_id;
    END IF;

    IF v_pi.product_id IS DISTINCT FROM v_product_id THEN
      RAISE EXCEPTION 'Product mismatch for item %', v_purchase_item_id;
    END IF;

    v_raw := NULLIF(BTRIM(COALESCE(v_item->>'quantity_received', '')), '');
    IF v_raw IS NULL OR v_raw !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Invalid quantity for %', COALESCE(NULLIF(BTRIM(v_item->>'batch_number'), ''), '');
    END IF;
    v_quantity := v_raw::integer;
    IF v_quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity for %', COALESCE(NULLIF(BTRIM(v_item->>'batch_number'), ''), '');
    END IF;

    v_batch_number := BTRIM(COALESCE(v_item->>'batch_number', ''));
    IF v_batch_number = '' THEN
      RAISE EXCEPTION 'Batch number required';
    END IF;
    IF length(v_batch_number) > 50 THEN
      RAISE EXCEPTION 'Batch number too long';
    END IF;

    v_batch_key := v_product_id::text || '|' || v_batch_number;
    IF v_batch_key = ANY(v_batch_keys) THEN
      RAISE EXCEPTION 'Duplicate batch % in this receipt. Use a different batch number.', v_batch_number;
    END IF;

    v_expiry_raw := NULLIF(BTRIM(COALESCE(v_item->>'expiry_date', '')), '');
    IF v_expiry_raw IS NULL THEN
      RAISE EXCEPTION 'Expiry required for batch %', v_batch_number;
    END IF;

    BEGIN
      v_expiry_date := v_expiry_raw::date;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Invalid expiry date for batch %', v_batch_number;
    END;

    IF v_expiry_date <= CURRENT_DATE THEN
      RAISE EXCEPTION 'Batch % is already expired (%)', v_batch_number, v_expiry_date;
    END IF;

    IF (v_expiry_date - CURRENT_DATE) < 30 THEN
      v_variances := array_append(v_variances, jsonb_build_object(
        'batch', v_batch_number,
        'warning', format('Short-dated: expires in %s days', v_expiry_date - CURRENT_DATE),
        'expiry_date', v_expiry_date
      ));
    END IF;

    v_manufacturing_date := NULL;
    IF NULLIF(BTRIM(COALESCE(v_item->>'manufacturing_date', '')), '') IS NOT NULL THEN
      BEGIN
        v_manufacturing_date := (v_item->>'manufacturing_date')::date;
      EXCEPTION WHEN OTHERS THEN
        v_manufacturing_date := NULL;
      END;
      IF v_manufacturing_date >= v_expiry_date THEN
        v_manufacturing_date := NULL;
      END IF;
    END IF;

    v_raw := NULLIF(BTRIM(COALESCE(v_item->>'unit_cost', '')), '');
    IF v_raw IS NULL OR v_raw !~ '^-?[0-9]+([.][0-9]+)?$' THEN
      RAISE EXCEPTION 'Invalid unit_cost for %', v_batch_number;
    END IF;
    v_unit_cost := v_raw::numeric;
    IF v_unit_cost < 0 THEN
      RAISE EXCEPTION 'Invalid unit_cost for %', v_batch_number;
    END IF;

    v_selling_raw := NULLIF(BTRIM(COALESCE(v_item->>'selling_price', '')), '');
    IF v_selling_raw IS NULL THEN
      v_selling_price := ROUND(v_unit_cost * 1.5, 2);
    ELSIF v_selling_raw !~ '^-?[0-9]+([.][0-9]+)?$' THEN
      RAISE EXCEPTION 'Invalid selling_price for %', v_batch_number;
    ELSE
      v_selling_price := v_selling_raw::numeric;
    END IF;

    v_supplier_raw := NULLIF(BTRIM(COALESCE(v_item->>'supplier_id', '')), '');
    IF v_supplier_raw IS NULL THEN
      v_supplier_id := v_po.supplier_id;
    ELSIF v_supplier_raw !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'Invalid supplier_id for %', v_batch_number;
    ELSE
      v_supplier_id := v_supplier_raw::uuid;
    END IF;

    v_group_idx := array_position(v_purchase_item_ids, v_purchase_item_id);
    v_purchase_item_ids := array_append(v_purchase_item_ids, v_purchase_item_id);
    v_product_ids := array_append(v_product_ids, v_product_id);
    v_supplier_ids := array_append(v_supplier_ids, v_supplier_id);
    v_quantities := array_append(v_quantities, v_quantity);
    v_unit_costs := array_append(v_unit_costs, v_unit_cost);
    v_selling_prices := array_append(v_selling_prices, v_selling_price);
    v_batch_numbers := array_append(v_batch_numbers, v_batch_number);
    v_batch_keys := array_append(v_batch_keys, v_batch_key);
    v_expiry_dates := array_append(v_expiry_dates, v_expiry_date);
    v_manufacturing_dates := array_append(v_manufacturing_dates, v_manufacturing_date);

    IF v_group_idx IS NULL THEN
      v_requested_by_item := array_append(v_requested_by_item, v_quantity);
      v_group_idx := array_length(v_requested_by_item, 1);
    ELSE
      v_requested_by_item[v_group_idx] := COALESCE(v_requested_by_item[v_group_idx], 0) + v_quantity;
    END IF;
    v_group_index_by_line := array_append(v_group_index_by_line, v_group_idx);

    v_total_quantity := v_total_quantity + v_quantity;
    v_total_value := v_total_value + v_quantity * v_unit_cost;
  END LOOP;

  FOR v_idx IN 1..array_length(v_purchase_item_ids, 1) LOOP
    IF array_position(v_purchase_item_ids, v_purchase_item_ids[v_idx]) <> v_idx THEN
      CONTINUE;
    END IF;

    SELECT quantity_received, quantity_ordered INTO v_current_received, v_ordered
    FROM purchase_items
    WHERE id = v_purchase_item_ids[v_idx];

    v_group_idx := v_group_index_by_line[v_idx];
    v_target_total := COALESCE(v_current_received, 0) + v_requested_by_item[v_group_idx];
    IF v_target_total > v_ordered THEN
      v_variances := array_append(v_variances, jsonb_build_object(
        'purchase_item_id', v_purchase_item_ids[v_idx],
        'over_received', v_target_total - v_ordered,
        'ordered', v_ordered,
        'will_receive_total', v_target_total,
        'warning', format('Over-receiving by %s', v_target_total - v_ordered)
      ));
    END IF;
    v_requested_by_item[v_group_idx] := v_target_total;
  END LOOP;

  BEGIN
    INSERT INTO goods_receipts (
      organization_id, branch_id, purchase_order_id, status, received_by,
      received_at, notes, total_quantity, total_value, operation_id
    )
    VALUES (
      v_org_id, v_po.branch_id, p_purchase_order_id, 'RECEIVED', v_profile_id,
      now(),
      format('GRN for PO %s%s', v_po.purchase_number, CASE WHEN v_operation_id IS NULL THEN '' ELSE format(' operation %s', v_operation_id) END),
      v_total_quantity::integer, v_total_value, v_operation_id
    )
    RETURNING * INTO v_grn;
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM LIKE '%uq_goods_receipts_org_operation%' AND v_operation_id IS NOT NULL THEN
      SELECT * INTO v_existing_grn
      FROM goods_receipts
      WHERE organization_id = v_org_id AND operation_id = v_operation_id
      FOR UPDATE;

      IF FOUND THEN
        IF v_existing_grn.purchase_order_id IS DISTINCT FROM p_purchase_order_id THEN
          RAISE EXCEPTION 'Operation id already used for a different purchase';
        END IF;

        SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY gi.created_at), '[]'::jsonb)
        INTO v_batches_json
        FROM goods_receipt_items gi
        JOIN product_batches b ON b.id = gi.batch_id
        WHERE gi.goods_receipt_id = v_existing_grn.id;

        SELECT * INTO v_updated_po FROM purchase_orders WHERE id = p_purchase_order_id;

        RETURN jsonb_build_object(
          'purchase', to_jsonb(v_updated_po),
          'grn', to_jsonb(v_existing_grn),
          'batches', v_batches_json,
          'variances', '[]'::jsonb,
          'duplicate', true
        );
      END IF;
    END IF;
    RAISE;
  END;

  FOR v_idx IN 1..array_length(v_purchase_item_ids, 1) LOOP
    SELECT * INTO v_batch
    FROM product_batches
    WHERE branch_id = v_po.branch_id
      AND product_id = v_product_ids[v_idx]
      AND BTRIM(batch_number) = v_batch_numbers[v_idx]
    FOR UPDATE;

    v_is_new := false;

    IF FOUND THEN
      IF v_batch.purchase_item_id IS NOT NULL AND v_batch.purchase_item_id IS DISTINCT FROM v_purchase_item_ids[v_idx] THEN
        RAISE EXCEPTION 'Duplicate batch % for this product in this branch. Use a different batch number.', v_batch_numbers[v_idx];
      END IF;

      UPDATE product_batches
      SET quantity_received = quantity_received + v_quantities[v_idx],
          quantity_available = quantity_available + v_quantities[v_idx],
          purchase_item_id = COALESCE(purchase_item_id, v_purchase_item_ids[v_idx]),
          updated_at = now()
      WHERE id = v_batch.id
      RETURNING * INTO v_batch;
    ELSE
      BEGIN
        INSERT INTO product_batches (
          organization_id, branch_id, product_id, batch_number, expiry_date,
          manufacturing_date, purchase_price, selling_price, quantity_received,
          quantity_available, received_at, supplier_id, purchase_item_id,
          is_active, created_at, updated_at
        )
        VALUES (
          v_org_id, v_po.branch_id, v_product_ids[v_idx], v_batch_numbers[v_idx], v_expiry_dates[v_idx],
          v_manufacturing_dates[v_idx], v_unit_costs[v_idx], v_selling_prices[v_idx], v_quantities[v_idx],
          v_quantities[v_idx], CURRENT_DATE, v_supplier_ids[v_idx], v_purchase_item_ids[v_idx],
          true, now(), now()
        )
        RETURNING * INTO v_batch;

        v_is_new := true;
      EXCEPTION WHEN unique_violation THEN
        IF SQLERRM LIKE '%uq_product_batches_branch_product_batch%' THEN
          SELECT * INTO v_batch
          FROM product_batches
          WHERE branch_id = v_po.branch_id
            AND product_id = v_product_ids[v_idx]
            AND BTRIM(batch_number) = v_batch_numbers[v_idx]
          FOR UPDATE;

          IF NOT FOUND OR (
            v_batch.purchase_item_id IS NOT NULL
            AND v_batch.purchase_item_id IS DISTINCT FROM v_purchase_item_ids[v_idx]
          ) THEN
            RAISE EXCEPTION 'Duplicate batch % for this product in this branch. Use a different batch number.', v_batch_numbers[v_idx];
          END IF;

          UPDATE product_batches
          SET quantity_received = quantity_received + v_quantities[v_idx],
              quantity_available = quantity_available + v_quantities[v_idx],
              purchase_item_id = COALESCE(purchase_item_id, v_purchase_item_ids[v_idx]),
              updated_at = now()
          WHERE id = v_batch.id
          RETURNING * INTO v_batch;
        ELSE
          RAISE;
        END IF;
      END;
    END IF;

    v_batch_ids := array_append(v_batch_ids, v_batch.id);
    v_batches := array_append(v_batches, to_jsonb(v_batch));
    v_new_batch_flags := array_append(v_new_batch_flags, v_is_new);

    INSERT INTO goods_receipt_items (
      goods_receipt_id, purchase_item_id, product_id, batch_id, quantity_received,
      unit_cost, batch_number, expiry_date, amount
    )
    VALUES (
      v_grn.id, v_purchase_item_ids[v_idx], v_product_ids[v_idx], v_batch.id, v_quantities[v_idx],
      v_unit_costs[v_idx], v_batch_numbers[v_idx], v_expiry_dates[v_idx], v_quantities[v_idx] * v_unit_costs[v_idx]
    );

    INSERT INTO stock_movements (
      organization_id, branch_id, product_id, batch_id, movement_type, quantity,
      reference_type, reference_id, unit_cost, notes, created_by, operation_id
    )
    VALUES (
      v_org_id, v_po.branch_id, v_product_ids[v_idx], v_batch.id, 'PURCHASE', v_quantities[v_idx],
      'PURCHASE_ORDER', p_purchase_order_id, v_unit_costs[v_idx],
      format('GRN PO %s batch %s', v_po.purchase_number, v_batch_numbers[v_idx]), v_profile_id, v_operation_id
    );
  END LOOP;

  FOR v_idx IN 1..array_length(v_purchase_item_ids, 1) LOOP
    IF NOT COALESCE(v_new_batch_flags[v_idx], false) THEN
      CONTINUE;
    END IF;

    SELECT default_purchase_cost, default_selling_price INTO v_default_cost, v_default_selling
    FROM products
    WHERE id = v_product_ids[v_idx];

    IF FOUND AND v_default_cost IS DISTINCT FROM v_unit_costs[v_idx] THEN
      INSERT INTO price_history (
        organization_id, product_id, batch_id, field_name, old_value, new_value,
        changed_by, reason, effective_date, created_at
      )
      VALUES (
        v_org_id, v_product_ids[v_idx], v_batch_ids[v_idx], 'purchase_price', v_default_cost, v_unit_costs[v_idx],
        v_profile_id, format('Purchase %s', v_po.purchase_number), now(), now()
      );

      UPDATE products
      SET default_purchase_cost = v_unit_costs[v_idx],
          default_selling_price = COALESCE(v_default_selling, v_selling_prices[v_idx]),
          updated_at = now()
      WHERE id = v_product_ids[v_idx];
    END IF;

    INSERT INTO product_suppliers (
      organization_id, product_id, supplier_id, last_purchase_price, updated_at
    )
    VALUES (
      v_org_id, v_product_ids[v_idx], v_supplier_ids[v_idx], v_unit_costs[v_idx], now()
    )
    ON CONFLICT (product_id, supplier_id) DO UPDATE
    SET organization_id = EXCLUDED.organization_id,
        last_purchase_price = EXCLUDED.last_purchase_price,
        updated_at = now();
  END LOOP;

  FOR v_idx IN 1..array_length(v_purchase_item_ids, 1) LOOP
    IF array_position(v_purchase_item_ids, v_purchase_item_ids[v_idx]) <> v_idx THEN
      CONTINUE;
    END IF;

    SELECT quantity_received INTO v_current_received
    FROM purchase_items
    WHERE id = v_purchase_item_ids[v_idx]
    FOR UPDATE;

    v_group_idx := v_group_index_by_line[v_idx];
    v_target_total := v_requested_by_item[v_group_idx];
    IF v_target_total < COALESCE(v_current_received, 0) THEN
      v_target_total := v_current_received;
    END IF;

    UPDATE purchase_items
    SET quantity_received = v_target_total::integer
    WHERE id = v_purchase_item_ids[v_idx];
  END LOOP;

  SELECT bool_and(quantity_received >= quantity_ordered), bool_or(quantity_received > 0)
  INTO v_all_received, v_any_received
  FROM purchase_items
  WHERE purchase_order_id = p_purchase_order_id;

  v_new_status := CASE
    WHEN COALESCE(v_all_received, false) AND COALESCE(v_any_received, false) THEN 'RECEIVED'
    WHEN COALESCE(v_any_received, false) THEN 'PARTIALLY_RECEIVED'
    ELSE 'ORDERED'
  END;

  UPDATE purchase_orders
  SET status = v_new_status,
      received_at = CASE WHEN COALESCE(v_any_received, false) AND received_at IS NULL THEN now() ELSE received_at END,
      updated_at = now()
  WHERE id = p_purchase_order_id
  RETURNING * INTO v_updated_po;

  SELECT COALESCE(jsonb_agg(batch ORDER BY ord), '[]'::jsonb)
  INTO v_batches_json
  FROM unnest(v_batches) WITH ORDINALITY AS t(batch, ord);

  SELECT COALESCE(jsonb_agg(variance ORDER BY ord), '[]'::jsonb)
  INTO v_variances_json
  FROM unnest(v_variances) WITH ORDINALITY AS t(variance, ord);

  INSERT INTO audit_logs (
    organization_id, branch_id, user_id, created_by, action, entity_type,
    entity_id, old_values, new_values
  )
  VALUES (
    v_org_id, v_po.branch_id, v_profile_id, v_profile_id, 'PURCHASE_RECEIVED', 'purchase_orders',
    p_purchase_order_id, to_jsonb(v_po),
    jsonb_build_object(
      'status', v_updated_po.status,
      'variances', v_variances_json,
      'grn', v_grn.grn_number,
      'batches', (SELECT COALESCE(jsonb_agg(batch->>'batch_number'), '[]'::jsonb) FROM unnest(v_batches) AS batch),
      'movements', array_length(v_purchase_item_ids, 1)
    )
  );

  v_result := jsonb_build_object(
    'purchase', to_jsonb(v_updated_po),
    'grn', to_jsonb(v_grn),
    'batches', v_batches_json,
    'variances', v_variances_json,
    'duplicate', false
  );

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION receive_purchase(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION receive_purchase(uuid, jsonb, text) TO authenticated, service_role;
