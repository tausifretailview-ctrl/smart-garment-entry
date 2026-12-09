import { useMemo, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * Product Catalogue: tick several brands (or categories). Nothing ticked = all. The list has its
 * own search box for shops with many names.
 */
export function CatalogueMultiSelect({
  values,
  onChange,
  options,
  allLabel,
  noun,
  testId,
  triggerClassName,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  options: string[];
  /** "All brands" */
  allLabel: string;
  /** "brands": "3 brands" on the button */
  noun: string;
  testId: string;
  /** Field Sales app: a taller, rounder button. */
  triggerClassName?: string;
}) {
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => {
    const k = filter.trim().toLowerCase();
    return k ? options.filter((o) => o.toLowerCase().includes(k)) : options;
  }, [filter, options]);
  const on = new Set(values);
  const label = values.length === 0 ? allLabel : values.length === 1 ? values[0] : `${values.length} ${noun}`;
  const toggle = (v: string) => onChange(on.has(v) ? values.filter((x) => x !== v) : [...values, v]);

  return (
    <Popover onOpenChange={(open) => !open && setFilter("")}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn("h-10 w-full justify-between px-3 font-normal", triggerClassName)}
          data-testid={testId}
          title={values.join(", ") || allLabel}
        >
          <span className={cn("truncate", values.length === 0 && "text-foreground")}>{label}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[--radix-popover-trigger-width] min-w-[240px] p-0" data-testid={`${testId}-list`}>
        <div className="relative border-b p-2">
          <Search className="absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Find ${noun}`} className="h-8 pl-7" />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          <button
            type="button"
            onClick={() => onChange([])}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
          >
            <Check className={cn("h-4 w-4", values.length === 0 ? "opacity-100" : "opacity-0")} />
            {allLabel}
          </button>
          {shown.map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
              <Checkbox checked={on.has(o)} onCheckedChange={() => toggle(o)} aria-label={o} />
              <span className="truncate">{o}</span>
            </label>
          ))}
          {shown.length === 0 && <p className="px-2 py-3 text-center text-xs text-muted-foreground">No match</p>}
        </div>
        {values.length > 0 && (
          <div className="flex items-center justify-between border-t px-2 py-1.5 text-xs text-muted-foreground">
            <span>{values.length} ticked</span>
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => onChange([])}>
              <X className="mr-1 h-3.5 w-3.5" /> Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
