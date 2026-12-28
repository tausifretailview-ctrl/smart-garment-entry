import { describe, expect, it, vi } from "vitest";
import {
  addDispatchLineBrandStock,
  diffNewDispatchRows,
  groupDispatchLines,
  sortDispatchLines,
  toDispatchLines,
  dispatchAppHomePath,
  dispatchAppShopChoices,
  dispatchAppInviteText,
  dispatchAppSave,
  dispatchSalesmanLabel,
  DISPATCH_SEEN_LIMIT,
  isMissingDispatchAppSql,
  newDispatchAlertBody,
  newDispatchAlertTitle,
  SQL201_HINT,
} from "./dispatchApp";
import { buildDispatchManifest, dispatchAppLink } from "./orgPwaManifest";

describe("Dispatch app: new order alert", () => {
  it("first look never rings and remembers what is waiting", () => {
    expect(diffNewDispatchRows(null, ["a", "b"])).toEqual({ fresh: [], next: ["a", "b"] });
  });

  it("rings only for a waiting row the phone has not seen", () => {
    const { fresh, next } = diffNewDispatchRows(["a", "b"], ["b", "c", "d"]);
    expect(fresh).toEqual(["c", "d"]);
    expect(next).toEqual(["c", "d", "a", "b"]);
  });

  it("a row seen once does not ring again when it is moved back to Pending", () => {
    // "a" was packed (left the waiting list) and later moved back.
    const afterPack = diffNewDispatchRows(["a"], []);
    expect(diffNewDispatchRows(afterPack.next, ["a"]).fresh).toEqual([]);
  });

  it("keeps a bounded memory, newest first", () => {
    const seen = Array.from({ length: DISPATCH_SEEN_LIMIT }, (_, i) => `old-${i}`);
    const { next } = diffNewDispatchRows(seen, ["new-1"]);
    expect(next).toHaveLength(DISPATCH_SEEN_LIMIT);
    expect(next[0]).toBe("new-1");
  });

  it("says which order, customer and pieces", () => {
    const one = [{ order_number: "SO/31", customer_name: "MILAN SHOES", total_qty: 18 }];
    expect(newDispatchAlertTitle(one)).toBe("New order to dispatch");
    expect(newDispatchAlertBody(one)).toBe("SO/31 · MILAN SHOES · 18 pcs");
    const many = ["A", "B", "C", "D"].map((c) => ({ order_number: c, customer_name: c, total_qty: 1 }));
    expect(newDispatchAlertTitle(many)).toBe("4 new orders to dispatch");
    expect(newDispatchAlertBody(many)).toBe("A, B, C and 1 more");
  });
});

describe("Dispatch app: saving through the database function", () => {
  it("sends the row kind, action and data", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    await dispatchAppSave({ rpc }, "org-1", { id: "so-1" }, "pack", { cartons: 3 });
    await dispatchAppSave({ rpc }, "org-1", { id: "b-1", kind: "bill" }, "delivered");
    expect(rpc).toHaveBeenNthCalledWith(1, "dispatch_app_save", {
      p_org: "org-1", p_kind: "order", p_id: "so-1", p_action: "pack", p_data: { cartons: 3 },
    });
    expect(rpc).toHaveBeenNthCalledWith(2, "dispatch_app_save", {
      p_org: "org-1", p_kind: "bill", p_id: "b-1", p_action: "delivered", p_data: {},
    });
  });

  it("asks for SQL 201 when the function is missing, else shows the database message", async () => {
    const missing = { rpc: () => Promise.resolve({ data: null, error: { code: "PGRST202", message: "Could not find the function public.dispatch_app_save" } }) };
    await expect(dispatchAppSave(missing, "o", { id: "x" }, "start")).rejects.toThrow(SQL201_HINT);
    const refused = { rpc: () => Promise.resolve({ data: null, error: { code: "P0001", message: "This login has no Dispatch app access" } }) };
    await expect(dispatchAppSave(refused, "o", { id: "x" }, "start")).rejects.toThrow("This login has no Dispatch app access");
  });

  it("knows the missing-column error of Employee Master", () => {
    expect(isMissingDispatchAppSql({ code: "42703", message: 'column employees.dispatch_app_access does not exist' })).toBe(true);
    expect(isMissingDispatchAppSql({ code: "PGRST204", message: "Could not find the 'dispatch_app_only' column of 'employees' in the schema cache" })).toBe(true);
    expect(isMissingDispatchAppSql({ code: "23505", message: "duplicate key" })).toBe(false);
    expect(isMissingDispatchAppSql(null)).toBe(false);
  });
});

describe("Dispatch app: link and install", () => {
  it("is its own green app that opens the shop's Dispatch app", () => {
    const m = buildDispatchManifest("Jindal-Trading", "Jindal Trading", "https://app.example.in/");
    expect(m).toMatchObject({
      id: "https://app.example.in/jindal-trading/dispatch-app",
      start_url: "https://app.example.in/jindal-trading/dispatch-app",
      short_name: "Dispatch",
      name: "Jindal Trading · Dispatch",
      theme_color: "#047857",
    });
    expect(m.icons.every((i) => i.src.includes("icon-dispatch-"))).toBe(true);
    expect(dispatchAppLink("Jindal-Trading", "https://app.example.in/")).toBe("https://app.example.in/jindal-trading/dispatch-app");
  });

  it("invite text has the link and the login steps", () => {
    const text = dispatchAppInviteText("IMRAN", "Jindal Trading", "https://x/jindal/dispatch-app");
    expect(text).toContain("Hi IMRAN, your Jindal Trading Dispatch app:");
    expect(text).toContain("https://x/jindal/dispatch-app");
    expect(text).toContain("mobile number");
  });
});

describe("Dispatch app: shop switch", () => {
  const jindal = { id: "o1", name: "JINDAL TRADING COMPANY", slug: "jindal-trading", member_role: "user" };
  const deejay = { id: "o2", name: "DEEJAY & SONS", slug: "deejay-sons", member_role: "user" };
  const owned = { id: "o3", name: "OWN SHOP", slug: "own", member_role: "admin" };
  const stopped = { id: "o4", name: "STOPPED", slug: "stopped", member_role: "admin", is_suspended: true };

  it("lists shops with Dispatch App Access and the login's owner/manager shops, in shop order", () => {
    expect(dispatchAppShopChoices([jindal, deejay, owned, stopped], ["o2"]).map((s) => s.id)).toEqual(["o2", "o3"]);
    expect(dispatchAppShopChoices([jindal, deejay], ["o1", "o2"]).map((s) => s.id)).toEqual(["o1", "o2"]);
    expect(dispatchAppShopChoices([jindal, deejay], [])).toEqual([]);
  });

  it("opens the shop's Dispatch app", () => {
    expect(dispatchAppHomePath(" deejay-sons ")).toBe("/deejay-sons/dispatch-app");
  });
});

describe("Dispatch app: items list", () => {
  const raw = [
    { id: "1", product_id: "p2", variant_id: "v1", product_name: "RACER", color: "BEG/TAN", size: "9", order_qty: 1 },
    { id: "2", product_id: "p1", variant_id: "v2", product_name: "FLINT", color: "BEIGE", size: "10", order_qty: 1 },
    { id: "3", product_id: "p2", variant_id: "v3", product_name: "RACER", color: "BEG/TAN", size: "6", order_qty: 2 },
    { id: "4", product_id: "p1", variant_id: "v4", product_name: "FLINT", color: "BEIGE", size: "7", order_qty: 1 },
    { id: "5", product_id: "p2", variant_id: "v5", product_name: "RACER", color: "BEG/TAN", size: "10", order_qty: 1 },
  ];

  it("keeps one article together, sizes in order, whatever order the lines came in", () => {
    const a = sortDispatchLines(toDispatchLines(raw)).map((l) => l.id);
    const b = sortDispatchLines(toDispatchLines([...raw].reverse())).map((l) => l.id);
    expect(a).toEqual(["4", "2", "3", "1", "5"]);
    expect(b).toEqual(a);
  });

  it("groups by article with total pieces", () => {
    const g = groupDispatchLines(toDispatchLines(raw));
    expect(g.map((x) => [x.name, x.qty, x.lines.length])).toEqual([["FLINT", 2, 2], ["RACER", 4, 3]]);
  });

  it("adds brand and stock now, and keeps lines when a read fails", async () => {
    const tables: Record<string, { data: unknown; error: unknown }> = {
      products: { data: [{ id: "p1", brand: "JINDAL" }, { id: "p2", brand: "GO RIDE" }], error: null },
      product_variants: { data: [{ id: "v1", stock_qty: 5 }, { id: "v3", stock_qty: 0 }], error: null },
    };
    const client = { from: (t: string) => ({ select: () => ({ in: async () => tables[t] }) }) };
    const out = await addDispatchLineBrandStock(client, toDispatchLines(raw));
    expect(out.find((l) => l.id === "1")).toMatchObject({ brand: "GO RIDE", stock: 5 });
    expect(out.find((l) => l.id === "3")).toMatchObject({ stock: 0 });
    expect(out.find((l) => l.id === "2")).toMatchObject({ brand: "JINDAL", stock: null });

    tables.product_variants = { data: null, error: { message: "permission denied" } };
    const kept = await addDispatchLineBrandStock(client, toDispatchLines(raw));
    expect(kept).toHaveLength(5);
    expect(kept.every((l) => l.stock === null)).toBe(true);
  });
});

describe("dispatchSalesmanLabel", () => {
  it("shows the mobile number of a Field Sales login, a name as it is", () => {
    expect(dispatchSalesmanLabel("8424034844.demo@fieldsales.ezzy.shop")).toBe("8424034844");
    expect(dispatchSalesmanLabel("ravi@gmail.com")).toBe("ravi");
    expect(dispatchSalesmanLabel("Ravi Kumar")).toBe("Ravi Kumar");
    expect(dispatchSalesmanLabel(null)).toBe("");
  });
});

describe("Dispatch app: one row per size across MRPs", () => {
  it("merges the same colour and size, adds qty, counts each item's stock once", () => {
    const lines = toDispatchLines([
      { id: "a", product_id: "p", variant_id: "v8a", product_name: "TOYZ", color: "ROSA", size: "8", order_qty: 3 },
      { id: "b", product_id: "p", variant_id: "v8b", product_name: "TOYZ", color: "ROSA", size: "8", order_qty: 1 },
      { id: "c", product_id: "p", variant_id: "v5", product_name: "TOYZ", color: "BLACK", size: "5", order_qty: 1 },
      { id: "d", product_id: "p", variant_id: "v5", product_name: "TOYZ", color: "BLACK", size: "5", order_qty: 1 },
      { id: "e", product_id: "p", variant_id: "v9", product_name: "TOYZ", color: "ROSA", size: "9", order_qty: 3 },
    ]).map((l) => ({ ...l, stock: l.variant_id === "v8a" ? 3 : 1 }));
    const [g] = groupDispatchLines(lines);
    expect(g.rows.map((r) => [r.color, r.size, r.qty, r.stock, r.ids])).toEqual([
      ["BLACK", "5", 2, 1, ["c", "d"]],
      ["ROSA", "8", 4, 4, ["a", "b"]],
      ["ROSA", "9", 3, 1, ["e"]],
    ]);
    expect(g.qty).toBe(9);
  });
});
