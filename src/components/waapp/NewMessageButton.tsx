import { useState } from "react";
import { ChevronRight, Megaphone, MessageCirclePlus, Plus } from "lucide-react";
import { overlaysClosed } from "@/lib/overlayBack";
import { useWaApp } from "./WaAppContext";
import { WaSheet } from "./bits";

/**
 * The round button above the bottom bar, as in WhatsApp: a message to one customer, a bulk
 * message, or (Home, Messages) a choice between them. Not shown for what this login may not send.
 */
export function NewMessageButton({ kind, alone }: { kind: "all" | "chat" | "bulk"; alone?: boolean }) {
  const { scope, access, go } = useWaApp();
  const [ask, setAsk] = useState(false);
  const chat = access.inbox && kind !== "bulk";
  const bulk = access.bulk && kind !== "chat";
  if (scope.every || (!chat && !bulk)) return null;
  const open = (sub: string) => {
    setAsk(false);
    void overlaysClosed().then(() => go(sub));
  };
  const tap = () => (chat && bulk ? setAsk(true) : go(chat ? "inbox/new" : "bulk/new"));
  const Icon = chat && bulk ? Plus : chat ? MessageCirclePlus : Megaphone;
  return (
    <div className={`wa-fab-line${alone ? " wa-fab-alone" : ""}`}>
      <button type="button" className="wa-fab" aria-label={chat ? "New message" : "New bulk message"} onClick={tap}>
        <Icon size={27} />
      </button>
      {ask && (
        <WaSheet title="New message" onClose={() => setAsk(false)} testId="wa-new-what">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 6 }}>
            <button type="button" className="wa-pickcard" onClick={() => open("inbox/new")}>
              <span className="wa-note-icon">
                <MessageCirclePlus size={22} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="wa-note-title">To one customer</span>
                <span className="wa-note-sub">From the shop’s number</span>
              </span>
              <ChevronRight size={20} color="#667781" />
            </button>
            <button type="button" className="wa-pickcard" onClick={() => open("bulk/new")}>
              <span className="wa-note-icon">
                <Megaphone size={22} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="wa-note-title">Bulk message</span>
                <span className="wa-note-sub">To many customers, from your bulk number</span>
              </span>
              <ChevronRight size={20} color="#667781" />
            </button>
          </div>
        </WaSheet>
      )}
    </div>
  );
}
