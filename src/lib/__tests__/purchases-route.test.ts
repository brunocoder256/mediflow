import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createPurchase: vi.fn(),
}));

vi.mock("@/lib/services/purchases", () => ({
  getPurchases: vi.fn(),
  getPurchaseById: vi.fn(),
  createPurchase: mocks.createPurchase,
  receivePurchase: vi.fn(),
  updatePurchaseStatus: vi.fn(),
  cancelPurchase: vi.fn(),
  getPurchaseKPIs: vi.fn(),
  getSupplierPurchaseHistory: vi.fn(),
}));

import { createPurchaseSchema } from "@/lib/validations/purchases";
import { POST } from "@/app/api/purchases/route";

const OPERATION_ID = "22222222-2222-4222-8222-222222222222";

function post(body: unknown) {
  return new Request("http://localhost/api/purchases", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validBody = {
  branch_id: "11111111-1111-4111-8111-111111111111",
  supplier_id: "33333333-3333-4333-8333-333333333333",
  items: [{
    product_id: "44444444-4444-4444-8444-444444444444",
    quantity_ordered: 2,
    unit_cost: 1250,
  }],
  operation_id: OPERATION_ID,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("purchase creation validation", () => {
  it("accepts an operation id for duplicate submission protection", () => {
    expect(createPurchaseSchema.safeParse(validBody).success).toBe(true);
  });

  it("rejects a malformed operation id", () => {
    expect(createPurchaseSchema.safeParse({ ...validBody, operation_id: "not-a-uuid" }).success).toBe(false);
  });
});

describe("POST /api/purchases", () => {
  it("returns 200 for a duplicate operation id instead of creating twice", async () => {
    mocks.createPurchase.mockResolvedValue({
      id: "purchase-1",
      purchase_number: "20261214-000001",
      operation_id: OPERATION_ID,
      duplicate: true,
    });

    const response = await POST(post(validBody));

    expect(response.status).toBe(200);
    expect(mocks.createPurchase).toHaveBeenCalledWith(expect.objectContaining({
      operation_id: OPERATION_ID,
    }));
  });

  it("returns 201 for a new purchase", async () => {
    mocks.createPurchase.mockResolvedValue({
      id: "purchase-2",
      purchase_number: "20261214-000002",
      operation_id: OPERATION_ID,
    });

    const response = await POST(post(validBody));

    expect(response.status).toBe(201);
  });

  it("returns a clear 409 for a purchase-number collision", async () => {
    mocks.createPurchase.mockRejectedValue(
      new Error('Failed to create purchase: duplicate key value violates unique constraint "purchase_orders_purchase_number_key"'),
    );

    const response = await POST(post(validBody));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Purchase number conflict. Please retry the draft.",
    });
  });

  it("returns 400 for an invalid item quantity", async () => {
    const response = await POST(post({
      ...validBody,
      items: [{ ...validBody.items[0], quantity_ordered: 0 }],
    }));

    expect(response.status).toBe(400);
    expect(mocks.createPurchase).not.toHaveBeenCalled();
  });
});
