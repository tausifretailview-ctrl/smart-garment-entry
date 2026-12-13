import { useEffect, useMemo, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, Factory, Loader2, LogOut, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useManufacturerERP } from "@/hooks/useManufacturerERP";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { shopDisplayName } from "@/lib/shopShortName";
import {
  allowedMfgProcesses,
  mfgProcessOptions,
  staffProcessBucket,
  type MfgProcessKey,
  type MfgProcessOption,
  type StaffProcessBucket,
} from "@/utils/manufacturing";
import { pcs, useMfgStages } from "@/components/manufacturing/mfgData";
import { useMfgBoard, type MfgBoardRow } from "@/components/manufacturing/mfgBoard";
import { useMfgStaffAccess } from "@/hooks/useMfgStaffAccess";
import { LotDetail, type LotDetailScope } from "@/components/manufacturing/LotDetail";
import { MfgThumb } from "@/components/manufacturing/MfgPhotos";

type ListTab = "waiting" | "working" | "done";

const LIST_TABS: { id: ListTab; label: string }[] = [
  { id: "waiting", label: "Waiting" },
  { id: "working", label: "In work" },
  { id: "done", label: "Done" },
];

function Screen({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">{children}</div>;
}

function Notice({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <Screen>
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-teal-50">
          <AlertCircle className="h-6 w-6 text-teal-700" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-600">{text}</p>
        {children && <div className="mt-4 flex flex-col gap-2">{children}</div>}
      </div>
    </Screen>
  );
}

/** What the lot card says for the picked process and list. */
function bucketLine(key: MfgProcessKey, tab: ListTab, b: StaffProcessBucket): string {
  if (key === "packing") {
    if (tab === "done") return `Packed and dispatched · ${pcs(b.donePieces)} pcs`;
    return [b.toPack > 0 ? `${pcs(b.toPack)} pcs to pack` : "", b.toDispatch > 0 ? `${pcs(b.toDispatch)} pcs to dispatch` : ""]
      .filter(Boolean)
      .join(" · ");
  }
  if (tab === "waiting") return `${pcs(b.waiting)} pcs waiting`;
  if (tab === "working") return `${pcs(b.working)} pcs with workers`;
  return `Done · ${pcs(b.donePieces)} pcs`;
}

/**
 * Production app: the page of a staff login. It shows only the processes ticked for the login
 * in Employee Master (cutting, a stage, product ready, packing): the lots waiting for that
 * process, in work and done, and the lot screen for that process without rates or cost.
 * The owner and managers see every process here.
 */
export default function ProductionApp() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const { user, loading: authLoading, signOut } = useAuth();
  const { currentOrganization, organizationRole, loading: orgLoading } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const mfg = useManufacturerERP();
  const orgId = currentOrganization?.id;
  const isOwner = organizationRole === "admin" || organizationRole === "manager";
  const { staff, access, isLoading: accessLoading, loadFailed, retry } = useMfgStaffAccess(orgId, !!user && !isOwner);
  const canUse = isOwner || !!staff;
  const { data: stages = [] } = useMfgStages(canUse && mfg.enabled ? orgId : undefined);
  const board = useMfgBoard(canUse && mfg.enabled ? orgId : undefined);

  const processes = useMemo<MfgProcessOption[]>(() => {
    const all = mfgProcessOptions(stages);
    return isOwner ? all : allowedMfgProcesses(all, access);
  }, [stages, isOwner, access]);

  const [picked, setPicked] = useState<MfgProcessKey | null>(null);
  const [tab, setTab] = useState<ListTab>("waiting");
  const [lotId, setLotId] = useState<string | null>(null);
  const processKey = picked && processes.some((p) => p.key === picked) ? picked : processes[0]?.key ?? null;

  useEffect(() => {
    document.title = currentOrganization?.name ? `Production · ${currentOrganization.name}` : "Production";
  }, [currentOrganization?.name]);

  // Per process: the lots in each list. One pass over the board for all the login's processes.
  const lists = useMemo(() => {
    const out = new Map<MfgProcessKey, Record<ListTab, { row: MfgBoardRow; bucket: StaffProcessBucket }[]>>();
    for (const p of processes) {
      const l: Record<ListTab, { row: MfgBoardRow; bucket: StaffProcessBucket }[]> = { waiting: [], working: [], done: [] };
      for (const row of board.rows) {
        if (row.lot.status === "cancelled") continue;
        const bucket = staffProcessBucket(row.board, p.key);
        if (bucket.waiting > 0) l.waiting.push({ row, bucket });
        if (bucket.working > 0) l.working.push({ row, bucket });
        if (bucket.done) l.done.push({ row, bucket });
      }
      // Oldest lot first where work is waiting; the newest finished first under Done.
      l.waiting.reverse();
      l.working.reverse();
      out.set(p.key, l);
    }
    return out;
  }, [processes, board.rows]);

  const scope = useMemo<LotDetailScope>(
    () =>
      isOwner
        ? { cutting: true, stageIds: stages.map((s) => s.id), finish: true, packing: true, employeeId: null }
        : { cutting: access.cutting, stageIds: access.stages, finish: access.finish, packing: access.packing, employeeId: staff?.employeeId },
    [isOwner, stages, access, staff?.employeeId],
  );

  if (authLoading) return <Screen><Loader2 className="h-8 w-8 animate-spin text-teal-700" /></Screen>;
  if (!user) return <Navigate to={`/${orgSlug}/production-login`} replace />;
  if (orgLoading || !currentOrganization || (!isOwner && accessLoading)) {
    return <Screen><Loader2 className="h-8 w-8 animate-spin text-teal-700" /></Screen>;
  }

  const shopName = shopDisplayName(currentOrganization, currentOrganization.name);
  const logout = <Button variant="outline" onClick={() => void signOut()}><LogOut className="mr-2 h-4 w-4" /> Logout</Button>;

  if (!mfg.enabled) {
    return (
      <Notice title="Manufacturing is off for this shop" text="The owner turns it on in Settings > Product > Manufacturer ERP.">
        {logout}
      </Notice>
    );
  }
  if (!canUse && loadFailed) {
    return (
      <Notice title="No connection" text="Could not check your access. Check the internet and try again.">
        <Button onClick={retry} className="bg-teal-700 hover:bg-teal-800">Retry</Button>
        {logout}
      </Notice>
    );
  }
  if (!canUse) {
    return (
      <Notice
        title="No process is given to this login"
        text={`Ask the owner of ${shopName} to turn on "Production app" for you in Employee Master and tick your processes.`}
      >
        {logout}
      </Notice>
    );
  }

  const current = processKey ? lists.get(processKey) : undefined;
  const shown = current ? current[tab] : [];
  const processLabel = processes.find((p) => p.key === processKey)?.label || "";
  // Cutting and product ready are saved in one go, so they have no "In work" list.
  const tabs = LIST_TABS.filter((t) => t.id !== "working" || (processKey?.startsWith("stage:") ?? false));
  const activeTab = tabs.some((t) => t.id === tab) ? tab : "waiting";
  const rowsShown = activeTab === tab ? shown : current?.waiting || [];

  return (
    <div className="flex h-dvh flex-col bg-slate-50" data-testid="production-app">
      <header className="shrink-0 bg-teal-700 text-white" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-3 py-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Factory className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-bold leading-tight">
              {isOwner ? "Production" : staff?.employeeName || "Production"}
            </div>
            <div className="truncate text-xs text-teal-100">
              {isOwner ? `Owner view: every process · ${shopName}` : `Production · ${shopName}`}
            </div>
          </div>
          {isOwner && (
            <Button size="sm" variant="secondary" className="h-9 shrink-0" onClick={() => orgNavigate("/manufacturing")}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Manufacturing
            </Button>
          )}
          <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-white hover:bg-white/15 hover:text-white"
            aria-label="Refresh" onClick={board.refetch} disabled={board.isFetching}>
            <RefreshCw className={cn("h-5 w-5", board.isFetching && "animate-spin")} />
          </Button>
          <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-white hover:bg-white/15 hover:text-white"
            aria-label="Logout" onClick={() => void signOut()}>
            <LogOut className="h-5 w-5" />
          </Button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        <div className="mx-auto w-full max-w-5xl space-y-3 px-3 py-3">
          {lotId ? (
            <LotDetail orgId={currentOrganization.id} lotId={lotId} allowedWastage={mfg.allowed_wastage_percent}
              onBack={() => { setLotId(null); board.refetch(); }} scope={scope} backLabel="Back" />
          ) : processes.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No process is set up yet. The owner adds stages in Manufacturing &gt; Stages.
            </p>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Your processes">
                {processes.map((p) => {
                  const waiting = lists.get(p.key)?.waiting.length || 0;
                  const on = p.key === processKey;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => { setPicked(p.key); setTab("waiting"); }}
                      className={cn(
                        "flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold shadow-sm",
                        on ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-700",
                      )}
                      data-testid="production-process"
                    >
                      {p.label}
                      {waiting > 0 && (
                        <span className={cn("rounded-full px-1.5 text-xs font-bold tabular-nums", on ? "bg-white text-teal-800" : "bg-amber-100 text-amber-900")}>
                          {waiting}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-1 rounded-xl bg-slate-200/70 p-1" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "rounded-lg py-2 text-sm font-semibold",
                      activeTab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600",
                    )}
                  >
                    {t.label} <span className="tabular-nums text-slate-500">({current?.[t.id].length || 0})</span>
                  </button>
                ))}
              </div>

              {board.isLoading ? (
                <p className="py-10 text-center text-sm text-slate-500">Loading lots…</p>
              ) : board.error ? (
                <div className="py-10 text-center text-sm text-red-600">
                  Could not load the lots. Check the internet.
                  <div className="mt-2"><Button variant="outline" size="sm" onClick={board.refetch}>Retry</Button></div>
                </div>
              ) : rowsShown.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  {activeTab === "waiting" ? `No lot is waiting for ${processLabel}.`
                    : activeTab === "working" ? `No pieces are with workers at ${processLabel}.`
                      : `No lot has finished ${processLabel} yet.`}
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {rowsShown.map(({ row, bucket }) => (
                    <button
                      key={row.lot.id}
                      type="button"
                      onClick={() => setLotId(row.lot.id)}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm active:bg-slate-50"
                      data-testid="production-lot"
                    >
                      <MfgThumb url={row.lot.product?.image_url} caption={row.lot.product?.product_name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold text-slate-900">{row.lot.lot_no}</span>
                          {bucket.late && activeTab !== "done" && <Badge variant="destructive">Late</Badge>}
                        </div>
                        <div className="truncate text-sm text-slate-600">
                          {row.lot.product?.product_name || "—"}{row.lot.design ? ` · ${row.lot.design.design_no}` : ""}
                        </div>
                        <div className={cn(
                          "mt-0.5 text-sm font-semibold tabular-nums",
                          activeTab === "waiting" ? "text-amber-700" : activeTab === "working" ? "text-sky-700" : "text-emerald-700",
                        )}>
                          {processKey ? bucketLine(processKey, activeTab, bucket) : ""}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
