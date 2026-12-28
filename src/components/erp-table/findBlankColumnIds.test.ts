import { describe, expect, it } from "vitest";
import { findBlankColumnIds } from "./ERPTable";
import { isFillHeightDashboardPath, isSidebarOnlyWorkspacePath } from "@/lib/entryPageLayout";

type Row = { id: string; name: string; email: string | null; opening: number; vip: boolean };
const rows: Row[] = [
  { id: "1", name: "SANDEEP", email: null, opening: 0, vip: false },
  { id: "2", name: "MAHESH", email: "", opening: 0, vip: true },
];

describe("findBlankColumnIds", () => {
  it("hides columns blank in every row, keeps ones with a value", () => {
    const ids = findBlankColumnIds<Row>(
      [
        { id: "select", header: "" },
        { accessorKey: "name", header: "Name" },
        { accessorKey: "email", header: "Email" },
        { accessorKey: "opening", header: "Opening" },
        { id: "seg", header: "Segment", meta: { isBlank: (r: Row) => !r.vip } } as any,
        { accessorKey: "email", id: "email_kept", header: "Email", meta: { keepWhenBlank: true } } as any,
      ],
      rows,
    );
    expect(ids).toEqual(["email", "opening"]);
  });

  it("hides nothing while there are no rows", () => {
    expect(findBlankColumnIds<Row>([{ accessorKey: "email", header: "Email" }], [])).toEqual([]);
  });
});

describe("master pages full view", () => {
  it("Employee / Customer / Supplier masters fill the page without the top bars", () => {
    for (const p of ["/demo/customers", "/demo/suppliers", "/demo/employees"]) {
      expect(isFillHeightDashboardPath(p)).toBe(true);
      expect(isSidebarOnlyWorkspacePath(p)).toBe(true);
    }
  });
  it("the Field Sales app's customers page is not changed", () => {
    expect(isSidebarOnlyWorkspacePath("/demo/salesman/customers")).toBe(false);
  });
});
