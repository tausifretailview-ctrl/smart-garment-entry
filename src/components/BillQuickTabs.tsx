import { ClipboardList, FileText, Package, RotateCcw, type LucideIcon } from "lucide-react";
import { useWindowTabs } from "@/contexts/WindowTabsContext";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { prefetchTabPage, resolveTabCachePath } from "@/lib/tabPageRegistry";
import { parseEntryWindowId, tabIdOf } from "@/lib/entryWindows";
import { cn } from "@/lib/utils";

/**
 * Tabs on top of the bill screens (Sale Bill, Sale Order, Sale Return, Purchase Bill), like the old
 * Windows billing software: one click moves between the three windows and each keeps what
 * was typed (Sale Bill: its draft, Sale Return: kept copy, Purchase Bill: stays mounted).
 */
export const BILL_QUICK_TABS: Array<{ path: string; label: string; right: string; icon: LucideIcon }> = [
  { path: "sales-invoice", label: "Sale Bill", right: "sales_invoice", icon: FileText },
  { path: "sale-order-entry", label: "Sale Order", right: "sale_order_entry", icon: ClipboardList },
  { path: "sale-return-entry", label: "Sale Return", right: "sale_return", icon: RotateCcw },
  { path: "purchase-entry", label: "Purchase Bill", right: "purchase_bill", icon: Package },
];

/** Window path of an id ("sales-invoice~2" → "sales-invoice", "sale-return-entry/abc" → "sale-return-entry"). */
function pathOfWindow(id: string): string {
  return resolveTabCachePath(parseEntryWindowId(id).path.split("/")[0] ?? "");
}

export function BillQuickTabs({ className }: { className?: string }) {
  const { openWindows, activeWindow, windowsByRecent, openWindow, switchWindow } = useWindowTabs();
  const { hasMenuAccess, permissions, loading } = useUserPermissions();
  const can = (right: string) => !loading && (permissions === null || hasMenuAccess(right));

  const tabs = BILL_QUICK_TABS.filter((t) => can(t.right));
  if (tabs.length < 2) return null;

  const activePath = pathOfWindow(activeWindow || "");
  const windows = Array.isArray(openWindows) ? openWindows : [];
  const recent = Array.isArray(windowsByRecent) ? windowsByRecent : [];

  const go = (path: string) => {
    if (path === activePath) return;
    // Back to the window of this page used last (Sale Bill 2 when that was the one open).
    const last = recent.find((w) => pathOfWindow(tabIdOf(w)) === path);
    if (last) switchWindow(tabIdOf(last));
    else openWindow(path);
  };

  return (
    <nav
      data-testid="bill-quick-tabs"
      aria-label="Bill windows"
      className={cn(
        "hidden md:flex items-end gap-1 h-[30px] shrink-0 bg-slate-950 px-2 pt-1 select-none",
        className,
      )}
    >
      {tabs.map((t) => {
        const active = t.path === activePath;
        const isOpen = windows.some((w) => pathOfWindow(tabIdOf(w)) === t.path);
        const Icon = t.icon;
        return (
          <button
            key={t.path}
            type="button"
            data-testid={`bill-quick-tab-${t.path}`}
            aria-current={active ? "page" : undefined}
            onClick={() => go(t.path)}
            onPointerEnter={() => prefetchTabPage(t.path, { intent: true })}
            title={active ? `${t.label} (this window)` : `Open ${t.label} — what you typed here stays`}
            className={cn(
              "flex items-center gap-1.5 h-[26px] px-3 rounded-t-md text-[12.5px] font-semibold border border-b-0 transition-colors",
              active
                ? "bg-amber-400 text-slate-950 border-amber-300 shadow-sm"
                : "bg-slate-800 text-white/85 border-slate-700 hover:bg-slate-700 hover:text-white",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {t.label}
            {isOpen && !active && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-label="open" title="Open — has your work" />
            )}
          </button>
        );
      })}
      <span className="ml-auto self-center text-[11px] text-white/40 hidden lg:inline">
        Click a tab to switch — your bill stays open
      </span>
    </nav>
  );
}
