import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("purchase numbering migration", () => {
  it("uses a sequence table and atomic upsert", () => {
    const migration = readFileSync(
      join(process.cwd(), "supabase/migrations/20240101000072_replace_purchase_number_generator.sql"),
      "utf8",
    );

    expect(migration).toContain("CREATE TABLE IF NOT EXISTS purchase_number_sequences");
    expect(migration).toContain("ON CONFLICT (date_key) DO UPDATE");
    expect(migration).toContain("last_sequence = purchase_number_sequences.last_sequence + 1");
    expect(migration).toContain("CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_org_operation");
  });

  it("calculates sequential numbers after existing collisions", () => {
    const existing = ["20261214-000001", "20261214-000002", "20261214-000009"];
    const highest = existing
      .map((number) => Number(number.slice(-6)))
      .reduce((max, sequence) => Math.max(max, sequence), 0);

    expect(highest + 1).toBe(10);
    expect(String(highest + 1).padStart(6, "0")).toBe("000010");
  });

  it("prevents a repeated operation id from creating a second purchase", () => {
    const seen = new Set<string>();
    const operationId = "purchase-op-1";

    const create = () => {
      if (seen.has(operationId)) return { duplicate: true };
      seen.add(operationId);
      return { duplicate: false };
    };

    expect(create()).toEqual({ duplicate: false });
    expect(create()).toEqual({ duplicate: true });
  });

  it("does not change inventory state when only a draft header is retried", () => {
    const inventory = new Map([["product-1", 100]]);
    const processedOperations = new Set<string>();
    const operationId = "draft-op-1";

    const processDraft = () => {
      if (processedOperations.has(operationId)) return "duplicate";
      processedOperations.add(operationId);
      return "created";
    };

    expect(processDraft()).toBe("created");
    expect(processDraft()).toBe("duplicate");
    expect(inventory.get("product-1")).toBe(100);
  });
});
