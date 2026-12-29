import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { normalizeBulkPhone } from "@/utils/bulkWhatsAppContacts";
import { lastSendByPhone } from "@/utils/bulkWhatsAppHistory";
import { upcomingSpecialDays } from "@/utils/customerSpecialDays";
import { fetchSpecialDayCustomers } from "@/utils/customerSpecialDaysFetch";
import { fetchCustomerSegmentIndex } from "@/utils/customerSegments";
import { daysSinceLastCompletedBill } from "@/utils/quietCustomers";
import { fetchCustomerContacts } from "./customerContacts";
import { fetchSentHistory, useBulkCampaigns } from "./bulkWhatsAppApi";

/** "new" = never got a bulk message (the default, so each batch goes to fresh customers). */
export type SentFilter = "new" | "sent" | "all";

/** Win-back: customers whose last completed bill is at least this many days old. */
export const WIN_BACK_DAY_OPTIONS = [30, 60, 90, 180] as const;

export interface VisitStats {
  lastSaleDate: string;
  daysQuiet: number;
  revenue: number;
}

/**
 * Customer Master customers for a bulk send, with who already got one and who has not come for
 * long. The computer's picker and the WhatsApp phone app's list both read this.
 */
export function useCustomerPick({
  organizationId,
  open,
  search,
  sentFilter,
  specialToday,
  quietDays,
}: {
  organizationId: string;
  open: boolean;
  search: string;
  sentFilter: SentFilter;
  specialToday: boolean;
  quietDays: number | null;
}) {
  // Same index and bill rules as Business Insights > Quiet Customers; loaded only once the filter is used.
  const visits = useQuery({
    queryKey: ["customer-segments", organizationId],
    queryFn: () => fetchCustomerSegmentIndex(organizationId),
    enabled: open && quietDays !== null,
    staleTime: 5 * 60 * 1000,
  });
  // Birthday / anniversary today. Quietly empty until the birthday SQL is run.
  const special = useQuery({
    queryKey: ["customer-special-days", organizationId],
    queryFn: () => fetchSpecialDayCustomers(organizationId),
    enabled: open,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const specialTodayPhones = useMemo(() => {
    const phones = new Set<string>();
    for (const d of upcomingSpecialDays(special.data ?? [], new Date(), 0)) {
      const phone = normalizeBulkPhone(d.customer.phone);
      if (phone) phones.add(phone);
    }
    return phones;
  }, [special.data]);
  const q = useQuery({
    queryKey: ["bulk-whatsapp-customer-contacts", organizationId],
    queryFn: () => fetchCustomerContacts(organizationId),
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });
  const campaigns = useBulkCampaigns(organizationId).data;
  // Changes whenever a campaign is added or sends more, so a just-finished batch shows as sent.
  const historyKey = campaigns
    ? `${campaigns.length}:${campaigns[0]?.id ?? ""}:${campaigns.reduce((n, c) => n + c.sent_count + c.failed_count, 0)}`
    : "";
  const history = useQuery({
    queryKey: ["bulk-whatsapp-sent-history", organizationId, historyKey],
    queryFn: async () => lastSendByPhone(await fetchSentHistory(campaigns!.map((c) => c.id)), campaigns!),
    enabled: open && Boolean(campaigns),
    staleTime: 60 * 1000,
  });
  const sentMap = history.data;

  const all = useMemo(() => q.data ?? [], [q.data]);
  /** Latest completed bill per number, across every customer row sharing that number. */
  const visitByPhone = useMemo(() => {
    const map = new Map<string, VisitStats>();
    const stats = visits.data?.stats;
    if (!stats) return map;
    const now = new Date();
    for (const c of all) {
      let last: string | null = null;
      let revenue = 0;
      for (const id of c.ids) {
        const st = stats[id];
        if (!st?.lastSaleDate) continue;
        const ymd = String(st.lastSaleDate).slice(0, 10);
        if (!last || ymd > last) last = ymd;
        revenue += Number(st.revenue || 0);
      }
      if (last) map.set(c.phone, { lastSaleDate: last, daysQuiet: daysSinceLastCompletedBill(last, now), revenue });
    }
    return map;
  }, [all, visits.data]);
  const sentCount = useMemo(() => (sentMap ? all.filter((c) => sentMap.has(c.phone)).length : 0), [all, sentMap]);
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    const digits = s.replace(/\D/g, "");
    const rows = all.filter(
      (c) =>
        (sentFilter === "all" || !sentMap || (sentFilter === "sent") === sentMap.has(c.phone)) &&
        (!specialToday || specialTodayPhones.has(c.phone)) &&
        (quietDays === null || (visitByPhone.get(c.phone)?.daysQuiet ?? -1) >= quietDays) &&
        (!s || (c.name ?? "").toLowerCase().includes(s) || (digits.length >= 3 && c.phone.includes(digits))),
    );
    // Win-back list: biggest spenders first, like Quiet Customers.
    return quietDays === null
      ? rows
      : [...rows].sort((a, b) => (visitByPhone.get(b.phone)?.revenue ?? 0) - (visitByPhone.get(a.phone)?.revenue ?? 0));
  }, [all, search, sentFilter, sentMap, specialToday, specialTodayPhones, quietDays, visitByPhone]);

  return { q, visits, history, campaigns, sentMap, all, sentCount, specialTodayPhones, visitByPhone, filtered };
}
