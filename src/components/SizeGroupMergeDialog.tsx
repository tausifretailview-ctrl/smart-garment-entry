import { useEffect, useMemo, useState } from "react";
import { Loader2, Merge } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  countProductsUsingSizeGroup,
  friendlySizeGroupError,
  isFreeSizeGroup,
  mergeSizeGroups,
  mergedSizeGroupSizes,
  sameSizeSet,
  type SizeGroupLite,
} from "@/lib/sizeGroupActions";

interface SizeGroupMergeDialogProps {
  organizationId: string | undefined;
  open: boolean;
  allGroups: SizeGroupLite[];
  onClose: () => void;
  onMerged: () => void;
}

/**
 * Settings → Product → "Merge size groups": keep one group, tick the groups made by mistake;
 * their products move to the kept group (which takes their sizes too), then they are deleted.
 */
export function SizeGroupMergeDialog({ organizationId, open, allGroups, onClose, onMerged }: SizeGroupMergeDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [keepId, setKeepId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [addSizes, setAddSizes] = useState(true);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKeepId("");
    setPicked([]);
    setAddSizes(true);
    setCounts({});
  }, [open]);

  const keep = allGroups.find((g) => g.id === keepId) ?? null;
  // Groups with the kept group's sizes first: those are the copies made by mistake.
  const others = useMemo(() => {
    if (!keep) return [];
    const list = allGroups.filter((g) => g.id !== keep.id && !isFreeSizeGroup(g));
    return [...list.filter((g) => sameSizeSet(g.sizes, keep.sizes)), ...list.filter((g) => !sameSizeSet(g.sizes, keep.sizes))];
  }, [allGroups, keep]);
  const chosen = others.filter((g) => picked.includes(g.id));

  // How many products each ticked group has (they move to the kept group).
  useEffect(() => {
    if (!organizationId) return;
    const missing = picked.filter((id) => counts[id] === undefined);
    if (!missing.length) return;
    let cancelled = false;
    void Promise.all(
      missing.map((id) =>
        countProductsUsingSizeGroup(organizationId, id)
          .then((n) => [id, n] as const)
          .catch(() => [id, -1] as const),
      ),
    ).then((rows) => {
      if (!cancelled) setCounts((prev) => ({ ...prev, ...Object.fromEntries(rows) }));
    });
    return () => {
      cancelled = true;
    };
  }, [picked, organizationId, counts]);

  const mergedSizes = keep ? mergedSizeGroupSizes(keep.sizes, chosen.map((g) => g.sizes)) : [];
  const newSizes = keep ? mergedSizes.slice(mergedSizeGroupSizes(keep.sizes, []).length) : [];
  const products = chosen.reduce((n, g) => n + Math.max(0, counts[g.id] ?? 0), 0);
  const countsReady = chosen.every((g) => counts[g.id] !== undefined);

  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => (on ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));

  const pickKeep = (id: string) => {
    setKeepId(id);
    const k = allGroups.find((g) => g.id === id);
    // Tick the groups with exactly the same sizes for the user.
    setPicked(
      k ? allGroups.filter((g) => g.id !== id && !isFreeSizeGroup(g) && sameSizeSet(g.sizes, k.sizes)).map((g) => g.id) : [],
    );
  };

  const handleMerge = async () => {
    if (!organizationId || !keep || chosen.length === 0) return;
    setWorking(true);
    try {
      await mergeSizeGroups(
        organizationId,
        keep.id,
        chosen.map((g) => g.id),
        addSizes && newSizes.length > 0 ? mergedSizes : null,
      );
      toast({
        title: "Size groups merged",
        description: `${chosen.length} group${chosen.length === 1 ? "" : "s"} merged into "${keep.group_name}"${
          products > 0 ? `; ${products} product${products === 1 ? "" : "s"} moved` : ""
        }`,
      });
      onMerged();
      onClose();
    } catch (err) {
      toast({
        title: "Could not finish the merge",
        description: `${friendlySizeGroupError(err, "Merge failed")}. Groups already merged stay merged; merge again to finish.`,
        variant: "destructive",
      });
      onMerged();
    } finally {
      // Sales, Purchase, Size Stock and Product Master read the cached list.
      void queryClient.invalidateQueries({ queryKey: ["size-groups"] });
      setWorking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !working && onClose()}>
      <DialogContent className="max-w-xl" data-testid="size-group-merge-dialog">
        <DialogHeader>
          <DialogTitle>Merge size groups</DialogTitle>
          <DialogDescription>
            Made the same size group twice? Keep one; the products of the others move to it and the others are deleted.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>1. Keep this size group</Label>
            <Select value={keepId} onValueChange={pickKeep}>
              <SelectTrigger data-testid="size-group-merge-keep">
                <SelectValue placeholder="Select the group to keep" />
              </SelectTrigger>
              <SelectContent className="bg-background max-h-72">
                {allGroups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.group_name}
                    {g.sizes.length > 0 ? ` (${g.sizes.join(", ")})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {keep && (
            <div className="space-y-2">
              <Label>2. Merge these into "{keep.group_name}"</Label>
              {others.length === 0 ? (
                <p className="text-sm text-muted-foreground">No other size groups.</p>
              ) : (
                <div className="max-h-64 overflow-y-auto rounded-md border divide-y" data-testid="size-group-merge-list">
                  {others.map((g) => {
                    const same = sameSizeSet(g.sizes, keep.sizes);
                    const on = picked.includes(g.id);
                    const n = counts[g.id];
                    return (
                      <label
                        key={g.id}
                        className={cn("flex items-start gap-2 px-3 py-2 cursor-pointer hover:bg-muted/50", on && "bg-primary/5")}
                        data-testid="size-group-merge-row"
                      >
                        <Checkbox checked={on} onCheckedChange={(v) => toggle(g.id, v === true)} className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-sm">{g.group_name}</span>
                            {same && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                Same sizes
                              </span>
                            )}
                            {on && n !== undefined && n >= 0 && (
                              <span className="text-xs text-muted-foreground">
                                {n} product{n === 1 ? "" : "s"}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground truncate">{g.sizes.join(", ")}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {keep && chosen.length > 0 && (
            <div className="rounded-md bg-muted/50 p-3 text-sm space-y-2" data-testid="size-group-merge-summary">
              {newSizes.length > 0 && (
                <label className="flex items-start gap-2 cursor-pointer">
                  <Checkbox
                    checked={addSizes}
                    onCheckedChange={(v) => setAddSizes(v === true)}
                    className="mt-0.5"
                    data-testid="size-group-merge-add-sizes"
                  />
                  <span>
                    Add size {newSizes.join(", ")} to "{keep.group_name}"
                  </span>
                </label>
              )}
              <p data-testid="size-group-merge-sizes">
                Sizes after merge: {(addSizes ? mergedSizes : keep.sizes).join(", ")}
              </p>
              <p className="text-muted-foreground">
                {countsReady ? `${products} product${products === 1 ? "" : "s"} move to "${keep.group_name}". ` : "Counting products… "}
                {chosen.map((g) => `"${g.group_name}"`).join(", ")} will be deleted. Stock and barcodes do not change.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={working}>
            Cancel
          </Button>
          <Button
            onClick={handleMerge}
            disabled={working || !keep || chosen.length === 0}
            data-testid="size-group-merge-confirm"
          >
            {working ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Merge className="h-4 w-4 mr-2" />}
            {chosen.length > 0 ? `Merge ${chosen.length} group${chosen.length === 1 ? "" : "s"}` : "Merge"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
