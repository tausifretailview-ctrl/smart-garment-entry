import { useMemo, useState } from "react";
import {
  Banknote,
  Barcode,
  BookOpenText,
  Box,
  Boxes,
  Calculator,
  CalendarRange,
  ChartColumnBig,
  ChartPie,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  Container,
  Factory,
  FilePenLine,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Landmark,
  LayoutGrid,
  PackageMinus,
  PackageOpen,
  PackagePlus,
  Receipt,
  Route,
  ScanBarcode,
  Settings,
  ShoppingBag,
  Truck,
  Undo2,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useDashboardColumnSettings } from "@/hooks/useDashboardColumnSettings";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
import { shopDisplayName } from "@/lib/shopShortName";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  CLEAN_DASHBOARD_TILES_KEY,
  CLEAN_GROUPS,
  allowedCleanTiles,
  chosenCleanTiles,
  defaultCleanTileChoice,
  type CleanDialog,
  type CleanTile,
} from "@/lib/cleanDashboard";
import { SizeStockDialog } from "@/components/SizeStockDialog";
import { FloatingStockReport } from "@/components/FloatingStockReport";
import { FloatingSaleReport } from "@/components/FloatingSaleReport";
import "./clean-dashboard.css";

const ICONS: Record<string, LucideIcon> = {
  Banknote,
  Barcode,
  BookOpenText,
  Box,
  Boxes,
  Calculator,
  CalendarRange,
  ChartColumnBig,
  ChartPie,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  Container,
  Factory,
  FilePenLine,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Landmark,
  LayoutGrid,
  PackageMinus,
  PackageOpen,
  PackagePlus,
  Receipt,
  Route,
  ScanBarcode,
  Settings,
  ShoppingBag,
  Truck,
  Undo2,
  Users,
  Wallet,
  Warehouse,
};

const DEFAULT_CHOICE = defaultCleanTileChoice();

/**
 * Clean Dashboard home: big colour buttons of only the pages the shop chose, in columns
 * (Sales, Purchase, Items & Stock…). A shop admin picks the buttons with "Choose buttons";
 * each login sees only the chosen pages its rights open. Settings → Company switches it on.
 */
export function CleanDashboard() {
  const { currentOrganization, organizationRole } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const { isAdmin, hasMenuAccess, permissions, loading } = useUserPermissions();
  const { columnSettings: choice, updateColumnSetting, updateColumnSettings, isLoading } = useDashboardColumnSettings(
    CLEAN_DASHBOARD_TILES_KEY,
    DEFAULT_CHOICE,
  );
  const [choosing, setChoosing] = useState(false);
  /** Open shortcut window (Quick Stock, Size wise Stock, Quick Sale), as on the old top bar. */
  const [openDialog, setOpenDialog] = useState<CleanDialog | null>(null);
  const dialogProps = (d: CleanDialog) => ({
    open: openDialog === d,
    onOpenChange: (o: boolean) => setOpenDialog(o ? d : null),
  });
  const today = useMemo(() => new Date(), []);

  const allowed = useMemo(
    () => allowedCleanTiles(hasMenuAccess, isAdmin || permissions === null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rights object identity changes with permissions
    [isAdmin, permissions],
  );
  const shown = useMemo(() => chosenCleanTiles(allowed, choice), [allowed, choice]);
  /** Only a shop admin can save shop settings. */
  const canChoose = organizationRole === "admin";
  const waiting = isLoading || (loading && allowed.length === 0);

  const tileButton = (tile: CleanTile, wide: boolean) => {
    const Icon = ICONS[tile.icon] ?? Boxes;
    return (
      <button
        key={tile.path}
        type="button"
        className={wide ? "cd-tile cd-tile--wide" : "cd-tile"}
        style={{ "--cd-color": tile.color } as React.CSSProperties}
        onClick={() => (tile.dialog ? setOpenDialog(tile.dialog) : orgNavigate(`/${tile.path}`))}
        onMouseEnter={tile.dialog ? undefined : () => prefetchTabPage(tile.path, { intent: true })}
        onFocus={tile.dialog ? undefined : () => prefetchTabPage(tile.path, { intent: true })}
      >
        <Icon className="cd-tile__icon" aria-hidden="true" />
        <span className="cd-tile__label">{tile.label}</span>
      </button>
    );
  };

  return (
    <div className="cd-root h-full min-h-0 overflow-y-auto" data-testid="clean-dashboard">
      <div className="mx-auto w-full max-w-[2200px] px-4 pb-10 pt-5 sm:px-8">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3 pr-48">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold uppercase tracking-tight text-[#1d4ed8]">
              {currentOrganization ? shopDisplayName(currentOrganization) : "Home"}
            </h1>
            <p className="mt-0.5 text-[15px] font-medium text-slate-500">
              {today.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </p>
          </div>
          {canChoose ? (
            <Button type="button" variant="outline" className="h-9 gap-2 bg-white text-[15px]" onClick={() => setChoosing(true)}>
              <LayoutGrid className="h-4 w-4" />
              Choose buttons
            </Button>
          ) : null}
        </div>

        {waiting ? (
          <p className="py-16 text-center text-sm text-slate-500">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="py-16 text-center text-[15px] text-slate-500">
            {canChoose ? "No buttons chosen yet. Tap “Choose buttons” to pick the pages for this home page." : "No pages are set for this home page. Use the left menu."}
          </p>
        ) : (
          <div className="cd-board" data-testid="clean-dashboard-board">
            {CLEAN_GROUPS.map((group) => {
              const inGroup = shown.filter((t) => t.group === group);
              if (inGroup.length === 0) return null;
              // The first button of a column is wide; so is the last when it would sit alone in its row.
              const lastAlone = inGroup.length > 1 && (inGroup.length - 1) % 2 === 1;
              return (
                <section key={group} aria-label={group} className="cd-group">
                  <h2 className="mb-2 text-[13px] font-bold uppercase tracking-wider text-slate-500">{group}</h2>
                  <div className="cd-group__grid">
                    {inGroup.map((t, i) => tileButton(t, i === 0 || (lastAlone && i === inGroup.length - 1)))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      <SizeStockDialog {...dialogProps("sizeStock")} />
      <FloatingStockReport {...dialogProps("quickStock")} />
      <FloatingSaleReport {...dialogProps("quickSale")} />

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose home page buttons</DialogTitle>
            <DialogDescription>
              Tick the pages to show on the home page. Saved for this shop as you tick; each user sees only the pages their rights open.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {CLEAN_GROUPS.map((group) => (
              <div key={group}>
                <h3 className="mb-1.5 text-[13px] font-bold uppercase tracking-wider text-slate-500">{group}</h3>
                <div className="space-y-0.5">
                  {allowed
                    .filter((t) => t.group === group)
                    .map((t) => {
                      const Icon = ICONS[t.icon] ?? Boxes;
                      const id = `cd-choose-${t.path}`;
                      return (
                        <label key={t.path} htmlFor={id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-slate-100">
                          <Checkbox id={id} checked={choice[t.path] === true} onCheckedChange={(v) => updateColumnSetting(t.path, v === true)} />
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-white" style={{ background: t.color }} aria-hidden="true">
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="text-[15px] font-medium text-slate-800">{t.label}</span>
                        </label>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="ghost" onClick={() => updateColumnSettings(DEFAULT_CHOICE)}>
              Restore default
            </Button>
            <Button type="button" onClick={() => setChoosing(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
