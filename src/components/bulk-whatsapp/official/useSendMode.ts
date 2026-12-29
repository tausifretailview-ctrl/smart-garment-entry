import { useState } from "react";

export type SendMode = "linked" | "official";

const key = (orgId: string) => `bulk_whatsapp_send_mode_${orgId}`;

/** Which way this shop sends from this browser; `official` only while that option is open. */
export function useSendMode(orgId: string, officialOpen: boolean) {
  const [saved, setSaved] = useState<SendMode>(() => {
    try {
      return localStorage.getItem(key(orgId)) === "official" ? "official" : "linked";
    } catch {
      return "linked";
    }
  });
  const choose = (next: SendMode) => {
    setSaved(next);
    try {
      localStorage.setItem(key(orgId), next);
    } catch {
      /* private mode: asks again next time */
    }
  };
  return [officialOpen ? saved : "linked", choose] as const;
}
