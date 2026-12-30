import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Download, Loader2, MessageCircle, MessageSquarePlus, Pencil, Plus, Search, Target, Trash2 } from "lucide-react";
import type * as XLSXType from "xlsx";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_BODY_ROW,
  INSIGHTS_NEUTRAL_TH,
  InsightsKpiCard,
  InsightsPanel,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import { fetchPlannerEmployees, searchParties, whatsAppPhone, type PartyHit } from "@/lib/data/planner";
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  LEAD_STATUSES,
  LEAD_TEMPERATURES,
  LEAD_VIEWS,
  addLeadFollowUp,
  fetchLeadFollowUps,
  fetchLeadsWithStages,
  filterLeads,
  isLeadActive,
  isLeadDue,
  leadSourceLabel,
  leadStageLabel,
  leadStatusInfo,
  leadStatusNeedsReason,
  leadTemperatureInfo,
  leadWhatsAppText,
  removeLead,
  saveLead,
  summarizeLeads,
  type Lead,
  type LeadInput,
  type LeadSource,
  type LeadStage,
  type LeadStatus,
  type LeadTemperature,
  type LeadView,
} from "@/lib/data/leads";
import { cn } from "@/lib/utils";

let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

const todayYmd = () => format(new Date(), "yyyy-MM-dd");
const shortDate = (ymd: string | null) => {
  const d = ymd ? parseISO(ymd) : null;
  return d && !Number.isNaN(d.getTime()) ? format(d, "dd MMM yyyy") : "—";
};
/** Date and time of a note; a missing or bad time shows nothing rather than breaking the page. */
const noteTime = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? format(d, "dd MMM yyyy, h:mm a") : "";
};
const money = (v: number | null) => (v != null && v > 0 ? `₹${Math.round(v).toLocaleString("en-IN")}` : "—");

/** `hasStages`: SQL 233 is run, so Hot/Warm/Cold and the stage can be saved. */
const blankLead = (hasStages: boolean): LeadInput => ({
  lead_date: todayYmd(),
  name: "",
  mobile: "",
  email: "",
  address: "",
  city: "",
  source: "walk_in",
  requirement: "",
  expected_value: null,
  status: "open",
  status_reason: "",
  follow_up_date: format(addDays(new Date(), 1), "yyyy-MM-dd"),
  follow_up_time: null,
  assigned_employee_id: null,
  customer_id: null,
  ...(hasStages ? { temperature: "warm" as const, stage: "new" as const } : {}),
});

const toInput = (l: Lead, hasStages: boolean): LeadInput => ({
  lead_date: l.lead_date,
  name: l.name,
  mobile: l.mobile ?? "",
  email: l.email ?? "",
  address: l.address ?? "",
  city: l.city ?? "",
  source: l.source,
  requirement: l.requirement ?? "",
  expected_value: l.expected_value,
  status: l.status,
  status_reason: l.status_reason ?? "",
  follow_up_date: l.follow_up_date,
  follow_up_time: l.follow_up_time,
  assigned_employee_id: l.assigned_employee_id,
  customer_id: l.customer_id,
  ...(hasStages ? { temperature: l.temperature, stage: l.stage } : {}),
});

/**
 * Leads (Nov 2026, SQL 83): customer enquiries, follow-ups and their status (Open, Hold,
 * Confirmed, Cancelled). A lead's details stay on the lead — they are never copied into
 * Customer Master; once the deal is done the shop creates the customer itself and may link it.
 * Follow-up dates also show on Calendar - Planner.
 */
export default function Leads() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { sendWhatsApp } = useWhatsAppSend();
  const orgId = currentOrganization?.id ?? "";
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const today = todayYmd();

  const [view, setView] = useState<LeadView>("open");
  const [search, setSearch] = useState("");
  const [staff, setStaff] = useState("everyone");
  const [ready, setReady] = useState<LeadTemperature | "any">("any");
  const [editing, setEditing] = useState<{ id?: string; input: LeadInput } | null>(null);
  const [followUpLead, setFollowUpLead] = useState<Lead | null>(null);
  const [exporting, setExporting] = useState(false);

  const leadsQuery = useQuery({
    // "with-stages": the list was a plain array before Dec 2026, and may be saved in this browser.
    queryKey: ["leads", orgId, "with-stages"],
    enabled: !!orgId,
    queryFn: () => fetchLeadsWithStages(orgId),
    staleTime: 30_000,
  });
  const { data: employees = [] } = useQuery({
    queryKey: ["planner-employees", orgId],
    enabled: !!orgId,
    queryFn: () => fetchPlannerEmployees(orgId),
    staleTime: 5 * 60_000,
  });
  const missingSql = leadsQuery.data === null;
  const leads = useMemo(() => leadsQuery.data?.leads ?? [], [leadsQuery.data]);
  const hasStages = leadsQuery.data?.hasStages === true;
  const summary = useMemo(() => summarizeLeads(leads, today), [leads, today]);
  const shown = useMemo(
    () =>
      filterLeads(leads, { view, search, employeeId: staff === "everyone" ? null : staff, today }).filter(
        (l) => ready === "any" || l.temperature === ready,
      ),
    [leads, view, search, staff, today, ready],
  );
  const empName = useMemo(() => new Map(employees.map((e) => [e.id, e.employee_name])), [employees]);

  // From Calendar - Planner: /leads?lead=<id> opens that lead's follow-ups once. The URL is left
  // as it is: changing it re-renders the window tab and would close the dialog again.
  const openLeadId = params.get("lead");
  const openedLeadRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openLeadId || openedLeadRef.current === openLeadId || leads.length === 0) return;
    const l = leads.find((x) => x.id === openLeadId);
    if (!l) return;
    openedLeadRef.current = openLeadId;
    setFollowUpLead(l);
  }, [openLeadId, leads]);

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ["leads", orgId] });
    void queryClient.invalidateQueries({ queryKey: ["lead-followups"] });
    void queryClient.invalidateQueries({ queryKey: ["planner-lead-follow-ups"] });
  };

  const whatsApp = async (l: Lead) => {
    const phone = whatsAppPhone(l.mobile);
    if (!phone) {
      toast.error(`No mobile number for ${l.name}`, { description: "Add it on the lead, then send again." });
      return;
    }
    await sendWhatsApp(phone, leadWhatsAppText(l, currentOrganization?.name ?? ""));
  };

  const exportExcel = async () => {
    if (exporting || shown.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet(
        shown.map((l) => ({
          Date: l.lead_date,
          Name: l.name,
          Mobile: l.mobile ?? "",
          Email: l.email ?? "",
          Address: l.address ?? "",
          City: l.city ?? "",
          Source: leadSourceLabel(l.source),
          Requirement: l.requirement ?? "",
          "Expected value": l.expected_value ?? "",
          ...(hasStages
            ? { "How ready": leadTemperatureInfo(l.temperature)?.label ?? "", Stage: isLeadActive(l.status) ? leadStageLabel(l.stage) : "" }
            : {}),
          Status: leadStatusInfo(l.status).label,
          Reason: l.status_reason ?? "",
          "Next follow-up": l.follow_up_date ?? "",
          Staff: l.assigned_employee_id ? empName.get(l.assigned_employee_id) ?? "" : "",
        })),
      );
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Leads");
      XLSX.writeFile(wb, `Leads_${today}.xlsx`);
    } catch (e) {
      toast.error("Could not make the Excel file", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setExporting(false);
    }
  };

  const viewCount = (v: LeadView) =>
    v === "due" ? leads.filter((l) => isLeadDue(l, today)).length : v === "all" ? leads.length : leads.filter((l) => l.status === v).length;

  return (
    <WorkspacePage
      testId="leads-page"
      icon={Target}
      title="Leads"
      subtitle="Customer enquiries, follow-ups and their status. Lead details stay here; they are not added to Customer Master."
      scrollBody={false}
      actions={
        <>
          <Button variant="outline" size="sm" className="h-9 text-sm" onClick={() => void exportExcel()} disabled={exporting || shown.length === 0}>
            {exporting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            Excel
          </Button>
          <Button
            size="sm"
            className="h-9 bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
            onClick={() => setEditing({ input: blankLead(hasStages) })}
            disabled={missingSql}
            data-testid="lead-add"
          >
            <Plus className="mr-1 h-4 w-4" /> Add lead
          </Button>
        </>
      }
    >
      {missingSql ? (
        <div className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="leads-missing-sql">
          Run SQL 83 (Leads) in the database to start using leads.
        </div>
      ) : null}

      <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-5" data-testid="leads-kpis">
        <button type="button" className="text-left" onClick={() => setView("open")}>
          <InsightsKpiCard label="Open leads" value={summary.open} sub={summary.hold > 0 ? `${summary.hold} on hold` : "Waiting for a decision"} />
        </button>
        <button type="button" className="text-left" onClick={() => setView("due")} data-testid="leads-due-today">
          <InsightsKpiCard label="Follow-up today" value={summary.dueToday} tone={summary.dueToday > 0 ? "attention" : "neutral"} sub="Call or meet today" />
        </button>
        <button type="button" className="text-left" onClick={() => setView("due")} data-testid="leads-overdue">
          <InsightsKpiCard label="Overdue follow-ups" value={summary.overdue} tone={summary.overdue > 0 ? "critical" : "neutral"} sub="Date already passed" />
        </button>
        <button type="button" className="text-left" onClick={() => setView("confirmed")}>
          <InsightsKpiCard label="Confirmed this month" value={summary.confirmedThisMonth} tone="positive" sub="Deals closed" />
        </button>
        <InsightsKpiCard
          label="Conversion"
          value={summary.conversionPct == null ? "—" : `${summary.conversionPct}%`}
          sub="Confirmed out of closed leads"
        />
      </div>

      <InsightsPanel
        className="flex-1 min-h-0"
        title="Leads"
        subtitle={leadsQuery.isLoading ? "Loading…" : `${shown.length} shown`}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap rounded-md border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Lead view">
              {LEAD_VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={view === v.id}
                  data-testid={`leads-view-${v.id}`}
                  onClick={() => setView(v.id)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-semibold",
                    view === v.id ? "bg-slate-700 text-white" : "text-slate-600 hover:bg-slate-100",
                  )}
                >
                  {v.label} <span className="opacity-70">{viewCount(v.id)}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search name, mobile, city, need…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 pl-8 text-sm no-uppercase"
                aria-label="Search leads"
              />
            </div>
            {hasStages ? (
              <Select value={ready} onValueChange={(v) => setReady(v as LeadTemperature | "any")}>
                <SelectTrigger className="h-9 w-[140px] text-sm" aria-label="How ready to buy" data-testid="leads-ready">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Hot, warm, cold</SelectItem>
                  {LEAD_TEMPERATURES.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.label} only
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Select value={staff} onValueChange={setStaff}>
              <SelectTrigger className="h-9 w-[160px] text-sm" aria-label="Staff">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="everyone">All staff</SelectItem>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.employee_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      >
        <Table className="w-full min-w-[60rem]">
          <InsightsTableHeader>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Date</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Customer</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Requirement</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Mobile</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Value</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Next follow-up</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Staff</TableHead>
            <TableHead className={INSIGHTS_NEUTRAL_TH}>Status</TableHead>
            <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Actions</TableHead>
          </InsightsTableHeader>
          <TableBody>
            {leadsQuery.isLoading ? (
              <TableRow>
                <TableCell colSpan={9} className="p-8 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                </TableCell>
              </TableRow>
            ) : shown.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="p-8 text-center text-sm text-muted-foreground" data-testid="leads-empty">
                  {leads.length === 0 ? "No leads yet. Press Add lead to note an enquiry." : "No leads in this view."}
                </TableCell>
              </TableRow>
            ) : (
              shown.map((l) => {
                const due = isLeadDue(l, today);
                const st = leadStatusInfo(l.status);
                const temp = leadTemperatureInfo(l.temperature);
                return (
                  <TableRow key={l.id} className={cn(INSIGHTS_BODY_ROW, due && "!bg-red-50/60")} data-testid="lead-row">
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap text-sm text-slate-600")}>{shortDate(l.lead_date)}</TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-[15rem] whitespace-normal")}>
                      <span className="flex items-center gap-1.5 font-semibold leading-tight text-slate-900">
                        {l.name}
                        {temp ? (
                          <span className={cn("shrink-0 rounded-full border px-1.5 py-px text-[11px] font-bold", temp.chip)} data-testid="lead-temperature">
                            {temp.label}
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {[l.email, l.city].filter(Boolean).join(" · ")}
                      </span>
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-[16rem] whitespace-normal text-sm leading-snug text-slate-700")}>
                      {l.requirement || <span className="text-slate-300">—</span>}
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap text-sm tabular-nums")} data-testid="lead-mobile">
                      {l.mobile || <span className="text-slate-300">—</span>}
                    </TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{money(l.expected_value)}</TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap text-sm")} data-testid="lead-follow-up">
                      {isLeadActive(l.status) && l.follow_up_date ? (
                        <span className={cn("font-semibold", due ? "text-red-600" : "text-slate-700")}>
                          {l.follow_up_date === today ? "Today" : shortDate(l.follow_up_date)}
                          {l.follow_up_time ? ` · ${l.follow_up_time}` : ""}
                          {l.follow_up_date < today ? <span className="block text-[11px] font-bold uppercase">Overdue</span> : null}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap text-sm")}>
                      {l.assigned_employee_id ? empName.get(l.assigned_employee_id) ?? "Staff" : <span className="text-slate-300">—</span>}
                    </TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL}>
                      <span className={cn("inline-block rounded-full border px-2 py-0.5 text-xs font-bold", st.chip)} data-testid="lead-status">
                        {st.label}
                      </span>
                      {hasStages && l.status === "open" ? <span className="block text-[11px] font-semibold text-slate-500" data-testid="lead-stage">{leadStageLabel(l.stage)}</span> : null}
                      {l.status_reason ? <span className="block max-w-[10rem] truncate text-[11px] text-slate-500" title={l.status_reason}>{l.status_reason}</span> : null}
                    </TableCell>
                    <TableCell className={cn(INSIGHTS_BODY_CELL, "whitespace-nowrap text-right")}>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => setFollowUpLead(l)} aria-label={`Follow-up ${l.name}`}>
                          <MessageSquarePlus className="mr-1 h-3.5 w-3.5" /> Follow-up
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-emerald-700" onClick={() => void whatsApp(l)} aria-label={`WhatsApp ${l.name}`}>
                          <MessageCircle className="h-4 w-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing({ id: l.id, input: toInput(l, hasStages) })} aria-label={`Edit ${l.name}`}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-red-600"
                          aria-label={`Remove ${l.name}`}
                          onClick={async () => {
                            if (!window.confirm(`Remove the lead "${l.name}"?`)) return;
                            try {
                              await removeLead(orgId, l.id);
                              toast.success("Lead removed");
                              reload();
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : "Could not remove the lead");
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </InsightsPanel>

      {editing ? (
        <LeadDialog
          orgId={orgId}
          editing={editing}
          employees={employees}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}
      {followUpLead ? (
        <FollowUpDialog
          orgId={orgId}
          lead={followUpLead}
          hasStages={hasStages}
          byName={(user?.user_metadata as { full_name?: string } | undefined)?.full_name || user?.email || null}
          onClose={() => setFollowUpLead(null)}
          onSaved={() => {
            setFollowUpLead(null);
            reload();
          }}
        />
      ) : null}
    </WorkspacePage>
  );
}

function StatusPicker({ value, onChange }: { value: LeadStatus; onChange: (s: LeadStatus) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Status">
      {LEAD_STATUSES.map((s) => (
        <button
          key={s.id}
          type="button"
          role="radio"
          aria-checked={value === s.id}
          onClick={() => onChange(s.id)}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-bold",
            value === s.id ? s.chip + " ring-2 ring-offset-1 ring-current" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

function CustomerLink({ orgId, customerId, onChange }: { orgId: string; customerId: string | null; onChange: (id: string | null) => void }) {
  const [text, setText] = useState("");
  const [hits, setHits] = useState<PartyHit[]>([]);
  const [picked, setPicked] = useState<PartyHit | null>(null);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      void searchParties(orgId, "customer", text).then((r) => live && setHits(r));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [orgId, text]);
  return (
    <div className="space-y-1.5">
      {customerId ? (
        <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
          <span className="font-semibold text-emerald-800">{picked?.name ?? "Linked to a customer"}</span>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setPicked(null); onChange(null); }}>
            Unlink
          </Button>
        </div>
      ) : (
        <div className="relative">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search the customer you created" aria-label="Linked customer" className="no-uppercase" />
          {hits.length > 0 ? (
            <div className="absolute z-50 mt-1 max-h-52 w-full overflow-auto rounded-md border bg-popover shadow-lg" role="listbox">
              {hits.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                  onClick={() => {
                    setPicked(h);
                    setText("");
                    setHits([]);
                    onChange(h.id);
                  }}
                >
                  <span className="truncate font-medium">{h.name}</span>
                  {h.phone ? <span className="shrink-0 text-xs text-muted-foreground">{h.phone}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        Optional. Create the customer in Customer Master with the actual details first; the lead's details are not copied there.
      </p>
    </div>
  );
}

function LeadDialog({
  orgId,
  editing,
  employees,
  onClose,
  onSaved,
}: {
  orgId: string;
  editing: { id?: string; input: LeadInput };
  employees: Array<{ id: string; employee_name: string }>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<LeadInput>(editing.input);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof LeadInput>(k: K, v: LeadInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const active = isLeadActive(f.status);

  const save = async () => {
    setSaving(true);
    try {
      await saveLead(orgId, f, editing.id);
      toast.success(editing.id ? "Lead updated" : "Lead added");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the lead");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto" data-testid="lead-dialog">
        <DialogHeader>
          <DialogTitle>{editing.id ? "Edit lead" : "Add lead"}</DialogTitle>
          <DialogDescription>The enquiry's details stay on the lead. They are not added to Customer Master.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lead-name">Customer name *</Label>
            <Input id="lead-name" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-mobile">Mobile</Label>
            <Input id="lead-mobile" inputMode="tel" value={f.mobile ?? ""} onChange={(e) => set("mobile", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-email">Email</Label>
            <Input id="lead-email" type="email" className="no-uppercase" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lead-address">Address</Label>
            <Input id="lead-address" value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-city">City</Label>
            <Input id="lead-city" value={f.city ?? ""} onChange={(e) => set("city", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-date">Enquiry date</Label>
            <Input id="lead-date" type="date" value={f.lead_date} onChange={(e) => set("lead_date", e.target.value || todayYmd())} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="lead-need">Requirement</Label>
            <Textarea id="lead-need" rows={2} value={f.requirement ?? ""} onChange={(e) => set("requirement", e.target.value)} placeholder="What the customer is looking for" />
          </div>
          <div className="space-y-1.5">
            <Label>Source</Label>
            <Select value={f.source ?? "other"} onValueChange={(v) => set("source", v as LeadSource)}>
              <SelectTrigger aria-label="Source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEAD_SOURCES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-value">Expected value (₹)</Label>
            <Input
              id="lead-value"
              type="number"
              min={0}
              value={f.expected_value ?? ""}
              onChange={(e) => set("expected_value", e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Staff</Label>
            <Select value={f.assigned_employee_id ?? "none"} onValueChange={(v) => set("assigned_employee_id", v === "none" ? null : v)}>
              <SelectTrigger aria-label="Assigned staff">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not assigned</SelectItem>
                {employees.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.employee_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {f.temperature !== undefined ? (
            <div className="space-y-1.5">
              <Label>How ready to buy?</Label>
              <div className="flex gap-1.5" role="radiogroup" aria-label="How ready to buy?">
                {LEAD_TEMPERATURES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={f.temperature === t.id}
                    onClick={() => set("temperature", t.id)}
                    className={cn(
                      "h-9 flex-1 rounded-md border text-sm font-bold",
                      f.temperature === t.id ? t.chip + " ring-1 ring-current" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Status</Label>
            <StatusPicker value={f.status} onChange={(s) => set("status", s)} />
          </div>
          {f.stage !== undefined && f.status === "open" ? (
            <div className="space-y-1.5">
              <Label>Stage</Label>
              <Select value={f.stage} onValueChange={(v) => set("stage", v as LeadStage)}>
                <SelectTrigger aria-label="Stage">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LEAD_STAGES.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {leadStatusNeedsReason(f.status) ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="lead-reason">{f.status === "hold" ? "Why on hold? *" : "Why cancelled? *"}</Label>
              <Input id="lead-reason" value={f.status_reason ?? ""} onChange={(e) => set("status_reason", e.target.value)} />
            </div>
          ) : null}
          {active ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="lead-fu-date">Next follow-up</Label>
                <Input id="lead-fu-date" type="date" value={f.follow_up_date ?? ""} onChange={(e) => set("follow_up_date", e.target.value || null)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-fu-time">Time (optional)</Label>
                <Input id="lead-fu-time" type="time" value={f.follow_up_time ?? ""} onChange={(e) => set("follow_up_time", e.target.value || null)} />
              </div>
            </>
          ) : null}
          {f.status === "confirmed" ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Linked customer</Label>
              <CustomerLink orgId={orgId} customerId={f.customer_id} onChange={(id) => set("customer_id", id)} />
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button className="bg-teal-600 text-white hover:bg-teal-700" onClick={() => void save()} disabled={saving} data-testid="lead-save">
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {editing.id ? "Save" : "Add lead"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FollowUpDialog({
  orgId,
  lead,
  hasStages,
  byName,
  onClose,
  onSaved,
}: {
  orgId: string;
  lead: Lead;
  hasStages: boolean;
  byName: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<LeadStatus>(lead.status);
  const [reason, setReason] = useState("");
  const [nextDate, setNextDate] = useState<string>(format(addDays(new Date(), 2), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);
  const history = useQuery({
    queryKey: ["lead-followups", lead.id],
    queryFn: () => fetchLeadFollowUps(lead.id),
  });
  const active = isLeadActive(status);
  const needsReason = leadStatusNeedsReason(status) && status !== lead.status;

  const save = async () => {
    setSaving(true);
    try {
      await addLeadFollowUp(orgId, lead, { note, status, reason, nextDate: active ? nextDate : null, byName, ...(hasStages && lead.stage === "new" ? { stage: "talking" as const } : {}) });
      toast.success(active ? `Follow-up saved · next on ${shortDate(nextDate)}` : `Lead ${leadStatusInfo(status).label.toLowerCase()}`);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the follow-up");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto" data-testid="lead-followup-dialog">
        <DialogHeader>
          <DialogTitle>Follow-up · {lead.name}</DialogTitle>
          <DialogDescription>
            {[lead.mobile, lead.requirement].filter(Boolean).join(" · ") || "Note what was discussed and when to follow up next."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="lead-note">What was discussed *</Label>
            <Textarea id="lead-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Called, will visit the shop on Sunday" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <StatusPicker value={status} onChange={setStatus} />
          </div>
          {needsReason ? (
            <div className="space-y-1.5">
              <Label htmlFor="lead-fu-reason">{status === "hold" ? "Why on hold? *" : "Why cancelled? *"}</Label>
              <Input id="lead-fu-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          ) : null}
          {status === "confirmed" ? (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              Deal done. Create the customer in Customer Master with the actual details; you can link it from Edit lead.
            </p>
          ) : null}
          {active ? (
            <div className="space-y-1.5">
              <Label htmlFor="lead-next">Next follow-up</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input id="lead-next" type="date" className="w-[11rem]" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
                {[1, 3, 7].map((d) => (
                  <Button key={d} type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => setNextDate(format(addDays(new Date(), d), "yyyy-MM-dd"))}>
                    +{d} day{d === 1 ? "" : "s"}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <div className="rounded-lg border border-slate-200">
            <p className="border-b bg-slate-50 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">History</p>
            {history.isLoading ? (
              <div className="p-3 text-sm text-muted-foreground">Loading…</div>
            ) : (history.data ?? []).length === 0 ? (
              <div className="p-3 text-sm text-muted-foreground">No follow-ups yet.</div>
            ) : (
              <ul className="max-h-48 divide-y overflow-y-auto" data-testid="lead-history">
                {(history.data ?? []).map((h) => (
                  <li key={h.id} className="px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        {noteTime(h.created_at)}
                        {h.created_by_name ? ` · ${h.created_by_name}` : ""}
                      </span>
                      {h.status ? <span className={cn("rounded-full border px-1.5 text-[10px] font-bold", leadStatusInfo(h.status).chip)}>{leadStatusInfo(h.status).label}</span> : null}
                    </div>
                    <p className="mt-0.5 text-slate-800">{h.note}</p>
                    {h.next_follow_up_date ? <p className="text-[11px] text-slate-500">Next: {shortDate(h.next_follow_up_date)}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button className="bg-teal-600 text-white hover:bg-teal-700" onClick={() => void save()} disabled={saving} data-testid="lead-followup-save">
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save follow-up
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
