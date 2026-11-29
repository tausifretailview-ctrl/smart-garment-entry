import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { fetchMyOpenShift, readPosShiftSettings, type PosShift, type PosShiftSettings } from "@/lib/data/posShifts";

export const POS_SHIFT_QUERY_HEAD = "pos-shift-open";

/** Asks the POS screen's shift control to show the Open shift window (e.g. a save was refused). */
export const POS_SHIFT_OPEN_REQUEST = "ezzy-pos-shift-open-request";
export const requestOpenShift = () => {
  try {
    window.dispatchEvent(new CustomEvent(POS_SHIFT_OPEN_REQUEST));
  } catch {
    /* non-browser */
  }
};

export type PosShiftState = {
  cfg: PosShiftSettings;
  /** The user's open shift (null = none open). */
  shift: PosShift | null;
  /** SQL 82 not run: shifts are off whatever the setting says. */
  missingSql: boolean;
  loading: boolean;
  /** Shifts on and a shift must be open to bill, but none is (known from a read that worked). */
  blocksBilling: boolean;
  refresh: () => void;
};

/**
 * Counter shifts at POS (Settings → POS → Counter shifts). One small read of the user's open
 * shift when shifts are on; nothing when they are off. The query is refreshed after an open or
 * close, never polled.
 */
export function usePosShift(): PosShiftState {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { data: settings } = useSettings();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;
  const userId = user?.id;
  const saleSettings = (settings as { sale_settings?: unknown } | null)?.sale_settings;
  const cfg = useMemo(() => readPosShiftSettings(saleSettings), [saleSettings]);

  const { data, isLoading } = useQuery({
    queryKey: [POS_SHIFT_QUERY_HEAD, orgId, userId],
    enabled: cfg.enabled && !!orgId && !!userId,
    queryFn: () => fetchMyOpenShift(orgId!, userId!),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: [POS_SHIFT_QUERY_HEAD, orgId] });
  }, [queryClient, orgId]);

  const missingSql = data === "missing";
  const shift = data && data !== "missing" ? data : null;
  const loading = cfg.enabled && isLoading;
  return {
    cfg,
    shift,
    missingSql,
    loading,
    // Only when the read came back with no open shift: a failed read (offline billing) never blocks.
    blocksBilling: cfg.enabled && cfg.requireShift && data === null,
    refresh,
  };
}
