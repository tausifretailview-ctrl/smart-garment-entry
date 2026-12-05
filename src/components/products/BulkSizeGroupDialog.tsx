import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Ruler } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { refreshSizeGroupsCache, useSizeGroups } from "@/lib/data/sizeGroups";
import {
  createSizeGroup,
  fetchProductSizes,
  findDuplicateSizeGroup,
  friendlySizeGroupError,
  setProductsSizeGroup,
  sizesForNewGroup,
  sizesOutsideGroup,
} from "@/lib/sizeGroupActions";

const NEW = "__new__";
const NONE = "__none__";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string | null | undefined;
  /** Selected products: id + name (names are shown when sizes are missing from the group). */
  products: Array<{ id: string; name: string }>;
  onUpdated: (result: { updated: number; groupName: string | null }) => void;
  onError: (message: string) => void;
};

const groupSizes = (sizes: unknown): string[] => (Array.isArray(sizes) ? sizes.map((s) => String(s)) : []);

/**
 * Product Master: put the selected products in one size group (Kids / Boys / Gents …), or make a
 * new group from their sizes. The group names each price lot's section in the Field Sales size
 * sheet and sets the order of its sizes (11, 12, 13, 1 …).
 */
export function BulkSizeGroupDialog({ open, onOpenChange, organizationId, products, onUpdated, onError }: Props) {
  const queryClient = useQueryClient();
  const { data: groups = [] } = useSizeGroups(organizationId ?? undefined);
  const [choice, setChoice] = useState<string>("");
  const [newName, setNewName] = useState("");
  const [sizesByProduct, setSizesByProduct] = useState<Map<string, string[]> | null>(null);
  const [saving, setSaving] = useState(false);
  const productIdsKey = products.map((p) => p.id).join(",");

  useEffect(() => {
    if (!open) return;
    setChoice("");
    setNewName("");
    setSizesByProduct(null);
    if (!organizationId || !productIdsKey) return;
    let cancelled = false;
    fetchProductSizes(organizationId, productIdsKey.split(","))
      .then((map) => {
        if (!cancelled) setSizesByProduct(map);
      })
      .catch(() => {
        if (!cancelled) setSizesByProduct(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, [open, organizationId, productIdsKey]);

  const newSizes = useMemo(() => (sizesByProduct ? sizesForNewGroup(sizesByProduct) : []), [sizesByProduct]);
  const chosenGroup = groups.find((g) => g.id === choice);
  const outside = useMemo(
    () => (chosenGroup && sizesByProduct ? sizesOutsideGroup(sizesByProduct, groupSizes(chosenGroup.sizes)) : new Map<string, string[]>()),
    [chosenGroup, sizesByProduct],
  );
  const nameById = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);
  const duplicate = choice === NEW ? findDuplicateSizeGroup(groups, newName) : undefined;
  const newError =
    choice === NEW
      ? !newName.trim()
        ? "Enter a name, e.g. KIDS"
        : duplicate
          ? `"${duplicate.group_name}" already exists — pick it from the list.`
          : newSizes.length === 0 && sizesByProduct
            ? "The selected products have no sizes."
            : null
      : null;
  const canSave = !!organizationId && products.length > 0 && !!choice && !newError && !saving && (choice !== NEW || !!sizesByProduct);

  const save = async () => {
    if (!canSave || !organizationId) return;
    setSaving(true);
    try {
      let groupId: string | null = null;
      let groupName: string | null = null;
      if (choice === NEW) {
        groupId = await createSizeGroup(organizationId, newName, newSizes);
        groupName = newName.trim();
      } else if (choice !== NONE) {
        groupId = choice;
        groupName = chosenGroup?.group_name ?? null;
      }
      const updated = await setProductsSizeGroup(organizationId, products.map((p) => p.id), groupId);
      await refreshSizeGroupsCache(queryClient, organizationId);
      onUpdated({ updated, groupName });
      onOpenChange(false);
    } catch (error) {
      onError(friendlySizeGroupError(error, "Could not change the size group."));
    } finally {
      setSaving(false);
    }
  };

  const outsideList = [...outside.entries()];

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-md" data-testid="bulk-size-group-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ruler className="h-5 w-5 text-primary" />
            Change size group
          </DialogTitle>
          <DialogDescription>
            {products.length} product{products.length === 1 ? "" : "s"} selected. The size group names each price
            lot in the Field Sales size sheet (Kids / Boys / Gents) and sets the order of its sizes.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="font-medium">Size group</Label>
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger data-testid="bulk-size-group-select">
                <SelectValue placeholder="Pick a size group" />
              </SelectTrigger>
              <SelectContent>
                {groups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.group_name} ({groupSizes(g.sizes).join(", ")})
                  </SelectItem>
                ))}
                <SelectItem value={NEW}>+ New size group from these products' sizes</SelectItem>
                <SelectItem value={NONE}>No size group</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {choice === NEW && (
            <div className="space-y-2">
              <Label htmlFor="bulk-size-group-name" className="font-medium">New group name</Label>
              <Input
                id="bulk-size-group-name"
                placeholder="e.g. KIDS"
                value={newName}
                onChange={(e) => setNewName(e.target.value.toUpperCase())}
                aria-invalid={!!newError}
                data-testid="bulk-size-group-name"
              />
              <p className="text-xs text-muted-foreground" data-testid="bulk-size-group-new-sizes">
                {sizesByProduct ? `Sizes: ${newSizes.join(", ") || "—"}` : "Reading sizes…"}
              </p>
              <p className="text-xs text-muted-foreground">Change the order of the sizes later in Settings → Size groups.</p>
              {newError && <p className="text-xs text-destructive">{newError}</p>}
            </div>
          )}

          {chosenGroup && outsideList.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="bulk-size-group-outside">
              <p className="font-semibold">
                {outsideList.length} product{outsideList.length === 1 ? " has" : "s have"} sizes not in {chosenGroup.group_name}:
              </p>
              <ul className="mt-1 max-h-28 list-disc overflow-y-auto pl-4">
                {outsideList.slice(0, 20).map(([id, sizes]) => (
                  <li key={id}>
                    {nameById.get(id) || "Product"}: {sizes.join(", ")}
                  </li>
                ))}
              </ul>
              <p className="mt-1">They still sell; those sizes show after the group's sizes.</p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!canSave} data-testid="bulk-size-group-save">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Update {products.length} product{products.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
