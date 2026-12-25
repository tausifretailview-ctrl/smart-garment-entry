import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Send, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  loadWaitingBills,
  sendWaitingBill,
  WAITING_BILLS_DAYS,
  WAITING_BILLS_GAP_MS,
  type WaitingBill,
} from "@/lib/whatsappWaitingBills";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Settings → WhatsApp (Ezzy ERP WhatsApp): bills that failed while the number was not linked and
 * were not sent since. The shop sends them from here after linking again, a few seconds apart.
 */
export function WaitingBillsPanel({ organizationId, connected }: { organizationId?: string; connected: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = ["whatsapp-waiting-bills", organizationId];
  const { data: bills = [], isLoading, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => loadWaitingBills(organizationId!),
    enabled: !!organizationId,
    staleTime: 60_000,
  });
  const [sending, setSending] = useState<string | null>(null);
  const [result, setResult] = useState<{ sent: number; failed: number; lastError?: string } | null>(null);
  const stopRef = useRef(false);

  const sendList = async (list: WaitingBill[]) => {
    if (!organizationId || !list.length) return;
    stopRef.current = false;
    let sent = 0;
    let failed = 0;
    let lastError: string | undefined;
    for (let i = 0; i < list.length; i++) {
      if (stopRef.current) break;
      setSending(`${i + 1} of ${list.length}`);
      try {
        await sendWaitingBill(organizationId, list[i]);
        sent++;
      } catch (err) {
        failed++;
        lastError = err instanceof Error ? err.message : "Not sent";
        // The number dropped again: stop instead of failing the rest one by one.
        if (/not connected/i.test(lastError)) break;
      }
      setResult({ sent, failed, lastError });
      if (i < list.length - 1 && !stopRef.current) await new Promise((r) => setTimeout(r, WAITING_BILLS_GAP_MS));
    }
    setSending(null);
    setResult({ sent, failed, lastError });
    await queryClient.invalidateQueries({ queryKey });
  };

  if (!organizationId) return null;
  if (!isLoading && !isError && bills.length === 0 && !result) return null;

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm" data-testid="whatsapp-waiting-bills">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-amber-900">
            Waiting bills{bills.length ? ` (${bills.length})` : ""}
          </p>
          <p className="text-amber-900/80">
            Bills of the last {WAITING_BILLS_DAYS} days that were not sent because this WhatsApp was not linked.
            {connected ? " They go out one by one, a few seconds apart." : " Link WhatsApp above first, then send them."}
          </p>
        </div>
        {sending ? (
          <Button size="sm" variant="outline" onClick={() => (stopRef.current = true)}>
            <Square className="mr-1 h-3.5 w-3.5" /> Stop ({sending})
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!connected || bills.length === 0}
            onClick={() => void sendList(bills)}
            data-testid="whatsapp-waiting-send-all"
          >
            <Send className="mr-1 h-3.5 w-3.5" /> Send all
          </Button>
        )}
      </div>
      {result ? (
        <p className="mt-1.5 text-slate-700" data-testid="whatsapp-waiting-result">
          {result.sent} sent{result.failed ? `, ${result.failed} not sent${result.lastError ? ` (${result.lastError})` : ""}` : ""}.
        </p>
      ) : null}
      {isError ? (
        <p className="mt-1.5 text-destructive">
          Could not load the waiting bills.{" "}
          <button type="button" className="underline" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      ) : isLoading ? (
        <p className="mt-1.5 flex items-center gap-1 text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </p>
      ) : bills.length ? (
        <ul className="mt-2 max-h-56 divide-y overflow-y-auto rounded border bg-white">
          {bills.map((b) => (
            <li key={b.logId} className="flex items-center gap-2 px-2 py-1.5">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">{fmt(b.failedAt)}</span>
              <span className="min-w-0 flex-1 truncate">
                {b.saleNumber ? <b>{b.saleNumber}</b> : "Message"} {b.customerName ? `· ${b.customerName}` : ""} · {b.phone}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                disabled={!connected || !!sending}
                onClick={() => void sendList([b])}
              >
                Send
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
