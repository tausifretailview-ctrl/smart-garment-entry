import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Scissors, Search, Shirt, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_ROW,
  INSIGHTS_NEUTRAL_TH,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import { cn } from "@/lib/utils";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useManufacturerERP } from "@/hooks/useManufacturerERP";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { mtr, pcs } from "@/components/manufacturing/mfgData";
import {
  WORKSHOP_SETUP_NOTE,
  addWorkshop,
  isMissingWorkshopSetup,
  removeWorkshop,
  updateWorkshop,
  useMfgWorkshops,
  useWorkshopStock,
  workshopErrorText,
  workshopStockKey,
  workshopsKey,
  type MfgWorkshop,
} from "@/components/manufacturing/mfgWorkshops";
import { EMPTY_WORKSHOP, cleanWorkshopInput, summariseWorkshopStock, type WorkshopInput } from "@/utils/mfgWorkshop";

type Draft = Record<Exclude<keyof WorkshopInput, "active">, string> & { active: boolean };

const toDraft = (w: WorkshopInput): Draft => ({
  name: w.name || "",
  contact_person: w.contact_person || "",
  phone: w.phone || "",
  address: w.address || "",
  gstin: w.gstin || "",
  notes: w.notes || "",
  active: w.active !== false,
});

/** Master → Workshop Master: outside units that take fabric and give ready-made pieces. */
export default function WorkshopMaster() {
  const { currentOrganization } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const mfg = useManufacturerERP();
  const orgId = currentOrganization?.id;
  const queryClient = useQueryClient();
  const query = useMfgWorkshops(mfg.enabled ? orgId : undefined);
  const stock = useWorkshopStock(orgId, mfg.enabled && !query.error);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<MfgWorkshop | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(toDraft(EMPTY_WORKSHOP));
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<MfgWorkshop | null>(null);

  const notSetUp = isMissingWorkshopSetup(query.error);
  const summaries = useMemo(() => summariseWorkshopStock(stock.data ?? []), [stock.data]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = query.data ?? [];
    if (!q) return list;
    return list.filter((w) =>
      [w.name, w.contact_person, w.phone, w.gstin, w.address].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [query.data, search]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: workshopsKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: workshopStockKey(orgId) });
  };

  const save = useMutation({
    mutationFn: async () => {
      const checked = cleanWorkshopInput(draft);
      if (checked.ok === false) throw new Error(checked.error);
      if (editing) await updateWorkshop(orgId!, editing.id, checked.value);
      else await addWorkshop(orgId!, checked.value);
      return checked.value.name;
    },
    onSuccess: (name) => {
      toast.success(editing ? `${name} saved` : `${name} added`);
      setOpen(false);
      refresh();
    },
    onError: (err: unknown) => setError(workshopErrorText(err)),
  });

  const remove = useMutation({
    mutationFn: (w: MfgWorkshop) => removeWorkshop(orgId!, w.id),
    onSuccess: (_d, w) => {
      toast.success(`${w.name} removed`);
      setRemoving(null);
      refresh();
    },
    onError: (err: unknown) => {
      toast.error(workshopErrorText(err));
      setRemoving(null);
    },
  });

  const openAdd = () => {
    setEditing(null);
    setDraft(toDraft(EMPTY_WORKSHOP));
    setError(null);
    setOpen(true);
  };
  const openEdit = (w: MfgWorkshop) => {
    setEditing(w);
    setDraft(toDraft(w));
    setError(null);
    setOpen(true);
  };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  return (
    <WorkspacePage
      icon={Scissors}
      title="Workshop Master"
      subtitle="Outside workshops that take your fabric and give ready-made pieces."
      scrollBody={false}
      testId="workshop-master-page"
      actions={
        mfg.enabled ? (
          <>
            <Button size="sm" variant="outline" className="h-9 px-3 text-sm" onClick={() => orgNavigate("/fabric-to-workshop")}>
              <Shirt className="mr-1 h-4 w-4" /> Fabric to Workshop
            </Button>
            <Button
              size="sm"
              className="h-9 bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              onClick={openAdd}
              disabled={!orgId || notSetUp}
            >
              <Plus className="mr-1 h-4 w-4" /> Add workshop
            </Button>
          </>
        ) : null
      }
    >
      {!mfg.enabled ? (
        <Card className="rounded-lg border border-slate-200 p-0 shadow-sm">
          <div className="space-y-2 py-10 text-center">
            <p className="font-medium">Manufacturer ERP is off for this shop</p>
            <p className="text-sm text-muted-foreground">Turn it on in Settings &gt; Product &gt; Manufacturer ERP.</p>
          </div>
        </Card>
      ) : (
        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 p-0 shadow-sm">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 bg-white px-3 py-2.5">
            <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-sm font-medium tabular-nums text-slate-600">
              {rows.length} workshop{rows.length === 1 ? "" : "s"}
            </span>
            <div className="relative min-w-[12rem] flex-1">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, contact, phone, GSTIN…"
                className="h-9 border-slate-200 bg-white pl-9 text-sm"
                aria-label="Search workshops"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto bg-white tab-scroll-stable">
            {notSetUp ? (
              <p className="m-4 rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{WORKSHOP_SETUP_NOTE}</p>
            ) : query.error ? (
              <p className="m-4 py-6 text-center text-sm text-destructive">Could not load workshops. {workshopErrorText(query.error)}</p>
            ) : (
              <Table className="w-full min-w-max">
                <InsightsTableHeader>
                  <TableHead className={INSIGHTS_NEUTRAL_TH}>Workshop</TableHead>
                  <TableHead className={INSIGHTS_NEUTRAL_TH}>Contact</TableHead>
                  <TableHead className={INSIGHTS_NEUTRAL_TH}>GSTIN</TableHead>
                  <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Fabric with them</TableHead>
                  <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Ready pieces received</TableHead>
                  <TableHead className={INSIGHTS_NEUTRAL_TH}>Status</TableHead>
                  <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "w-24 text-right")}>Actions</TableHead>
                </InsightsTableHeader>
                <TableBody>
                  {rows.map((w) => {
                    const s = summaries.get(w.id);
                    return (
                      <TableRow key={w.id} className={cn(INSIGHTS_BODY_ROW, "cursor-pointer")} onDoubleClick={() => openEdit(w)}>
                        <TableCell className={INSIGHTS_BODY_CELL}>
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <Scissors className="h-4 w-4 text-muted-foreground" />
                            {w.name}
                          </div>
                          {w.address ? <div className="max-w-[22rem] truncate text-xs text-muted-foreground">{w.address}</div> : null}
                        </TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}>
                          <div>{w.contact_person || "—"}</div>
                          {w.phone ? (
                            <a className="text-xs text-primary" href={`tel:${w.phone}`} onClick={(e) => e.stopPropagation()}>
                              {w.phone}
                            </a>
                          ) : null}
                        </TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "font-mono text-sm")}>{w.gstin || "—"}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-right font-semibold tabular-nums")}>
                          {s && s.balance > 0.0005 ? mtr(s.balance) : "—"}
                        </TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-right tabular-nums")}>{s && s.ready > 0 ? pcs(s.ready) : "—"}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}>
                          {w.active ? (
                            <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">Active</Badge>
                          ) : (
                            <Badge variant="secondary">Not active</Badge>
                          )}
                        </TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-right")}>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${w.name}`} onClick={() => openEdit(w)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            aria-label={`Remove ${w.name}`}
                            onClick={() => setRemoving(w)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                        {query.isLoading ? "Loading…" : search ? "No workshop matches your search." : "No workshops yet. Add your first one."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            )}
          </div>
        </Card>
      )}

      <Dialog open={open} onOpenChange={(next) => !save.isPending && setOpen(next)}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit workshop" : "Add workshop"}</DialogTitle>
            <DialogDescription>Only the name is required.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              save.mutate();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label htmlFor="ws-name">Workshop name *</Label>
                <Input id="ws-name" autoFocus value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Shree Fashion Works" />
              </div>
              <div>
                <Label htmlFor="ws-contact">Contact person</Label>
                <Input id="ws-contact" value={draft.contact_person} onChange={(e) => set("contact_person", e.target.value)} />
              </div>
              <div>
                <Label htmlFor="ws-phone">Phone</Label>
                <Input id="ws-phone" inputMode="tel" value={draft.phone} onChange={(e) => set("phone", e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ws-gstin">GSTIN</Label>
                <Input id="ws-gstin" value={draft.gstin} onChange={(e) => set("gstin", e.target.value)} placeholder="15 characters, if the workshop has one" />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ws-address">Address</Label>
                <Textarea id="ws-address" rows={2} value={draft.address} onChange={(e) => set("address", e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ws-notes">Notes</Label>
                <Textarea
                  id="ws-notes"
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  placeholder="Job rates, what they make, anything staff should know"
                />
              </div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <Switch checked={draft.active} onCheckedChange={(v) => set("active", v)} />
                Active (can be picked when fabric is issued)
              </label>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={save.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? "Saving…" : editing ? "Save" : "Add workshop"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={removing != null} onOpenChange={(next) => !next && setRemoving(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>
              A workshop that already has fabric or ready stock entries cannot be removed. Mark it not active instead.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => removing && remove.mutate(removing)}>
              {remove.isPending ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </WorkspacePage>
  );
}
