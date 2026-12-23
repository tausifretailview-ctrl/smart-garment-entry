import { insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CalendarIcon, History, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccountsExportButtons } from "@/components/accounts/AccountsExportButtons";
import { AccountsHistoryPanel } from "@/components/accounts/AccountsHistoryPanel";
import { AccountsHistoryWindow } from "@/components/accounts/AccountsHistoryWindow";
import { Badge } from "@/components/ui/badge";
import {
  accountsHistoryTableClass,
  accountsHistoryThClass,
  paymentPickerAmountClass,
  paymentPickerRefClass,
} from "@/components/accounts/accountsHistoryUi";
import { format } from "date-fns";
import { useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { rollbackStep } from "@/lib/rollbackStep";
import { toast } from "sonner";
import {
  deleteJournalEntryByReference,
  recordSalaryVoucherJournalEntry,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { paymentSubmitInlineClass } from "@/utils/paymentTabLayout";

const EMPLOYEE_PAGE_SIZE = 200;
const EMPLOYEE_LIST_COLUMNS = "id, employee_name, phone, designation, status";

interface EmployeeSalaryTabProps {
  organizationId: string;
  vouchers: any[] | undefined;
  embedded?: boolean;
  fullPage?: boolean;
  visitedTabs?: ReadonlySet<string>;
}

export function EmployeeSalaryTab({
  organizationId,
  vouchers,
  embedded = false,
  fullPage = false,
  visitedTabs,
}: EmployeeSalaryTabProps) {
  const shell = embedded || fullPage;
  const tabActive = shell || (visitedTabs?.has("employee-salary") ?? true);
  const queryClient = useQueryClient();
  const formatEntryDateTime = (value: string | null | undefined) => {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : format(date, "dd/MM/yyyy, hh:mm a");
  };
  const [voucherDate, setVoucherDate] = useState<Date>(new Date());
  const [referenceId, setReferenceId] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [salaryDeleteTarget, setSalaryDeleteTarget] = useState<{ id: string; voucherNumber: string } | null>(
    null
  );

  /** Bumped after each save so the Employee box is rebuilt empty (a Radix Select kept showing the
   *  last name after its value was cleared, and the next save then said "Please select an employee"). */
  const [formResetKey, setFormResetKey] = useState(0);
  const employeeTriggerRef = useRef<HTMLButtonElement>(null);
  /** Floating "Salary History" window (like Customer Receipts on Customer Payment). */
  const [historyOpen, setHistoryOpen] = useState(false);

  const [employeePageCount, setEmployeePageCount] = useState(1);
  const [salarySearch, setSalarySearch] = useState("");

  const { data: employees = [], isFetching: isFetchingEmployees } = useQuery({
    queryKey: ["employees", organizationId, "list", employeePageCount],
    queryFn: async () => {
      const limit = employeePageCount * EMPLOYEE_PAGE_SIZE;
      const { data, error } = await supabase
        .from("employees")
        .select(EMPLOYEE_LIST_COLUMNS)
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .order("employee_name")
        .range(0, limit - 1);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!organizationId && tabActive,
  });

  const hasMoreEmployees = employees.length >= employeePageCount * EMPLOYEE_PAGE_SIZE;

  const createSalaryVoucher = useMutation({
    mutationFn: async () => {
      if (!referenceId) throw new Error("Please select an employee");
      if (!amount || parseFloat(amount) <= 0) throw new Error("Please enter a valid amount");

      const { data: inserted, error } = await insertVoucherRetryingNumber(supabase, {
        type: "payment",
        date: format(voucherDate, "yyyy-MM-dd"),
        // A number another cashier took in the meantime is replaced by a fresh one.
        write: (voucherNumber) => supabase
        .from("voucher_entries")
        .insert({
          organization_id: organizationId,
          voucher_number: voucherNumber,
          voucher_type: "payment",
          voucher_date: format(voucherDate, "yyyy-MM-dd"),
          reference_type: "employee",
          reference_id: referenceId,
          description: description || `Salary Payment`,
          total_amount: parseFloat(amount),
          payment_method: paymentMethod,
        })
        .select("id")
        .single(),
      });

      if (error) throw error;

      const acctSettings = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedger = isAccountingEngineEnabled(
        acctSettings as { accounting_engine_enabled?: boolean } | null
      );

      if (postLedger && inserted?.id) {
        try {
          await recordSalaryVoucherJournalEntry(
            inserted.id,
            organizationId,
            parseFloat(amount),
            paymentMethod,
            format(voucherDate, "yyyy-MM-dd"),
            description || "Salary Payment",
            supabase
          );
        } catch (jErr) {
          await rollbackStep("salary:voucher", () => supabase.from("voucher_entries").delete().eq("id", inserted.id), { organizationId: organizationId, recordId: inserted.id });
          throw jErr;
        }
      }
    },
    onSuccess: () => {
      toast.success("Salary payment recorded successfully");
      queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      setVoucherDate(new Date());
      setReferenceId("");
      setAmount("");
      setDescription("");
      setPaymentMethod("cash");
      setFormResetKey((k) => k + 1);
      // Ready for the next entry: put the cursor back on the Employee box.
      setTimeout(() => employeeTriggerRef.current?.focus(), 0);
    },
    onError: (error: any) => {
      toast.error(`Failed to record salary: ${error.message}`);
    },
  });

  const deleteSalaryVoucher = useMutation({
    mutationFn: async (voucherId: string) => {
      const acctSettings = await getAccountingEngineSettingsRow(organizationId, supabase);
      const postLedger = isAccountingEngineEnabled(
        acctSettings as { accounting_engine_enabled?: boolean } | null
      );
      if (postLedger) {
        await deleteJournalEntryByReference(organizationId, "SalaryVoucher", voucherId, supabase);
      }
      const { error } = await supabase
        .from("voucher_entries")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", voucherId)
        .eq("organization_id", organizationId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Salary voucher removed");
      queryClient.invalidateQueries({ queryKey: ["voucher-entries"] });
      queryClient.invalidateQueries({ queryKey: ["journal-vouchers"] });
      setSalaryDeleteTarget(null);
    },
    onError: (e: any) => toast.error(e?.message || "Could not delete voucher"),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createSalaryVoucher.mutate();
  };

  const salaryRows = useMemo(() => {
    // Newest first, so the entry just saved is on top of Salary History.
    const rows = (
      vouchers?.filter(
        (v) => v.reference_type === "employee" && v.voucher_type === "payment" && !v.deleted_at,
      ) ?? []
    )
      .slice()
      .sort(
        (a, b) =>
          String(b.voucher_date || "").localeCompare(String(a.voucher_date || "")) ||
          String(b.created_at || "").localeCompare(String(a.created_at || "")) ||
          String(b.voucher_number || "").localeCompare(String(a.voucher_number || "")),
      );
    const q = salarySearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((v) => {
      const employeeName = employees?.find((e) => e.id === v.reference_id)?.employee_name || "";
      return (
        employeeName.toLowerCase().includes(q) ||
        String(v.voucher_number || "").toLowerCase().includes(q) ||
        String(v.description || "").toLowerCase().includes(q) ||
        String(v.payment_method || "").toLowerCase().includes(q)
      );
    });
  }, [vouchers, salarySearch, employees]);

  const salaryTotal = useMemo(
    () => salaryRows.reduce((sum, v) => sum + Number(v.total_amount || 0), 0),
    [salaryRows],
  );

  /** Salary list: under the form (Accounts page) or inside the Salary History window. */
  const renderSalaryHistory = (inWindow: boolean) => (
      <AccountsHistoryPanel
        className={cn(inWindow && "erp-grid-dashboard rounded-none border-0 shadow-none")}
        fill={inWindow}
        title={inWindow ? "Salary History" : "Salary Payments"}
        toolbar={
          <>
            <Badge variant="secondary" className="h-9 px-2.5 text-xs font-normal tabular-nums shrink-0">
              {salaryRows.length.toLocaleString("en-IN")} {salaryRows.length === 1 ? "entry" : "entries"}
            </Badge>
            <Badge variant="outline" className="h-9 px-2.5 text-xs font-semibold tabular-nums shrink-0">
              Total ₹{salaryTotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Badge>
          </>
        }
        searchPlaceholder="Search employee, voucher, description…"
        searchValue={salarySearch}
        onSearchChange={setSalarySearch}
        actions={
          <AccountsExportButtons
            rows={salaryRows}
            fileBase="Employee_Salary"
            sheetName="Employee Salary"
            title="Employee Salary Payments"
            columns={[
              { header: "Voucher No", width: 1.1, value: (v) => v.voucher_number || "" },
              {
                header: "Date",
                width: 0.9,
                value: (v) => (v.voucher_date ? format(new Date(v.voucher_date), "dd/MM/yyyy") : ""),
              },
              { header: "Entry Date & Time", width: 1.3, value: (v) => formatEntryDateTime(v.created_at) },
              {
                header: "Employee",
                width: 1.4,
                value: (v) => employees?.find((e) => e.id === v.reference_id)?.employee_name || "",
              },
              { header: "Amount", width: 0.9, align: "right", value: (v) => Number(v.total_amount || 0).toFixed(2) },
              { header: "Method", width: 0.8, value: (v) => v.payment_method || "" },
              { header: "Description", width: 1.8, value: (v) => v.description || "" },
            ]}
          />
        }
      >
          <Table className={accountsHistoryTableClass}>
            <TableHeader className="!static">
              <TableRow>
                <TableHead className={accountsHistoryThClass}>Voucher No</TableHead>
                <TableHead className={accountsHistoryThClass}>Date</TableHead>
                <TableHead className={accountsHistoryThClass}>Entry Date &amp; Time</TableHead>
                <TableHead className={accountsHistoryThClass}>Employee</TableHead>
                <TableHead className={cn(accountsHistoryThClass, "text-right")}>Amount</TableHead>
                <TableHead className={accountsHistoryThClass}>Method</TableHead>
                <TableHead className={accountsHistoryThClass}>Description</TableHead>
                <TableHead className={cn(accountsHistoryThClass, "w-[56px] text-center")}> </TableHead>
              </TableRow>
            </TableHeader>
              <TableBody>
                {salaryRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-sm py-8 text-muted-foreground">
                      {salarySearch ? "No salary payments match your search." : "No salary payments."}
                    </TableCell>
                  </TableRow>
                ) : salaryRows.map((voucher) => (
                <TableRow key={voucher.id} className="hover:bg-accent/50">
                  <TableCell className={paymentPickerRefClass}>{voucher.voucher_number}</TableCell>
                  <TableCell>{format(new Date(voucher.voucher_date), "dd/MM/yyyy")}</TableCell>
                  <TableCell>{formatEntryDateTime(voucher.created_at)}</TableCell>
                  <TableCell>
                    {employees?.find((e) => e.id === voucher.reference_id)?.employee_name || "-"}
                  </TableCell>
                  <TableCell className={cn("text-right", paymentPickerAmountClass)}>₹{Number(voucher.total_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                  <TableCell className="text-sm uppercase">{voucher.payment_method || "-"}</TableCell>
                  <TableCell className="max-w-xs truncate">{voucher.description}</TableCell>
                  <TableCell className="text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive"
                      onClick={() =>
                        setSalaryDeleteTarget({ id: voucher.id, voucherNumber: voucher.voucher_number })
                      }
                      aria-label="Delete salary voucher"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
      </AccountsHistoryPanel>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">
            <span>Employee Salary Payment</span>
            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 bg-teal-600 px-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              onClick={() => setHistoryOpen(true)}
            >
              <History className="h-4 w-4" />
              Salary History
            </Button>
          </CardTitle>
          <CardDescription>Record salary payment to employees</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full justify-start text-left font-normal",
                        !voucherDate && "text-muted-foreground"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {voucherDate ? format(voucherDate, "dd MMM yyyy") : <span>Pick a date</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={voucherDate}
                      onSelect={(date) => date && setVoucherDate(date)}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-2">
                <Label>Employee</Label>
                <Select key={formResetKey} value={referenceId} onValueChange={setReferenceId}>
                  <SelectTrigger ref={employeeTriggerRef}>
                    <SelectValue placeholder="Select employee" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees?.map((employee) => (
                      <SelectItem key={employee.id} value={employee.id}>
                        {employee.employee_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {hasMoreEmployees && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs text-muted-foreground"
                    disabled={isFetchingEmployees}
                    onClick={() => setEmployeePageCount((c) => c + 1)}
                  >
                    {isFetchingEmployees ? "Loading employees…" : "Load more employees"}
                  </Button>
                )}
              </div>

              <div className="space-y-2">
                <Label>Amount</Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Enter salary amount"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label>Payment method</Label>
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea
                  placeholder="Salary month/year"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>

            <div className={cn(paymentSubmitInlineClass(fullPage))}>
              <Button
                type="submit"
                className={cn("w-full md:w-auto", fullPage && "h-10 px-6")}
                disabled={createSalaryVoucher.isPending}
              >
                <Plus className="mr-2 h-4 w-4" />
                {createSalaryVoucher.isPending ? "Recording..." : "Record Salary Payment"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {!shell && !historyOpen && renderSalaryHistory(false)}

      <AccountsHistoryWindow
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        title="Salary History"
        description="Every salary payment to employees. Search by employee, month or voucher, export, or delete from the row."
      >
        {renderSalaryHistory(true)}
      </AccountsHistoryWindow>

      <AlertDialog open={!!salaryDeleteTarget} onOpenChange={(open) => !open && setSalaryDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete salary voucher?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove voucher {salaryDeleteTarget?.voucherNumber ?? ""} and its general-ledger entry (if
              any). This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteSalaryVoucher.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteSalaryVoucher.isPending}
              onClick={() => salaryDeleteTarget && deleteSalaryVoucher.mutate(salaryDeleteTarget.id)}
            >
              {deleteSalaryVoucher.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
