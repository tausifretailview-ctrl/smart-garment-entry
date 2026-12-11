import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { SettingsToggle } from "@/components/settings/settingsLayout";
import {
  OrgGroupBarcodesSqlMissing,
  describeConflict,
  fetchOrgGroupBarcodes,
  parseSeriesStart,
  setOrgGroupBarcodes,
  type BarcodeSeriesStart,
} from "@/lib/data/orgGroupBarcodes";

export const ORG_GROUP_BARCODES_QUERY_HEAD = "org-group-barcodes";

type StartChoice = "after" | "gaps" | "from";

const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-IN"));

/**
 * Centralised settings → Common barcode series (SQL 175): one barcode series for every shop of the
 * group, and one product per barcode in all shops. Saved at once, apart from the card's Save button.
 * Off by default; only an admin of the main shop can change it.
 */
export function CommonBarcodeSeriesSwitch({ organizationId, disabled }: { organizationId: string; disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<"on" | "off" | "start" | null>(null);
  const [choice, setChoice] = useState<StartChoice>("after");
  const [fromText, setFromText] = useState("");

  const query = useQuery({
    queryKey: [ORG_GROUP_BARCODES_QUERY_HEAD, organizationId],
    enabled: !!organizationId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => fetchOrgGroupBarcodes(supabase as never, organizationId),
  });
  const info = query.data ?? null;

  const mutation = useMutation({
    mutationFn: ({ share, start }: { share: boolean; start: BarcodeSeriesStart }) =>
      setOrgGroupBarcodes(supabase as never, organizationId, share, start),
    onSuccess: (next, { share }) => {
      if (!share) toast.success("Common barcode series is off. Each shop makes barcodes from its own series again.");
      else toast.success(`Common barcode series is on. The next new product gets barcode ${fmt(next?.next_barcode)}.`);
      void queryClient.invalidateQueries({ queryKey: [ORG_GROUP_BARCODES_QUERY_HEAD] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (query.error instanceof OrgGroupBarcodesSqlMissing) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="common-barcodes-sql">
        One barcode series for all shops needs SQL 175 in Supabase. Run it once, then reload this page.
      </p>
    );
  }
  if (!info) return null;

  const busy = mutation.isPending;
  const fromNumber = parseSeriesStart(fromText);
  const startOf = (c: StartChoice): BarcodeSeriesStart | null => {
    if (c === "gaps") return { kind: "fill_gaps" };
    if (c === "from") return fromNumber ? { kind: "from", next: fromNumber } : null;
    // Switching on: right after the highest number used. Changing the start: stay where it is.
    return dialog === "on" ? { kind: "from", next: (info.highest_used ?? 0) + 1 } : { kind: "keep" };
  };
  const chosenStart = startOf(choice);

  const openStart = (kind: "on" | "start") => {
    setChoice("after");
    setFromText("");
    setDialog(kind);
  };

  return (
    <div data-testid="common-barcodes">
      <SettingsToggle
        id="org-group-share_barcodes"
        label="Common barcode series (all shops)"
        description={
          <>
            New products in every shop get the next number of one series, continuing your own barcode numbers. One barcode
            = one product in all shops: a barcode already used for another product is refused. Existing barcodes stay.
          </>
        }
        checked={info.share_barcodes}
        onCheckedChange={(v) => (v ? openStart("on") : setDialog("off"))}
        disabled={disabled || busy || !info.can_switch}
      >
        <div className="space-y-1 pt-1 text-xs text-slate-700" data-testid="common-barcodes-status">
          <p>
            Highest barcode used: <b>{fmt(info.highest_used)}</b> · Missing numbers: <b>{fmt(info.missing_count)}</b>
            {info.first_missing ? <> (lowest {fmt(info.first_missing)})</> : null}
          </p>
          {info.share_barcodes ? (
            <p className="flex flex-wrap items-center gap-2">
              <span>
                Next new product gets: <b data-testid="common-barcodes-next">{fmt(info.next_barcode)}</b>
              </span>
              {info.can_switch ? (
                <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={disabled || busy} onClick={() => openStart("start")}>
                  Change start
                </Button>
              ) : null}
            </p>
          ) : null}
          {info.conflicts.count > 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-amber-900" data-testid="common-barcodes-conflicts">
              <p className="font-medium">
                {info.conflicts.count} barcode{info.conflicts.count === 1 ? " is" : "s are"} used for different products. Give one of them a new
                barcode; new items with {info.conflicts.count === 1 ? "this barcode" : "these barcodes"} are refused while the series is on.
              </p>
              <ul className="list-disc pl-4">
                {info.conflicts.list.map((c) => (
                  <li key={c.barcode}>{describeConflict(c)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {!info.can_switch ? <p className="text-slate-500">Only an admin of {info.main_name} can change this.</p> : null}
        </div>
      </SettingsToggle>

      <AlertDialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialog === "on" ? "Use one barcode series for all shops?" : dialog === "start" ? "Where should new barcodes start?" : "Switch Common barcode series off?"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              {dialog === "off" ? (
                <p className="text-sm">
                  Each shop makes new barcodes from its own series again, and the same barcode can be used for different products in
                  different shops. Barcodes already made stay as they are.
                </p>
              ) : (
                <div className="space-y-3 text-sm">
                  {dialog === "on" ? (
                    <ul className="list-disc space-y-1 pl-5">
                      <li>All {info.shops} shops take new barcodes from one series. A number used in any shop is never given again.</li>
                      <li>A barcode already used for another product (in any shop) is refused. A new price of the same product is fine.</li>
                      <li>Existing barcodes and stock do not change.</li>
                    </ul>
                  ) : null}
                  <RadioGroup value={choice} onValueChange={(v) => setChoice(v as StartChoice)} className="gap-2">
                    <label className="flex items-start gap-2">
                      <RadioGroupItem value="after" id="barcode-start-after" className="mt-0.5" />
                      <span>
                        {dialog === "start" ? "Keep going" : "Continue after the highest number"} (next: <b>{fmt(dialog === "start" ? info.next_barcode : (info.highest_used ?? 0) + 1)}</b>)
                      </span>
                    </label>
                    <label className="flex items-start gap-2">
                      <RadioGroupItem value="gaps" id="barcode-start-gaps" className="mt-0.5" disabled={!info.first_missing} />
                      <span>
                        Use missing numbers first
                        {info.first_missing ? (
                          <>
                            {" "}
                            ({fmt(info.missing_count)} free numbers, starting at <b>{fmt(info.first_missing)}</b>), then continue after the highest
                          </>
                        ) : (
                          " (none missing)"
                        )}
                      </span>
                    </label>
                    <label className="flex items-center gap-2">
                      <RadioGroupItem value="from" id="barcode-start-from" />
                      <span>Start from</span>
                      <Input
                        value={fromText}
                        onChange={(e) => {
                          setFromText(e.target.value);
                          setChoice("from");
                        }}
                        inputMode="numeric"
                        placeholder="e.g. 3560"
                        className="h-7 w-28"
                        aria-label="Start barcode number"
                      />
                    </label>
                  </RadioGroup>
                  <p className="text-xs text-slate-500">Numbers already used in any shop are always skipped.</p>
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={dialog !== "off" && !chosenStart}
              onClick={() => {
                const share = dialog !== "off";
                const start = share ? chosenStart : { kind: "keep" as const };
                setDialog(null);
                if (start) mutation.mutate({ share, start });
              }}
            >
              {dialog === "on" ? "Yes, one series" : dialog === "start" ? "Save" : "Yes, switch off"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
