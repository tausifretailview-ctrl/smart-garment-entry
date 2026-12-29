import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { Check, Copy, ExternalLink, KeyRound, LogOut, PlugZap, QrCode, RotateCw, ShieldAlert } from "lucide-react";
import { formatLinkedNumber } from "@/lib/data/orgGroupWhatsApp";
import { codeLetters, linkNumber, LINKED_DEVICES_URL, showPhone } from "@/lib/waApp";
import { BackBar } from "@/components/leadsapp/bits";
import { useWaApp } from "./WaAppContext";
import type { LinkKind, WaLink } from "./useWaLink";
import { ConfirmSheet, Loading, Note } from "./bits";

const Panel = ({ children, testId }: { children: ReactNode; testId?: string }) => (
  <section className="la-panel" style={{ padding: 18 }} data-testid={testId}>
    {children}
  </section>
);

/** Where to tap in WhatsApp to type the code. */
function HowTo({ qr }: { qr?: boolean }) {
  return (
    <Panel>
      <h2>{qr ? "On the phone with this WhatsApp" : "Where to type the code"}</h2>
      <ol className="wa-how">
        <li>
          Open <b>WhatsApp</b> on the phone that has this number.
        </li>
        <li>
          Tap <b>⋮</b> (iPhone: <b>Settings</b>), then <b>Linked devices</b>.
        </li>
        <li>
          Tap <b>Link a device</b>
          {qr ? " and point the camera at the QR code." : "."}
        </li>
        {!qr && (
          <li>
            Below the camera tap <b>Link with phone number instead</b> and type the 8 letters.
          </li>
        )}
      </ol>
    </Panel>
  );
}

function CouldNotLink() {
  const [open, setOpen] = useState(false);
  return (
    <section className="la-panel" style={{ padding: "4px 16px" }}>
      <button type="button" className="la-line-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ShieldAlert size={21} color="#8A5200" />
        <span style={{ flex: 1, fontSize: 16.5 }}>Phone says “Couldn’t link device”?</span>
        <span className="la-muted" style={{ fontSize: 15 }}>
          {open ? "Hide" : "Help"}
        </span>
      </button>
      {open && (
        <div className="la-muted" style={{ padding: "0 0 14px 33px", fontSize: 15.5, lineHeight: 1.45 }}>
          WhatsApp is refusing new links on that phone for now. In Linked devices log out old entries (4 devices at most), update WhatsApp and check the phone’s internet. Then wait one hour and try once. Many tries in a row make WhatsApp wait longer.
        </div>
      )}
    </section>
  );
}

function Linked({ kind, link, manage }: { kind: LinkKind; link: WaLink; manage: boolean }) {
  const { settings, turnOnSending, turningOn, say } = useWaApp();
  const [sure, setSure] = useState(false);
  return (
    <>
      <section className="wa-hero" style={{ textAlign: "center", padding: "26px 18px 22px" }} data-testid="wa-linked">
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 66, height: 66, borderRadius: 33, background: "#25D366", color: "#06281D" }}>
          <Check size={36} strokeWidth={3} />
        </span>
        <h2 style={{ margin: "14px 0 0", fontSize: 24, fontWeight: 700, lineHeight: 1.15 }}>WhatsApp is linked</h2>
        {link.number && <div style={{ marginTop: 4, fontSize: 19, fontWeight: 600 }}>{formatLinkedNumber(link.number)}</div>}
        <div style={{ marginTop: 6, fontSize: 15, color: "var(--wa-on-night)" }}>
          {kind === "shop" ? "Bills, quotations and reminders go from this number" : "Your bulk messages go from this number"}
        </div>
      </section>
      {kind === "shop" && settings && !settings.is_active && (
        <div style={{ padding: "12px 16px 0" }}>
          <Note icon={<PlugZap size={21} />} tone="warn" title="Sending is turned off" sub="Turn it on so bills go by themselves">
            <button type="button" className="la-ghost" disabled={turningOn} onClick={turnOnSending}>
              Turn on
            </button>
          </Note>
        </div>
      )}
      {link.sharedWith.length > 0 && (
        <div style={{ padding: "12px 16px 0" }}>
          <Note icon={<ShieldAlert size={21} />} tone="warn" title={`Same number in ${link.sharedWith.join(", ")}`} sub="The shops share its daily limit, and one ban stops both. A number for each shop is safer." />
        </div>
      )}
      <Panel>
        <h2>Keep it linked</h2>
        <ul style={{ margin: 0, paddingLeft: 20, listStyle: "disc", fontSize: 15.5, lineHeight: 1.5 }}>
          <li>Open WhatsApp on that phone at least once in 14 days.</li>
          <li>Do not log out “Ezzy ERP” in Linked devices.</li>
        </ul>
      </Panel>
      {(kind === "bulk" || manage) && (
        <div style={{ padding: "14px 16px 0" }}>
          <button type="button" className="la-cta-2" style={{ width: "100%", color: "#B3261A", borderColor: "#EBC4BF" }} disabled={link.busy === "logout"} onClick={() => setSure(true)}>
            <LogOut size={19} />
            Unlink this number
          </button>
        </div>
      )}
      {sure && (
        <ConfirmSheet
          title="Unlink this number?"
          text={kind === "shop" ? "Bills and messages stop going to customers until a number is linked again." : "Bulk messages that are still being sent will stop until a number is linked again."}
          action="Unlink"
          danger
          busy={link.busy === "logout"}
          onClose={() => setSure(false)}
          onYes={() =>
            void link.unlink().then((ok) => {
              setSure(false);
              if (ok) say("Number unlinked");
            })
          }
        />
      )}
    </>
  );
}

/** Link one number: with an 8-letter code (this phone or another), or a QR code. */
function LinkPanel({ kind, link, saved, manage }: { kind: LinkKind; link: WaLink; saved: string | null; manage: boolean }) {
  const { say } = useWaApp();
  const [typed, setTyped] = useState<string | null>(null);
  const [way, setWay] = useState<"code" | "qr">("code");
  // The number the shop had linked before is filled in: usually the same phone links again.
  const phone = typed ?? (saved ? showPhone(saved).replace(/^\+/, "") : "");
  const number = linkNumber(phone);
  const letters = codeLetters(link.code);

  // A code asked before (here or on the computer) is still open: watch for the phone.
  const { watch, waiting, busy, status } = link;
  const open = status === "qr" && !waiting && !busy;
  useEffect(() => {
    if (open) watch();
  }, [open, watch]);

  if (link.checking) return <Loading text="Checking your WhatsApp" />;
  if (link.connected && !link.busy) return <Linked kind={kind} link={link} manage={manage} />;
  if (link.connected && link.busy === "logout") return <Loading text="Unlinking" />;
  if (link.unreachable) {
    return (
      <Panel>
        <h2 style={{ marginBottom: 6 }}>The WhatsApp server did not answer</h2>
        <div className="la-muted">Check the internet and try again. If it stays like this, tell Ezzy ERP support.</div>
        <button type="button" className="la-cta" style={{ width: "100%", marginTop: 16 }} onClick={link.again}>
          <RotateCw size={19} />
          Try again
        </button>
      </Panel>
    );
  }

  const copy = () =>
    void navigator.clipboard?.writeText(letters.join("")).then(
      () => say("Code copied"),
      () => undefined,
    );
  const asked = waiting || link.busy === "start";
  const showCode = asked && way === "code";
  const showQr = asked && way === "qr";

  return (
    <>
      {link.lastDisconnect && !asked && (
        <div style={{ padding: "14px 16px 0" }}>
          <Note icon={<LogOut size={21} />} tone="bad" title={`Logged out ${format(new Date(link.lastDisconnect.at), "d MMM, h:mm a")}`} sub={link.lastDisconnect.reason} />
        </div>
      )}
      {showCode ? (
        <Panel testId="wa-code">
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
            <h2 style={{ marginBottom: 0 }}>Your code</h2>
            <span className="la-muted" style={{ fontSize: 15 }}>
              for {showPhone(number ?? phone)}
            </span>
          </div>
          {letters.length ? (
            <button type="button" className="wa-code" style={{ marginTop: 12 }} onClick={copy} aria-label={`Code ${letters.join(" ")}. Tap to copy`} data-testid="wa-code-boxes">
              {letters.map((c, i) => (
                <LetterBox key={i} dash={i === 4} c={c} />
              ))}
            </button>
          ) : (
            <div className="wa-code" style={{ marginTop: 12, minHeight: 84 }} role="status">
              <RotateCw size={20} className="la-spin" />
              <b style={{ marginLeft: 8, fontWeight: 650 }}>Getting the code</b>
            </div>
          )}
          <div className="la-muted" style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8, fontSize: 15 }} role="status">
            {letters.length > 0 && <RotateCw size={16} className="la-spin" />}
            {letters.length ? "Waiting for your phone. The code works for about 2 minutes." : "This takes a few seconds."}
          </div>
          {letters.length > 0 && (
            <>
              <a className="la-cta" style={{ marginTop: 14 }} href={LINKED_DEVICES_URL} target="_blank" rel="noreferrer" onClick={copy}>
                <ExternalLink size={19} />
                Copy code and open WhatsApp
              </a>
              <div className="la-muted" style={{ marginTop: 8, fontSize: 14.5 }}>
                If this phone has the number’s WhatsApp. On another phone, type the code there.
              </div>
            </>
          )}
          <div className="la-grid-2" style={{ marginTop: 14 }}>
            <button type="button" className="la-chip" disabled={!!link.busy || !number} onClick={() => void link.start(number!)}>
              New code
            </button>
            <button type="button" className="la-chip" onClick={link.forget}>
              Change number
            </button>
          </div>
        </Panel>
      ) : showQr ? (
        <Panel testId="wa-qr">
          <h2>Scan this QR code</h2>
          <div style={{ display: "flex", justifyContent: "center" }}>
            {link.qr ? (
              <img src={link.qr} alt="WhatsApp link QR code" style={{ width: 250, height: 250, borderRadius: 16, border: "1px solid var(--la-line)" }} />
            ) : (
              <div style={{ width: 250, height: 250, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 16, background: "var(--la-page)" }}>
                <RotateCw size={24} className="la-spin" />
              </div>
            )}
          </div>
          <div className="la-muted" style={{ marginTop: 12, fontSize: 15, textAlign: "center" }}>
            Use this when the shop’s WhatsApp is on another phone.
          </div>
          <button type="button" className="la-cta-2" style={{ width: "100%", marginTop: 14 }} onClick={() => (link.forget(), setWay("code"))}>
            <KeyRound size={19} />
            Link with a code instead
          </button>
        </Panel>
      ) : (
        <Panel testId="wa-link-form">
          <h2 style={{ marginBottom: 4 }}>{link.expired ? "The code ran out" : kind === "shop" ? "Link the shop’s WhatsApp" : "Link your WhatsApp"}</h2>
          <div className="la-muted" style={{ fontSize: 15.5 }}>
            {link.expired
              ? "The phone did not use it in time. Get a new one."
              : kind === "shop"
                ? "Type the number the bills should go from. You get a code to type in WhatsApp."
                : "Type the number your bulk messages should go from. It is separate from the shop’s bill number."}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!number || link.busy) return;
              setWay("code");
              void link.start(number);
            }}
          >
            <label className="la-label" htmlFor={`wa-number-${kind}`}>
              WhatsApp number
            </label>
            <input
              id={`wa-number-${kind}`}
              className="la-field no-uppercase"
              style={{ height: 58, fontSize: 22, fontWeight: 650, letterSpacing: "0.02em" }}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              placeholder="98765 43210"
              value={phone}
              onChange={(e) => setTyped(e.target.value)}
            />
            <div className="la-muted" style={{ margin: "6px 2px 0", fontSize: 14 }}>
              Outside India: start with the country code.
            </div>
            {link.problem && (
              <div role="alert" style={{ marginTop: 10, color: "#B3261A", fontSize: 15, fontWeight: 600 }}>
                {link.problem}
              </div>
            )}
            <button type="submit" className="la-cta" style={{ width: "100%", marginTop: 14 }} disabled={!number || !!link.busy}>
              <KeyRound size={20} />
              Get the code
            </button>
          </form>
          <button
            type="button"
            className="la-plain"
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", minHeight: 48, marginTop: 6, fontSize: 16, fontWeight: 650, color: "var(--la-violet-ink)" }}
            onClick={() => {
              setWay("qr");
              void link.start();
            }}
          >
            <QrCode size={19} />
            Show a QR code instead
          </button>
        </Panel>
      )}
      <HowTo qr={showQr} />
      <CouldNotLink />
    </>
  );
}

const LetterBox = ({ c, dash }: { c: string; dash: boolean }) => (
  <>
    {dash && <i />}
    <span>{c}</span>
  </>
);

/** Nothing to link here: another shop or another service sends this shop's messages. */
function SentElsewhere() {
  const { shopNumber, groupShops, setShopsOpen } = useWaApp();
  if (shopNumber.kind === "main") {
    return (
      <Panel>
        <h2 style={{ marginBottom: 6 }}>{shopNumber.name} sends for this shop</h2>
        <div className="la-muted">
          {shopNumber.connected ? `Its WhatsApp is linked${shopNumber.number ? ` (${formatLinkedNumber(shopNumber.number)})` : ""}. There is nothing to link here.` : `Its WhatsApp is logged out, so bills of this shop wait too. Open ${shopNumber.name} in this app and link its number.`}
        </div>
        {groupShops.length > 1 && (
          <button type="button" className={shopNumber.connected ? "la-cta-2" : "la-cta"} style={{ width: "100%", marginTop: 16 }} onClick={() => setShopsOpen(true)}>
            Change shop
          </button>
        )}
      </Panel>
    );
  }
  return (
    <Panel>
      <h2 style={{ marginBottom: 6 }}>{shopNumber.kind === "meta" ? "This shop uses WhatsApp Business API" : "This shop sends with WappConnect"}</h2>
      <div className="la-muted">It is set up on the computer in Settings, WhatsApp. To link a number with a code from this app, choose Ezzy ERP WhatsApp there first.</div>
    </Panel>
  );
}

export function LinkScreen({ tab }: { tab: boolean }) {
  const { access, shopNumber, shopLink, bulkLink, settings, back } = useWaApp();
  const [params, setParams] = useSearchParams();
  const both = access.manage && access.bulk;
  const kind: LinkKind = !access.manage || (both && params.get("number") === "bulk") ? "bulk" : "shop";
  const pick = (k: LinkKind) => setParams(k === "bulk" ? { number: "bulk" } : {}, { replace: true });
  const dot = (on: boolean, off: boolean) => <span className={`wa-dot${on ? " wa-dot-on" : off ? " wa-dot-off" : ""}`} />;
  const savedShop = useMemo(() => settings?.builtin_connected_number ?? null, [settings]);

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-link">
      {tab ? (
        <header style={{ flexShrink: 0, padding: "calc(env(safe-area-inset-top, 0px) + 16px) 16px 0" }}>
          <h1 className="la-h1">Link WhatsApp</h1>
        </header>
      ) : (
        <BackBar title="Link WhatsApp" onBack={() => back("")} />
      )}
      <main className="la-scroll" style={{ paddingBottom: 28 }}>
        {both && (
          <div style={{ padding: "14px 16px 0" }}>
            <div className="la-seg wa-seg-text" role="group" aria-label="Which number">
              <button type="button" aria-pressed={kind === "shop"} onClick={() => pick("shop")}>
                {shopNumber.kind === "own" && dot(shopLink.connected, shopLink.loggedOut)}
                Bills
              </button>
              <button type="button" aria-pressed={kind === "bulk"} onClick={() => pick("bulk")}>
                {dot(bulkLink.connected, bulkLink.loggedOut)}
                Bulk messages
              </button>
            </div>
          </div>
        )}
        {kind === "bulk" ? (
          <LinkPanel key="bulk" kind="bulk" link={bulkLink} saved={bulkLink.number} manage={access.manage} />
        ) : shopNumber.kind === "loading" ? (
          <Loading />
        ) : shopNumber.kind === "own" ? (
          <LinkPanel key="shop" kind="shop" link={shopLink} saved={savedShop} manage={access.manage} />
        ) : (
          <SentElsewhere />
        )}
      </main>
    </div>
  );
}

