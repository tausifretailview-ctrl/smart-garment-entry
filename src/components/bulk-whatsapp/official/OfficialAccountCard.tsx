import { useEffect, useState } from "react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ExternalLink, Loader2, LogOut, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { messagingLimit } from "../../../../supabase/functions/_shared/officialWhatsApp";
import { callOfficial, officialStatusKey, WHATSAPP_MANAGER_URL, type OfficialStatus } from "./officialApi";
import { loadMetaSdk, openMetaSignup, SignupCancelled } from "./metaSignup";

type OpenStatus = Extract<OfficialStatus, { available: true }>;
type ConnectAnswer =
  | { next: "done" }
  | { next: "number"; numbers: { id: string; phone: string; name: string | null }[] }
  | { next: "pin"; phoneNumberId: string; wrongPin: boolean };

const STEPS = [
  { title: "Sign in with Facebook", text: "Use the Facebook login that manages your shop's business." },
  { title: "Pick your number", text: "Keep the number of your WhatsApp Business app, or add a new one with an OTP." },
  { title: "Add a payment card at Meta", text: "Meta charges you directly for offers. Ezzy ERP adds nothing on top." },
];

const QUALITY: Record<string, { label: string; tone: string }> = {
  GREEN: { label: "Good", tone: "bg-emerald-50 text-emerald-700" },
  YELLOW: { label: "Medium", tone: "bg-amber-50 text-amber-800" },
  RED: { label: "Low", tone: "bg-red-50 text-red-700" },
};

/** The shop's own official WhatsApp API account: connect it in Meta's window, or see how it is doing. */
export function OfficialAccountCard({ organizationId, status }: { organizationId: string; status: OpenStatus }) {
  const queryClient = useQueryClient();
  const { account, isAdmin, appId, configId, version } = status;
  const connected = Boolean(account?.connected);
  const [fb, setFb] = useState<Awaited<ReturnType<typeof loadMetaSdk>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Exclude<ConnectAnswer, { next: "done" }> | null>(null);
  const [numberId, setNumberId] = useState("");
  const [pin, setPin] = useState("");

  // Loaded before the click: Meta's window must open in the click itself.
  const wantSdk = isAdmin && !connected;
  const [sdkTry, setSdkTry] = useState(0);
  useEffect(() => {
    if (!wantSdk) return;
    let gone = false;
    loadMetaSdk(appId, version)
      .then((s) => !gone && setFb(s))
      .catch((e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
    };
  }, [wantSdk, appId, version, sdkTry]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: officialStatusKey(organizationId) });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof SignupCancelled) toast.info(e.message);
      else setError(e instanceof Error ? e.message : "Could not connect. Try again");
    } finally {
      setBusy(false);
    }
  };
  const handle = async (answer: ConnectAnswer) => {
    if (answer.next === "done") {
      setStep(null);
      setPin("");
      await refresh();
      toast.success("Official WhatsApp API connected");
      return;
    }
    if (answer.next === "number") setNumberId(answer.numbers[0]?.id ?? "");
    if (answer.next === "pin") {
      setNumberId(answer.phoneNumberId);
      if (answer.wrongPin) setError("That PIN is not right. Try again, or reset it in WhatsApp Manager");
    }
    setStep(answer);
  };
  const connect = () => {
    if (!fb) return;
    const signup = openMetaSignup(fb, configId);
    void run(async () => handle(await callOfficial<ConnectAnswer>(organizationId, "connect", { ...(await signup) })));
  };
  const finish = () =>
    run(async () =>
      handle(
        await callOfficial<ConnectAnswer>(organizationId, "finish", {
          phoneNumberId: numberId,
          ...(step?.next === "pin" ? { pin } : {}),
        }),
      ),
    );
  const disconnect = () => {
    if (!window.confirm("Disconnect the official WhatsApp API?\n\nOffers still waiting are paused. Your WhatsApp account and number stay yours at Meta.")) return;
    void run(async () => {
      await callOfficial(organizationId, "disconnect");
      await refresh();
      toast.success("Official WhatsApp API disconnected");
    });
  };
  const recheck = () =>
    run(async () => {
      const next = await callOfficial<OfficialStatus>(organizationId, "status", { refresh: true });
      queryClient.setQueryData(officialStatusKey(organizationId), next);
    });

  const limit = messagingLimit(account?.messagingLimit);
  const quality = QUALITY[String(account?.quality ?? "").toUpperCase()];
  const expires = account?.tokenExpiresAt ? new Date(account.tokenExpiresAt) : null;
  const expiresSoon = expires !== null && expires.getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000;

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl", connected ? "bg-emerald-100 text-emerald-700" : "bg-sky-100 text-sky-700")}>
            <BadgeCheck className="h-5 w-5" />
          </span>
          <div>
            <div className="text-base font-semibold leading-tight text-slate-900">Official WhatsApp API</div>
            <div className="text-xs text-slate-500">
              {connected ? "Offers go from your own account at Meta" : "Your shop's own account at Meta, made here in a few minutes"}
            </div>
          </div>
        </div>
        {connected && account ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-emerald-600 px-2.5 py-1 text-xs hover:bg-emerald-600">
              Connected{account.phone ? ` · ${account.phone}` : ""}
            </Badge>
            <Button type="button" size="icon" variant="outline" className="h-8 w-8" title="Check again with Meta" disabled={busy} onClick={() => void recheck()}>
              <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />
            </Button>
            {isAdmin && (
              <Button type="button" size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={busy} onClick={disconnect}>
                <LogOut className="mr-1 h-4 w-4" /> Disconnect
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {!connected && account?.note && (
        <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
          <b>Disconnected:</b> {account.note}
        </p>
      )}
      {error && <p className="rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-700">{error}</p>}

      {connected && account ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <Fact label="Name customers see" value={account.name || "Not set yet"} />
            <Fact
              label="Customers per day"
              value={limit === null ? "No limit" : limit.toLocaleString("en-IN")}
              hint={limit === null ? undefined : `${status.usedToday.toLocaleString("en-IN")} used in the last 24 hours`}
            />
            <Fact
              label="Quality at Meta"
              value={quality ? <span className={cn("rounded-md px-1.5 py-0.5", quality.tone)}>{quality.label}</span> : "New number"}
              hint="Falls when customers block or report you"
            />
          </div>
          {!account.delivered && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
              <Wallet className="h-4 w-4 shrink-0 text-amber-600" />
              <span className="min-w-[200px] flex-1">
                Before the first offer, add a payment method in WhatsApp Manager. Without it Meta does not deliver.
              </span>
              <ManagerLink label="Add payment method" />
            </div>
          )}
          {expiresSoon && expires && (
            <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
              This connection ends on {format(expires, "dd MMM, hh:mm a")}. To renew it, press Disconnect and connect again.
            </p>
          )}
        </>
      ) : step?.next === "number" ? (
        <div className="space-y-2">
          <div className="text-sm font-medium text-slate-800">Which number should send the offers?</div>
          {step.numbers.map((n) => (
            <label key={n.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <input type="radio" name="official-number" className="h-4 w-4 accent-emerald-600" checked={numberId === n.id} onChange={() => setNumberId(n.id)} />
              <span className="font-semibold tabular-nums text-slate-800">{n.phone}</span>
              <span className="truncate text-slate-500">{n.name}</span>
            </label>
          ))}
          <Button type="button" size="sm" disabled={busy || !numberId} onClick={() => void finish()}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Use this number
          </Button>
        </div>
      ) : step?.next === "pin" ? (
        <div className="space-y-2">
          <div className="text-sm font-medium text-slate-800">This number already has a 6-digit WhatsApp PIN</div>
          <p className="text-xs text-slate-500">Type the two-step PIN that was set for it before. If nobody knows it, reset it in WhatsApp Manager.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={pin}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              placeholder="6-digit PIN"
              className="h-9 w-32 tabular-nums"
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
            <Button type="button" size="sm" disabled={busy || pin.length !== 6} onClick={() => void finish()}>
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Continue
            </Button>
            <ManagerLink label="Open WhatsApp Manager" />
          </div>
        </div>
      ) : (
        <>
          <ol className="grid gap-2 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-2.5 rounded-lg bg-slate-50 px-3 py-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-emerald-700 shadow-sm">{i + 1}</span>
                <span>
                  <span className="block text-sm font-semibold text-slate-800">{s.title}</span>
                  <span className="block text-[11px] leading-snug text-slate-500">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            {isAdmin ? (
              <Button
                type="button"
                className="bg-emerald-600 text-white hover:bg-emerald-700"
                disabled={busy || (!fb && !error)}
                onClick={() => {
                  if (fb) return connect();
                  setError(null);
                  setSdkTry((n) => n + 1);
                }}
              >
                {busy || (!fb && !error) ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <BadgeCheck className="mr-1.5 h-4 w-4" />}
                {busy ? "Connecting…" : fb || !error ? "Connect official WhatsApp API" : "Try again"}
              </Button>
            ) : (
              <span className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">Ask the owner or an admin of the shop to connect it.</span>
            )}
            <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Everything happens in Meta's own window. No agent or other company in between.
            </span>
          </div>
        </>
      )}
    </section>
  );
}

function Fact({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="text-sm font-semibold tabular-nums text-slate-800">{value}</div>
      {hint && <div className="text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}

export function ManagerLink({ label }: { label: string }) {
  return (
    <a href={WHATSAPP_MANAGER_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">
      {label} <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}
