import { useEffect, useMemo, useState } from "react";
import { Loader2, Scissors } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  buildSizeGroupParts,
  guessSizeParts,
  partIndexOfSize,
  readSizeGroupParts,
  sizeGroupPartLabel,
  type SizeGroupPart,
} from "@/lib/sizeGroupParts";

export type SplitGroup = { id: string; group_name: string; sizes: string[]; parts?: unknown };

type Props = {
  organizationId: string | undefined;
  group: SplitGroup | null;
  onClose: () => void;
  onSaved: () => void;
};

const PART_STYLES = [
  { chip: "border-sky-400 bg-sky-50 text-sky-900", btn: "bg-sky-600 text-white", head: "bg-sky-600" },
  { chip: "border-amber-400 bg-amber-50 text-amber-900", btn: "bg-amber-500 text-white", head: "bg-amber-500" },
  { chip: "border-emerald-400 bg-emerald-50 text-emerald-900", btn: "bg-emerald-600 text-white", head: "bg-emerald-600" },
];

/**
 * Settings → Product → Size Groups → Split (Tausif, 1 Jan 2027, KS FOOTWEAR: "divide size group,
 * S means small size, 1 size group into 2-3"). Each size is put in part 1, 2 or 3; the Sale Order
 * and Sale Bill qty windows then show each part as its own table. Products and stock don't change.
 */
export function SizeGroupSplitDialog({ organizationId, group, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [partCount, setPartCount] = useState(2);
  const [partOf, setPartOf] = useState<number[]>([]);
  const [names, setNames] = useState<string[]>(["", "", ""]);
  const [saving, setSaving] = useState(false);

  const saved = useMemo(() => readSizeGroupParts(group?.parts), [group]);
  const sizes = useMemo(() => group?.sizes ?? [], [group]);

  useEffect(() => {
    if (!group) return;
    if (saved.length) {
      // Sizes added after the split go to the last part.
      setPartOf(sizes.map((s) => {
        const i = partIndexOfSize(saved, s);
        return i >= 0 ? i : saved.length - 1;
      }));
      setPartCount(Math.min(3, saved.length));
      setNames([0, 1, 2].map((i) => saved[i]?.name ?? ""));
    } else {
      setPartOf(guessSizeParts(sizes));
      setPartCount(2);
      setNames(["", "", ""]);
    }
  }, [group, saved, sizes]);

  const preview: SizeGroupPart[] = useMemo(() => {
    return Array.from({ length: partCount }, (_, p) => ({
      name: names[p] || "",
      sizes: sizes.filter((_, i) => (partOf[i] ?? 0) === p),
    }));
  }, [partCount, names, sizes, partOf]);

  const changeCount = (n: number) => {
    setPartCount(n);
    // Sizes in a part that is removed go to the new last part.
    setPartOf((prev) => prev.map((p) => Math.min(p, n - 1)));
  };

  const save = async (parts: SizeGroupPart[] | null) => {
    if (!organizationId || !group) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("size_groups")
        .update({ parts: parts && parts.length ? parts : null })
        .eq("organization_id", organizationId)
        .eq("id", group.id);
      if (error) {
        const missing = /parts/i.test(error.message || "") && /column|schema/i.test(error.message || "");
        throw new Error(missing ? "Run SQL 246 in Supabase first (adds the parts column to size groups)." : error.message);
      }
      toast({
        title: parts && parts.length ? "Size group split" : "Split removed",
        description:
          parts && parts.length
            ? `${group.group_name}: ${parts.map((p, i) => sizeGroupPartLabel(p, i)).join(" | ")}`
            : `${group.group_name} shows as one table again.`,
      });
      onSaved();
      onClose();
    } catch (e) {
      toast({ title: "Could not save", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    const parts = buildSizeGroupParts(sizes, partOf.map((p) => Math.min(p, partCount - 1)), names);
    if (parts.length < 2) {
      toast({
        title: "Put sizes in at least 2 parts",
        description: "Every size is in one part now. Click a size's part number to move it.",
        variant: "destructive",
      });
      return;
    }
    void save(parts);
  };

  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-3xl" data-testid="size-group-split-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="h-5 w-5" /> Split size group: {group?.group_name}
          </DialogTitle>
          <DialogDescription>
            Divide this size group into 2 or 3 parts (for example small "S" sizes, then 11–13, then 1–5). In the Sale
            Order and Sale Bill size window each part shows as its own table with its own rate. Products, barcodes and
            stock do not change.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 text-sm">
          <span className="font-semibold">Parts:</span>
          {[2, 3].map((n) => (
            <Button
              key={n}
              type="button"
              size="sm"
              variant={partCount === n ? "default" : "outline"}
              onClick={() => changeCount(n)}
              data-testid={`split-count-${n}`}
            >
              {n}
            </Button>
          ))}
          <span className="ml-auto text-xs text-muted-foreground">Click 1 / 2 / 3 under a size to move it</span>
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2" data-testid="split-sizes">
          {sizes.map((s, i) => {
            const p = Math.min(partOf[i] ?? 0, partCount - 1);
            return (
              <div key={`${s}-${i}`} className={cn("rounded-md border-2 p-1 text-center", PART_STYLES[p].chip)}>
                <div className="text-[16px] font-extrabold">{s}</div>
                <div className="mt-1 flex justify-center gap-0.5">
                  {Array.from({ length: partCount }, (_, n) => (
                    <button
                      key={n}
                      type="button"
                      className={cn(
                        "h-6 w-6 rounded text-[12px] font-bold",
                        n === p ? PART_STYLES[n].btn : "bg-white text-slate-500 ring-1 ring-slate-300 hover:bg-slate-100",
                      )}
                      onClick={() => setPartOf((prev) => prev.map((x, j) => (j === i ? n : x)))}
                      aria-label={`${s} to part ${n + 1}`}
                      data-testid={`split-size-${s}-part-${n + 1}`}
                    >
                      {n + 1}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className={cn("grid gap-2", partCount === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {preview.map((part, p) => (
            <div key={p} className="overflow-hidden rounded-md border">
              <div className={cn("px-2 py-1 text-sm font-bold text-white", PART_STYLES[p].head)}>
                Part {p + 1} · {part.sizes.length} size{part.sizes.length === 1 ? "" : "s"}
              </div>
              <div className="space-y-1 p-2">
                <Input
                  value={names[p]}
                  onChange={(e) => setNames((prev) => prev.map((x, j) => (j === p ? e.target.value : x)))}
                  placeholder={part.sizes.length ? sizeGroupPartLabel({ name: "", sizes: part.sizes }, p) : "Name (optional)"}
                  className="h-8"
                  data-testid={`split-name-${p + 1}`}
                />
                <div className="text-xs text-muted-foreground">{part.sizes.join(", ") || "No sizes"}</div>
              </div>
            </div>
          ))}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <div>
            {saved.length ? (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void save(null)} data-testid="split-remove">
                Remove split
              </Button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" disabled={saving || sizes.length < 2} onClick={onSave} data-testid="split-save">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Scissors className="mr-2 h-4 w-4" />}
              Save split
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
