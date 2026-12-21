import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createPurchase: vi.fn(),
  receivePurchase: vi.fn(),
}));

vi.mock("@/lib/services/purchases", () => ({
  getPurchases: vi.fn(),
  getPurchaseById: vi.fn(),
  createPurchase: mocks.createPurchase,
  receivePurchase: mocks.receivePurchase,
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

const receiveBody = {
  action: "receive",
  purchase_order_id: "55555555-5555-4555-8555-555555555555",
  operation_id: OPERATION_ID,
  received_items: [{
    purchase_item_id: "66666666-6666-4666-8666-666666666666",
    product_id: "44444444-4444-4444-8444-444444444444",
    quantity_received: 1,
    unit_cost: 1250,
    batch_number: "BATCH-1",
    expiry_date: "2099-12-31",
    supplier_id: "33333333-3333-4333-8333-333333333333",
  }],
};

describe("POST /api/purchases receive", () => {
  it("returns 201 for a new atomic receipt and forwards the operation id", async () => {
    mocks.receivePurchase.mockResolvedValue({ purchase: { id: receiveBody.purchase_order_id }, duplicate: false });

    const response = await POST(post(receiveBody));

    expect(response.status).toBe(201);
    expect(mocks.receivePurchase).toHaveBeenCalledWith(expect.objectContaining({
      purchase_order_id: receiveBody.purchase_order_id,
      operation_id: OPERATION_ID,
    }));
  });

  it("returns 200 for an idempotent replay", async () => {
    mocks.receivePurchase.mockResolvedValue({ purchase: { id: receiveBody.purchase_order_id }, duplicate: true });

    const response = await POST(post(receiveBody));

    expect(response.status).toBe(200);
  });

  it("returns 409 for a duplicate batch error", async () => {
    mocks.receivePurchase.mockRejectedValue(new Error("Duplicate batch BATCH-1 in this receipt. Use a different batch number."));

    const response = await POST(post(receiveBody));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Duplicate batch BATCH-1 in this receipt. Use a different batch number.",
    });
  });
});
