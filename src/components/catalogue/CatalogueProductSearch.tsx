import { useEffect, useRef, useState } from "react";
import { ImageOff, Loader2, Search, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { CataloguePickOption } from "@/hooks/useProductCatalogue";

/**
 * Product Catalogue search: typing filters the cards as before, and a list under the box shows
 * the matching products with tick boxes, so several can be put in the catalogue at once. The list
 * stays open while ticking; click outside or Esc closes it.
 */
export function CatalogueProductSearch({
  search,
  onSearch,
  options,
  loading,
  picked,
  onToggle,
  inputId = "catalogue-search",
  inputTestId,
  inputClassName,
  placeholder = "Product, brand, category, style",
}: {
  search: string;
  onSearch: (v: string) => void;
  options: CataloguePickOption[];
  loading: boolean;
  picked: string[];
  onToggle: (name: string) => void;
  /** Field Sales app: its own id, test id and bigger box. */
  inputId?: string;
  inputTestId?: string;
  inputClassName?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const on = new Set(picked);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const showList = open && search.trim().length > 0;

  return (
    <div
      ref={boxRef}
      className="relative"
      onKeyDown={(e) => {
        // Esc with the list open closes the list only (not the app's "Esc goes back").
        if (e.key === "Escape" && showList) {
          e.preventDefault();
          setOpen(false);
        }
      }}
    >
      <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={inputId}
        data-testid={inputTestId}
        value={search}
        onChange={(e) => {
          onSearch(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        className={inputClassName ?? "pl-8 pr-8"}
        autoComplete="off"
        aria-expanded={showList}
      />
      {search && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onSearch("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      {showList && (
        <div
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 min-w-[300px] overflow-y-auto rounded-md border bg-popover p-1 shadow-lg"
          data-testid="catalogue-search-list"
          // An open list: the app's global Esc-goes-back leaves Esc to it (isGlobalShortcutBlocked).
          role="listbox"
          aria-multiselectable="true"
          aria-label="Products to tick"
          data-state="open"
        >
          <p className="px-2 py-1 text-[11px] text-muted-foreground">Tick products to put only those in the catalogue</p>
          {loading && options.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching…
            </p>
          ) : options.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No product matches</p>
          ) : (
            options.map((o) => (
              <label
                key={o.name}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
                data-testid="catalogue-search-option"
              >
                <Checkbox checked={on.has(o.name)} onCheckedChange={() => onToggle(o.name)} aria-label={`Tick ${o.name}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{o.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[o.brand, o.category].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
                {!o.hasPhoto && (
                  <span title="No photo" className="shrink-0 text-muted-foreground">
                    <ImageOff className="h-3.5 w-3.5" />
                  </span>
                )}
              </label>
            ))
          )}
        </div>
      )}
    </div>
  );
}
