import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link2, RotateCw, Send, Square } from "lucide-react";
import { BackBar, Empty } from "@/components/leadsapp/bits";
import { sendWaitingBill, WAITING_BILLS_DAYS, WAITING_BILLS_GAP_MS, type WaitingBill } from "@/lib/whatsappWaitingBills";
import { initials, num, showPhone, whenWord } from "@/lib/waApp";
import { useWaApp } from "./WaAppContext";
import { Loading, Retry } from "./bits";
import { useWaitingBills } from "./HomeScreen";

/** Bills that did not go while WhatsApp was logged out: send all, or one. */
export function WaitingBillsScreen() {
  const { orgId, today, back, go, say, shopNumber, shopLink } = useWaApp();
  const queryClient = useQueryClient();
  const query = useWaitingBills();
  const bills = query.data ?? [];
  const connected = shopNumber.kind === "own" ? shopLink.connected : shopNumber.kind === "main" && shopNumber.connected;
  const [at, setAt] = useState<{ done: number; of: number } | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const stop = useRef(false);
  useEffect(() => () => void (stop.current = true), []);

  const send = async (one?: WaitingBill) => {
    stop.current = false;
    // Linking again makes the server send the last day's bills by itself: never the same bill twice.
    const list = one ? [one] : ((await query.refetch()).data ?? []);
    if (!list.length) return say("Nothing is waiting any more");
    let sent = 0;
    let problem = "";
    for (let i = 0; i < list.length && !stop.current; i++) {
      setAt({ done: i, of: list.length });
      try {
        await sendWaitingBill(orgId, list[i]);
        sent += 1;
        const id = list[i].logId;
        setGone((g) => new Set(g).add(id));
      } catch (e) {
        problem = e instanceof Error ? e.message : "Not sent";
        if (/not connected/i.test(problem)) break; // logged out again: the rest would fail too
      }
      for (let ms = 0; i < list.length - 1 && ms < WAITING_BILLS_GAP_MS && !stop.current; ms += 250) await new Promise((r) => setTimeout(r, 250));
    }
    setAt(null);
    say(problem ? `${num(sent)} sent. ${problem}` : sent === 1 ? "1 bill sent" : `${num(sent)} bills sent`);
    for (const key of [["whatsapp-waiting-bills", orgId], ["wa-app", "messages"], ["wa-app", "latest"], ["wa-app", "days"]]) void queryClient.invalidateQueries({ queryKey: key });
  };

  const left = bills.filter((b) => !gone.has(b.logId));
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-waiting">
      <BackBar title="Waiting bills" sub={`Last ${WAITING_BILLS_DAYS} days`} onBack={() => back("")} />
      <main className="la-scroll" style={{ paddingBottom: 20 }}>
        {query.isPending ? (
          <Loading />
        ) : query.isError && !bills.length ? (
          <Retry text="Could not load the waiting bills." onRetry={() => void query.refetch()} />
        ) : left.length === 0 ? (
          <Empty title="Nothing is waiting" text="Every bill of the last days went to WhatsApp." />
        ) : (
          <>
            <div className="la-muted" style={{ padding: "16px 20px 12px", fontSize: 15.5 }}>
              These bills did not go because WhatsApp was logged out. {connected ? "They go one by one, a few seconds apart, so your number stays safe." : "Link WhatsApp first, then send them."}
            </div>
            <div className="wa-list">
              {left.map((b) => (
                <div key={b.logId} className="wa-msg" data-testid="wa-waiting-bill">
                  <span className="wa-ava">{initials(b.customerName) || showPhone(b.phone).slice(-2)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="la-one" style={{ display: "block", fontSize: 17, fontWeight: 650 }}>
                      {b.customerName || showPhone(b.phone)}
                    </span>
                    <span className="la-one la-muted" style={{ display: "block", fontSize: 14.5 }}>
                      {b.saleNumber ? `Bill ${b.saleNumber}` : "Message"}
                    </span>
                    <span className="la-one la-muted" style={{ display: "block", fontSize: 14.5 }}>
                      {whenWord(b.failedAt, today)}
                    </span>
                  </span>
                  <button type="button" className="la-ghost" disabled={!connected || !!at} aria-label={`Send to ${b.customerName || showPhone(b.phone)}`} onClick={() => void send(b)}>
                    Send
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </main>
      {(left.length > 0 || at) && (
        <div className="la-foot la-foot-up">
          {at ? (
            <button type="button" className="la-cta-2 la-grow" onClick={() => (stop.current = true)}>
              <Square size={17} />
              Stop ({at.done + 1} of {at.of})
            </button>
          ) : connected ? (
            <button type="button" className="la-cta la-grow" onClick={() => void send()}>
              {query.isRefetching ? <RotateCw size={19} className="la-spin" /> : <Send size={19} />}
              Send all {num(left.length)}
            </button>
          ) : (
            <button type="button" className="la-cta la-grow" onClick={() => go("link")}>
              <Link2 size={20} />
              Link WhatsApp first
            </button>
          )}
        </div>
      )}
    </div>
  );
}
