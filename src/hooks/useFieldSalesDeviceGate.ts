import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import {
  claimFieldSalesDevice,
  fieldSalesDeviceLabel,
  getFieldSalesDeviceId,
  readLastDeviceClaim,
  saveLastDeviceClaim,
  type FieldSalesDeviceClaim,
} from "@/lib/fieldSalesDevice";

export type FieldSalesDeviceState = "checking" | FieldSalesDeviceClaim["status"];

/**
 * Field Sales: may this phone use the salesman's login? (SQL 116, src/lib/fieldSalesDevice.ts.)
 * Asked when the app opens, when it comes back to the front and every 10 minutes. Offline, the
 * last answer on this phone is used (no answer yet: the app works, as before).
 */
export function useFieldSalesDeviceGate(opts: { organizationId?: string | null; userId?: string | null; enabled: boolean }) {
  const { organizationId, userId, enabled } = opts;
  const deviceId = useMemo(() => getFieldSalesDeviceId(), []);
  const query = useQuery({
    queryKey: ["field-sales-device", organizationId, userId, deviceId],
    enabled: enabled && !!organizationId && !!userId,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async () => {
      const label = fieldSalesDeviceLabel(navigator.userAgent, Capacitor.isNativePlatform());
      const claim = await claimFieldSalesDevice(
        (fn, args) => (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }> }).rpc(fn, args),
        organizationId!,
        deviceId,
        label,
      );
      saveLastDeviceClaim(organizationId!, userId!, claim.status);
      return claim;
    },
  });

  let state: FieldSalesDeviceState;
  if (!enabled || !organizationId || !userId) state = "not_checked";
  else if (query.data) state = query.data.status;
  else if (query.isError) state = readLastDeviceClaim(organizationId, userId) ?? "not_checked";
  else state = readLastDeviceClaim(organizationId, userId) === "other_device" ? "other_device" : "checking";

  return {
    state,
    claim: query.data ?? null,
    deviceId,
    recheck: () => query.refetch(),
    isRechecking: query.isFetching,
  };
}
