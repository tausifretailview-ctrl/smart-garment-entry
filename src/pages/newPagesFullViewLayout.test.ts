import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isFillHeightDashboardPath,
  isHideGlobalHeaderPath,
  isSidebarOnlyWorkspacePath,
} from "@/lib/entryPageLayout";

/**
 * Nov 2026: Calendar - Planner, Product Master and the other pages added this month open full
 * page like Customer Balances / Business Insights: no top menu, quick buttons or window tabs.
 */
const FULL_VIEW_PAGES = [
  "planner",
  "product-master",
  "transporters",
  "salesman-locations",
  "dispatch",
  "expiry-report",
  "reorder",
  "stock-wastage",
  "pos-shift-report",
  "all-shops",
  // Dec 2026: Manufacturer ERP workshops
  "workshops",
  "fabric-to-workshop",
];

describe("new pages: full view like Customer Balances", () => {
  it("hides the top menu, quick buttons and window tabs and fills the screen", () => {
    for (const p of FULL_VIEW_PAGES) {
      const path = `/demo/${p}`;
      expect(isSidebarOnlyWorkspacePath(path), p).toBe(true);
      expect(isHideGlobalHeaderPath(path), p).toBe(true);
      expect(isFillHeightDashboardPath(path), p).toBe(true);
    }
  });

  it("matches whole page names only", () => {
    expect(isSidebarOnlyWorkspacePath("/demo/dispatch-notes")).toBe(false);
    expect(isSidebarOnlyWorkspacePath("/demo/reorder-levels")).toBe(false);
    expect(isSidebarOnlyWorkspacePath("/demo/planner/2026-11")).toBe(true);
  });

  it("the Planner uses the shared workspace page (scrolls inside, Insights header)", () => {
    const page = readFileSync(join(process.cwd(), "src/pages/Planner.tsx"), "utf8");
    expect(page).toContain("<WorkspacePage");
    expect(page).toContain('testId="planner-page"');
  });
});
