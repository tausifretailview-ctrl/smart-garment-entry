import type { ReactNode } from "react";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { cn } from "@/lib/utils";

/**
 * Full-page workspace like Customer Balances / Business Insights (Nov 2026): no top menu, quick
 * buttons or window tabs (the route is in SIDEBAR_ONLY_WORKSPACE_PATH, src/lib/entryPageLayout.ts),
 * a compact header (Back · teal title · subtitle · actions) and the page body scrolling inside.
 *
 * Tables inside use the Insights kit (src/components/business-insights/insightsLayout.tsx):
 * InsightsPanel, InsightsTableHeader, INSIGHTS_NEUTRAL_TH, INSIGHTS_BODY_ROW, INSIGHTS_BODY_CELL.
 */
export function WorkspacePage({
  icon: Icon,
  title,
  subtitle,
  back = { label: "Dashboard", to: "/" },
  actions,
  children,
  className,
  bodyClassName,
  scrollBody = true,
  testId,
}: {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Back button: where it goes and what it says; null hides it. */
  back?: { label: string; to: string } | null;
  /** Buttons on the right of the header. */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /**
   * true (default): the body scrolls as one. false: the body is a fixed-height column, for
   * pages whose own panel scrolls (an InsightsPanel table that fills the rest of the screen).
   */
  scrollBody?: boolean;
  testId?: string;
}) {
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();
  const { orgNavigate } = useOrgNavigation();
  return (
    <div
      data-testid={testId}
      className={cn(
        "business-insights-workspace workspace-page flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 px-2 py-2 sm:px-3",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
        className,
      )}
    >
      <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          {back ? (
            <Button variant="outline" size="sm" className="h-9 shrink-0 px-3 text-sm" onClick={() => orgNavigate(back.to)}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              {back.label}
            </Button>
          ) : null}
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-xl font-bold leading-none tracking-tight text-teal-700">
              <Icon className="h-5 w-5 shrink-0" aria-hidden />
              {title}
            </h1>
            {subtitle ? <p className="mt-1 truncate text-sm text-muted-foreground">{subtitle}</p> : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div> : null}
      </div>
      <div
        className={cn(
          "flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2",
          scrollBody ? "overflow-y-auto tab-scroll-stable pb-2" : "overflow-hidden",
          bodyClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}
