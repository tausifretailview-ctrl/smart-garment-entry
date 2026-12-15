import { useMemo, useState } from "react";
import { PackageCheck, Scissors, Send, Shirt, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { cn } from "@/lib/utils";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useManufacturerERP } from "@/hooks/useManufacturerERP";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { inr, MFG_CARD, mtr, pcs } from "@/components/manufacturing/mfgData";
import {
  WORKSHOP_SETUP_NOTE,
  isMissingWorkshopSetup,
  useMfgWorkshops,
  useWorkshopEntries,
  useWorkshopStock,
  workshopErrorText,
} from "@/components/manufacturing/mfgWorkshops";
import {
  FabricBackDialog,
  IssueFabricDialog,
  ReceiveReadyDialog,
  WorkshopBalanceCard,
  WorkshopEntriesCard,
  type FabricBackTarget,
} from "@/components/manufacturing/Workshops";
import { summariseWorkshopStock, workshopGrandTotals } from "@/utils/mfgWorkshop";

const KPI_CARD = "rounded-lg bg-gradient-to-br px-3 py-2 min-w-0 shadow-sm";
const KPI_LABEL = "text-xs font-medium text-white/80 leading-none";
const KPI_VALUE = "text-base sm:text-lg font-black text-white tabular-nums leading-tight mt-1 truncate";
const KPI_SUB = "text-[10px] text-white/70 mt-0.5 truncate";
const TAB_TRIGGER = cn(
  "h-9 px-4 text-sm font-semibold rounded-md border border-slate-200 bg-white text-slate-600 shadow-sm",
  "data-[state=active]:bg-slate-700 data-[state=active]:text-white data-[state=active]:border-slate-700",
);

/**
 * Inventory → Fabric to Workshop (Manufacturer ERP): fabric issued to outside workshops, the
 * ready-made pieces they give back, and the fabric still lying with each of them.
 */
export default function FabricToWorkshop() {
  const { currentOrganization } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const mfg = useManufacturerERP();
  const orgId = currentOrganization?.id;
  const on = mfg.enabled && !!orgId;
  const workshopsQ = useMfgWorkshops(on ? orgId : undefined);
  const ready = on && !workshopsQ.error;
  const stockQ = useWorkshopStock(orgId, ready);
  const [tab, setTab] = useState("balance");
  const entriesQ = useWorkshopEntries(orgId, ready && tab === "entries");
  const [issueFor, setIssueFor] = useState<string | null>(null);
  const [receiveFor, setReceiveFor] = useState<string | null>(null);
  const [backFor, setBackFor] = useState<FabricBackTarget | null>(null);

  const workshops = useMemo(() => workshopsQ.data ?? [], [workshopsQ.data]);
  const summaries = useMemo(() => summariseWorkshopStock(stockQ.data ?? []), [stockQ.data]);
  const totals = useMemo(() => workshopGrandTotals(summaries.values()), [summaries]);
  const loadError = workshopsQ.error || stockQ.error;
  const notSetUp = isMissingWorkshopSetup(loadError);
  const firstHolding = workshops.find((w) => (summaries.get(w.id)?.fabrics.length ?? 0) > 0);

  return (
    <WorkspacePage
      icon={Shirt}
      title="Fabric to Workshop"
      subtitle="Fabric issued to outside workshops · ready pieces received · fabric still with them"
      testId="fabric-to-workshop-page"
      actions={
        ready && !loadError ? (
          <>
            <Button size="sm" variant="outline" className="h-9 px-3 text-sm" onClick={() => orgNavigate("/workshops")}>
              <Scissors className="mr-1 h-4 w-4" /> Workshop Master
            </Button>
            <Button size="sm" variant="outline" className="h-9 px-3 text-sm" disabled={!firstHolding}
              onClick={() => firstHolding && setBackFor({ workshopId: firstHolding.id })}>
              <Undo2 className="mr-1 h-4 w-4" /> Fabric back
            </Button>
            <Button size="sm" variant="outline" className="h-9 px-3 text-sm" disabled={workshops.length === 0} onClick={() => setReceiveFor("")}>
              <PackageCheck className="mr-1 h-4 w-4" /> Receive ready stock
            </Button>
            <Button size="sm" className="h-9 bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              disabled={workshops.length === 0} onClick={() => setIssueFor("")}>
              <Send className="mr-1 h-4 w-4" /> Issue fabric
            </Button>
          </>
        ) : null
      }
    >
      {!on ? (
        <Card className={MFG_CARD}>
          <CardContent className="space-y-2 py-10 text-center">
            <p className="font-medium">Manufacturer ERP is off for this shop</p>
            <p className="text-sm text-muted-foreground">Turn it on in Settings &gt; Product &gt; Manufacturer ERP.</p>
          </CardContent>
        </Card>
      ) : loadError ? (
        <Card className={MFG_CARD}>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {notSetUp ? WORKSHOP_SETUP_NOTE : `Could not load workshops. ${workshopErrorText(loadError)}`}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid w-full shrink-0 grid-cols-2 gap-2 lg:grid-cols-4">
            <div className={cn(KPI_CARD, "from-teal-500 to-teal-600")}>
              <p className={KPI_LABEL}>Fabric with workshops</p>
              <p className={KPI_VALUE} data-testid="ws-kpi-balance">{mtr(totals.balance)}</p>
              <p className={KPI_SUB}>Worth {inr(totals.balanceValue)} · {pcs(totals.workshopsHolding)} workshop{totals.workshopsHolding === 1 ? "" : "s"}</p>
            </div>
            <div className={cn(KPI_CARD, "from-blue-500 to-blue-600")}>
              <p className={KPI_LABEL}>Fabric issued so far</p>
              <p className={KPI_VALUE}>{mtr(totals.issued)}</p>
              <p className={KPI_SUB}>{pcs(workshops.filter((w) => w.active).length)} active workshops</p>
            </div>
            <div className={cn(KPI_CARD, "from-emerald-500 to-emerald-600")}>
              <p className={KPI_LABEL}>Ready pieces received</p>
              <p className={KPI_VALUE} data-testid="ws-kpi-ready">{pcs(totals.ready)} pcs</p>
              <p className={KPI_SUB}>Added to your stock</p>
            </div>
            <div className={cn(KPI_CARD, "from-violet-500 to-violet-600")}>
              <p className={KPI_LABEL}>Job charges on ready pieces</p>
              <p className={KPI_VALUE}>{inr(totals.jobAmount)}</p>
              <p className={KPI_SUB}>Pieces × job rate entered on receipts</p>
            </div>
          </div>

          <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-2">
            <TabsList className="flex h-auto w-full shrink-0 flex-wrap justify-start gap-1 bg-transparent p-0">
              <TabsTrigger value="balance" className={TAB_TRIGGER}>Remaining fabric</TabsTrigger>
              <TabsTrigger value="entries" className={TAB_TRIGGER}>Issue &amp; receive details</TabsTrigger>
            </TabsList>
            <TabsContent value="balance" className="mt-0 data-[state=inactive]:hidden">
              <WorkshopBalanceCard
                workshops={workshops}
                summaries={summaries}
                loading={workshopsQ.isLoading || stockQ.isLoading}
                onIssue={setIssueFor}
                onReceive={setReceiveFor}
                onFabricBack={setBackFor}
              />
            </TabsContent>
            <TabsContent value="entries" className="mt-0 data-[state=inactive]:hidden">
              {tab === "entries" && orgId ? (
                <WorkshopEntriesCard orgId={orgId} workshops={workshops} entries={entriesQ.data ?? []} loading={entriesQ.isLoading} />
              ) : null}
            </TabsContent>
          </Tabs>

          {orgId ? (
            <>
              <IssueFabricDialog orgId={orgId} workshops={workshops} open={issueFor != null} workshopId={issueFor || undefined}
                onOpenChange={(o) => !o && setIssueFor(null)} />
              <ReceiveReadyDialog orgId={orgId} workshops={workshops} summaries={summaries} open={receiveFor != null}
                workshopId={receiveFor || undefined} onOpenChange={(o) => !o && setReceiveFor(null)} />
              <FabricBackDialog orgId={orgId} workshops={workshops} summaries={summaries} target={backFor} onClose={() => setBackFor(null)} />
            </>
          ) : null}
        </>
      )}
    </WorkspacePage>
  );
}
