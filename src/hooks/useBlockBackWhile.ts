import { useEffect } from "react";
import { blockBack } from "@/lib/nativeBack";
import { pushBackGuardStep } from "@/lib/overlayBack";

/**
 * While `busy` (a bill saving), Back does nothing: the Android Back key (src/lib/nativeBack.ts)
 * and the browser's Back (a history step that is put straight back). Leaving mid-save hid
 * whether the bill was saved; POS had this, phone Purchase entry did not (Dec 2026).
 * When the save ends the step is taken off again, so no extra Back press is left behind.
 */
export function useBlockBackWhile(busy: boolean): void {
  useEffect(() => {
    if (!busy) return;
    const release = blockBack();
    const guard = pushBackGuardStep();
    window.addEventListener("popstate", guard.holdBack);
    return () => {
      window.removeEventListener("popstate", guard.holdBack);
      guard.release();
      release();
    };
  }, [busy]);
}
