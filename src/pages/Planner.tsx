import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addMonths, format, parseISO } from "date-fns";
import {
  AlertTriangle,
  Banknote,
  Bell,
  BellOff,
  MessageCircle,
  Repeat,
  SkipForward,
  FileClock,
  IndianRupee,
  ReceiptText,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Flag,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { fetchLeadFollowUpsForPlanner } from "@/lib/data/leads";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { LazyFloatingPayments } from "@/components/lazyFloatingWidgets";
import type { CustomerReceiptPrefill } from "@/components/FloatingPayments";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { loadMorningAlert, onMorningAlertChange, setMorningAlertOff } from "@/lib/plannerMorningAlert";
import {
  AUTO_KIND_INFO,
  CHEQUE_VIEWS,
  chequeTotals,
  chequeViewOf,
  chequesInView,
  countBillsOverdue,
  fetchBillsDue,
  fetchCheques,
  fetchQuotationFollowUps,
  groupAutoByDate,
  isRedAuto,
  type ChequeView,
  type PlannerAutoItem,
  CHEQUE_STATUSES,
  PLANNER_TYPES,
  defaultTitle,
  entryStateLabel,
  fetchMyEmployeeIds,
  fetchPlannerEmployees,
  fetchPlannerRange,
  filterEntries,
  groupByDate,
  isRedEntry,
  monthGrid,
  plannerTypeInfo,
  removePlannerEntry,
  savePlannerEntry,
  searchParties,
  summarize,
  todayIso,
  updatePlannerStatus,
  type ChequeStatus,
  type PartyHit,
  type PlannerEmployee,
  type PlannerEntry,
  type PlannerEntryInput,
  type PlannerType,
  REPEAT_UNITS,
  autoReminderText,
  customerReminderText,
  fetchCustomerPhone,
  fetchPendingUpTo,
  fetchRepeatHeads,
  isPlannerRepeatReady,
  projectRepeats,
  repeatLabel,
  staffDayText,
  staffWorkLists,
  whatsAppPhone,
  type RepeatUnit,
} from "@/lib/data/planner";

/**
 * Calendar - Planner (Nov 2026): the shop's work on a month calendar — tasks, payment
 * collections, cheque deposits, supplier payments and notes, each tagged with the staff who
 * will do it. Pending work shows red on its day (and after) until it is marked done.
 * Phase 1 is a reminder only: cheques and collections are not posted to the accounts here.
 * Phase 3: entries can repeat (later dates faded), customers and staff get WhatsApp reminders,
 * and a morning alert shows the day's work (switch at the top).
 */
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const longDate = (iso: string) => format(parseISO(iso), "EEEE, d MMMM yyyy");
const time12 = (t: string | null) => (t ? format(parseISO(`2000-01-01T${t}`), "h:mm a") : "");

const blankInput = (date: string): PlannerEntryInput => ({
  entry_date: date,
  entry_time: null,
  entry_type: "task",
  title: "",
  notes: null,
  customer_id: null,
  supplier_id: null,
  party_name: null,
  amount: null,
  cheque_number: null,
  bank_name: null,
  cheque_status: null,
  priority: "normal",
  status: "pending",
  assigned_employee_ids: [],
  repeat_unit: null,
  repeat_every: 1,
  repeat_until: null,
});

const toInput = (e: PlannerEntry): PlannerEntryInput => ({
  entry_date: e.entry_date,
  entry_time: e.entry_time,
  entry_type: e.entry_type,
  title: e.title,
  notes: e.notes,
  customer_id: e.customer_id,
  supplier_id: e.supplier_id,
  party_name: e.party_name,
  amount: e.amount,
  cheque_number: e.cheque_number,
  bank_name: e.bank_name,
  cheque_status: e.cheque_status,
  priority: e.priority,
  status: e.status,
  assigned_employee_ids: e.assigned_employee_ids,
  repeat_unit: e.repeat_unit,
  repeat_every: e.repeat_every,
  repeat_until: e.repeat_until,
});

export default function Planner() {
  const { currentOrganization, organizationRole } = useOrganization();
  const { user } = useAuth();
  const orgId = currentOrganization?.id ?? "";
  const queryClient = useQueryClient();
  const today = todayIso();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const [selected, setSelected] = useState(today);
  const [typeFilter, setTypeFilter] = useState<PlannerType | PlannerAutoItem["kind"] | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "done">("all");
  const [who, setWho] = useState<string>("everyone");
  const [whoChosen, setWhoChosen] = useState(false);
  const [editing, setEditing] = useState<{ id?: string; input: PlannerEntryInput } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<"calendar" | "cheques">("calendar");
  const { orgNavigate } = useOrgNavigation();
  // Quick Payments → Customer Receipt, filled in from a collection / bill (and the entry to mark done).
  const [receipt, setReceipt] = useState<{ prefill: CustomerReceiptPrefill; doneEntry: PlannerEntry | null } | null>(null);
  const [staffListOpen, setStaffListOpen] = useState(false);
  const { sendWhatsApp } = useWhatsAppSend();
  const shopName = currentOrganization?.name ?? "";

  const weeks = useMemo(() => monthGrid(month.y, month.m), [month]);
  const from = weeks[0][0].iso;
  const to = weeks[weeks.length - 1][6].iso;

  const { data: entries, isLoading } = useQuery({
    queryKey: ["planner-entries", orgId, from, to],
    enabled: !!orgId,
    queryFn: () => fetchPlannerRange(orgId, from, to),
    staleTime: 30 * 1000,
  });
  // Repeats dated before the month on screen whose later dates fall in it (SQL 81).
  const { data: earlierRepeats = [] } = useQuery({
    queryKey: ["planner-repeat-heads", orgId, from],
    enabled: !!orgId && !!entries,
    queryFn: () => fetchRepeatHeads(orgId, from),
    staleTime: 30 * 1000,
  });
  const { data: billsDue = [] } = useQuery({
    queryKey: ["planner-bills-due", orgId, from, to],
    enabled: !!orgId,
    queryFn: () => fetchBillsDue(orgId, from, to),
    staleTime: 60 * 1000,
  });
  const { data: followUps = [] } = useQuery({
    queryKey: ["planner-quote-follow-ups", orgId, from, to],
    enabled: !!orgId,
    queryFn: () => fetchQuotationFollowUps(orgId, from, to),
    staleTime: 60 * 1000,
  });
  const { data: leadFollowUps = [] } = useQuery({
    queryKey: ["planner-lead-follow-ups", orgId, from, to],
    enabled: !!orgId,
    queryFn: () => fetchLeadFollowUpsForPlanner(orgId, from, to),
    staleTime: 60 * 1000,
  });
  const { data: billsOverdue = 0 } = useQuery({
    queryKey: ["planner-bills-overdue", orgId, today],
    enabled: !!orgId,
    queryFn: () => countBillsOverdue(orgId, today),
    staleTime: 60 * 1000,
  });
  const { data: employees = [] } = useQuery({
    queryKey: ["planner-employees", orgId],
    enabled: !!orgId,
    queryFn: () => fetchPlannerEmployees(orgId),
    staleTime: 5 * 60 * 1000,
  });
  const { data: myIds = [] } = useQuery({
    queryKey: ["planner-my-employee-ids", orgId, user?.id],
    enabled: !!orgId && !!user?.id,
    queryFn: () => fetchMyEmployeeIds(orgId, user!.id),
    staleTime: 5 * 60 * 1000,
  });

  // Staff open on their own work; owners and managers on everyone's.
  const isBoss = organizationRole === "admin" || organizationRole === "manager";
  useEffect(() => {
    if (!whoChosen && !isBoss && myIds.length > 0) setWho("mine");
  }, [whoChosen, isBoss, myIds]);

  const employeeId = who === "everyone" ? null : who === "mine" ? myIds[0] ?? null : who;
  const missingSql = entries === null;
  const all = useMemo(() => entries ?? [], [entries]);
  // A repeat's later dates, faded (they become entries one at a time as the current one is done).
  const projected = useMemo(() => projectRepeats([...earlierRepeats, ...all], all, from, to, today), [earlierRepeats, all, from, to, today]);
  const shown = useMemo(
    () =>
      typeFilter === "bill_due" || typeFilter === "quote_follow_up" || typeFilter === "lead_follow_up"
        ? []
        : filterEntries([...all, ...projected], { type: typeFilter, status: statusFilter, employeeId }),
    [all, projected, typeFilter, statusFilter, employeeId],
  );
  /** The real (current) entry of a repeat, for a faded later date. */
  const repeatHead = (e: PlannerEntry) => {
    const headId = e.id.split("@")[0];
    return all.find((x) => x.id === headId) ?? earlierRepeats.find((x) => x.id === headId) ?? null;
  };
  const byDate = useMemo(() => groupByDate(shown, today), [shown, today]);
  // Bills and quotation follow-ups belong to no staff and are never "done" here: shown for Everyone,
  // not under Done. Lead follow-ups also show for the staff member the lead is assigned to.
  const autoShown = useMemo(() => {
    if (statusFilter === "done") return [];
    const all = employeeId
      ? leadFollowUps.filter((a) => a.employee_id === employeeId)
      : [...billsDue, ...followUps, ...leadFollowUps];
    if (typeFilter === "all") return all;
    return all.filter((a) => a.kind === typeFilter);
  }, [billsDue, followUps, leadFollowUps, employeeId, statusFilter, typeFilter]);
  const autoByDate = useMemo(() => groupAutoByDate(autoShown), [autoShown]);
  const dayAuto = autoByDate.get(selected) ?? [];
  const summary = useMemo(() => summarize(filterEntries(all, { employeeId }), today), [all, employeeId, today]);
  const empName = useMemo(() => new Map(employees.map((e) => [e.id, e.employee_name])), [employees]);
  const dayList = byDate.get(selected) ?? [];

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ["planner-entries", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["planner-repeat-heads", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["planner-cheques", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["planner-due-count", orgId] });
  };

  const run = async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusyId(id);
    try {
      await work();
      toast.success(done);
      reload();
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusyId(null);
    }
  };

  const goMonth = (delta: number) => {
    const d = addMonths(new Date(month.y, month.m, 1), delta);
    setMonth({ y: d.getFullYear(), m: d.getMonth() });
  };
  const goToday = () => {
    const d = new Date();
    setMonth({ y: d.getFullYear(), m: d.getMonth() });
    setSelected(today);
  };

  /** Open Customer Receipt for a collection / cheque entry (a collection is marked done once paid). */
  const openReceipt = (e: PlannerEntry) =>
    setReceipt({
      prefill: {
        customerId: e.customer_id,
        customerName: e.party_name,
        amount: e.amount,
        method: e.entry_type === "cheque" ? "cheque" : "cash",
        chequeNumber: e.cheque_number,
        note: e.title,
      },
      doneEntry: e.entry_type === "collection" ? e : null,
    });
  /** WhatsApp the customer (phone from Customer Master), from WhatsApp Web / the phone's app. */
  const whatsAppCustomer = async (customerId: string | null, partyName: string | null, text: string | null) => {
    if (!text) return;
    const phone = customerId ? whatsAppPhone(await fetchCustomerPhone(orgId, customerId)) : null;
    if (!phone) {
      toast.error(`No mobile number for ${partyName?.trim() || "this customer"}`, {
        description: customerId ? "Add it in Customer Master, then send again." : "Pick the customer from the list in the entry, then send again.",
      });
      return;
    }
    await sendWhatsApp(phone, text);
  };

  /** A lead is not a customer: its own mobile. */
  const whatsAppLead = async (mobile: string | null, name: string, text: string) => {
    const phone = whatsAppPhone(mobile);
    if (!phone) {
      toast.error(`No mobile number for ${name.trim() || "this lead"}`, { description: "Add it on the lead, then send again." });
      return;
    }
    await sendWhatsApp(phone, text);
  };

  const openBillReceipt = (a: PlannerAutoItem) =>
    setReceipt({
      prefill: { customerId: a.customer_id, customerName: a.customer_name, amount: a.amount, method: "cash", note: `Bill ${a.number}` },
      doneEntry: null,
    });

  return (
    <WorkspacePage
      testId="planner-page"
      icon={CalendarDays}
      title="Calendar - Planner"
      subtitle="Tasks, payment collections, cheque deposits and staff work on dates"
      bodyClassName="gap-3"
      actions={
        <>
          {orgId && user?.id ? <MorningAlertSwitch orgId={orgId} userId={user.id} /> : null}
          <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => setStaffListOpen(true)} disabled={missingSql} data-testid="planner-staff-whatsapp">
            <MessageCircle className="mr-1.5 h-4 w-4 text-emerald-600" /> Send staff their list
          </Button>
          <Button size="sm" className="h-9 bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-700" onClick={() => setEditing({ input: blankInput(selected) })} disabled={missingSql} data-testid="planner-add">
            <Plus className="mr-1 h-4 w-4" /> Add entry
          </Button>
        </>
      }
    >

      {missingSql ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Run SQL 80 (Calendar - Planner) in the database to start using the planner.
        </div>
      ) : null}

      <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-5">
        <SummaryCard icon={ClipboardList} label="Due today" value={String(summary.dueToday)} tone={summary.dueToday > 0 ? "amber" : "slate"} testId="planner-due-today" />
        <SummaryCard icon={AlertTriangle} label="Overdue" value={String(summary.overdue)} tone={summary.overdue > 0 ? "red" : "slate"} testId="planner-overdue" />
        <SummaryCard icon={Banknote} label="Collections to get" value={money(summary.collectionAmount)} tone="emerald" testId="planner-collections" />
        <SummaryCard icon={Landmark} label="Cheques to deposit" value={String(summary.chequesToDeposit)} tone="violet" testId="planner-cheques" />
        <SummaryCard icon={FileClock} label="Bills overdue" value={String(billsOverdue)} tone={billsOverdue > 0 ? "red" : "slate"} testId="planner-bills-overdue" />
      </div>

      <div className="flex gap-1 rounded-lg border bg-muted/40 p-1 sm:w-fit" role="tablist" aria-label="Planner view">
        {(
          [
            ["calendar", "Calendar", CalendarDays],
            ["cheques", "Cheque register", Landmark],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-md px-4 py-1.5 text-sm font-semibold sm:flex-none",
              tab === id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {tab === "cheques" ? (
        <ChequeRegister
          orgId={orgId}
          today={today}
          empName={empName}
          busyId={busyId}
          onCheque={(e, cs) => void run(e.id, () => updatePlannerStatus(orgId, e, { cheque_status: cs }), `Cheque ${cs}`)}
          onEdit={(e) => setEditing({ id: e.id, input: toInput(e) })}
          onReceive={(e) => openReceipt(e)}
        />
      ) : (
      <>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" onClick={() => goMonth(-1)} aria-label="Previous month">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-[10rem] text-center text-lg font-extrabold uppercase tracking-wide" data-testid="planner-month">
            {format(new Date(month.y, month.m, 1), "MMMM yyyy")}
          </div>
          <Button variant="outline" size="icon" onClick={() => goMonth(1)} aria-label="Next month">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={goToday}>
            Today
          </Button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as PlannerType | PlannerAutoItem["kind"] | "all")}>
            <SelectTrigger className="h-9 w-[170px]" aria-label="Entry type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All entries</SelectItem>
              {PLANNER_TYPES.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.label}
                </SelectItem>
              ))}
              <SelectItem value="bill_due">Bills due (unpaid)</SelectItem>
              <SelectItem value="quote_follow_up">Quotation follow-ups</SelectItem>
              <SelectItem value="lead_follow_up">Lead follow-ups</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={who}
            onValueChange={(v) => {
              setWho(v);
              setWhoChosen(true);
            }}
          >
            <SelectTrigger className="h-9 w-[170px]" aria-label="Staff">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="everyone">Everyone</SelectItem>
              {myIds.length > 0 ? <SelectItem value="mine">Mine</SelectItem> : null}
              {employees.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.employee_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex rounded-md border p-0.5">
            {(["all", "pending", "done"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={cn(
                  "rounded px-2.5 py-1 text-xs font-semibold capitalize",
                  statusFilter === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid="planner-grid">
          <div className="grid grid-cols-7 bg-slate-800 text-white">
            {WEEKDAYS.map((d) => (
              <div key={d} className="px-1 py-2 text-center text-[11px] font-bold uppercase tracking-wider sm:text-xs">
                <span className="hidden 2xl:inline">{d}</span>
                <span className="2xl:hidden">{d.slice(0, 3)}</span>
              </div>
            ))}
          </div>
          {isLoading ? (
            <div className="flex h-64 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            weeks.map((week) => (
              <div key={week[0].iso} className="grid grid-cols-7 border-t">
                {week.map((d) => {
                  const list = byDate.get(d.iso) ?? [];
                  const autos = autoByDate.get(d.iso) ?? [];
                  const red = list.filter((e) => isRedEntry(e, today)).length + autos.filter((a) => isRedAuto(a, today)).length;
                  const total = list.length + autos.length;
                  const isSel = d.iso === selected;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => setSelected(d.iso)}
                      onDoubleClick={() => !missingSql && setEditing({ input: blankInput(d.iso) })}
                      data-testid={`planner-day-${d.iso}`}
                      aria-label={`${longDate(d.iso)}${total ? `, ${total} entries` : ""}${red ? `, ${red} pending` : ""}`}
                      aria-pressed={isSel}
                      className={cn(
                        "relative flex min-h-[64px] flex-col items-stretch gap-1 border-l p-1 text-left align-top transition-colors first:border-l-0 sm:min-h-[112px] sm:p-1.5",
                        !d.inMonth && "bg-slate-50/70 text-slate-400",
                        isSel ? "bg-primary/10 ring-2 ring-inset ring-primary" : "hover:bg-muted/50",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold sm:h-7 sm:w-7 sm:text-sm",
                            d.iso === today ? "bg-primary text-primary-foreground" : d.inMonth ? "bg-slate-800 text-white" : "bg-slate-200 text-slate-500",
                          )}
                        >
                          {d.day}
                        </span>
                        {red > 0 ? (
                          <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold leading-4 text-white" aria-hidden>
                            {red}
                          </span>
                        ) : null}
                      </div>
                      <div className="hidden flex-col gap-0.5 sm:flex">
                        {list.slice(0, 3).map((e) => (
                          <span
                            key={e.id}
                            data-projected={e.projected ? "true" : undefined}
                            className={cn(
                              "flex items-center gap-1 truncate rounded border px-1 py-0.5 text-[11px] font-medium leading-tight",
                              isRedEntry(e, today)
                                ? "border-red-300 bg-red-50 text-red-700"
                                : e.projected
                                  ? "border-dashed border-slate-300 text-slate-500 opacity-70"
                                  : e.status === "done"
                                    ? "border-transparent text-slate-400 line-through"
                                    : plannerTypeInfo(e.entry_type).chip,
                            )}
                          >
                            {e.repeat_unit ? (
                              <Repeat className="h-2.5 w-2.5 shrink-0" aria-hidden />
                            ) : (
                              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", isRedEntry(e, today) ? "bg-red-600" : plannerTypeInfo(e.entry_type).dot)} />
                            )}
                            <span className="truncate">{e.title}</span>
                          </span>
                        ))}
                        {autos.slice(0, Math.max(0, 3 - list.length)).map((a) => (
                          <span
                            key={`${a.kind}-${a.id}`}
                            className={cn(
                              "flex items-center gap-1 truncate rounded border px-1 py-0.5 text-[11px] font-medium leading-tight",
                              isRedAuto(a, today) ? "border-red-300 bg-red-50 text-red-700" : AUTO_KIND_INFO[a.kind].chip,
                            )}
                          >
                            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", isRedAuto(a, today) ? "bg-red-600" : AUTO_KIND_INFO[a.kind].dot)} />
                            <span className="truncate">
                              {a.kind === "lead_follow_up" ? `Lead · ${a.customer_name}` : `${a.kind === "bill_due" ? "Bill" : "Quote"} ${a.number} · ${a.customer_name}`}
                            </span>
                          </span>
                        ))}
                        {total > 3 ? <span className="text-[10px] font-semibold text-muted-foreground">+{total - 3} more</span> : null}
                      </div>
                      <div className="flex flex-wrap gap-0.5 sm:hidden">
                        {list.slice(0, 4).map((e) => (
                          <span
                            key={e.id}
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              isRedEntry(e, today) ? "bg-red-600" : e.status === "done" || e.projected ? "bg-slate-300" : plannerTypeInfo(e.entry_type).dot,
                            )}
                          />
                        ))}
                        {autos.slice(0, Math.max(0, 4 - list.length)).map((a) => (
                          <span key={`${a.kind}-${a.id}`} className={cn("h-1.5 w-1.5 rounded-full", isRedAuto(a, today) ? "bg-red-600" : AUTO_KIND_INFO[a.kind].dot)} />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="space-y-3 rounded-2xl border bg-card p-3 shadow-sm sm:p-4" data-testid="planner-day">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-base font-bold">{longDate(selected)}</div>
              <div className="text-xs text-muted-foreground">
                {dayList.length + dayAuto.length
                  ? `${dayList.length + dayAuto.length} entr${dayList.length + dayAuto.length === 1 ? "y" : "ies"}`
                  : "Nothing planned"}
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => setEditing({ input: blankInput(selected) })} disabled={missingSql}>
              <Plus className="mr-1 h-4 w-4" /> Add
            </Button>
          </div>
          {dayList.map((e) => (
            <EntryCard
              key={e.id}
              entry={e}
              today={today}
              busy={busyId === e.id}
              empName={empName}
              onEditRepeat={() => {
                const head = repeatHead(e);
                if (head) setEditing({ id: head.id, input: toInput(head) });
              }}
              onSkip={() => void run(e.id, () => updatePlannerStatus(orgId, e, { status: "cancelled" }), "Skipped · next date added")}
              onWhatsApp={
                customerReminderText(e, shopName, today)
                  ? () => void whatsAppCustomer(e.customer_id, e.party_name, customerReminderText(e, shopName, today))
                  : undefined
              }
              onDone={() =>
                void run(e.id, () => updatePlannerStatus(orgId, e, { status: e.status === "done" ? "pending" : "done" }), e.status === "done" ? "Marked pending" : "Marked done")
              }
              onCheque={(cs) => void run(e.id, () => updatePlannerStatus(orgId, e, { cheque_status: cs }), `Cheque ${cs}`)}
              onEdit={() => setEditing({ id: e.id, input: toInput(e) })}
              onReceive={() => openReceipt(e)}
              onRemove={() => {
                if (!window.confirm(e.repeat_unit ? `Remove "${e.title}"? It stops repeating (use Skip for this date only).` : `Remove "${e.title}"?`)) return;
                void run(e.id, () => removePlannerEntry(orgId, e.id), "Entry removed");
              }}
            />
          ))}
          {dayAuto.map((a) => (
            <AutoCard
              key={`${a.kind}-${a.id}`}
              item={a}
              today={today}
              onReceive={() => openBillReceipt(a)}
              onWhatsApp={() =>
                a.kind === "lead_follow_up"
                  ? void whatsAppLead(a.phone ?? null, a.customer_name, autoReminderText(a, shopName, today))
                  : void whatsAppCustomer(a.customer_id, a.customer_name, autoReminderText(a, shopName, today))
              }
              onOpen={() =>
                orgNavigate(a.kind === "bill_due" ? "/sales-invoice-dashboard" : a.kind === "lead_follow_up" ? `/leads?lead=${a.id}` : "/quotation-dashboard")
              }
              onAddTask={() =>
                setEditing({
                  input: {
                    ...blankInput(selected < today ? today : selected),
                    entry_type: a.kind === "bill_due" ? "collection" : "task",
                    title: a.kind === "bill_due" ? `Collect payment – ${a.customer_name} (Bill ${a.number})` : `Follow up quotation ${a.number} – ${a.customer_name}`,
                    customer_id: a.customer_id,
                    party_name: a.customer_name,
                    amount: a.kind === "bill_due" ? a.amount : null,
                  },
                })
              }
            />
          ))}
          {dayList.length === 0 && dayAuto.length === 0 && !missingSql ? (
            <button
              type="button"
              onClick={() => setEditing({ input: blankInput(selected) })}
              className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed p-6 text-sm text-muted-foreground hover:border-primary hover:text-primary"
            >
              <Plus className="h-5 w-5" />
              Add a task, collection or cheque for this day
            </button>
          ) : null}
        </div>
      </div>

      </>
      )}

      {receipt ? (
        <LazyFloatingPayments
          open
          onOpenChange={(o) => !o && setReceipt(null)}
          prefill={receipt.prefill}
          onCustomerReceiptSaved={() => {
            const entry = receipt.doneEntry;
            if (entry && entry.status !== "done") {
              void run(entry.id, () => updatePlannerStatus(orgId, entry, { status: "done" }), "Payment recorded · collection marked done");
            }
            void queryClient.invalidateQueries({ queryKey: ["planner-bills-due", orgId] });
            void queryClient.invalidateQueries({ queryKey: ["planner-bills-overdue", orgId] });
          }}
        />
      ) : null}

      {staffListOpen ? (
        <StaffListDialog
          orgId={orgId}
          day={selected}
          today={today}
          shopName={shopName}
          employees={employees}
          onSend={(phone, text) => void sendWhatsApp(phone, text)}
          onClose={() => setStaffListOpen(false)}
        />
      ) : null}

      {editing ? (
        <EntryDialog
          orgId={orgId}
          employees={employees}
          initial={editing.input}
          isEdit={!!editing.id}
          onCancel={() => setEditing(null)}
          onSave={async (input) => {
            await savePlannerEntry(orgId, input, editing.id);
            toast.success(editing.id ? "Entry saved" : "Entry added");
            setEditing(null);
            setSelected(input.entry_date);
            const d = parseISO(input.entry_date);
            setMonth({ y: d.getFullYear(), m: d.getMonth() });
            reload();
          }}
        />
      ) : null}
    </WorkspacePage>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  tone,
  testId,
}: {
  icon: typeof ClipboardList;
  label: string;
  value: string;
  tone: "red" | "amber" | "emerald" | "violet" | "slate";
  testId: string;
}) {
  // Insights KPI card: white card, coloured left edge, small uppercase label, bold figure.
  const tones = {
    red: { card: "border-l-red-500 bg-red-50", icon: "bg-red-100 text-red-600", value: "text-red-700" },
    amber: { card: "border-l-amber-500 bg-amber-50", icon: "bg-amber-100 text-amber-700", value: "text-amber-800" },
    emerald: { card: "border-l-emerald-500 bg-white", icon: "bg-emerald-100 text-emerald-700", value: "text-emerald-800" },
    violet: { card: "border-l-violet-500 bg-white", icon: "bg-violet-100 text-violet-700", value: "text-violet-800" },
    slate: { card: "border-l-slate-300 bg-white", icon: "bg-slate-100 text-slate-600", value: "text-slate-900" },
  };
  const t = tones[tone];
  return (
    <div className={cn("flex min-w-0 items-center gap-3 rounded-lg border border-l-[3px] border-slate-200 px-3 py-2 shadow-sm", t.card)} data-testid={testId}>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", t.icon)}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <div className="line-clamp-2 text-[11px] font-semibold uppercase leading-tight tracking-wide text-slate-500">{label}</div>
        <div className={cn("mt-1 truncate text-lg font-black leading-tight tabular-nums", t.value)}>{value}</div>
      </div>
    </div>
  );
}

function EntryCard({
  entry: e,
  today,
  busy,
  empName,
  onDone,
  onCheque,
  onEdit,
  onEditRepeat,
  onSkip,
  onWhatsApp,
  onReceive,
  onRemove,
}: {
  entry: PlannerEntry;
  today: string;
  busy: boolean;
  empName: Map<string, string>;
  /** A faded later date of a repeat: edit the repeat (its current entry). */
  onEditRepeat: () => void;
  /** Repeating entry: skip this date (the next one is added). */
  onSkip: () => void;
  /** WhatsApp the customer a reminder (collections and cheques). */
  onWhatsApp?: () => void;
  onDone: () => void;
  onCheque: (cs: ChequeStatus) => void;
  onEdit: () => void;
  /** Open Customer Receipt filled in (collections and cheques). */
  onReceive: () => void;
  onRemove: () => void;
}) {
  const info = plannerTypeInfo(e.entry_type);
  const red = isRedEntry(e, today);
  const state = entryStateLabel(e, today);
  if (e.projected) {
    return (
      <div data-testid="planner-entry-projected" className="space-y-1.5 rounded-xl border border-dashed bg-muted/30 p-3 text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase opacity-70", info.chip)}>{info.short}</span>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase">
            <Repeat className="h-3 w-3" /> {repeatLabel(e)}
          </span>
          {e.entry_time ? <span className="ml-auto text-xs font-semibold">{time12(e.entry_time)}</span> : null}
        </div>
        <div className="font-semibold leading-snug text-slate-600">{e.title}</div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>Comes up once the earlier date is done</span>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onEditRepeat} aria-label={`Edit repeat ${e.title}`}>
            <Pencil className="mr-1 h-3.5 w-3.5" /> Edit repeat
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      data-testid="planner-entry"
      className={cn(
        "space-y-2 rounded-xl border p-3",
        red ? "border-red-300 bg-red-50/60" : e.status === "done" ? "bg-muted/40" : "bg-white",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase", info.chip)}>{info.short}</span>
        <span
          data-testid="planner-entry-state"
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
            red ? "bg-red-600 text-white" : e.status === "done" ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600",
          )}
        >
          {state}
        </span>
        {e.priority === "high" ? (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase text-red-600">
            <Flag className="h-3 w-3" /> High
          </span>
        ) : null}
        {e.repeat_unit ? (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase text-slate-500" data-testid="planner-entry-repeat">
            <Repeat className="h-3 w-3" /> {repeatLabel(e)}
          </span>
        ) : null}
        {e.entry_time ? <span className="ml-auto text-xs font-semibold text-muted-foreground">{time12(e.entry_time)}</span> : null}
      </div>
      <div className={cn("font-semibold leading-snug", e.status === "done" && "text-muted-foreground line-through")}>{e.title}</div>
      {e.party_name || e.amount != null ? (
        <div className="text-sm text-slate-700">
          {[e.party_name, e.amount != null ? money(e.amount) : null].filter(Boolean).join(" · ")}
        </div>
      ) : null}
      {e.entry_type === "cheque" && (e.cheque_number || e.bank_name) ? (
        <div className="text-xs text-slate-600">
          {[e.cheque_number ? `Cheque ${e.cheque_number}` : null, e.bank_name].filter(Boolean).join(" · ")}
        </div>
      ) : null}
      {e.assigned_employee_ids.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          <Users className="h-3.5 w-3.5 text-muted-foreground" />
          {e.assigned_employee_ids.map((id) => (
            <span key={id} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
              {empName.get(id) ?? "Staff"}
            </span>
          ))}
        </div>
      ) : null}
      {e.notes ? <div className="whitespace-pre-wrap text-xs text-muted-foreground">{e.notes}</div> : null}
      <div className="flex flex-wrap gap-1.5 border-t pt-2">
        {(e.entry_type === "collection" && e.status === "pending") || (e.entry_type === "cheque" && e.status !== "cancelled") ? (
          <Button
            size="sm"
            variant="outline"
            className="h-7 border-emerald-300 px-2 text-xs text-emerald-700 hover:bg-emerald-50"
            disabled={busy}
            onClick={onReceive}
            aria-label={`Receive payment ${e.title}`}
          >
            <IndianRupee className="mr-1 h-3.5 w-3.5" /> Receive payment
          </Button>
        ) : null}
        {onWhatsApp ? (
          <Button
            size="sm"
            variant="outline"
            className="h-7 border-emerald-300 px-2 text-xs text-emerald-700 hover:bg-emerald-50"
            onClick={onWhatsApp}
            aria-label={`WhatsApp reminder ${e.title}`}
          >
            <MessageCircle className="mr-1 h-3.5 w-3.5" /> WhatsApp
          </Button>
        ) : null}
        {e.entry_type === "cheque" && e.status !== "cancelled" ? (
          CHEQUE_STATUSES.filter((c) => c.id !== "received" && c.id !== e.cheque_status).map((c) => (
            <Button key={c.id} size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={() => onCheque(c.id)} aria-label={`${c.label} ${e.title}`}>
              {c.label}
            </Button>
          ))
        ) : (
          <Button
            size="sm"
            variant={e.status === "done" ? "outline" : "default"}
            className="h-7 px-2 text-xs"
            disabled={busy}
            onClick={onDone}
            aria-label={`${e.status === "done" ? "Undo done" : "Mark done"} ${e.title}`}
          >
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : e.status === "done" ? <RotateCcw className="mr-1 h-3.5 w-3.5" /> : <Check className="mr-1 h-3.5 w-3.5" />}
            {e.status === "done" ? "Undo" : "Done"}
          </Button>
        )}
        {e.repeat_unit && e.status === "pending" ? (
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={onSkip} aria-label={`Skip ${e.title}`}>
            <SkipForward className="mr-1 h-3.5 w-3.5" /> Skip
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-xs" onClick={onEdit} aria-label={`Edit ${e.title}`}>
          <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
        </Button>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-red-600 hover:text-red-700" onClick={onRemove} aria-label={`Remove ${e.title}`}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

function PartyPicker({
  orgId,
  kind,
  name,
  onChange,
}: {
  orgId: string;
  kind: "customer" | "supplier";
  name: string;
  onChange: (p: { id: string | null; name: string }) => void;
}) {
  const [text, setText] = useState(name);
  const [hits, setHits] = useState<PartyHit[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(name), [name]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = window.setTimeout(() => {
      void searchParties(orgId, kind, text).then((r) => live && setHits(r));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [orgId, kind, text, open]);
  return (
    <div className="relative">
      <Input
        value={text}
        placeholder={kind === "supplier" ? "Supplier name or phone" : "Customer name or phone"}
        aria-label={kind === "supplier" ? "Supplier" : "Customer"}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          onChange({ id: null, name: e.target.value });
        }}
      />
      {open && hits.length > 0 ? (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-popover shadow-lg" role="listbox">
          {hits.map((h) => (
            <button
              key={h.id}
              type="button"
              role="option"
              aria-selected={false}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setText(h.name);
                setOpen(false);
                onChange({ id: h.id, name: h.name });
              }}
            >
              <span className="truncate font-medium">{h.name}</span>
              {h.phone ? <span className="shrink-0 text-xs text-muted-foreground">{h.phone}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function EntryDialog({
  orgId,
  employees,
  initial,
  isEdit,
  onCancel,
  onSave,
}: {
  orgId: string;
  employees: PlannerEmployee[];
  initial: PlannerEntryInput;
  isEdit: boolean;
  onCancel: () => void;
  onSave: (input: PlannerEntryInput) => Promise<void>;
}) {
  const [f, setF] = useState<PlannerEntryInput>(initial);
  const [saving, setSaving] = useState(false);
  const [titleTouched, setTitleTouched] = useState(!!initial.title);
  const set = (patch: Partial<PlannerEntryInput>) => setF((x) => ({ ...x, ...patch }));
  const repeatReady = isPlannerRepeatReady();
  const partyKind = f.entry_type === "supplier_payment" ? "supplier" : "customer";
  const showAmount = f.entry_type === "collection" || f.entry_type === "cheque" || f.entry_type === "supplier_payment";

  // A title from the type and party until one is typed.
  const autoTitle = defaultTitle(f.entry_type, f.party_name);
  const title = titleTouched ? f.title : f.title || autoTitle;

  const save = async () => {
    setSaving(true);
    try {
      await onSave({ ...f, title });
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onCancel()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit entry" : "Add to planner"}</DialogTitle>
          <DialogDescription>Shows on the calendar date, red until it is done.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Entry type">
            {PLANNER_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={f.entry_type === t.id}
                onClick={() =>
                  set({
                    entry_type: t.id,
                    // A supplier picked for a customer entry (or the other way) does not carry over.
                    ...(t.id === "supplier_payment" ? { customer_id: null } : { supplier_id: null }),
                    cheque_status: t.id === "cheque" ? f.cheque_status ?? "received" : null,
                  })
                }
                className={cn(
                  "rounded-lg border px-2 py-2 text-xs font-semibold transition-colors",
                  f.entry_type === t.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {t.short}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="planner-date">{f.entry_type === "cheque" ? "Cheque date" : "Date"}</Label>
              <Input id="planner-date" type="date" value={f.entry_date} onChange={(e) => set({ entry_date: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="planner-time">Time (optional)</Label>
              <Input id="planner-time" type="time" value={f.entry_time ?? ""} onChange={(e) => set({ entry_time: e.target.value || null })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{partyKind === "supplier" ? "Supplier" : "Customer"} (optional)</Label>
            <PartyPicker
              orgId={orgId}
              kind={partyKind}
              name={f.party_name ?? ""}
              onChange={(p) =>
                set(partyKind === "supplier" ? { supplier_id: p.id, party_name: p.name || null } : { customer_id: p.id, party_name: p.name || null })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="planner-title">What is to be done</Label>
            <Input
              id="planner-title"
              value={title}
              placeholder="e.g. Visit Ramesh Traders for new order"
              onChange={(e) => {
                setTitleTouched(true);
                set({ title: e.target.value });
              }}
            />
          </div>
          {showAmount ? (
            <div className="space-y-1.5">
              <Label htmlFor="planner-amount">Amount (₹)</Label>
              <Input
                id="planner-amount"
                type="number"
                inputMode="decimal"
                min={0}
                value={f.amount ?? ""}
                onChange={(e) => set({ amount: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
          ) : null}
          {f.entry_type === "cheque" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="planner-cheque-no">Cheque no.</Label>
                <Input id="planner-cheque-no" value={f.cheque_number ?? ""} onChange={(e) => set({ cheque_number: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="planner-bank">Bank</Label>
                <Input id="planner-bank" value={f.bank_name ?? ""} onChange={(e) => set({ bank_name: e.target.value })} />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Cheque status</Label>
                <div className="flex flex-wrap gap-1.5">
                  {CHEQUE_STATUSES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={(f.cheque_status ?? "received") === c.id}
                      onClick={() => set({ cheque_status: c.id })}
                      className={cn(
                        "rounded-md border px-3 py-1 text-xs font-semibold",
                        (f.cheque_status ?? "received") === c.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                      )}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label>Staff (tag who will do it)</Label>
            {employees.length === 0 ? (
              <p className="text-xs text-muted-foreground">Add staff in Master → Employee Master to tag them here.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5" aria-label="Staff">
                {employees.map((emp) => {
                  const on = f.assigned_employee_ids.includes(emp.id);
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        set({
                          assigned_employee_ids: on ? f.assigned_employee_ids.filter((x) => x !== emp.id) : [...f.assigned_employee_ids, emp.id],
                        })
                      }
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold",
                        on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                      )}
                    >
                      {on ? <Check className="h-3 w-3" /> : null}
                      {emp.employee_name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="space-y-1.5" data-testid="planner-repeat">
            <Label htmlFor="planner-repeat-unit">Repeat</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={f.repeat_unit ?? "none"}
                onValueChange={(v) => set({ repeat_unit: v === "none" ? null : (v as RepeatUnit) })}
                disabled={!repeatReady}
              >
                <SelectTrigger id="planner-repeat-unit" className="h-9 w-[160px]" aria-label="Repeat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Does not repeat</SelectItem>
                  {REPEAT_UNITS.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.every}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {f.repeat_unit ? (
                <>
                  <span className="text-xs text-muted-foreground">every</span>
                  <Input
                    type="number"
                    min={1}
                    max={99}
                    className="h-9 w-16"
                    aria-label="Repeat every"
                    value={f.repeat_every}
                    onChange={(e) => set({ repeat_every: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
                  />
                  <span className="text-xs text-muted-foreground">
                    {REPEAT_UNITS.find((u) => u.id === f.repeat_unit)?.[f.repeat_every === 1 ? "one" : "many"]}, until
                  </span>
                  <Input
                    type="date"
                    className="h-9 w-[150px]"
                    aria-label="Repeat until"
                    value={f.repeat_until ?? ""}
                    min={f.entry_date}
                    onChange={(e) => set({ repeat_until: e.target.value || null })}
                  />
                </>
              ) : null}
            </div>
            {!repeatReady ? (
              <p className="text-xs text-amber-700">Run SQL 81 (Planner repeating entries) in the database to use repeats.</p>
            ) : f.repeat_unit ? (
              <p className="text-xs text-muted-foreground">
                The next date is added when this one is done or skipped.
                {f.entry_type === "task" || f.entry_type === "other"
                  ? " A missed task starts again from today."
                  : " A missed payment still comes date by date."}
                {f.repeat_until ? "" : " Leave “until” empty to keep repeating."}
              </p>
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              aria-pressed={f.priority === "high"}
              onClick={() => set({ priority: f.priority === "high" ? "normal" : "high" })}
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs font-semibold",
                f.priority === "high" ? "border-red-300 bg-red-50 text-red-700" : "hover:bg-muted",
              )}
            >
              <Flag className="h-3.5 w-3.5" /> High priority
            </button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="planner-notes">Notes</Label>
            <Textarea id="planner-notes" rows={2} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="planner-save">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {isEdit ? "Save" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AutoCard({
  item: a,
  today,
  onReceive,
  onWhatsApp,
  onOpen,
  onAddTask,
}: {
  item: PlannerAutoItem;
  today: string;
  onReceive: () => void;
  onWhatsApp: () => void;
  onOpen: () => void;
  onAddTask: () => void;
}) {
  const info = AUTO_KIND_INFO[a.kind];
  const red = isRedAuto(a, today);
  const state = a.date < today ? "Overdue" : a.date === today ? "Due today" : a.kind === "bill_due" ? "Due" : "Follow-up";
  const isLead = a.kind === "lead_follow_up";
  return (
    <div
      data-testid="planner-auto"
      className={cn("space-y-2 rounded-xl border border-dashed p-3", red ? "border-red-300 bg-red-50/60" : "bg-white")}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase", info.chip)}>{info.short}</span>
        <span
          data-testid="planner-auto-state"
          className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase", red ? "bg-red-600 text-white" : "bg-slate-100 text-slate-600")}
        >
          {state}
        </span>
        <span className="ml-auto text-[10px] font-semibold uppercase text-muted-foreground">
          From {a.kind === "bill_due" ? "sale bill" : isLead ? "Leads" : "quotation"}
        </span>
      </div>
      <div className="font-semibold leading-snug">
        {isLead ? (
          <>
            {a.customer_name}
            {a.phone ? <span className="ml-1.5 text-sm font-normal text-slate-500">{a.phone}</span> : null}
          </>
        ) : (
          <>
            {a.kind === "bill_due" ? "Bill" : "Quotation"} {a.number} · {a.customer_name}
          </>
        )}
      </div>
      {isLead && a.amount <= 0 ? null : (
        <div className="text-sm text-slate-700">
          {a.kind === "bill_due" ? "Balance to receive" : isLead ? "Expected value" : "Quotation value"} {money(a.amount)}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5 border-t pt-2">
        {a.kind === "bill_due" ? (
          <Button
            size="sm"
            variant="outline"
            className="h-7 border-emerald-300 px-2 text-xs text-emerald-700 hover:bg-emerald-50"
            onClick={onReceive}
            aria-label={`Receive payment bill ${a.number}`}
          >
            <IndianRupee className="mr-1 h-3.5 w-3.5" /> Receive payment
          </Button>
        ) : null}
        {isLead ? null : (
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={onAddTask} aria-label={`Add to planner ${a.number}`}>
            <Plus className="mr-1 h-3.5 w-3.5" /> {a.kind === "bill_due" ? "Plan collection" : "Plan follow-up"}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-7 border-emerald-300 px-2 text-xs text-emerald-700 hover:bg-emerald-50"
          onClick={onWhatsApp}
          aria-label={`WhatsApp reminder ${a.number}`}
        >
          <MessageCircle className="mr-1 h-3.5 w-3.5" /> WhatsApp
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-xs" onClick={onOpen}>
          <ReceiptText className="mr-1 h-3.5 w-3.5" /> Open
        </Button>
      </div>
    </div>
  );
}

function ChequeRegister({
  orgId,
  today,
  empName,
  busyId,
  onCheque,
  onEdit,
  onReceive,
}: {
  orgId: string;
  today: string;
  empName: Map<string, string>;
  busyId: string | null;
  onCheque: (e: PlannerEntry, cs: ChequeStatus) => void;
  onEdit: (e: PlannerEntry) => void;
  onReceive: (e: PlannerEntry) => void;
}) {
  const [view, setView] = useState<ChequeView>("to_deposit");
  const { data: cheques, isLoading } = useQuery({
    queryKey: ["planner-cheques", orgId],
    enabled: !!orgId,
    queryFn: () => fetchCheques(orgId),
    staleTime: 30 * 1000,
  });
  const list = useMemo(() => chequesInView(cheques ?? [], view), [cheques, view]);
  const totals = useMemo(() => chequeTotals(cheques ?? []), [cheques]);
  const listTotal = list.reduce((s, c) => s + (Number(c.amount) || 0), 0);

  if (cheques === null) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        Run SQL 80 (Calendar - Planner) in the database to start the cheque register.
      </div>
    );
  }
  return (
    <div className="space-y-3" data-testid="cheque-register">
      <div className="flex flex-wrap gap-2">
        {CHEQUE_VIEWS.map((v) => {
          const t = v.id === "all" ? null : totals[v.id];
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => setView(v.id)}
              data-testid={`cheque-view-${v.id}`}
              className={cn(
                "rounded-xl border px-3 py-2 text-left transition-colors",
                view === v.id ? "border-primary bg-primary/10" : "bg-card hover:bg-muted",
                v.id === "bounced" && t && t.count > 0 && "border-red-300",
              )}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{v.label}</div>
              {t ? (
                <div className="text-sm font-bold tabular-nums">
                  {t.count} · {money(t.amount)}
                </div>
              ) : (
                <div className="text-sm font-bold tabular-nums">{(cheques ?? []).length}</div>
              )}
            </button>
          );
        })}
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full min-w-[760px] text-[15px]">
          <thead className="sticky top-0 z-10 bg-slate-800 text-left text-xs font-bold uppercase tracking-wide text-white">
            <tr>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Cheque date</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Party</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Cheque no.</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Bank</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Amount</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Staff</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5">Status</th>
              <th className="h-10 whitespace-nowrap px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={8} className="p-6 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                </td>
              </tr>
            ) : list.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-6 text-center text-muted-foreground">
                  No cheques here. Add one from the calendar (Add entry → Cheque).
                </td>
              </tr>
            ) : (
              list.map((c) => {
                const where = chequeViewOf(c);
                const late = (where === "to_deposit" && c.entry_date <= today) || where === "bounced";
                return (
                  <tr key={c.id} data-testid="cheque-row" className={cn("h-11 border-b border-slate-100 even:bg-slate-50/80 hover:bg-sky-50/70", late && "!bg-red-50/70")}>
                    <td className={cn("whitespace-nowrap px-3 py-2 font-medium", late && "text-red-700")}>{format(parseISO(c.entry_date), "dd/MM/yyyy")}</td>
                    <td className="px-3 py-2">{c.party_name || c.title}</td>
                    <td className="px-3 py-2">{c.cheque_number || "—"}</td>
                    <td className="px-3 py-2">{c.bank_name || "—"}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{c.amount != null ? money(c.amount) : "—"}</td>
                    <td className="px-3 py-2 text-xs">{c.assigned_employee_ids.map((id) => empName.get(id) ?? "Staff").join(", ") || "—"}</td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                          where === "cleared" ? "bg-emerald-600 text-white" : late ? "bg-red-600 text-white" : "bg-slate-100 text-slate-700",
                        )}
                      >
                        {CHEQUE_VIEWS.find((v) => v.id === where)?.label ?? ""}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        {CHEQUE_STATUSES.filter((x) => x.id !== "received" && x.id !== (c.cheque_status ?? "received")).map((x) => (
                          <Button
                            key={x.id}
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            disabled={busyId === c.id}
                            onClick={() => onCheque(c, x.id)}
                            aria-label={`${x.label} cheque ${c.cheque_number ?? c.title}`}
                          >
                            {x.label}
                          </Button>
                        ))}
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-emerald-700" onClick={() => onReceive(c)} aria-label={`Receive payment cheque ${c.cheque_number ?? c.title}`}>
                          <IndianRupee className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => onEdit(c)} aria-label={`Edit cheque ${c.cheque_number ?? c.title}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {list.length > 0 ? (
            <tfoot>
              <tr className="border-t bg-muted/50 font-bold">
                <td className="px-3 py-2" colSpan={4}>
                  {list.length} cheque{list.length === 1 ? "" : "s"}
                </td>
                <td className="px-3 py-2 text-right tabular-nums" data-testid="cheque-total">
                  {money(listTotal)}
                </td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </div>
  );
}

/** Morning alert on / off for this login on this device (Calendar - Planner phase 3). */
function MorningAlertSwitch({ orgId, userId }: { orgId: string; userId: string }) {
  const [off, setOff] = useState(() => loadMorningAlert(orgId, userId).off);
  useEffect(() => {
    setOff(loadMorningAlert(orgId, userId).off);
    return onMorningAlertChange(() => setOff(loadMorningAlert(orgId, userId).off));
  }, [orgId, userId]);
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-pressed={!off}
      data-testid="planner-morning-switch"
      title="Off by default. Turn on to see today's work in a small card the first time the app is used each day (this device)"
      onClick={() => {
        setMorningAlertOff(orgId, userId, !off);
        toast.success(off ? "Morning alert on" : "Morning alert off");
      }}
      className={cn("h-9", off ? "text-muted-foreground" : "text-rose-600")}
    >
      {off ? <BellOff className="mr-1 h-4 w-4" /> : <Bell className="mr-1 h-4 w-4" />}
      Morning alert {off ? "off" : "on"}
    </Button>
  );
}

/** Each staff member's work for the day (and anything overdue), sent to them on WhatsApp. */
function StaffListDialog({
  orgId,
  day,
  today,
  shopName,
  employees,
  onSend,
  onClose,
}: {
  orgId: string;
  day: string;
  today: string;
  shopName: string;
  employees: PlannerEmployee[];
  onSend: (phone: string, text: string) => void;
  onClose: () => void;
}) {
  const [sent, setSent] = useState<Set<string>>(new Set());
  const { data, isLoading } = useQuery({
    queryKey: ["planner-staff-lists", orgId, day],
    queryFn: () => fetchPendingUpTo(orgId, day, null, 1000),
    staleTime: 15 * 1000,
  });
  const lists = useMemo(() => staffWorkLists(data?.entries ?? [], employees, day, today), [data, employees, day, today]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto" data-testid="planner-staff-dialog">
        <DialogHeader>
          <DialogTitle>Send staff their list</DialogTitle>
          <DialogDescription>
            {day === today ? "Today's" : `${format(parseISO(day), "EEEE d MMM")}'s`} work for each staff member, with anything overdue. Opens
            WhatsApp with the list written; press send there.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : lists.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No pending work is tagged to staff for this day.
          </p>
        ) : (
          <div className="space-y-2">
            {lists.map(({ employee, entries }) => {
              const phone = whatsAppPhone(employee.phone);
              const overdue = entries.filter((e) => e.entry_date < today).length;
              return (
                <div key={employee.id} className="flex items-center gap-3 rounded-xl border p-3" data-testid="planner-staff-row">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{employee.employee_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {entries.length} to do{overdue > 0 ? <span className="font-semibold text-red-600"> · {overdue} overdue</span> : null}
                      {phone ? "" : " · no mobile in Employee Master"}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-600">{entries.map((e) => e.title).join(" · ")}</div>
                  </div>
                  <Button
                    size="sm"
                    variant={sent.has(employee.id) ? "outline" : "default"}
                    className={cn("shrink-0", !sent.has(employee.id) && "bg-emerald-600 hover:bg-emerald-700")}
                    disabled={!phone}
                    aria-label={`WhatsApp ${employee.employee_name}`}
                    onClick={() => {
                      if (!phone) return;
                      onSend(phone, staffDayText(employee.employee_name, entries, shopName, day, today));
                      setSent((x) => new Set(x).add(employee.id));
                    }}
                  >
                    {sent.has(employee.id) ? <Check className="mr-1 h-4 w-4" /> : <MessageCircle className="mr-1 h-4 w-4" />}
                    {sent.has(employee.id) ? "Sent" : "WhatsApp"}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
