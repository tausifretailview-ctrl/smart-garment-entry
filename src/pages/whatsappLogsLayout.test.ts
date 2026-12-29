import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isFillHeightDashboardPath, isHideGlobalHeaderPath } from "@/lib/entryPageLayout";

describe("WhatsApp Message Logs full view", () => {
  it("fills the screen like the list dashboards and hides the top bars", () => {
    expect(isFillHeightDashboardPath("/demo/whatsapp-logs")).toBe(true);
    expect(isHideGlobalHeaderPath("/demo/whatsapp-logs")).toBe(true);
  });

  it("uses the Sale Order Dashboard look: tiles, one filter row, grid table scrolling inside", () => {
    const page = readFileSync(resolve(__dirname, "WhatsAppLogs.tsx"), "utf8");
    expect(page).toContain("erp-dashboard-readable");
    expect(page).toContain("whatsapp-logs-table-panel flex-1 min-h-0 overflow-y-auto");
    expect(page).toContain("sticky top-0 z-10 bg-slate-800");
    expect(page).toContain("<WhatsAppMessageBalance compact />");
    expect(page).not.toContain("text-3xl font-bold");
  });
});
