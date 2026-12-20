import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Loader2, PencilLine } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  isValidHsn,
  normalizeColorInput,
  normalizeHsnInput,
  PRODUCT_GST_RATES,
  updateProductsHsnGst,
} from "@/lib/data/productHsnGstBulk";
import { fetchProductsForBulkEdit, saveBulkProductEdit, undoBulkProductEdit } from "@/lib/data/productBulkEdit";
import {
  bulkEditPatchIsEmpty,
  planBulkProductEdit,
  type BulkEditPatch,
  type BulkEditPlanRow,
  type BulkNameEdit,
} from "@/utils/productBulkEditPlan";

const NO_GROUP = "__none__";

export type BulkEditDone = {
  updated: number;
  colorUpdated: number;
  colorSkipped: number;
  failed: Array<{ name: string; message: string }>;
  /** Puts back the old name / brand / category / style / size group / HSN / GST / status. */
  undo: (() => Promise<{ restored: number; failed: number }>) | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string | null | undefined;
  productIds: string[];
  sizeGroups: ReadonlyArray<{ id: string; group_name: string }>;
  categories?: readonly string[];
  onUpdated: (result: BulkEditDone) => void;
  onError: (message: string) => void;
};

type NameMode = BulkNameEdit["mode"];

function Field({
  id,
  label,
  on,
  setOn,
  children,
  hint,
}: {
  id: string;
  label: string;
  on: boolean;
  setOn: (v: boolean) => void;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5 rounded-md border p-2.5">
      <div className="flex items-center gap-2">
        <Checkbox id={id} checked={on} onCheckedChange={(c) => setOn(!!c)} />
        <Label htmlFor={id} className="font-medium">{label}</Label>
      </div>
      {on && children}
      {on && hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * Product Master → tick products → "Edit selected": change name, brand, category, style, size
 * group, HSN, GST %, colour and status of all of them in one window. Every box is "leave as is"
 * until ticked; Preview shows old → new for each product before anything is saved.
 */
export function BulkEditProductsDialog({
  open,
  onOpenChange,
  organizationId,
  productIds,
  sizeGroups,
  categories = [],
  onUpdated,
  onError,
}: Props) {
  const [nameOn, setNameOn] = useState(false);
  const [nameMode, setNameMode] = useState<NameMode>("replace");
  const [nameValue, setNameValue] = useState("");
  const [nameFind, setNameFind] = useState("");
  const [brandOn, setBrandOn] = useState(false);
  const [brand, setBrand] = useState("");
  const [categoryOn, setCategoryOn] = useState(false);
  const [category, setCategory] = useState("");
  const [styleOn, setStyleOn] = useState(false);
  const [style, setStyle] = useState("");
  const [groupOn, setGroupOn] = useState(false);
  const [groupId, setGroupId] = useState<string>("");
  const [hsnOn, setHsnOn] = useState(false);
  const [hsn, setHsn] = useState("");
  const [gstOn, setGstOn] = useState(false);
  const [gst, setGst] = useState("5");
  const [colorOn, setColorOn] = useState(false);
  const [color, setColor] = useState("");
  const [statusOn, setStatusOn] = useState(false);
  const [status, setStatus] = useState<"active" | "inactive">("active");

  const [plan, setPlan] = useState<BulkEditPlanRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNameOn(false);
    setNameMode("replace");
    setNameValue("");
    setNameFind("");
    setBrandOn(false);
    setBrand("");
    setCategoryOn(false);
    setCategory("");
    setStyleOn(false);
    setStyle("");
    setGroupOn(false);
    setGroupId("");
    setHsnOn(false);
    setHsn("");
    setGstOn(false);
    setGst("5");
    setColorOn(false);
    setColor("");
    setStatusOn(false);
    setStatus("active");
    setPlan(null);
  }, [open]);

  const groupNameById = useMemo(() => new Map(sizeGroups.map((g) => [g.id, g.group_name])), [sizeGroups]);

  const nameEdit: BulkNameEdit | undefined = !nameOn
    ? undefined
    : nameMode === "replace"
      ? { mode: "replace", find: nameFind, replace: nameValue }
      : { mode: nameMode, value: nameValue };

  const errors: string[] = [];
  if (nameOn && nameMode === "replace" && !nameFind.trim()) errors.push("Name: type the text to find.");
  if (nameOn && nameMode !== "replace" && !nameValue.trim()) errors.push("Name: type the new text.");
  if (groupOn && !groupId) errors.push("Size group: pick one.");
  if (hsnOn && !isValidHsn(hsn)) errors.push("HSN: 2 to 8 digits.");
  const colorValue = normalizeColorInput(color);
  if (colorOn && !colorValue) errors.push("Colour: type a colour.");

  const patch: BulkEditPatch = {
    ...(nameEdit ? { name: nameEdit } : {}),
    ...(brandOn ? { brand } : {}),
    ...(categoryOn ? { category } : {}),
    ...(styleOn ? { style } : {}),
    ...(groupOn && groupId ? { sizeGroupId: groupId === NO_GROUP ? null : groupId } : {}),
    ...(hsnOn ? { hsn } : {}),
    ...(gstOn ? { gstPercent: Number(gst) } : {}),
    ...(statusOn ? { status } : {}),
  };
  const nothingChosen = bulkEditPatchIsEmpty(patch) && !colorOn;

  // Any change to the boxes makes the preview out of date.
  const patchKey = JSON.stringify([patch, colorOn, colorValue]);
  useEffect(() => {
    setPlan(null);
  }, [patchKey]);

  const preview = async () => {
    if (!organizationId || errors.length || nothingChosen) return;
    setLoading(true);
    try {
      const products = await fetchProductsForBulkEdit(organizationId, productIds);
      const rows = planBulkProductEdit(products, patch, (id) => (id ? groupNameById.get(id) ?? "?" : "No size group"));
      if (colorOn) {
        for (const r of rows) if (!r.problem) r.changes.push({ label: "Colour", from: "", to: colorValue });
      }
      setPlan(rows);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not read the products.");
    } finally {
      setLoading(false);
    }
  };

  const changing = plan ? plan.filter((r) => !r.problem && r.changes.length > 0) : [];
  const problems = plan ? plan.filter((r) => r.problem) : [];

  const save = async () => {
    if (!organizationId || !plan || changing.length === 0) return;
    setSaving(true);
    try {
      const withColumns = changing.filter((r) => Object.keys(r.columns).length > 0);
      const saved = await saveBulkProductEdit(organizationId, withColumns);
      const failedIds = new Set(saved.failed.map((f) => f.id));
      const savedIds = new Set(withColumns.map((r) => r.id).filter((id) => !failedIds.has(id)));
      let colorUpdated = 0;
      let colorSkipped = 0;
      if (colorOn) {
        const colorIds = changing.map((r) => r.id).filter((id) => !failedIds.has(id));
        const res = await updateProductsHsnGst({ organizationId, productIds: colorIds, patch: { color: colorValue } });
        colorUpdated = res.updated;
        colorSkipped = res.colorSkipped;
      }
      const undoRows = withColumns;
      onUpdated({
        updated: savedIds.size,
        colorUpdated,
        colorSkipped,
        failed: saved.failed.map(({ name, message }) => ({ name, message })),
        undo:
          savedIds.size > 0
            ? async () => {
                const res = await undoBulkProductEdit(organizationId, undoRows, savedIds);
                return { restored: res.updated, failed: res.failed.length };
              }
            : null,
      });
      onOpenChange(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not update the products.");
    } finally {
      setSaving(false);
    }
  };

  const busy = loading || saving;

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PencilLine className="h-5 w-5 text-primary" />
            Edit selected products
          </DialogTitle>
          <DialogDescription>
            {productIds.length.toLocaleString("en-IN")} product{productIds.length === 1 ? "" : "s"} selected. Tick only what
            you want to change; everything else stays as it is. Stock, barcodes and prices are not touched, and bills already
            saved keep their old details.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-2">
          <Field id="be-name" label="Product name" on={nameOn} setOn={setNameOn}
            hint="Every barcode of the product shows the new name in POS, stock and reports.">
            <Select value={nameMode} onValueChange={(v) => setNameMode(v as NameMode)}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="replace">Replace text in the name</SelectItem>
                <SelectItem value="set">Set the whole name</SelectItem>
                <SelectItem value="prefix">Add text before the name</SelectItem>
                <SelectItem value="suffix">Add text after the name</SelectItem>
              </SelectContent>
            </Select>
            {nameMode === "replace" && (
              <Input className="h-9" placeholder="Find (e.g. RC )" value={nameFind} onChange={(e) => setNameFind(e.target.value)} />
            )}
            <Input
              className="h-9"
              placeholder={nameMode === "replace" ? "Replace with (blank removes it)" : "Text"}
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
            />
          </Field>

          <Field id="be-size-group" label="Size group" on={groupOn} setOn={setGroupOn}
            hint="Sizes, stock and barcodes stay; the group sets how sizes are grouped and ordered.">
            <Select value={groupId} onValueChange={setGroupId}>
              <SelectTrigger className="h-9"><SelectValue placeholder="Pick a size group" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_GROUP}>No size group</SelectItem>
                {sizeGroups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>{g.group_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="be-brand" label="Brand" on={brandOn} setOn={setBrandOn} hint="Leave blank to clear the brand.">
            <Input className="h-9" placeholder="e.g. RED CHIEF" value={brand} onChange={(e) => setBrand(e.target.value.toUpperCase())} />
          </Field>

          <Field id="be-category" label="Category" on={categoryOn} setOn={setCategoryOn} hint="Leave blank to clear the category.">
            <Input className="h-9" list="be-category-list" placeholder="e.g. GENTS SHOES" value={category} onChange={(e) => setCategory(e.target.value)} />
            <datalist id="be-category-list">
              {categories.map((c) => <option key={c} value={c} />)}
            </datalist>
          </Field>

          <Field id="be-style" label="Style" on={styleOn} setOn={setStyleOn} hint="Leave blank to clear the style.">
            <Input className="h-9" value={style} onChange={(e) => setStyle(e.target.value)} />
          </Field>

          <Field id="be-colour" label="Colour" on={colorOn} setOn={setColorOn}
            hint="Goes on every size of the product. Products in more than one colour are skipped. Undo does not cover colour.">
            <Input className="h-9" placeholder="e.g. TAN" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} />
          </Field>

          <Field id="be-hsn" label="HSN code" on={hsnOn} setOn={setHsnOn}>
            <Input className="h-9" inputMode="numeric" placeholder="e.g. 6403" value={hsn} onChange={(e) => setHsn(normalizeHsnInput(e.target.value))} />
          </Field>

          <Field id="be-gst" label="GST %" on={gstOn} setOn={setGstOn} hint="Sets product, sale and purchase GST % together.">
            <Select value={gst} onValueChange={setGst}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PRODUCT_GST_RATES.map((rate) => (
                  <SelectItem key={rate} value={String(rate)}>{rate}%</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="be-status" label="Status" on={statusOn} setOn={setStatusOn}>
            <Select value={status} onValueChange={(v) => setStatus(v as "active" | "inactive")}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>

        {errors.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-destructive">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}

        {plan && (
          <div className="space-y-2" data-testid="bulk-edit-preview">
            <p className="text-sm font-medium">
              {changing.length.toLocaleString("en-IN")} of {plan.length.toLocaleString("en-IN")} product
              {plan.length === 1 ? "" : "s"} will change
              {plan.length - changing.length - problems.length > 0
                ? ` (${plan.length - changing.length - problems.length} already have these values)`
                : ""}
              .
            </p>
            {problems.length > 0 && (
              <p className="text-xs text-destructive">
                Left out: {problems.slice(0, 5).map((p) => `${p.name} (${p.problem})`).join(", ")}
                {problems.length > 5 ? ` and ${problems.length - 5} more` : ""}
              </p>
            )}
            {changing.length > 0 && (
              <div className="max-h-72 overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      <th className="px-2 py-1.5 text-left">Product</th>
                      <th className="px-2 py-1.5 text-left">Field</th>
                      <th className="px-2 py-1.5 text-left">Now</th>
                      <th className="px-2 py-1.5 text-left">New</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changing.slice(0, 200).flatMap((r) =>
                      r.changes.map((c, i) => (
                        <tr key={`${r.id}-${c.label}`} className="border-t">
                          <td className="px-2 py-1 font-medium">{i === 0 ? r.name : ""}</td>
                          <td className="px-2 py-1 text-muted-foreground">{c.label}</td>
                          <td className="px-2 py-1 text-muted-foreground line-through">{c.from}</td>
                          <td className="px-2 py-1 font-semibold text-primary">{c.to}</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
                {changing.length > 200 && (
                  <p className="p-2 text-xs text-muted-foreground">Showing the first 200 products.</p>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          {!plan ? (
            <Button onClick={() => void preview()} disabled={busy || nothingChosen || errors.length > 0 || !organizationId}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Preview changes
            </Button>
          ) : (
            <Button onClick={() => void save()} disabled={busy || changing.length === 0}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save {changing.length.toLocaleString("en-IN")} product{changing.length === 1 ? "" : "s"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
