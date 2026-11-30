import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/hooks/useSettings";
import { PineLabsCollectDialog } from "@/components/pos/PineLabsCollectDialog";
import { resolveBranchCode } from "@/utils/cashTallySlip";
import {
  fetchPineLabsSettings,
  pineLabsReady,
  readDevicePineLabsMachine,
  type PineLabsCollectOutcome,
  type PineLabsInvoke,
  type PineLabsMode,
} from "@/lib/data/pineLabsTerminal";

export const PINE_LABS_SETTINGS_QUERY_HEAD = "pine-labs-settings";

/** Calls the pine-labs-terminal edge function; throws its message when it refuses. */
export const invokePineLabs: PineLabsInvoke = async (body) => {
  const { data, error } = await supabase.functions.invoke("pine-labs-terminal", { body });
  if (error) {
    let message = error.message || "Could not reach the card machine service";
    try {
      const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
      const parsed = (await context?.json?.()) as { error?: string } | undefined;
      if (parsed?.error) message = parsed.error;
    } catch {
      /* keep the generic message */
    }
    throw new Error(message);
  }
  return (data ?? {}) as Record<string, unknown>;
};

/**
 * POS → Card / UPI on the Pine Labs machine. `ready` is true only for a shop that switched the
 * machine on (Settings → Payment); other shops read nothing and POS behaves as before.
 * `collect` opens the "Pay on card machine" window and resolves with how POS goes on.
 */
export function usePineLabsCollect(counterName?: string | null) {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { data: settingsRow } = useSettings();
  const orgId = currentOrganization?.id;
  const saleSettings = (settingsRow as { sale_settings?: { pine_labs_enabled?: boolean; branch_code?: string } } | null)?.sale_settings;
  const switchedOn = saleSettings?.pine_labs_enabled === true;

  const { data } = useQuery({
    queryKey: [PINE_LABS_SETTINGS_QUERY_HEAD, orgId],
    enabled: switchedOn && !!orgId,
    staleTime: 5 * 60_000,
    queryFn: () => fetchPineLabsSettings(supabase as never, orgId!),
  });
  const settings = switchedOn ? data?.settings ?? null : null;
  const ready = pineLabsReady(settings);

  const [request, setRequest] = useState<{ amount: number; mode: PineLabsMode; resolve: (o: PineLabsCollectOutcome) => void } | null>(null);

  const collect = useCallback(
    (amount: number, mode: PineLabsMode) =>
      new Promise<PineLabsCollectOutcome>((resolve) => setRequest({ amount, mode, resolve })),
    [],
  );

  const cashier = useMemo(
    () => (user?.user_metadata as { full_name?: string } | undefined)?.full_name || user?.email?.split("@")[0] || null,
    [user],
  );

  const dialog =
    request && orgId && settings ? (
      <PineLabsCollectDialog
        organizationId={orgId}
        amount={request.amount}
        mode={request.mode}
        clientId={readDevicePineLabsMachine(orgId, settings) || undefined}
        counterName={counterName ?? null}
        referencePrefix={resolveBranchCode(saleSettings, null).slice(0, 6)}
        cashier={cashier}
        autoCancelMinutes={settings.auto_cancel_minutes}
        invoke={invokePineLabs}
        onDone={(outcome) => {
          request.resolve(outcome);
          setRequest(null);
        }}
      />
    ) : null;

  return { ready, collect, dialog };
}
