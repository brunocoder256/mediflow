import { describe, expect, it } from "vitest";
import { buildCashierAnalytics, buildCashierTrend } from "@/lib/services/sales";

describe("cashier sales analytics", () => {
  it("aggregates revenue, average, discounts, voids, refunds and items", () => {
    const sales = [
      { id: "s1", cashier_id: "c1", status: "COMPLETED", total: 100, discount: 10, sold_at: "2026-12-26T10:00:00Z" },
      { id: "s2", cashier_id: "c1", status: "COMPLETED", total: 300, discount: 20, sold_at: "2026-12-26T11:00:00Z" },
      { id: "s3", cashier_id: "c1", status: "VOIDED", total: 50, discount: 0, sold_at: "2026-12-26T12:00:00Z" },
    ];
    const items = [
      { sale_id: "s1", quantity: 2 },
      { sale_id: "s2", quantity: 3 },
    ];

    const result = buildCashierAnalytics(sales, items, { c1: "Jane Cashier" });

    expect(result).toEqual([
      {
        cashier_id: "c1",
        cashier_name: "Jane Cashier",
        salesCount: 2,
        revenue: 400,
        discounts: 30,
        voids: 1,
        refunds: 0,
        items: 5,
        avgSale: 200,
      },
    ]);
  });

  it("builds a selected-cashier daily trend and ignores other cashiers", () => {
    const sales = [
      { id: "s1", cashier_id: "c1", status: "COMPLETED", total: 100, sold_at: "2026-12-26T10:00:00Z" },
      { id: "s2", cashier_id: "c2", status: "COMPLETED", total: 999, sold_at: "2026-12-26T11:00:00Z" },
    ];

    const trend = buildCashierTrend(sales, "c1", "2026-12-26", "2026-12-26");

    expect(trend).toHaveLength(1);
    expect(trend[0]).toMatchObject({ date: "2026-12-26", revenue: 100, sales: 1 });
  });
});
