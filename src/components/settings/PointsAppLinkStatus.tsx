import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  customerAppLinkProblem,
  customerPageBaseDomain,
  customerPageLinkFailureMessage,
} from "@/utils/customerPageLink";

/**
 * Settings → Sale → Customer points: says whether the WhatsApp bill message carries the Bills &
 * Offers app link, and what to switch on when it does not. With points on, the link needs only
 * Customer page on (Settings → WhatsApp → Customer page) and the shop's web address.
 */
export function PointsAppLinkStatus({ organizationId }: { organizationId: string | null | undefined }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["points-app-link-status", organizationId],
    enabled: !!organizationId,
    staleTime: 60_000,
    queryFn: async () => {
      const [settingsRes, orgRes] = await Promise.all([
        supabase.from("customer_page_settings").select("enabled").eq("organization_id", organizationId!).maybeSingle(),
        supabase.from("organizations").select("public_subdomain").eq("id", organizationId!).maybeSingle(),
      ]);
      if (settingsRes.error) throw settingsRes.error;
      return {
        pageEnabled: settingsRes.data?.enabled === true,
        subdomain: (orgRes.data as { public_subdomain?: string | null } | null)?.public_subdomain ?? null,
      };
    },
  });
  if (!organizationId || isLoading || isError || !data) return null;

  const problem = customerAppLinkProblem({ baseDomain: customerPageBaseDomain(), ...data });
  if (!problem) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-emerald-700" data-testid="points-app-link-status" data-state="on">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        WhatsApp bill messages carry the Bills &amp; Offers app link, where the customer sees points and offers.
      </p>
    );
  }
  return (
    <p
      className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900"
      data-testid="points-app-link-status"
      data-state={problem}
    >
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        WhatsApp bill messages have no Bills &amp; Offers app link yet. {customerPageLinkFailureMessage({ ok: false, reason: problem })}
      </span>
    </p>
  );
}
