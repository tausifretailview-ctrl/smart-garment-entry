import { useCallback, useState } from "react";
import { Columns3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  WEBSITE_TABLE_COLUMNS,
  hiddenWebsiteColumnCount,
  isWebsiteColumnOn,
  parseWebsiteColumnPrefs,
  websiteColumnsStorageKey,
  type WebsiteColumnPrefs,
  type WebsiteTableId,
} from "@/lib/websiteTableColumns";

function readPrefs(table: WebsiteTableId): WebsiteColumnPrefs {
  try {
    return parseWebsiteColumnPrefs(window.localStorage.getItem(websiteColumnsStorageKey(table)));
  } catch {
    return {};
  }
}

/** Column choice for one Website table, kept on this computer. `show(key)` says if a column is on. */
export function useWebsiteColumns(table: WebsiteTableId) {
  const [prefs, setPrefs] = useState<WebsiteColumnPrefs>(() => readPrefs(table));
  const save = useCallback(
    (next: WebsiteColumnPrefs) => {
      setPrefs(next);
      try {
        window.localStorage.setItem(websiteColumnsStorageKey(table), JSON.stringify(next));
      } catch {
        /* private mode: keep for this visit only */
      }
    },
    [table],
  );
  const show = useCallback((key: string) => isWebsiteColumnOn(table, prefs, key), [table, prefs]);
  return { table, prefs, save, show };
}

export function WebsiteColumnsButton({ columns }: { columns: ReturnType<typeof useWebsiteColumns> }) {
  const { table, prefs, save, show } = columns;
  const hidden = hiddenWebsiteColumnCount(table, prefs);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-9 shrink-0 gap-1.5 px-3 text-sm font-semibold" data-testid={`website-columns-${table}`}>
          <Columns3 className="h-4 w-4" />
          Columns
          {hidden > 0 ? (
            <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{hidden} hidden</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3" data-testid={`website-columns-panel-${table}`}>
        <p className="text-[13px] font-bold text-slate-800">Columns to show</p>
        <p className="mb-2 text-[11px] text-slate-500">Product always shows. Saved for you on this computer.</p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {WEBSITE_TABLE_COLUMNS[table].map((c) => {
            const id = `website-col-${table}-${c.key}`;
            return (
              <label key={c.key} htmlFor={id} className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
                <Checkbox
                  id={id}
                  checked={show(c.key)}
                  onCheckedChange={(v) => save({ ...prefs, [c.key]: v === true })}
                  aria-label={`Show ${c.label}`}
                />
                {c.label}
              </label>
            );
          })}
        </div>
        <Button type="button" variant="ghost" size="sm" className="mt-2 h-7 px-2 text-xs" onClick={() => save({})}>
          Reset to default
        </Button>
      </PopoverContent>
    </Popover>
  );
}
