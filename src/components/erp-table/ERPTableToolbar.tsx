import React from "react";
import { Table } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Columns3, AlignJustify, LayoutGrid, RotateCcw } from "lucide-react";
import { ERPTableDensity } from "./useERPTablePersistence";

interface ERPTableToolbarProps<T> {
  table: Table<T>;
  density: ERPTableDensity;
  onToggleDensity: () => void;
  onResetSettings: () => void;
  showDensityToggle?: boolean;
  showColumnToggle?: boolean;
  /** "Reset" inside the Columns menu, not as its own button (a list with its own "Reset filters"). */
  resetInColumnsMenu?: boolean;
}

export function ERPTableToolbar<T>({
  table,
  density,
  onToggleDensity,
  onResetSettings,
  showDensityToggle = true,
  showColumnToggle = true,
  resetInColumnsMenu = false,
}: ERPTableToolbarProps<T>) {
  const resetInMenu = resetInColumnsMenu && showColumnToggle;
  const allColumns = table.getAllLeafColumns().filter((c) => c.id !== "actions");

  return (
    <div className="flex items-center gap-1.5 flex-nowrap">
      {showDensityToggle && (
      <Button
        variant="outline"
        size="sm"
        onClick={onToggleDensity}
        className="h-7 gap-1 text-[11px] px-2.5 border-slate-200 text-slate-600"
        title={density === "compact" ? "Switch to comfortable" : "Switch to compact"}
      >
        {density === "compact" ? (
          <LayoutGrid className="h-3 w-3" />
        ) : (
          <AlignJustify className="h-3 w-3" />
        )}
        {density === "compact" ? "Comfortable" : "Compact"}
      </Button>
      )}

      {showColumnToggle && (
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px] px-2.5 border-slate-200 text-slate-600">
            <Columns3 className="h-3 w-3" />
            Columns
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-3 max-h-80 overflow-y-auto">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              Toggle Columns
            </p>
            {allColumns.map((column) => (
              <label
                key={column.id}
                className="flex items-center gap-2 text-sm cursor-pointer hover:text-primary"
              >
                <Checkbox
                  checked={column.getIsVisible()}
                  onCheckedChange={(v) => column.toggleVisibility(!!v)}
                />
                <span className="truncate">
                  {typeof column.columnDef.header === "string"
                    ? column.columnDef.header
                    : column.id}
                </span>
              </label>
            ))}
          </div>
          {resetInMenu && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onResetSettings}
              className="mt-2 h-7 w-full justify-start gap-1 px-1.5 text-[11px] text-slate-500 hover:text-slate-700"
              title="Reset column settings"
              data-testid="erp-columns-reset"
            >
              <RotateCcw className="h-3 w-3" />
              Reset columns
            </Button>
          )}
        </PopoverContent>
      </Popover>
      )}

      {/* Reset */}
      {!resetInMenu && (
      <Button
        variant="ghost"
        size="sm"
        onClick={onResetSettings}
        className="h-7 gap-1 text-[11px] px-2 text-slate-400 hover:text-slate-600"
        title="Reset column settings"
      >
        <RotateCcw className="h-3 w-3" />
        Reset
      </Button>
      )}
    </div>
  );
}
