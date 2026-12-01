import { useEffect, useRef } from "react";
import { registerOverlayBackStep } from "@/lib/overlayBack";

/**
 * Put inside a dialog / sheet / drawer / alert box's content: it is mounted exactly while the
 * pop-up is on screen, and gives the pop-up a history step so the phone's Back closes it
 * first (src/lib/overlayBack.ts). Renders an empty hidden marker.
 */
export function OverlayBackStep() {
  const markerRef = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      registerOverlayBackStep(
        () =>
          (markerRef.current?.closest('[role="dialog"], [role="alertdialog"]') as HTMLElement | null) ?? null,
      ),
    [],
  );
  return <span ref={markerRef} hidden aria-hidden data-overlay-back-step="" />;
}
