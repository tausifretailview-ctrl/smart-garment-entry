import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import {
  claimFieldSalesDeviceWithMove,
  fieldSalesDeviceLabel,
  readLastDeviceClaim,
  resolveFieldSalesDeviceId,
  saveLastDeviceClaim,
  type FieldSalesDeviceClaim,
} from "@/lib/fieldSalesDevice";

export type FieldSalesDeviceState = "checking" | FieldSalesDeviceClaim["status"];

type DevicePlugin = { getId: () => Promise<{ identifier?: string | null }> };

let registeredDevice: DevicePlugin | null = null;

/** The Device plugin when this APK has it (APK 1.6 on); older APKs and browsers: null. */
function devicePlugin(): DevicePlugin | null {
  try {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("Device")) return null;
    registeredDevice ??= registerPlugin<DevicePlugin>("Device");
    return registeredDevice;
  } catch {
    return null;
  }
}

/**
 * Field Sales: may this phone use the salesman's login? (SQL 116 / 158, src/lib/fieldSalesDevice.ts.)
 * Asked when the app opens, when it comes back to the front and every 10 minutes. Offline, the
 * last answer on this phone is used (no answer yet: the app works, as before).
 */
export function useFieldSalesDeviceGate(opts: { organizationId?: string | null; userId?: string | null; enabled: boolean }) {
  const { organizationId, userId, enabled } = opts;
  // The phone's id: Android's (same after a reinstall) when the app has it, else the stored one.
  const [ids, setIds] = useState<{ id: string; previous: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void resolveFieldSalesDeviceId(devicePlugin()).then((found) => {
      if (!cancelled) setIds(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const query = useQuery({
    queryKey: ["field-sales-device", organizationId, userId, ids?.id ?? null, ids?.previous ?? null],
    enabled: enabled && !!organizationId && !!userId && !!ids,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async () => {
      const label = fieldSalesDeviceLabel(navigator.userAgent, Capacitor.isNativePlatform());
      const result = await claimFieldSalesDeviceWithMove(
        (fn, args) => (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }> }).rpc(fn, args),
        organizationId!,
        ids!,
        label,
      );
      saveLastDeviceClaim(organizationId!, userId!, result.claim.status);
      return result;
    },
  });

  let state: FieldSalesDeviceState;
  if (!enabled || !organizationId || !userId) state = "not_checked";
  else if (query.data) state = query.data.claim.status;
  else if (query.isError) state = readLastDeviceClaim(organizationId, userId) ?? "not_checked";
  else state = readLastDeviceClaim(organizationId, userId) === "other_device" ? "other_device" : "checking";

  // SQL 243: an extra device (iPad, second mobile) takes orders but sends no location.
  const extra = state === "ok" && query.data?.claim.status === "ok" && query.data.claim.extra === true;

  return {
    state,
    extra,
    claim: query.data?.claim ?? null,
    // The id location points are sent with: the one the server accepted (offline: this phone's id).
    deviceId: query.data?.deviceId ?? ids?.id ?? null,
    recheck: () => query.refetch(),
    isRechecking: query.isFetching,
  };
}
