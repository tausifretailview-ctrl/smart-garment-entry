import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AdaptiveCustomerPicker } from "@/components/mobile/AdaptiveCustomerPicker";
import { searchCustomersForPaymentPicker } from "@/utils/customerPaymentPickerList";
import {
  createPdcCheque,
  defaultPdcDate,
  isPdcTableMissing,
  SQL237_HINT,
  updatePdcCheque,
  validatePdcInput,
  ymd,
  type PdcCheque,
} from "@/lib/pdcCheques";

/**
 * Add / edit a post-dated cheque (office). With `fixedCustomer` the customer cannot be
 * changed (opened from a customer's ledger or the Field Sales app).
 */
export function PdcChequeFormDialog({
  open,
  onOpenChange,
  organizationId,
  editing,
  fixedCustomer,
  source = "office",
  receivedByName,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  editing?: PdcCheque | null;
  fixedCustomer?: { id: string; name: string } | null;
  source?: "office" | "field_app";
  receivedByName?: string | null;
  onSaved?: () => void;
}) {
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState(defaultPdcDate());
  const [amount, setAmount] = useState("");
  const [bankName, setBankName] = useState("");
  const [receivedDate, setReceivedDate] = useState(ymd(new Date()));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCustomerId(editing?.customer_id ?? fixedCustomer?.id ?? "");
    setCustomerName(editing?.customers?.customer_name ?? fixedCustomer?.name ?? "");
    setSearch("");
    setChequeNumber(editing?.cheque_number ?? "");
    setChequeDate(editing?.cheque_date ?? defaultPdcDate());
    setAmount(editing ? String(editing.amount) : "");
    setBankName(editing?.bank_name ?? "");
    setReceivedDate(editing?.received_date ?? ymd(new Date()));
    setNotes(editing?.notes ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, fixedCustomer?.id]);

  const term = search.trim();
  const { data: options = [], isFetching } = useQuery({
    queryKey: ["pdc-customer-search", organizationId, term],
    queryFn: () => searchCustomersForPaymentPicker(organizationId, term),
    enabled: open && !fixedCustomer && !editing && term.length >= 2,
    staleTime: 30_000,
  });

  const save = async () => {
    const input = {
      customer_id: customerId,
      cheque_number: chequeNumber,
      cheque_date: chequeDate,
      amount: Number(amount),
      bank_name: bankName,
      received_date: receivedDate,
      notes,
    };
    const problem = validatePdcInput(input);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updatePdcCheque(editing.id, {
          cheque_number: chequeNumber.trim(),
          cheque_date: chequeDate,
          amount: Math.round(Number(amount) * 100) / 100,
          bank_name: bankName.trim() || null,
          received_date: receivedDate,
          notes: notes.trim() || null,
        });
        toast.success("PDC cheque updated");
      } else {
        await createPdcCheque(organizationId, { ...input, source, received_by_name: receivedByName ?? null });
        toast.success("PDC cheque saved. The balance changes only when it is cleared.");
      }
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(isPdcTableMissing(err) ? SQL237_HINT : `Could not save: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const customerLocked = !!fixedCustomer || !!editing;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="pdc-form">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit PDC cheque" : "Add PDC cheque"}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            {customerLocked ? (
              <>
                <Label>Customer</Label>
                <div className="flex h-10 items-center rounded-md border bg-slate-50 px-3 text-sm font-semibold">{customerName}</div>
              </>
            ) : (
              <AdaptiveCustomerPicker
                label="Customer"
                open={pickerOpen}
                onOpenChange={setPickerOpen}
                selectedId={customerId || null}
                selectedLabel={customerName}
                searchTerm={search}
                onSearchTermChange={setSearch}
                options={options.map((c) => ({ id: c.id, customer_name: c.customer_name, phone: c.phone, outstandingBalance: c.outstandingBalance }))}
                onSelect={(c) => {
                  setCustomerId(c.id);
                  setCustomerName(c.customer_name);
                  setPickerOpen(false);
                }}
                showOutstanding
                isLoading={isFetching}
                loadingMessage="Searching customers..."
                emptyMessage={term.length < 2 ? "Type 2 letters of the name or mobile" : "No customer found"}
              />
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="pdc-no">Cheque No.</Label>
            <Input id="pdc-no" value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} autoComplete="off" className="no-uppercase" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pdc-date">Cheque Date</Label>
            <Input id="pdc-date" type="date" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pdc-amount">Amount (₹)</Label>
            <Input id="pdc-amount" type="number" inputMode="decimal" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pdc-bank">Bank</Label>
            <Input id="pdc-bank" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. HDFC Bank" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pdc-received">Received on</Label>
            <Input id="pdc-received" type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="pdc-notes">Note</Label>
            <Textarea id="pdc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="no-uppercase" />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          A PDC cheque does not change the customer's balance. On the cheque date press Clear on PDC Cheques to post it in the ledger.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Close
          </Button>
          <Button onClick={() => void save()} disabled={saving} className="bg-teal-700 hover:bg-teal-800">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
