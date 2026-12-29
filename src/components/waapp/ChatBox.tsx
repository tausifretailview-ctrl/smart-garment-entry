import { useEffect, useRef, useState } from "react";
import { RotateCw, SendHorizontal } from "lucide-react";

/** Where an answer is typed, at the foot of a chat. `onSend` says if the text may go from the field. */
export function ChatBox({ onSend, label = "Your answer", placeholder = "Type an answer" }: { onSend: (text: string) => Promise<boolean>; label?: string; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    const gone = await onSend(text);
    setSending(false);
    // What was typed meanwhile stays.
    if (gone) setDraft((d) => (d.trim() === text ? "" : d));
  };
  return (
    <form
      className="wa-reply"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <textarea ref={field} rows={1} className="no-uppercase" maxLength={4000} aria-label={label} placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button type="submit" className="wa-send" aria-label="Send" disabled={!draft.trim() || sending}>
        {sending ? <RotateCw size={21} className="la-spin" /> : <SendHorizontal size={22} />}
      </button>
    </form>
  );
}
