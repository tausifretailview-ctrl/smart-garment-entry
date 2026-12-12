import { istCalendarYmd } from "@/lib/localDayBounds";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { bestEffortWrite } from "@/lib/rollbackStep";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgQuery } from "@/hooks/useOrgQuery";
import { useAuth } from "@/contexts/AuthContext";
import { getOrgSettingsRow, orgSettingsQueryKey, useSettings } from "@/hooks/useSettings";
import { useMemo, useRef } from "react";
import { applyCustomerPoints, type PointsDb } from "@/lib/data/customerPoints";
import { expireCustomerPoints, pointsExpiryConfigured } from "@/lib/data/customerPointsExpiry";
import { pointsForBillAmount, type PointsBillDiscount } from "@/utils/whatsappInvoiceCaption";

const pointsDb = supabase as unknown as PointsDb;

export interface PointsSettings {
  enable_points_system: boolean;
  points_ratio_amount: number;
  points_per_ratio: number;
  /** slab = whole steps of the amount (₹3,999 at ₹1,000 = 100 points → 300). */
  points_rounding: 'floor' | 'round' | 'ceil' | 'slab' | 'slab_999';
  min_purchase_for_points: number;
  /** Most points one bill can earn (0 = no limit). Patel R Choice: 10,000 (bills up to ₹1,00,000). */
  max_points_per_bill: number;
  /** A bill with a discount given at billing (Disc %, Disc ₹, bill discount) earns nothing. */
  no_points_on_discount?: boolean;
  /** With the option above: a sale price below MRP counts as a discount too. */
  no_points_below_mrp?: boolean;
  /** Centralised settings: this shop gives no points (they can still be used here). */
  shop_earns_no_points?: boolean;
  points_expiry_days: number;
  /** Points not used within this many months expire (0 = never). SQL 90 expire_customer_points. */
  points_expiry_months: number;
  // Redemption settings
  enable_points_redemption: boolean;
  points_redemption_value: number; // 1 point = X rupees
  max_redemption_percent: number; // max % of invoice that can be paid via points
  min_points_for_redemption: number;
  min_purchase_for_redemption: number;
}

export interface PointsHistory {
  id: string;
  customer_id: string;
  sale_id: string | null;
  transaction_type: 'earned' | 'redeemed' | 'adjusted' | 'expired';
  points: number;
  invoice_amount: number | null;
  description: string | null;
  created_at: string;
}

const defaultPointsSettings: PointsSettings = {
  enable_points_system: false,
  points_ratio_amount: 100,
  points_per_ratio: 1,
  points_rounding: 'floor',
  min_purchase_for_points: 0,
  max_points_per_bill: 0,
  points_expiry_days: 0,
  points_expiry_months: 0,
  // Redemption defaults
  enable_points_redemption: false,
  points_redemption_value: 1, // 1 point = ₹1
  max_redemption_percent: 50, // max 50% of invoice via points
  min_points_for_redemption: 1,
  min_purchase_for_redemption: 0,
};

/** The shop's points settings from its settings row (Settings → Sale). */
export function pointsSettingsFromRow(settingsRow: unknown): PointsSettings {
  const saleSettings = (settingsRow as any)?.sale_settings as Record<string, unknown> | null;
  return {
    enable_points_system: (saleSettings?.enable_points_system as boolean) ?? false,
    points_ratio_amount: (saleSettings?.points_ratio_amount as number) ?? 100,
    points_per_ratio: (saleSettings?.points_per_ratio as number) ?? 1,
    points_rounding: (saleSettings?.points_rounding as PointsSettings['points_rounding']) ?? 'floor',
    min_purchase_for_points: (saleSettings?.min_purchase_for_points as number) ?? 0,
    max_points_per_bill: Number(saleSettings?.max_points_per_bill) || 0,
    no_points_on_discount: saleSettings?.no_points_on_discount === true,
    no_points_below_mrp: saleSettings?.no_points_below_mrp === true,
    shop_earns_no_points: saleSettings?.shop_earns_no_points === true,
    points_expiry_days: (saleSettings?.points_expiry_days as number) ?? 0,
    points_expiry_months: Number(saleSettings?.points_expiry_months) || 0,
    enable_points_redemption: (saleSettings?.enable_points_redemption as boolean) ?? false,
    points_redemption_value: (saleSettings?.points_redemption_value as number) ?? 1,
    max_redemption_percent: (saleSettings?.max_redemption_percent as number) ?? 50,
    min_points_for_redemption: (saleSettings?.min_points_for_redemption as number) ?? 1,
    min_purchase_for_redemption: (saleSettings?.min_purchase_for_redemption as number) ?? 0,
  } as PointsSettings;
}

export function useCustomerPoints() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();

  // Derive points settings from centralized cached settings (no extra round-trip)
  const { data: settingsRow, isLoading: isSettingsLoading } = useSettings();
  const pointsSettings = useMemo<PointsSettings | undefined>(
    () => (settingsRow ? pointsSettingsFromRow(settingsRow) : undefined),
    [settingsRow],
  );
  // A bill saved before the settings row arrived (POS opened and billed at once on a slow line)
  // was saved as if points were off: a walk-in mobile stayed walk-in and nothing was earned.
  // A POS left open all day kept the rule it opened with: the shop changed ₹300 → ₹150 per point
  // on another device and bills kept the old rule until the page was reloaded (Patel R Choice,
  // Dec 2026). So each save reads the shop's row again when the copy is older than the settings
  // cache time; the save uses that row until this screen re-renders with it.
  const queryClient = useQueryClient();
  const parsedRef = useRef<{ row: unknown; settings: PointsSettings } | undefined>(undefined);
  // The row a save read itself: joining a read already under way resolves before the cache is
  // written, so the cache can still be empty right after `ensurePointsSettings`.
  const readAtSaveRef = useRef<unknown>(undefined);
  /** The newest copy of the shop's row (cache, else what the save read; the screen re-renders later). */
  const currentSettings = (): PointsSettings | undefined => {
    const orgId = currentOrganization?.id;
    const latest = (orgId ? queryClient.getQueryData(orgSettingsQueryKey(orgId)) : undefined) ?? readAtSaveRef.current;
    if (!latest) return pointsSettings;
    if (latest === settingsRow && pointsSettings) return pointsSettings;
    if (parsedRef.current?.row !== latest) parsedRef.current = { row: latest, settings: pointsSettingsFromRow(latest) };
    return parsedRef.current.settings;
  };
  const ensurePointsSettings = async (): Promise<PointsSettings> => {
    if (!currentOrganization?.id) return currentSettings() ?? defaultPointsSettings;
    try {
      // Served from the cache when fresh (no wait), else read again; a save never waits more than 8 s.
      const row = await Promise.race([
        getOrgSettingsRow(queryClient, currentOrganization.id),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8_000)),
      ]);
      if (row) readAtSaveRef.current = row;
    } catch {
      // Keep the copy the screen has.
    }
    return currentSettings() ?? defaultPointsSettings;
  };

  // Calculate points for a given amount (one rule for billing, the Settings examples and WhatsApp).
  // `discount` is the bill's discounts, for the "no points on a discounted bill" option.
  const calculatePoints = (netAmount: number, discount?: PointsBillDiscount | null): number =>
    pointsForBillAmount(netAmount, (currentSettings() || defaultPointsSettings) as unknown as Record<string, unknown>, discount);

  // Award points to a customer after a sale
  const awardPoints = async (
    customerId: string,
    saleId: string,
    netAmount: number,
    saleNumber: string,
    discount?: PointsBillDiscount | null,
  ): Promise<{ success: boolean; pointsAwarded: number; error?: string }> => {
    // The shop's rule as saved now, not as it was when this screen opened.
    const settings = await ensurePointsSettings();
    
    if (!settings.enable_points_system || !customerId || !currentOrganization?.id) {
      return { success: true, pointsAwarded: 0 };
    }
    
    const pointsToAward = calculatePoints(netAmount, discount);
    
    if (pointsToAward <= 0) {
      return { success: true, pointsAwarded: 0 };
    }

    try {
      // One database step: balance + history together, locked against other counters.
      await applyCustomerPoints(pointsDb, {
        organizationId: currentOrganization.id,
        customerId,
        kind: "earned",
        points: pointsToAward,
        saleId,
        invoiceAmount: netAmount,
        description: `Points earned from invoice ${saleNumber}`,
        userId: user?.id,
      });

      return { success: true, pointsAwarded: pointsToAward };
    } catch (error: any) {
      console.error('Error awarding points:', error);
      return { success: false, pointsAwarded: 0, error: error.message };
    }
  };

  // Get customer's points balance
  const getCustomerPoints = async (customerId: string): Promise<{ balance: number; total: number }> => {
    if (!customerId) return { balance: 0, total: 0 };
    
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('points_balance, total_points_earned')
        .eq('id', customerId)
        .single();

      if (error) throw error;
      
      return {
        balance: data?.points_balance || 0,
        total: data?.total_points_earned || 0,
      };
    } catch {
      return { balance: 0, total: 0 };
    }
  };

  // Get customer's points history
  const getPointsHistory = async (customerId: string): Promise<PointsHistory[]> => {
    if (!customerId || !currentOrganization?.id) return [];
    
    try {
      const { data, error } = await supabase
        .from('customer_points_history')
        .select('*')
        .eq('customer_id', customerId)
        .eq('organization_id', currentOrganization.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data || []) as PointsHistory[];
    } catch {
      return [];
    }
  };

  // Calculate redemption value (points to rupees)
  const calculateRedemptionValue = (points: number): number => {
    const settings = currentSettings() || defaultPointsSettings;
    return points * settings.points_redemption_value;
  };

  // Calculate max redeemable points for a given invoice amount and OLD balance.
  // Current-bill earn is never included in pointsBalance (awarded only after save).
  const calculateMaxRedeemablePoints = (invoiceAmount: number, pointsBalance: number): number => {
    const settings = currentSettings() || defaultPointsSettings;
    
    if (!settings.enable_points_redemption) return 0;
    if (pointsBalance <= 0) return 0;
    if (invoiceAmount < settings.min_purchase_for_redemption) return 0;
    // Need at least min_points available (old balance only) before any redeem is allowed
    if (pointsBalance < settings.min_points_for_redemption) return 0;
    
    // Max amount that can be redeemed based on percentage limit
    const maxRedeemableAmount = (invoiceAmount * settings.max_redemption_percent) / 100;
    
    // Convert to points
    const maxPointsFromPercentage = Math.floor(maxRedeemableAmount / settings.points_redemption_value);
    
    // Return the lesser of: max from percentage OR available old balance
    return Math.min(maxPointsFromPercentage, pointsBalance);
  };

  // Redeem points during a sale
  const redeemPoints = async (
    customerId: string,
    saleId: string,
    pointsToRedeem: number,
    saleNumber: string
  ): Promise<{ success: boolean; amountRedeemed: number; error?: string }> => {
    const settings = currentSettings() || defaultPointsSettings;
    
    if (!settings.enable_points_redemption || !customerId || !currentOrganization?.id || pointsToRedeem <= 0) {
      return { success: true, amountRedeemed: 0 };
    }

    try {
      const amountRedeemed = calculateRedemptionValue(pointsToRedeem);
      
      // One database step: balance + history together, locked against other counters.
      await applyCustomerPoints(pointsDb, {
        organizationId: currentOrganization.id,
        customerId,
        kind: "redeemed",
        points: pointsToRedeem,
        saleId,
        invoiceAmount: amountRedeemed,
        description: `Points redeemed for invoice ${saleNumber} (₹${amountRedeemed} discount)`,
        userId: user?.id,
      });

      return { success: true, amountRedeemed };
    } catch (error: any) {
      console.error('Error redeeming points:', error);
      return { success: false, amountRedeemed: 0, error: error.message };
    }
  };

  // Fetch available gift rewards
  const getGiftRewards = async (): Promise<any[]> => {
    if (!currentOrganization?.id) return [];
    
    try {
      const today = istCalendarYmd();
      const { data, error } = await supabase
        .from('gift_rewards')
        .select('*')
        .eq('organization_id', currentOrganization.id)
        .eq('is_active', true)
        .lte('valid_from', today)
        .or(`valid_until.is.null,valid_until.gte.${today}`)
        .gt('stock_qty', 0)
        .order('points_required', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch {
      return [];
    }
  };

  // Redeem a gift reward
  const redeemGiftReward = async (
    customerId: string,
    giftRewardId: string,
    pointsRequired: number
  ): Promise<{ success: boolean; error?: string }> => {
    if (!currentOrganization?.id || !customerId) {
      return { success: false, error: 'Invalid parameters' };
    }

    try {
      // Insert gift redemption record
      const { error: redemptionError } = await supabase
        .from('gift_redemptions')
        .insert({
          organization_id: currentOrganization.id,
          customer_id: customerId,
          gift_reward_id: giftRewardId,
          points_used: pointsRequired,
          redeemed_by: user?.id,
        });

      if (redemptionError) throw redemptionError;

      // Decrement gift stock - fetch current and update
      const { data: gift } = await supabase
        .from('gift_rewards')
        .select('stock_qty')
        .eq('id', giftRewardId)
        .single();
      
      if (gift) {
        await bestEffortWrite(
          'gift-redeem:stock',
          () =>
            supabase
              .from('gift_rewards')
              .update({ stock_qty: Math.max(0, (gift.stock_qty || 0) - 1) })
              .eq('id', giftRewardId),
          { organizationId: currentOrganization.id, recordId: giftRewardId },
        );
      }

      // Checked: otherwise the gift is handed over while the points stay on the customer.
      // One database step: balance + history together, locked against other counters.
      await applyCustomerPoints(pointsDb, {
        organizationId: currentOrganization.id,
        customerId,
        kind: "redeemed",
        points: pointsRequired,
        description: "Gift reward redeemed",
        userId: user?.id,
      });

      return { success: true };
    } catch (error: any) {
      console.error('Error redeeming gift:', error);
      return { success: false, error: error.message };
    }
  };

  return {
    pointsSettings: pointsSettings || defaultPointsSettings,
    isSettingsLoading,
    calculatePoints,
    awardPoints,
    getCustomerPoints,
    getPointsHistory,
    isPointsEnabled: pointsSettings?.enable_points_system ?? false,
    /** For save code: waits for the settings row when it has not arrived yet. */
    ensurePointsSettings,
    /** For save code after `ensurePointsSettings`: points on, including settings read by the save. */
    isPointsEnabledNow: () => currentSettings()?.enable_points_system ?? false,
    // Redemption exports
    isRedemptionEnabled: pointsSettings?.enable_points_redemption ?? false,
    calculateRedemptionValue,
    calculateMaxRedeemablePoints,
    redeemPoints,
    getGiftRewards,
    redeemGiftReward,
  };
}

// Hook to get a single customer's points
export function useCustomerPointsBalance(customerId: string | null) {
  const { currentOrganization } = useOrganization();
  const { data: settingsRow } = useSettings();
  const expiryOn = pointsExpiryConfigured((settingsRow as { sale_settings?: Record<string, unknown> } | null)?.sale_settings);
  const orgId = currentOrganization?.id;

  return useQuery({
    queryKey: ['customer-points', customerId],
    queryFn: async () => {
      if (!customerId) return { balance: 0, total: 0 };

      // Points older than the shop's expiry period go before the balance is shown or redeemed.
      if (expiryOn && orgId) await expireCustomerPoints(supabase as never, orgId, customerId);

      const { data, error } = await supabase
        .from('customers')
        .select('points_balance, total_points_earned')
        .eq('id', customerId)
        .single();

      if (error) throw error;
      
      return {
        balance: data?.points_balance || 0,
        total: data?.total_points_earned || 0,
      };
    },
    enabled: !!customerId && !!currentOrganization?.id,
    staleTime: 0,
    refetchOnMount: "always",
  });
}
