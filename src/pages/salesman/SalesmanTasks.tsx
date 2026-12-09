import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import {
  Bell,
  Check,
  ChevronRight,
  ClipboardList,
  Flag,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Repeat,
  SkipForward,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useFieldSalesAccess } from "@/hooks/useFieldSalesAccess";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { cn } from "@/lib/utils";
import {
  customerReminderText,
  fetchCustomerPhone,
  fetchEmployeeUpcoming,
  fetchPendingUpTo,
  fsTasksDueKey,
  plannerTypeInfo,
  repeatLabel,
  savePlannerEntry,
  searchParties,
  todayIso,
  updatePlannerStatus,
  whatsAppPhone,
  type PartyHit,
  type PlannerEntry,
} from "@/lib/data/planner";
import { OverlayBackStep } from "@/components/ui/overlay-back-step";
import { askReminderPermission, reminderWhenLabel } from "@/lib/fieldTaskReminders";

/** Two weeks ahead under "Coming up". */
const UPCOMING_DAYS = 14;

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const time12 = (t: string | null) => (t ? format(parseISO(`2000-01-01T${t}`), "h:mm a") : "");

/**
 * Field Sales → My tasks (Calendar - Planner phase 3): the planner work the shop tagged to this
 * salesman — overdue (red), today, and the next two weeks — with Done, Call, WhatsApp and the
 * customer's account. "Add reminder" puts a task or collection on the salesman's own list.
 */
const SalesmanTasks = () => {
  const { currentOrganization } = useOrganization();
  const { employeeId } = useFieldSalesAccess();
  const { navigate } = useOrgNavigation();
  const { sendWhatsApp } = useWhatsAppSend();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;
  const shopName = currentOrganization?.name ?? "";
  const today = todayIso();
  const tomorrow = format(addDays(parseISO(today), 1), "yyyy-MM-dd");
  const until = format(addDays(parseISO(today), UPCOMING_DAYS), "yyyy-MM-dd");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const due = useQuery({
    queryKey: fsTasksDueKey(orgId, employeeId, today),
    enabled: !!orgId && !!employeeId,
    queryFn: () => fetchPendingUpTo(orgId!, today, employeeId, 300),
    staleTime: 30_000,
  });
  const upcoming = useQuery({
    queryKey: ["fs-my-tasks-upcoming", orgId, employeeId, tomorrow, until],
    enabled: !!orgId && !!employeeId && due.data !== null && due.data !== undefined,
    queryFn: () => fetchEmployeeUpcoming(orgId!, employeeId!, tomorrow, until),
    staleTime: 30_000,
  });

  const overdue = useMemo(() => (due.data?.entries ?? []).filter((e) => e.entry_date < today), [due.data, today]);
  const todays = useMemo(() => (due.data?.entries ?? []).filter((e) => e.entry_date === today), [due.data, today]);
  const later = upcoming.data ?? [];

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ["fs-my-tasks-due", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["fs-my-tasks-upcoming", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["fs-task-reminders", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["planner-entries", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["planner-due-count", orgId] });
  };

  const act = async (e: PlannerEntry, patch: Parameters<typeof updatePlannerStatus>[2], done: string) => {
    if (!orgId) return;
    setBusyId(e.id);
    try {
      await updatePlannerStatus(orgId, e, patch);
      toast.success(done);
      reload();
    } catch (err) {
      toast.error("Not saved", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusyId(null);
    }
  };

  const customerPhone = async (e: PlannerEntry) => {
    const phone = e.customer_id && orgId ? whatsAppPhone(await fetchCustomerPhone(orgId, e.customer_id)) : null;
    if (!phone) toast.error(`No mobile number for ${e.party_name?.trim() || "this customer"}`);
    return phone;
  };

  const cardProps = {
    today,
    busyId,
    shopName,
    onAct: act,
    onCall: async (e: PlannerEntry) => {
      const p = await customerPhone(e);
      if (p) window.location.href = `tel:+${p}`;
    },
    onWhatsApp: async (e: PlannerEntry, text: string) => {
      const p = await customerPhone(e);
      if (p) await sendWhatsApp(p, text);
    },
    onOpenCustomer: (id: string) => navigate(`/salesman/customer/${id}`),
  };

  if (!employeeId) {
    return <div className="p-6 text-center text-sm text-slate-500">Loading…</div>;
  }

  return (
    <div className="space-y-4 p-3 pb-6" data-testid="fs-tasks">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight text-slate-900">My tasks</h1>
          <p className="text-xs text-slate-500">Work the shop gave you on the calendar</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={reload}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200 active:bg-slate-100"
            aria-label="Refresh"
          >
            <RefreshCw className={cn("h-4 w-4", (due.isFetching || upcoming.isFetching) && "animate-spin")} />
          </button>
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={due.data === null}
            className="flex h-10 items-center gap-1 rounded-full bg-orange-700 px-3.5 text-sm font-semibold text-white shadow-sm active:bg-orange-800 disabled:opacity-50"
            data-testid="fs-task-add"
          >
            <Plus className="h-4 w-4" /> Reminder
          </button>
        </div>
      </div>

      {due.data === null ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          The shop has not started the Calendar - Planner yet.
        </div>
      ) : due.isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      ) : (
        <>
          <TaskSection
            title="Overdue"
            tone="red"
            entries={overdue}
            empty={null}
            {...cardProps}
          />
          <TaskSection
            title="Today"
            tone="orange"
            entries={todays}
            empty="Nothing for today."
            {...cardProps}
          />
          <TaskSection
            title="Coming up"
            tone="slate"
            entries={later}
            empty="Nothing in the next two weeks."
            {...cardProps}
          />
        </>
      )}

      {adding && orgId ? (
        <AddReminderSheet
          orgId={orgId}
          employeeId={employeeId}
          today={today}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      ) : null}
    </div>
  );
};

function TaskSection({
  title,
  tone,
  entries,
  empty,
  today,
  busyId,
  shopName,
  onAct,
  onCall,
  onWhatsApp,
  onOpenCustomer,
}: {
  title: string;
  tone: "red" | "orange" | "slate";
  entries: PlannerEntry[];
  empty: string | null;
  today: string;
  busyId: string | null;
  shopName: string;
  onAct: (e: PlannerEntry, patch: Parameters<typeof updatePlannerStatus>[2], done: string) => void;
  onCall: (e: PlannerEntry) => void;
  onWhatsApp: (e: PlannerEntry, text: string) => void;
  onOpenCustomer: (customerId: string) => void;
}) {
  if (entries.length === 0 && !empty) return null;
  return (
    <section data-testid={`fs-tasks-${title.toLowerCase().replace(/\s+/g, "-")}`}>
      <h2
        className={cn(
          "mb-2 flex items-center gap-2 px-1 text-sm font-bold",
          tone === "red" ? "text-red-700" : tone === "orange" ? "text-orange-700" : "text-slate-700",
        )}
      >
        {title}
        {entries.length > 0 ? (
          <span
            className={cn(
              "rounded-full px-2 text-[11px] leading-5",
              tone === "red" ? "bg-red-600 text-white" : tone === "orange" ? "bg-orange-100 text-orange-700" : "bg-slate-200 text-slate-700",
            )}
          >
            {entries.length}
          </span>
        ) : null}
      </h2>
      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-5 text-center text-sm text-slate-500">{empty}</p>
      ) : (
        <div className="space-y-2">
          {entries.map((e) => {
            const late = e.entry_date < today;
            const busy = busyId === e.id;
            const info = plannerTypeInfo(e.entry_type);
            const reminder = customerReminderText(e, shopName, today);
            const isCheque = e.entry_type === "cheque";
            const chequeReceived = isCheque && (e.cheque_status ?? "received") === "received";
            return (
              <div
                key={e.id}
                data-testid="fs-task"
                className={cn("rounded-2xl border bg-white p-3 shadow-sm", late ? "border-red-300 bg-red-50/60" : "border-slate-200")}
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase">
                  <span className={cn("rounded-full border px-2 py-0.5", info.chip)}>{info.short}</span>
                  {late ? (
                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-white">Since {format(parseISO(e.entry_date), "d MMM")}</span>
                  ) : e.entry_date !== today ? (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{format(parseISO(e.entry_date), "EEE d MMM")}</span>
                  ) : null}
                  {e.priority === "high" ? (
                    <span className="inline-flex items-center gap-0.5 text-red-600">
                      <Flag className="h-3 w-3" /> High
                    </span>
                  ) : null}
                  {e.repeat_unit ? (
                    <span className="inline-flex items-center gap-0.5 text-slate-500">
                      <Repeat className="h-3 w-3" /> {repeatLabel(e)}
                    </span>
                  ) : null}
                  {e.entry_time ? <span className="ml-auto text-xs normal-case text-slate-500">{time12(e.entry_time)}</span> : null}
                </div>
                <p className="mt-1.5 text-[15px] font-semibold leading-snug text-slate-900">{e.title}</p>
                {e.party_name || e.amount != null ? (
                  <p className="mt-0.5 text-sm text-slate-600">
                    {[e.party_name, e.amount != null && e.amount > 0 ? rupees(e.amount) : null].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {e.notes ? <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{e.notes}</p> : null}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      isCheque
                        ? onAct(e, { cheque_status: chequeReceived ? "deposited" : "cleared" }, chequeReceived ? "Cheque deposited" : "Cheque cleared")
                        : onAct(e, { status: "done" }, "Marked done")
                    }
                    className="flex h-9 items-center gap-1 rounded-full bg-emerald-600 px-3.5 text-sm font-semibold text-white active:bg-emerald-700 disabled:opacity-60"
                    aria-label={`${isCheque ? (chequeReceived ? "Deposited" : "Cleared") : "Done"} ${e.title}`}
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {isCheque ? (chequeReceived ? "Deposited" : "Cleared") : "Done"}
                  </button>
                  {e.repeat_unit ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAct(e, { status: "cancelled" }, "Skipped")}
                      className="flex h-9 items-center gap-1 rounded-full bg-white px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 active:bg-slate-100"
                      aria-label={`Skip ${e.title}`}
                    >
                      <SkipForward className="h-4 w-4" /> Skip
                    </button>
                  ) : null}
                  {e.customer_id ? (
                    <button
                      type="button"
                      onClick={() => onCall(e)}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-sky-700 ring-1 ring-slate-200 active:bg-sky-50"
                      aria-label={`Call ${e.party_name ?? "customer"}`}
                    >
                      <Phone className="h-4 w-4" />
                    </button>
                  ) : null}
                  {reminder ? (
                    <button
                      type="button"
                      onClick={() => onWhatsApp(e, reminder)}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-emerald-700 ring-1 ring-slate-200 active:bg-emerald-50"
                      aria-label={`WhatsApp reminder ${e.title}`}
                    >
                      <MessageCircle className="h-4 w-4" />
                    </button>
                  ) : null}
                  {e.customer_id ? (
                    <button
                      type="button"
                      onClick={() => onOpenCustomer(e.customer_id!)}
                      className="ml-auto flex h-9 items-center gap-0.5 rounded-full px-2 text-xs font-semibold text-orange-600 active:bg-orange-50"
                    >
                      Account <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** A task or collection for the salesman's own list. */
function AddReminderSheet({
  orgId,
  employeeId,
  today,
  onClose,
  onSaved,
}: {
  orgId: string;
  employeeId: string;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<"task" | "collection">("task");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  // Optional: rings at this time (src/lib/fieldTaskReminders.ts).
  const [time, setTime] = useState("");
  const [amount, setAmount] = useState("");
  const [party, setParty] = useState<{ id: string | null; name: string }>({ id: null, name: "" });
  const [hits, setHits] = useState<PartyHit[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (party.id) return;
    let live = true;
    const t = window.setTimeout(() => {
      void searchParties(orgId, "customer", party.name).then((r) => live && setHits(r));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [orgId, party]);

  const autoTitle = type === "collection" && party.name.trim() ? `Collect payment – ${party.name.trim()}` : "";
  const finalTitle = title.trim() || autoTitle;

  const timePassed = !!time && date === today && time <= format(new Date(), "HH:mm");

  const save = async () => {
    setSaving(true);
    // Asked from the tap, before the save: phones only show the permission box after a tap.
    const permission = time ? askReminderPermission() : Promise.resolve(true);
    try {
      await savePlannerEntry(orgId, {
        entry_date: date,
        entry_time: time || null,
        entry_type: type,
        title: finalTitle,
        notes: null,
        customer_id: party.id,
        supplier_id: null,
        party_name: party.name.trim() || null,
        amount: type === "collection" && amount !== "" ? Number(amount) : null,
        cheque_number: null,
        bank_name: null,
        cheque_status: null,
        priority: "normal",
        status: "pending",
        assigned_employee_ids: [employeeId],
        repeat_unit: null,
        repeat_every: 1,
        repeat_until: null,
      });
      const allowed = await permission.catch(() => false);
      toast.success(time ? `Reminder set for ${reminderWhenLabel(date, time, today)}` : "Reminder added", {
        description:
          time && !allowed ? "Notifications are off for this app: the reminder shows only while the app is open." : undefined,
      });
      onSaved();
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/40"
      role="dialog"
      aria-label="Add reminder"
      data-state="open"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      {/* Phone Back closes the sheet first (src/lib/overlayBack.ts). */}
      <OverlayBackStep />
      <div
        className="max-h-[90dvh] w-full space-y-3 overflow-y-auto rounded-t-3xl bg-white p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]"
        onClick={(e) => e.stopPropagation()}
        data-testid="fs-task-sheet"
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <ClipboardList className="h-5 w-5 text-orange-500" /> Add reminder
          </h2>
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full active:bg-slate-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Reminder type">
          {(
            [
              ["task", "Task / visit"],
              ["collection", "Collect payment"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={type === id}
              onClick={() => setType(id)}
              className={cn(
                "h-11 rounded-xl border text-sm font-semibold",
                type === id ? "border-orange-700 bg-orange-700 text-white" : "border-slate-200 active:bg-slate-50",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-slate-600">Customer (optional)</span>
          <input
            value={party.name}
            onChange={(e) => setParty({ id: null, name: e.target.value })}
            placeholder="Name or phone number"
            className="h-11 w-full rounded-xl border border-slate-200 px-3 text-[15px] outline-none focus:border-orange-500"
            aria-label="Customer"
          />
          {!party.id && hits.length > 0 ? (
            <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
              {hits.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    setParty({ id: h.id, name: h.name });
                    setHits([]);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm active:bg-orange-50"
                >
                  <span className="truncate font-medium">{h.name}</span>
                  {h.phone ? <span className="shrink-0 text-xs text-slate-500">{h.phone}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-slate-600">What is to be done</span>
          <input
            value={title || autoTitle}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Show new samples"
            className="h-11 w-full rounded-xl border border-slate-200 px-3 text-[15px] outline-none focus:border-orange-500"
            aria-label="What is to be done"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-600">Date</span>
            <input
              type="date"
              value={date}
              min={today}
              onChange={(e) => setDate(e.target.value || today)}
              className="h-11 w-full rounded-xl border border-slate-200 px-3 text-[15px] outline-none focus:border-orange-500"
              aria-label="Date"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-600">Remind me at</span>
            <div className="relative">
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={cn(
                  "h-11 w-full rounded-xl border border-slate-200 px-3 text-[15px] outline-none focus:border-orange-500",
                  time && "pr-9",
                )}
                aria-label="Time"
                data-testid="fs-task-time"
              />
              {time ? (
                <button
                  type="button"
                  onClick={() => setTime("")}
                  className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
                  aria-label="No time"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </label>
          {type === "collection" ? (
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Amount (₹)</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 px-3 text-[15px] outline-none focus:border-orange-500"
                aria-label="Amount"
              />
            </label>
          ) : null}
        </div>
        {time ? (
          <p className={cn("-mt-1 flex items-center gap-1.5 text-xs", timePassed ? "text-red-600" : "text-slate-500")} data-testid="fs-task-time-hint">
            <Bell className="h-3.5 w-3.5 shrink-0" />
            {timePassed
              ? "This time has already passed today"
              : `You will get a notification ${reminderWhenLabel(date, time, today)}`}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !finalTitle}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-orange-700 text-base font-bold text-white active:bg-orange-800 disabled:opacity-50"
          data-testid="fs-task-save"
        >
          {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} Add to my tasks
        </button>
      </div>
    </div>
  );
}

export default SalesmanTasks;
