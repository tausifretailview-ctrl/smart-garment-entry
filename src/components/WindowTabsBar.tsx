import React from "react";
import { X, Plus, ChevronUp, ChevronDown, LayoutGrid } from "lucide-react";
import { useWindowTabs, getTabIcon } from "@/contexts/WindowTabsContext";
import { Button } from "@/components/ui/button";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { prefetchTabPage } from "@/lib/tabPageRegistry";
import { entryWindowLabel, isMultiWindowPage, nextFreeEntryWindow, parseEntryWindowId, tabIdOf } from "@/lib/entryWindows";
import { toast } from "sonner";
import { useUserPermissions } from "@/hooks/useUserPermissions";

type WindowTabsBarProps = {
  className?: string;
};

const QUICK_OPEN_PAGES = [
  { path: "", label: "Dashboard", icon: "Home", category: "Main" },
  { path: "pos-sales", label: "POS Sales", icon: "ShoppingCart", category: "Sales" },
  { path: "pos-dashboard", label: "POS Dashboard", icon: "ShoppingCart", category: "Sales" },
  { path: "sales-invoice", label: "Sales Invoice", icon: "FileText", category: "Sales" },
  { path: "sales-invoice-dashboard", label: "Sales Dashboard", icon: "FileText", category: "Sales" },
  { path: "quotation-dashboard", label: "Quotations", icon: "ClipboardList", category: "Sales" },
  { path: "sale-order-dashboard", label: "Sale Orders", icon: "ClipboardList", category: "Sales" },
  { path: "pending-order-items", label: "Pending Order Items", icon: "ClipboardList", category: "Sales" },
  { path: "purchase-entry", label: "Purchase Entry", icon: "Package", category: "Purchase" },
  { path: "purchase-bills", label: "Purchase Bills", icon: "Package", category: "Purchase" },
  { path: "products", label: "Products", icon: "Layers", category: "Masters" },
  { path: "customers", label: "Customers", icon: "Users", category: "Masters" },
  { path: "suppliers", label: "Suppliers", icon: "Building2", category: "Masters" },
  { path: "product-master", label: "Product Master", icon: "Package", category: "Masters" },
  { path: "transporters", label: "Transport Master", icon: "Truck", category: "Masters" },
  { path: "employees", label: "Employees", icon: "UserCheck", category: "Masters" },
  { path: "stock-report", label: "Stock Report", icon: "BarChart3", category: "Reports" },
  { path: "stock-summary", label: "Stock Summary", icon: "Package", category: "Reports" },
  { path: "product-catalogue", label: "Product Catalogue", icon: "BookOpen", category: "Reports" },
  { path: "daily-cashier-report", label: "Business Report", icon: "CalendarDays", category: "Reports" },
  { path: "planner", label: "Calendar - Planner", icon: "CalendarDays", category: "Main" },
  { path: "leads", label: "Leads", icon: "Target", category: "Sales" },
  { path: "payments-dashboard", label: "Payments", icon: "Wallet", category: "Accounts" },
  { path: "accounts", label: "Accounts", icon: "BookOpen", category: "Accounts" },
  { path: "delivery-dashboard", label: "Delivery", icon: "Truck", category: "Delivery" },
  { path: "settings", label: "Settings", icon: "Settings", category: "System" },
  { path: "website", label: "Website", icon: "Store", category: "System" },
];

export function WindowTabsBar({ className }: WindowTabsBarProps) {
  const { 
    openWindows, 
    activeWindow, 
    closeWindow, 
    switchWindow, 
    openWindow, 
    openNewWindow,
    isWindowOpen,
    isTabsBarVisible,
    toggleTabsBarVisibility,
    setSwitcherOpen,
  } = useWindowTabs();
  // Delivery Status is off until User Rights turns it on for this login.
  const { hasOptInMenu } = useUserPermissions();
  const showDelivery = hasOptInMenu("delivery");

  if (!Array.isArray(openWindows) || openWindows.length === 0) return null;

  // How many windows of each page are open (two Sale Bills → "Sales Invoice 1", "Sales Invoice 2").
  const openCountByPath = openWindows.reduce((acc, w) => {
    acc[w.path] = (acc[w.path] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const groupedPages = QUICK_OPEN_PAGES.filter(
    (page) => page.path !== "delivery-dashboard" || showDelivery,
  ).reduce((acc, page) => {
    if (!acc[page.category]) acc[page.category] = [];
    acc[page.category].push(page);
    return acc;
  }, {} as Record<string, typeof QUICK_OPEN_PAGES>);

  // Collapsed state - just show toggle button
  if (!isTabsBarVisible) {
    return (
      <div
        data-window-tabs-bar
        data-collapsed
        className={cn("erp-window-tabs px-2 flex items-center justify-between", className)}
      >
        <div className="erp-tab-actions flex items-center gap-2 text-sm">
          <span>{openWindows.length} window{openWindows.length > 1 ? 's' : ''} open</span>
          <span className="hidden md:inline">•</span>
          <span className="hidden md:inline">
            <kbd className="erp-tab-kbd px-1 py-0.5 rounded text-[11px]">Ctrl</kbd>+
            <kbd className="erp-tab-kbd px-1 py-0.5 rounded text-[11px]">Tab</kbd> to switch
          </span>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button 
              variant="ghost" 
              size="sm" 
              className="erp-tab-actions h-8 w-8 p-0 text-white hover:text-white" 
              onClick={toggleTabsBarVisibility}
            >
              <ChevronDown className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Show window tabs</p>
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }

  return (
    <div data-window-tabs-bar className={cn("erp-window-tabs px-2", className)}>
      <div className="flex items-center gap-1 h-full">
        <ScrollArea className="flex-1">
          <div className="flex items-center gap-1">
            {openWindows.map((window, index) => {
              const IconComponent = getTabIcon(window.icon);
              const windowId = tabIdOf(window);
              const isActive = windowId === activeWindow;
              const samePageCount = openCountByPath[window.path] || 1;
              const instance = parseEntryWindowId(windowId).instance;
              const baseLabel = instance > 1 && window.label.endsWith(` ${instance}`)
                ? window.label.slice(0, -` ${instance}`.length)
                : window.label;
              // Several windows of one page: the label stays, an amber number marks each window.
              const tabLabel = samePageCount > 1 ? baseLabel : entryWindowLabel(baseLabel, instance);
              
              return (
                <div
                  key={windowId}
                  className={cn("erp-tab group", isActive && "erp-tab--active")}
                  onMouseEnter={() => prefetchTabPage(window.path)}
                  onPointerDown={() => prefetchTabPage(window.path, { intent: true })}
                  onClick={() => switchWindow(windowId)}
                >
                  {index < 9 && (
                    <kbd className="erp-tab-kbd px-1 py-0.5 rounded text-[10px] leading-none shrink-0 hidden md:inline">
                      {index + 1}
                    </kbd>
                  )}
                  <span className="erp-tab-dot" aria-hidden />
                  <IconComponent className="h-4 w-4 shrink-0" />
                  <span className="truncate max-w-[140px]">{tabLabel}</span>
                  {samePageCount > 1 && (
                    <span
                      data-testid="tab-same-page-count"
                      className="shrink-0 inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-amber-400 text-slate-900 text-[11px] font-bold leading-none px-1"
                      title={`${samePageCount} ${baseLabel} windows open — this is window ${instance}`}
                    >
                      {instance}
                    </span>
                  )}
                  {openWindows.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeWindow(windowId);
                      }}
                      className="erp-tab-close ml-0.5 rounded-sm hover:bg-white/20 p-0.5"
                      aria-label={`Close ${samePageCount > 1 ? `${baseLabel} ${instance}` : tabLabel}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <ScrollBar orientation="horizontal" className="h-1" />
        </ScrollArea>

        <div className="erp-tab-actions flex items-center gap-1 shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0 text-white hover:text-white">
                <Plus className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 max-h-80 overflow-y-auto">
              {Object.entries(groupedPages).map(([category, pages], idx) => (
                <React.Fragment key={category}>
                  {idx > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel className="text-xs text-muted-foreground">
                    {category}
                  </DropdownMenuLabel>
                  {pages.map((page) => {
                    const IconComponent = getTabIcon(page.icon);
                    const isOpen = isWindowOpen(page.path);
                    const multi = isMultiWindowPage(page.path);
                    const canOpenAnother = multi && isOpen && nextFreeEntryWindow(page.path, openWindows.map(tabIdOf)) !== null;
                    return (
                      <React.Fragment key={page.path}>
                        <DropdownMenuItem
                          onClick={() => openWindow(page.path)}
                          onMouseEnter={() => prefetchTabPage(page.path)}
                          onPointerDown={() => prefetchTabPage(page.path, { intent: true })}
                          className={cn(isOpen && "bg-muted")}
                        >
                          <IconComponent className="h-4 w-4 mr-2" />
                          {page.label}
                          {isOpen && <span className="ml-auto text-xs text-muted-foreground">Open</span>}
                        </DropdownMenuItem>
                        {multi && isOpen ? (
                          <DropdownMenuItem
                            disabled={!canOpenAnother}
                            onClick={() => {
                              if (!openNewWindow(page.path)) toast.info(`All ${page.label} windows are open`);
                            }}
                            className="pl-8 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5 mr-1.5" />
                            New {page.label} window
                          </DropdownMenuItem>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </React.Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2 shrink-0 text-white hover:text-white"
                onClick={() => setSwitcherOpen(true)}
                aria-label="Show all open windows (Alt+W)"
              >
                <LayoutGrid className="h-4 w-4" />
                <span className="erp-tab-hint hidden md:inline text-sm">
                  <kbd className="erp-tab-kbd px-1 py-0.5 rounded text-[11px]">Alt</kbd>+
                  <kbd className="erp-tab-kbd px-1 py-0.5 rounded text-[11px]">W</kbd>
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <p>All open windows — switch or close (Alt+W)</p>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button 
                variant="ghost" 
                size="sm" 
                className="h-8 w-8 p-0 shrink-0 text-white hover:text-white" 
                onClick={toggleTabsBarVisibility}
              >
                <ChevronUp className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <p>Collapse tabs bar</p>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}
