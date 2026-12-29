import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  ArrowRight,
  BookmarkPlus,
  Bold,
  CalendarClock,
  Check,
  ChevronRight,
  FileSpreadsheet,
  Hourglass,
  ImagePlus,
  LayoutTemplate,
  Link2,
  ListPlus,
  Pencil,
  RotateCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  UserRound,
  UsersRound,
  X,
  Zap,
} from "lucide-react";
import { BackBar, Toggle } from "@/components/leadsapp/bits";
import {
  callBulkWhatsApp,
  createContactList,
  fetchContactListNumbers,
  saveTemplate,
  useContactLists,
  useTemplates,
  type BulkContactList,
  type BulkTemplate,
} from "@/components/bulk-whatsapp/bulkWhatsAppApi";
import { localInput, SCHEDULE_MAX_DAYS, scheduleTimeOk } from "@/components/bulk-whatsapp/BulkWhatsAppScheduled";
import {
  canSendOriginal,
  CHECK_BATCH,
  CHECK_PAUSE_MS,
  MAX_CONTACTS,
  MEDIA_ACCEPT,
  mediaProblem,
  missingOnWhatsApp,
  readContactsFile,
  saveLinks,
  STOP_LINE,
  uploadBulkMedia,
} from "@/components/bulk-whatsapp/bulkSend";
import { formatLinkedNumber } from "@/lib/data/orgGroupWhatsApp";
import { overlaysClosed } from "@/lib/overlayBack";
import { dayText, dayWord, initials, num, showPhone } from "@/lib/waApp";
import { buildBulkLinkLines, estimateBulkMinutes, fillBulkMessage, mergeContacts, parseTypedContacts, type BulkContact, type BulkLinks } from "@/utils/bulkWhatsAppContacts";
import { minutesToTime, planSlowSend, SLOW_MAX_PER_DAY, slowStartsTomorrowByDefault, timeToMinutes, windowOk } from "@/utils/bulkWhatsAppSlow";
import { useWaApp } from "./WaAppContext";
import { draftHasMessage, draftStarted, draftText, emptyDraft, type BulkDraft } from "./bulkDraft";
import { ConfirmSheet, MediaPart, Note, WaSheet, WaText } from "./bits";

const people = (n: number) => `${num(n)} ${n === 1 ? "number" : "numbers"}`;

/** Address-bar step the user came in at, to leave all three steps with one Back after sending. */
let entry: number | null = null;
const historyIdx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

// ── Is every number on WhatsApp ────────────────────────────────────────────────────────────

/** Looks up new numbers 50 at a time while the screen is open, and takes out those without WhatsApp. */
function useNumberCheck() {
  const { orgId, bulkLink, draft, setDraft } = useWaApp();
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useRef(0);
  const unchecked = useMemo(() => draft.contacts.filter((c) => !draft.verified.has(c.phone)), [draft.contacts, draft.verified]);
  useEffect(() => () => void (run.current += 1), []);

  const start = useCallback(
    async (list: BulkContact[]) => {
      const mine = ++run.current;
      setProgress({ done: 0, of: list.length });
      try {
        for (let i = 0; i < list.length; i += CHECK_BATCH) {
          const batch = list.slice(i, i + CHECK_BATCH);
          const missing = await missingOnWhatsApp(orgId, batch);
          if (mine !== run.current) return;
          const gone = new Set(missing.map((c) => c.phone));
          setDraft((d) => ({
            ...d,
            verified: new Set([...d.verified, ...batch.filter((c) => !gone.has(c.phone)).map((c) => c.phone)]),
            contacts: gone.size ? d.contacts.filter((c) => !gone.has(c.phone)) : d.contacts,
            notOnWhatsApp: gone.size ? [...missing, ...d.notOnWhatsApp.filter((c) => !gone.has(c.phone))] : d.notOnWhatsApp,
          }));
          setProgress({ done: Math.min(list.length, i + batch.length), of: list.length });
          if (i + CHECK_BATCH < list.length) await new Promise((r) => setTimeout(r, CHECK_PAUSE_MS));
          if (mine !== run.current) return;
        }
      } catch (e) {
        if (mine === run.current) setProblem(e instanceof Error ? e.message : "Could not check the numbers");
      } finally {
        if (mine === run.current) setProgress(null);
      }
    },
    [orgId, setDraft],
  );
  useEffect(() => {
    if (!bulkLink.connected || progress || problem || unchecked.length === 0) return;
    void start(unchecked);
  }, [bulkLink.connected, progress, problem, unchecked, start]);
  const stop = () => {
    run.current += 1;
    setProgress(null);
  };
  return { progress, problem, left: unchecked.length, stop, again: () => setProblem(null) };
}
type NumberCheck = ReturnType<typeof useNumberCheck>;

// ── 1. Who ─────────────────────────────────────────────────────────────────────────────────

function TypeSheet({ onAdd, onClose }: { onAdd: (list: BulkContact[]) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const found = useMemo(() => parseTypedContacts(text), [text]);
  const list = useMemo(() => mergeContacts([], found.contacts).contacts, [found]);
  return (
    <WaSheet
      title="Type or paste numbers"
      onClose={onClose}
      testId="wa-type-numbers"
      footer={
        <button type="button" className="la-cta la-grow" disabled={list.length === 0} onClick={() => onAdd(list)}>
          {list.length ? `Add ${people(list.length)}` : "Add"}
        </button>
      }
    >
      <div className="la-muted" style={{ marginBottom: 10, fontSize: 15.5 }}>
        One on each line. A name next to the number is kept.
      </div>
      <textarea className="la-field no-uppercase" rows={7} inputMode="text" aria-label="Numbers" placeholder={"9876543210 Ravi\n9822012345 Meena"} value={text} onChange={(e) => setText(e.target.value)} />
      {found.invalid.length > 0 && (
        <div role="status" style={{ marginTop: 8, fontSize: 15, color: "#8A5200" }}>
          {found.invalid.length === 1 ? "1 line has" : `${num(found.invalid.length)} lines have`} no good mobile number: {found.invalid.slice(0, 2).join(", ").slice(0, 60)}
        </div>
      )}
    </WaSheet>
  );
}

function ListsSheet({ lists, onAdd, onClose }: { lists: BulkContactList[]; onAdd: (list: BulkContact[], checked: string[]) => void; onClose: () => void }) {
  const { today, say } = useWaApp();
  const [busy, setBusy] = useState<string | null>(null);
  const open = async (l: BulkContactList) => {
    setBusy(l.id);
    try {
      const rows = await fetchContactListNumbers(l.id);
      onAdd(
        rows.map(({ phone, name }) => ({ phone, name })),
        rows.filter((r) => r.wa).map((r) => r.phone),
      );
    } catch {
      say("Could not open this list");
      setBusy(null);
    }
  };
  return (
    <WaSheet title="Saved lists" onClose={onClose} testId="wa-lists">
      {lists.map((l) => (
        <button key={l.id} type="button" className="la-line-btn" disabled={!!busy} onClick={() => void open(l)}>
          <span style={{ flex: 1, minWidth: 0, padding: "9px 0" }}>
            <span className="la-one" style={{ display: "block" }}>
              {l.name}
            </span>
            <span className="la-muted" style={{ display: "block", fontSize: 14.5, fontWeight: 400 }}>
              {people(l.contact_count)}, saved {dayWord(dayText(new Date(l.updated_at)), today)}
            </span>
          </span>
          {busy === l.id ? <RotateCw size={19} className="la-spin" /> : <ChevronRight size={20} color="#667781" />}
        </button>
      ))}
    </WaSheet>
  );
}

function ChosenSheet({ onClose }: { onClose: () => void }) {
  const { orgId, draft, setDraft, say } = useWaApp();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [listName, setListName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = search.trim().toLowerCase();
  const digits = s.replace(/\D/g, "");
  const rows = draft.contacts.filter((c) => !s || (c.name ?? "").toLowerCase().includes(s) || (digits.length >= 3 && c.phone.includes(digits)));
  const save = async () => {
    setBusy(true);
    try {
      await createContactList(
        orgId,
        listName!.trim(),
        draft.contacts.map((c) => ({ phone: c.phone, name: c.name, ...(draft.verified.has(c.phone) ? { wa: true } : {}) })),
      );
      void queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-contact-lists", orgId] });
      say("List saved");
      setListName(null);
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
    } finally {
      setBusy(false);
    }
  };
  return (
    <WaSheet
      title={people(draft.contacts.length)}
      onClose={onClose}
      testId="wa-chosen"
      footer={
        listName === null ? (
          <>
            <button type="button" className="la-cta-2" style={{ color: "#B3261A" }} onClick={() => (setDraft((d) => ({ ...d, contacts: [], notOnWhatsApp: [] })), onClose())}>
              <Trash2 size={19} />
              Clear
            </button>
            <button type="button" className="la-cta-2 la-grow" onClick={() => setListName("")}>
              <ListPlus size={20} />
              Save as a list
            </button>
          </>
        ) : (
          <form
            style={{ display: "flex", flex: 1, gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (listName.trim()) void save();
            }}
          >
            <input className="la-field no-uppercase" maxLength={80} aria-label="List name" placeholder="List name, like Diwali customers" value={listName} onChange={(e) => setListName(e.target.value)} />
            <button type="submit" className="la-cta" style={{ padding: "0 20px" }} disabled={!listName.trim() || busy}>
              Save
            </button>
          </form>
        )
      }
    >
      <label className="la-search" style={{ marginBottom: 8 }}>
        <Search size={20} />
        <input type="search" className="no-uppercase" aria-label="Search chosen numbers" placeholder="Name or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {rows.slice(0, 200).map((c) => (
        <div key={c.phone} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, borderTop: "1px solid var(--la-line)" }}>
          <span className="wa-ava" style={{ width: 38, height: 38, fontSize: 14.5 }}>
            {initials(c.name) || c.phone.slice(-2)}
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="la-one" style={{ display: "block", fontSize: 16.5, fontWeight: 600 }}>
              {c.name || showPhone(c.phone)}
            </span>
            {c.name && (
              <span className="la-muted" style={{ display: "block", fontSize: 14.5 }}>
                {showPhone(c.phone)}
              </span>
            )}
          </span>
          <button type="button" className="la-mini" aria-label={`Take out ${c.name || showPhone(c.phone)}`} onClick={() => setDraft((d) => ({ ...d, contacts: d.contacts.filter((x) => x.phone !== c.phone) }))}>
            <X size={20} />
          </button>
        </div>
      ))}
      {rows.length > 200 && (
        <div className="la-muted" style={{ padding: "10px 0", fontSize: 14.5 }}>
          Showing 200 of {num(rows.length)}. Search to find a number.
        </div>
      )}
    </WaSheet>
  );
}

function PickCard({ icon, title, sub, onClick, testId, busy }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; testId?: string; busy?: boolean }) {
  return (
    <button type="button" className="wa-pickcard" onClick={onClick} disabled={busy} data-testid={testId}>
      <span className="wa-note-icon">{busy ? <RotateCw size={21} className="la-spin" /> : icon}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="wa-note-title">{title}</span>
        <span className="wa-note-sub">{sub}</span>
      </span>
      <ChevronRight size={20} color="#667781" />
    </button>
  );
}

function Who({ check }: { check: NumberCheck }) {
  const { orgId, whatsappOnlyShop, bulkLink, draft, setDraft, go, say } = useWaApp();
  const lists = useContactLists(orgId).data ?? [];
  const [sheet, setSheet] = useState<"type" | "lists" | "chosen" | null>(null);
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const n = draft.contacts.length;

  const add = (list: BulkContact[], checked: string[] = []) => {
    const { contacts, duplicates } = mergeContacts(draft.contacts, list);
    setDraft((d) => ({ ...d, contacts: mergeContacts(d.contacts, list).contacts.slice(0, MAX_CONTACTS), verified: checked.length ? new Set([...d.verified, ...checked]) : d.verified }));
    setSheet(null);
    const added = Math.min(contacts.length, MAX_CONTACTS) - n;
    say(contacts.length > MAX_CONTACTS ? `Only ${num(MAX_CONTACTS)} numbers go in one bulk message` : `${num(added)} added${duplicates ? `, ${num(duplicates)} were already there` : ""}`);
  };
  const readFile = async (f: File) => {
    setReading(true);
    try {
      const { contacts, invalid } = await readContactsFile(f);
      if (contacts.length === 0) say("No mobile numbers found in this file");
      else {
        add(contacts);
        if (invalid) say(`${num(contacts.length)} read, ${num(invalid)} rows had no good mobile number`);
      }
    } catch {
      say("Could not read this file. Use Excel or CSV.");
    } finally {
      setReading(false);
    }
  };
  const putBack = () =>
    setDraft((d) => ({
      ...d,
      verified: new Set([...d.verified, ...d.notOnWhatsApp.map((c) => c.phone)]),
      contacts: mergeContacts(d.contacts, d.notOnWhatsApp).contacts.slice(0, MAX_CONTACTS),
      notOnWhatsApp: [],
    }));

  return (
    <>
      {draftHasMessage(draft) && n === 0 && (
        <div className="la-muted" style={{ padding: "14px 20px 0", fontSize: 15 }}>
          Your message is ready. Choose who gets it.
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "14px 16px 0" }}>
        {!whatsappOnlyShop && <PickCard icon={<UsersRound size={22} />} title="My customers" sub="Not sent yet, not come for long, birthdays" onClick={() => go("bulk/new/customers")} testId="wa-pick-customers" />}
        {lists.length > 0 && <PickCard icon={<ListPlus size={22} />} title="Saved lists" sub={lists.length === 1 ? "1 list" : `${num(lists.length)} lists`} onClick={() => setSheet("lists")} testId="wa-pick-lists" />}
        <PickCard icon={<FileSpreadsheet size={22} />} title="Excel or CSV file" sub="Any file with a mobile number column" busy={reading} onClick={() => file.current?.click()} />
        <PickCard icon={<Pencil size={21} />} title="Type or paste numbers" sub="A few numbers, with or without names" onClick={() => setSheet("type")} testId="wa-pick-type" />
        <input
          ref={file}
          type="file"
          hidden
          aria-label="Excel or CSV file"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/comma-separated-values"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void readFile(f);
          }}
        />
      </div>

      {n > 0 && (
        <section className="la-panel" style={{ padding: "6px 16px" }} data-testid="wa-chosen-card">
          <button type="button" className="la-line-btn" onClick={() => setSheet("chosen")}>
            <span style={{ flex: 1, minWidth: 0, padding: "8px 0" }}>
              <span style={{ display: "block", fontSize: 19, fontWeight: 700 }}>{people(n)} chosen</span>
              <span className="la-muted la-one" style={{ display: "block", fontSize: 14.5, fontWeight: 400 }}>
                {draft.contacts
                  .slice(0, 3)
                  .map((c) => c.name || showPhone(c.phone))
                  .join(", ")}
                {n > 3 ? ` and ${num(n - 3)} more` : ""}
              </span>
            </span>
            <span style={{ flexShrink: 0, whiteSpace: "nowrap", fontSize: 15.5, fontWeight: 650, color: "var(--la-violet-ink)" }}>See all</span>
          </button>
          {check.progress && (
            <div style={{ padding: "4px 0 12px" }} role="status">
              <div className="wa-progress">
                <span style={{ width: `${(check.progress.done / Math.max(1, check.progress.of)) * 100}%` }} />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 6, fontSize: 14.5 }}>
                <span className="la-muted">
                  Checking on WhatsApp, {num(check.progress.done)} of {num(check.progress.of)}
                </span>
              </div>
            </div>
          )}
          {!check.progress && !check.problem && check.left === 0 && (
            <div className="la-muted" style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 0 12px", fontSize: 14.5 }}>
              <Check size={17} color="#008069" />
              All of them are on WhatsApp
            </div>
          )}
          {check.problem && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 0 12px", fontSize: 14.5 }}>
              <span style={{ flex: 1, color: "#8A5200" }}>Could not check the numbers. You can still send.</span>
              <button type="button" className="la-ghost" onClick={check.again}>
                Check again
              </button>
            </div>
          )}
          {!bulkLink.connected && check.left > 0 && (
            <div className="la-muted" style={{ padding: "0 0 12px", fontSize: 14.5 }}>
              The numbers are checked on WhatsApp once your number is linked.
            </div>
          )}
        </section>
      )}
      {draft.notOnWhatsApp.length > 0 && (
        <div style={{ padding: "12px 16px 0" }}>
          <Note
            icon={<UserRound size={21} />}
            tone="warn"
            title={`${people(draft.notOnWhatsApp.length)} not on WhatsApp`}
            sub={`Left out: ${draft.notOnWhatsApp
              .slice(0, 2)
              .map((c) => c.name || showPhone(c.phone))
              .join(", ")}${draft.notOnWhatsApp.length > 2 ? " and more" : ""}`}
            testId="wa-left-out"
          >
            <button type="button" className="la-ghost" onClick={putBack}>
              Put back
            </button>
          </Note>
        </div>
      )}
      {sheet === "type" && <TypeSheet onAdd={(l) => add(l)} onClose={() => setSheet(null)} />}
      {sheet === "lists" && <ListsSheet lists={lists} onAdd={add} onClose={() => setSheet(null)} />}
      {sheet === "chosen" && n > 0 && <ChosenSheet onClose={() => setSheet(null)} />}
    </>
  );
}

// ── 2. Message ─────────────────────────────────────────────────────────────────────────────

function TemplatesSheet({ list, onPick, onClose }: { list: BulkTemplate[]; onPick: (t: BulkTemplate) => void; onClose: () => void }) {
  return (
    <WaSheet title="Templates" onClose={onClose} testId="wa-templates">
      <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 8 }}>
        {list.map((t) => (
          <button key={t.id} type="button" className="wa-pickcard" onClick={() => onPick(t)}>
            {t.media_type?.startsWith("image/") && t.media_url ? (
              <img src={t.media_url} alt="" style={{ width: 54, height: 54, flexShrink: 0, objectFit: "cover", borderRadius: 12 }} />
            ) : (
              <span className="wa-note-icon">
                <LayoutTemplate size={21} />
              </span>
            )}
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="wa-note-title la-one">{t.name}</span>
              <span className="wa-note-sub la-two">{t.message || (t.media_type?.startsWith("video/") ? "Video" : "Photo")}</span>
            </span>
          </button>
        ))}
      </div>
    </WaSheet>
  );
}

const LINK_FIELDS: ReadonlyArray<{ id: keyof BulkLinks; label: string; hint: string; type: "tel" | "text" }> = [
  { id: "call", label: "Call number", hint: "98765 43210", type: "tel" },
  { id: "enquire", label: "WhatsApp number for questions", hint: "98765 43210", type: "tel" },
  { id: "location", label: "Shop location", hint: "Google Maps link or address", type: "text" },
  { id: "instagram", label: "Instagram", hint: "@yourshop", type: "text" },
];

function LinksSheet({ onClose }: { onClose: () => void }) {
  const { orgId, draft, setDraft } = useWaApp();
  const [links, setLinks] = useState(draft.links);
  const save = () => {
    saveLinks(orgId, links);
    setDraft((d) => ({ ...d, links, addLinks: buildBulkLinkLines(links).length > 0 }));
    onClose();
  };
  return (
    <WaSheet
      title="Shop links"
      onClose={onClose}
      footer={
        <button type="button" className="la-cta la-grow" onClick={save}>
          Save
        </button>
      }
    >
      <div className="la-muted" style={{ fontSize: 15.5 }}>
        These go under every bulk message. They are kept on this phone.
      </div>
      {LINK_FIELDS.map((f) => (
        <label key={f.id}>
          <span className="la-label">{f.label}</span>
          <input className="la-field no-uppercase" type={f.type} placeholder={f.hint} value={links[f.id]} onChange={(e) => setLinks({ ...links, [f.id]: e.target.value })} />
        </label>
      ))}
    </WaSheet>
  );
}

function Message() {
  const { orgId, draft, setDraft, say, now } = useWaApp();
  const queryClient = useQueryClient();
  const templates = useTemplates(orgId).data ?? null;
  const [sheet, setSheet] = useState<"templates" | "links" | null>(null);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const url = useMemo(() => (draft.media ? URL.createObjectURL(draft.media) : null), [draft.media]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const media = draft.media ? { url, type: draft.media.type, name: draft.media.name } : draft.savedMedia;
  const isVideo = !!media?.type.startsWith("video/");
  const originalOk = draft.media ? canSendOriginal(draft.media) : draft.savedMedia?.originalOk !== false;
  const text = draftText(draft);
  const preview = fillBulkMessage(text, draft.contacts[0]?.name ?? "Ravi");
  const set = (patch: Partial<BulkDraft>) => setDraft((d) => ({ ...d, ...patch }));

  /** Puts text at the cursor, or around the marked words. */
  const insert = (before: string, after = "") => {
    const el = box.current;
    const from = el?.selectionStart ?? draft.message.length;
    const to = el?.selectionEnd ?? from;
    const inside = draft.message.slice(from, to) || (after ? "offer" : "");
    const next = `${draft.message.slice(0, from)}${before}${inside}${after}${draft.message.slice(to)}`.slice(0, 4000);
    set({ message: next });
    const at = from + before.length;
    requestAnimationFrame(() => {
      el?.focus();
      if (after) el?.setSelectionRange(at, at + inside.length);
      else el?.setSelectionRange(at, at);
    });
  };
  const pick = (f: File) => {
    const problem = mediaProblem(f);
    if (problem) return say(problem);
    set({ media: f, savedMedia: null, videoQuality: "medium" });
  };
  const pickTemplate = (t: BulkTemplate) => {
    set({
      message: t.message,
      media: null,
      savedMedia: t.media_url ? { url: t.media_url, type: t.media_type ?? "image/jpeg", name: t.media_name ?? "Poster", originalOk: !t.media_type?.startsWith("video/") || t.video_quality === "original" } : null,
      ...(t.video_quality ? { videoQuality: t.video_quality } : {}),
      ...(draft.name.trim() ? {} : { name: t.name }),
    });
    setSheet(null);
  };
  const saveAs = async () => {
    setSaving(true);
    try {
      let saved = draft.savedMedia;
      if (draft.media) {
        saved = { url: await uploadBulkMedia(orgId, draft.media), type: draft.media.type, name: draft.media.name, originalOk: canSendOriginal(draft.media) };
        // Sending uses the uploaded file, not a second upload.
        set({ media: null, savedMedia: saved });
      }
      await saveTemplate(orgId, { name: templateName!.trim(), message: draft.message, media_url: saved?.url ?? null, media_type: saved?.type ?? null, media_name: saved?.name ?? null, video_quality: saved?.type.startsWith("video/") ? draft.videoQuality : null });
      void queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-templates", orgId] });
      setTemplateName(null);
      say("Template saved");
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div style={{ padding: "14px 16px 0" }}>
        {templates && templates.length > 0 && (
          <button type="button" className="la-ghost" style={{ width: "100%", marginBottom: 12 }} onClick={() => setSheet("templates")}>
            <LayoutTemplate size={19} />
            Start from a template ({num(templates.length)})
          </button>
        )}
        <textarea
          ref={box}
          className="la-field no-uppercase"
          rows={6}
          maxLength={4000}
          aria-label="Message"
          placeholder={"Hi {name}, new festive stock has come. Show this message for 10% off."}
          value={draft.message}
          onChange={(e) => set({ message: e.target.value })}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
          <button type="button" className="la-chip" onPointerDown={(e) => e.preventDefault()} onClick={() => insert("{name}")}>
            <UserRound size={17} />
            Customer name
          </button>
          <button type="button" className="la-chip" aria-label="Bold" onPointerDown={(e) => e.preventDefault()} onClick={() => insert("*", "*")}>
            <Bold size={18} />
          </button>
          <span className="la-muted" style={{ marginLeft: "auto", fontSize: 14 }}>
            {num(draft.message.length)} of 4,000
          </span>
        </div>

        <input
          ref={file}
          type="file"
          hidden
          aria-label="Photo, video or PDF"
          accept={MEDIA_ACCEPT}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) pick(f);
          }}
        />
        {media ? (
          <div className="wa-pickcard" style={{ marginTop: 14 }}>
            {media.type.startsWith("image/") && media.url ? <img src={media.url} alt="" style={{ width: 54, height: 54, flexShrink: 0, objectFit: "cover", borderRadius: 12 }} /> : <span className="wa-note-icon"><ImagePlus size={21} /></span>}
            <span className="la-one" style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>
              {media.name}
            </span>
            <button type="button" className="la-ghost" onClick={() => file.current?.click()}>
              Change
            </button>
            <button type="button" className="la-mini" style={{ width: 36, marginRight: -8 }} aria-label="Take out the file" onClick={() => set({ media: null, savedMedia: null })}>
              <X size={20} />
            </button>
          </div>
        ) : (
          <button type="button" className="wa-pickcard" style={{ marginTop: 14 }} onClick={() => file.current?.click()}>
            <span className="wa-note-icon">
              <ImagePlus size={22} />
            </span>
            <span style={{ flex: 1 }}>
              <span className="wa-note-title">Add photo, video or PDF</span>
              <span className="wa-note-sub">Poster of the offer, or a short video</span>
            </span>
          </button>
        )}
        {isVideo && (
          <>
            <span className="la-label">Video size</span>
            <div className="la-grid-3" role="group" aria-label="Video size">
              {(["small", "medium", "original"] as const).map((v) => (
                <button key={v} type="button" className="la-chip" aria-pressed={draft.videoQuality === v} disabled={v === "original" && !originalOk} onClick={() => set({ videoQuality: v })}>
                  {v === "small" ? "Small" : v === "medium" ? "Medium" : "As it is"}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <section className="la-panel" style={{ padding: "4px 16px" }}>
        <div className="la-set">
          <button type="button" className="la-plain" style={{ flex: 1 }} onClick={() => setSheet("links")}>
            <span className="la-set-title" style={{ display: "block" }}>
              Shop links
            </span>
            <span className="la-set-sub" style={{ display: "block" }}>
              {buildBulkLinkLines(draft.links).length ? "Call, WhatsApp, location, Instagram. Tap to change." : "Tap to add call, location and Instagram"}
            </span>
          </button>
          <Toggle on={draft.addLinks && buildBulkLinkLines(draft.links).length > 0} label="Shop links" onChange={(on) => (on && buildBulkLinkLines(draft.links).length === 0 ? setSheet("links") : set({ addLinks: on }))} />
        </div>
        <div className="la-set">
          <span style={{ flex: 1 }}>
            <span className="la-set-title" style={{ display: "block" }}>
              “{STOP_LINE}”
            </span>
            <span className="la-set-sub" style={{ display: "block" }}>
              Keep it on: fewer customers report you, so your number stays safe
            </span>
          </span>
          <Toggle on={draft.addStop} label="STOP line" onChange={(on) => set({ addStop: on })} />
        </div>
      </section>

      {draftHasMessage(draft) && (
        <>
          <h2 className="la-h2">How {draft.contacts[0]?.name || "a customer"} sees it</h2>
          <div className="wa-chatbg" style={{ margin: "0 16px", padding: "14px 12px 16px", borderRadius: 22, border: "1px solid var(--la-line)" }}>
            <div className="wa-bubble wa-bubble-in" data-testid="wa-preview">
              <MediaPart url={media?.url ?? null} type={media?.type ?? null} name={media?.name} />
              <WaText text={preview} />
              <span className="wa-bubble-foot">{format(now, "h:mm a")}</span>
            </div>
          </div>
          {templates && (
            <div style={{ padding: "12px 16px 0" }}>
              {templateName === null ? (
                <button type="button" className="la-ghost" onClick={() => setTemplateName(draft.name)}>
                  <BookmarkPlus size={19} />
                  Save as a template
                </button>
              ) : (
                <form
                  style={{ display: "flex", gap: 8 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (templateName.trim()) void saveAs();
                  }}
                >
                  <input className="la-field no-uppercase" maxLength={80} aria-label="Template name" placeholder="Template name" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
                  <button type="submit" className="la-cta" style={{ padding: "0 20px" }} disabled={!templateName.trim() || saving}>
                    {saving ? "Saving" : "Save"}
                  </button>
                </form>
              )}
            </div>
          )}
        </>
      )}
      {sheet === "templates" && templates && <TemplatesSheet list={templates} onPick={pickTemplate} onClose={() => setSheet(null)} />}
      {sheet === "links" && <LinksSheet onClose={() => setSheet(null)} />}
    </>
  );
}

// ── 3. When ────────────────────────────────────────────────────────────────────────────────

const longTime = (minutes: number) => {
  if (minutes < 60) return `${minutes} minutes`;
  const h = Math.floor(minutes / 60);
  const m = Math.round((minutes % 60) / 5) * 5;
  return `${h} ${h === 1 ? "hour" : "hours"}${m && m < 60 ? ` ${m} minutes` : ""}`;
};
const dayTime = (ms: number, today: string) => `${dayWord(dayText(new Date(ms)), today)}, ${format(new Date(ms), "h:mm a")}`;

/** When it goes and how long it takes, or what is wrong with the chosen time. */
function useWhen() {
  const { draft, today, now } = useWaApp();
  return useMemo(() => {
    const n = draft.contacts.length;
    if (draft.when === "later") {
      const at = draft.sendAt ? new Date(draft.sendAt) : null;
      return scheduleTimeOk(at)
        ? { ok: true as const, start: dayTime(at!.getTime(), today), takes: `About ${longTime(estimateBulkMinutes(n))}`, problem: null }
        : { ok: false as const, start: "", takes: "", problem: `Pick a time later than now, up to ${SCHEDULE_MAX_DAYS} days ahead.` };
    }
    if (draft.when === "slow") {
      const perDay = draft.slowPerDay.trim() ? Math.floor(Number(draft.slowPerDay)) : null;
      if (!windowOk(draft.slowWindow)) return { ok: false as const, start: "", takes: "", problem: "The hours must be at least 1 hour apart." };
      if (perDay !== null && !(perDay >= 1 && perDay <= SLOW_MAX_PER_DAY)) return { ok: false as const, start: "", takes: "", problem: `Messages a day: 1 to ${SLOW_MAX_PER_DAY}.` };
      const plan = planSlowSend(Math.max(1, n), now.getTime(), draft.slowWindow, draft.slowTomorrow, perDay);
      return {
        ok: true as const,
        start: plan.startAt ? dayTime(plan.startAt, today) : "Now",
        takes: `One about every ${longTime(Math.max(1, Math.round(plan.gapMs / 60_000)))}. Last one ${dayTime(plan.finishAt, today)}.`,
        problem: null,
      };
    }
    return { ok: true as const, start: "Now", takes: `About ${longTime(estimateBulkMinutes(n))}`, problem: null };
  }, [draft, today, now]);
}

function When() {
  const { draft, setDraft, bulkLink, go, now } = useWaApp();
  const when = useWhen();
  const set = (patch: Partial<BulkDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const choices = [
    { id: "now", icon: <Zap size={21} />, title: "Send now", sub: "One by one, a few seconds apart" },
    { id: "later", icon: <CalendarClock size={21} />, title: "Pick a time", sub: `Up to ${SCHEDULE_MAX_DAYS} days ahead` },
    { id: "slow", icon: <Hourglass size={21} />, title: "Slowly, all day", sub: "Safest for your number: minutes apart, in shop hours" },
  ] as const;
  return (
    <>
      <div role="radiogroup" aria-label="When to send" style={{ display: "flex", flexDirection: "column", gap: 10, padding: "14px 16px 0" }}>
        {choices.map((c) => {
          const on = draft.when === c.id;
          return (
            <div key={c.id}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                className="wa-pickcard"
                onClick={() =>
                  set({
                    when: c.id,
                    ...(c.id === "later" && !draft.sendAt ? { sendAt: localInput(new Date(Math.ceil((now.getTime() + 60 * 60_000) / (30 * 60_000)) * 30 * 60_000)) } : {}),
                    ...(c.id === "slow" && draft.when !== "slow" ? { slowTomorrow: slowStartsTomorrowByDefault(now.getTime(), draft.slowWindow) } : {}),
                  })
                }
              >
                <span className="wa-note-icon">{c.icon}</span>
                <span style={{ flex: 1 }}>
                  <span className="wa-note-title">{c.title}</span>
                  <span className="wa-note-sub">{c.sub}</span>
                </span>
                <span className="wa-tick" style={{ borderRadius: "50%" }}>{on && <Check size={16} strokeWidth={3} />}</span>
              </button>
              {on && c.id === "later" && (
                <input
                  type="datetime-local"
                  className="la-field"
                  style={{ marginTop: 8 }}
                  aria-label="Date and time"
                  value={draft.sendAt}
                  min={localInput(new Date(now.getTime() + 5 * 60_000))}
                  max={localInput(new Date(now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000))}
                  onChange={(e) => set({ sendAt: e.target.value })}
                />
              )}
              {on && c.id === "slow" && (
                <div style={{ marginTop: 8, padding: "4px 14px 14px", borderRadius: 18, background: "#fff", border: "1px solid var(--la-line)" }}>
                  <div className="la-grid-2">
                    {(["from", "to"] as const).map((k) => (
                      <label key={k}>
                        <span className="la-label">{k === "from" ? "From" : "Until"}</span>
                        <input
                          type="time"
                          className="la-field"
                          value={minutesToTime(draft.slowWindow[k])}
                          onChange={(e) => {
                            const m = timeToMinutes(e.target.value);
                            if (m !== null) set({ slowWindow: { ...draft.slowWindow, [k]: m } });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <span className="la-label">Start</span>
                  <div className="la-grid-2" role="group" aria-label="Start day">
                    <button type="button" className="la-chip" aria-pressed={!draft.slowTomorrow} onClick={() => set({ slowTomorrow: false })}>
                      Today
                    </button>
                    <button type="button" className="la-chip" aria-pressed={draft.slowTomorrow} onClick={() => set({ slowTomorrow: true })}>
                      Tomorrow
                    </button>
                  </div>
                  <label>
                    <span className="la-label">Messages a day (leave empty for all in one day)</span>
                    <input className="la-field" type="number" inputMode="numeric" min={1} max={SLOW_MAX_PER_DAY} placeholder="Like 150" value={draft.slowPerDay} onChange={(e) => set({ slowPerDay: e.target.value })} />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <section className="la-panel" data-testid="wa-summary">
        <h2 style={{ marginBottom: 6 }}>Check once</h2>
        {[
          ["To", people(draft.contacts.length)],
          ["From", bulkLink.number ? formatLinkedNumber(bulkLink.number) : bulkLink.connected ? "Your number" : "Not linked yet"],
          ["Starts", when.ok ? when.start : "Pick a time"],
          ["Takes", when.takes || "–"],
        ].map(([k, v]) => (
          <div key={k} className="la-sum" style={{ padding: "7px 0", fontSize: 16 }}>
            <span>{k}</span>
            <span style={{ maxWidth: "74%", textAlign: "right", fontWeight: 650, color: "var(--la-ink)" }}>{v}</span>
          </div>
        ))}
        <label>
          <span className="la-label">Name for your report</span>
          <input className="la-field no-uppercase" maxLength={120} placeholder="Diwali offer" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
      </section>
      {when.problem && (
        <div role="alert" style={{ padding: "12px 20px 0", color: "#B3261A", fontSize: 15.5, fontWeight: 600 }}>
          {when.problem}
        </div>
      )}
      <div style={{ padding: "14px 16px 0" }}>
        {!bulkLink.connected && !bulkLink.checking ? (
          <Note icon={<Link2 size={21} />} tone="bad" title="Link your WhatsApp first" sub="Your message stays here" onClick={() => go("link?number=bulk")} testId="wa-link-first" />
        ) : (
          <Note
            icon={<ShieldAlert size={21} />}
            tone={draft.contacts.length > 200 ? "warn" : undefined}
            title="Send only to people who know your shop"
            sub="WhatsApp can block a number that many people report. At most 500 go in a day, fewer from a new number; the rest wait for the next day."
          />
        )}
      </div>
    </>
  );
}

// ── The three steps ────────────────────────────────────────────────────────────────────────

const STEPS = ["Who", "Message", "When"] as const;

export function NewBulkScreen() {
  const { orgId, draft, setDraft, bulkLink, go, back, say, path } = useWaApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const step = Math.min(3, Math.max(1, Number(params.get("step")) || 1));
  const check = useNumberCheck();
  const when = useWhen();
  const [ask, setAsk] = useState<"send" | "leave" | null>(null);
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLElement>(null);
  useEffect(() => void scroller.current?.scrollTo(0, 0), [step]);
  useEffect(() => {
    const idx = historyIdx();
    if (entry === null || idx < entry) entry = idx;
    return () => {
      if (!window.location.pathname.includes("/bulk/new")) entry = null;
    };
  }, []);
  // The page was loaded again on a later step: what was written is gone, so start from the first.
  const started = draftStarted(draft);
  useEffect(() => {
    if (step > 1 && !started) go("bulk/new", { replace: true });
  }, [step, started, go]);

  const n = draft.contacts.length;
  const hasMessage = draftHasMessage(draft);
  const checking = !!check.progress;
  const canSend = bulkLink.connected && n > 0 && hasMessage && when.ok && !checking && !sending;

  const finish = async (id: string | undefined) => {
    // Out of the three steps with one Back: the report opens in their place. The question's own
    // Back step goes first, or it would count as one of them.
    await overlaysClosed();
    const steps = entry === null ? 0 : historyIdx() - entry;
    if (steps > 0) {
      await new Promise<void>((done) => {
        const t = setTimeout(done, 500);
        window.addEventListener("popstate", () => (clearTimeout(t), done()), { once: true });
        navigate(-steps);
      });
    }
    navigate(path(id ? `bulk/${id}` : "bulk"), { replace: true });
  };

  const send = async () => {
    setSending(true);
    try {
      const mediaUrl = draft.media ? await uploadBulkMedia(orgId, draft.media) : (draft.savedMedia?.url ?? null);
      const mediaType = draft.media?.type ?? draft.savedMedia?.type ?? null;
      const perDay = draft.slowPerDay.trim() ? Math.floor(Number(draft.slowPerDay)) : null;
      // Worked out at the moment of sending, so "now" and the gaps are right.
      const plan = draft.when === "slow" ? planSlowSend(n, Date.now(), draft.slowWindow, draft.slowTomorrow, perDay) : null;
      const startAt = plan ? (plan.startAt ? new Date(plan.startAt) : null) : draft.when === "later" ? new Date(draft.sendAt) : null;
      const res = await callBulkWhatsApp<{ campaignId?: string; total?: number; unsubscribed?: number; alreadySent?: number }>(orgId, "create", {
        name: draft.name.trim(),
        message: draftText(draft),
        mediaUrl,
        mediaType,
        mediaName: draft.media?.name ?? draft.savedMedia?.name ?? null,
        videoQuality: mediaType?.startsWith("video/") ? draft.videoQuality : null,
        startAt: startAt ? startAt.toISOString() : null,
        slow: plan ? { from: draft.slowWindow.from, to: draft.slowWindow.to, gapMs: plan.gapMs, perDay } : null,
        recipients: draft.contacts,
      });
      const total = res.total ?? n;
      const left = [res.unsubscribed ? `${num(res.unsubscribed)} said STOP` : "", res.alreadySent ? `${num(res.alreadySent)} are getting it already` : ""].filter(Boolean).join(", ");
      await queryClient.invalidateQueries({ queryKey: ["bulk-whatsapp-campaigns", orgId] });
      setAsk(null);
      say(`${startAt ? "Set for later, to" : "Sending to"} ${people(total)}${left ? `. Left out: ${left}.` : ". You can close the app."}`);
      await finish(res.campaignId);
      setDraft(emptyDraft(orgId));
    } catch (e) {
      setAsk(null);
      say(e instanceof Error ? e.message : "Could not start sending");
    } finally {
      setSending(false);
    }
  };

  const footer =
    step === 1 ? (
      <button type="button" className="la-cta la-grow" disabled={n === 0} onClick={() => go("bulk/new?step=2")}>
        {n === 0 ? "Choose who gets it" : `Next, for ${people(n)}`}
        {n > 0 && <ArrowRight size={20} />}
      </button>
    ) : step === 2 ? (
      n === 0 ? (
        <button type="button" className="la-cta la-grow" onClick={() => back("bulk/new")}>
          Choose who gets it
        </button>
      ) : (
        <button type="button" className="la-cta la-grow" disabled={!hasMessage} onClick={() => go("bulk/new?step=3")}>
          {hasMessage ? "Next, when to send" : "Write a message or add a photo"}
          {hasMessage && <ArrowRight size={20} />}
        </button>
      )
    ) : (
      <button type="button" className="la-cta la-grow" disabled={!canSend} onClick={() => setAsk("send")} data-testid="wa-send-bulk">
        {checking ? <RotateCw size={19} className="la-spin" /> : <Send size={19} />}
        {checking ? `Checking numbers, ${num(check.progress!.done)} of ${num(check.progress!.of)}` : `${draft.when === "later" ? "Set for" : "Send to"} ${people(n)}`}
      </button>
    );

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }} data-testid="wa-new-bulk">
      <BackBar title="New bulk message" onBack={() => (step === 1 && started ? setAsk("leave") : back(step === 1 ? "bulk" : `bulk/new?step=${step - 1}`))} />
      <div className="wa-stepbar" aria-label={`Step ${step} of 3`}>
        {STEPS.map((s, i) => (
          <span key={s} data-on={i < step} aria-current={i + 1 === step ? "step" : undefined}>
            {i + 1}. {s}
          </span>
        ))}
      </div>
      <main ref={scroller} className="la-scroll" style={{ paddingBottom: 24 }}>
        {step === 1 ? <Who check={check} /> : step === 2 ? <Message /> : <When />}
      </main>
      <div className="la-foot la-foot-up">{footer}</div>
      {ask === "send" && (
        <ConfirmSheet
          title={`${draft.when === "later" ? "Set for" : "Send to"} ${people(n)}?`}
          text={
            <>
              {draft.when === "later" ? `Starts ${when.start}.` : draft.when === "slow" ? `Starts ${when.start.toLowerCase()}. ${when.takes}` : `${when.takes} from your number.`} It goes on by itself, also when the app is closed. You can stop it at any time.
            </>
          }
          action={draft.when === "later" ? "Set it" : "Send"}
          busy={sending}
          onClose={() => !sending && setAsk(null)}
          onYes={() => void send()}
        />
      )}
      {ask === "leave" && (
        <WaSheet
          title="Leave this message?"
          onClose={() => setAsk(null)}
          footer={
            <>
              <button
                type="button"
                className="la-cta-2"
                style={{ color: "#B3261A" }}
                onClick={() => {
                  setAsk(null);
                  setDraft(emptyDraft(orgId));
                  void overlaysClosed().then(() => back("bulk"));
                }}
              >
                Throw away
              </button>
              <button
                type="button"
                className="la-cta la-grow"
                onClick={() => {
                  setAsk(null);
                  void overlaysClosed().then(() => back("bulk"));
                }}
              >
                Keep for later
              </button>
            </>
          }
        >
          <div className="la-muted" style={{ fontSize: 16.5, paddingBottom: 6 }}>
            Kept messages stay until you close the app. Tap the plus button to go on with it.
          </div>
        </WaSheet>
      )}
    </div>
  );
}

