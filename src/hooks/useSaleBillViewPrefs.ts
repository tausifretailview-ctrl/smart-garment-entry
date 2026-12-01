import { useCallback, useEffect, useState } from "react";
import {
  SALE_BILL_VIEW_PREFS_EVENT,
  readSaleBillViewPrefs,
  saleBillViewPrefsKey,
  writeSaleBillViewPrefs,
  type SaleBillViewPrefs,
} from "@/lib/saleBillViewPrefs";

/** This user's Sale Bill columns / line order on this computer (see saleBillViewPrefs.ts). */
export function useSaleBillViewPrefs(orgId: string | undefined, userId: string | undefined) {
  const [prefs, setPrefs] = useState<SaleBillViewPrefs>(() => readSaleBillViewPrefs(orgId, userId));
  useEffect(() => {
    setPrefs(readSaleBillViewPrefs(orgId, userId));
    if (!orgId || !userId) return;
    const key = saleBillViewPrefsKey(orgId, userId);
    const reread = () => setPrefs(readSaleBillViewPrefs(orgId, userId));
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) reread();
    };
    window.addEventListener(SALE_BILL_VIEW_PREFS_EVENT, reread);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SALE_BILL_VIEW_PREFS_EVENT, reread);
      window.removeEventListener("storage", onStorage);
    };
  }, [orgId, userId]);
  const update = useCallback(
    (next: SaleBillViewPrefs) => {
      setPrefs(next);
      writeSaleBillViewPrefs(orgId, userId, next);
    },
    [orgId, userId],
  );
  return [prefs, update] as const;
}
