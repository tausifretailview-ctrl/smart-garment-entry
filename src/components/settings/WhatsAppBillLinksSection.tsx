import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Facebook, Globe, Instagram, Link2, Loader2, Save, Star, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SettingsField, SettingsSection } from "@/components/settings/settingsLayout";
import {
  billLinkPreviewLines,
  billLinkProblem,
  linksMissingFromBoxes,
  type BillLinkKey,
  type BillLinks,
} from "@/lib/whatsappBillLinks";

const FIELDS: Array<{ key: BillLinkKey; label: string; icon: LucideIcon; iconClass: string; placeholder: string; wide?: boolean }> = [
  { key: "instagram_link", label: "Instagram", icon: Instagram, iconClass: "text-pink-600", placeholder: "https://instagram.com/yourstore or @yourstore" },
  { key: "facebook_link", label: "Facebook", icon: Facebook, iconClass: "text-blue-600", placeholder: "https://facebook.com/yourstore" },
  { key: "website_link", label: "Website", icon: Globe, iconClass: "text-slate-600", placeholder: "https://yourstore.com" },
  { key: "google_review_link", label: "Google Review", icon: Star, iconClass: "text-amber-500", placeholder: "https://g.page/r/xxxx/review" },
  { key: "whatsapp_group_link", label: "WhatsApp Group", icon: Users, iconClass: "text-emerald-600", placeholder: "https://chat.whatsapp.com/xxxx", wide: true },
];

/**
 * Settings > WhatsApp > "Links on WhatsApp bills": the five links put under every WhatsApp bill,
 * two per row with icons, a warning under a box that holds the wrong kind of link, and a preview
 * of exactly what the customer gets. Saved by the page's Save Settings (onSave).
 */
export function WhatsAppBillLinksSection({
  orgId,
  links,
  ready,
  saving,
  onChange,
  onFillMissing,
  onSave,
}: {
  orgId: string | undefined;
  links: BillLinks;
  /** The shop's settings are loaded into the form. */
  ready: boolean;
  saving: boolean;
  onChange: (key: BillLinkKey, value: string) => void;
  onFillMissing: (links: BillLinks) => void;
  onSave: () => void;
}) {
  // Older links saved only on the WhatsApp settings row still go out under bills; show them in the
  // empty boxes so the page shows what is really sent (Save then keeps both places the same).
  const { data: socialLinks, isSuccess } = useQuery({
    queryKey: ["whatsapp-social-links", orgId],
    queryFn: async () => {
      const { data } = await supabase
        .from("whatsapp_api_settings")
        .select("social_links")
        .eq("organization_id", orgId!)
        .maybeSingle();
      return (data as { social_links?: unknown } | null)?.social_links ?? null;
    },
    enabled: !!orgId,
  });
  const filledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !isSuccess || !orgId || filledFor.current === orgId) return;
    filledFor.current = orgId;
    const missing = linksMissingFromBoxes(links, socialLinks);
    if (Object.keys(missing).length > 0) onFillMissing(missing);
    // Once per shop, after both reads are in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isSuccess, orgId, socialLinks]);

  const preview = billLinkPreviewLines(links);

  return (
    <SettingsSection
      title="Links on WhatsApp bills"
      subtitle="Filled links are added at the end of every WhatsApp bill message"
      icon={Link2}
      tone="sky"
      action={
        <Button type="button" size="sm" onClick={onSave} disabled={saving || !ready} className="h-8 gap-1.5">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save links
        </Button>
      }
    >
      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
          {FIELDS.map((f) => {
            const value = links[f.key] ?? "";
            const problem = billLinkProblem(f.key, value);
            const Icon = f.icon;
            return (
              <SettingsField
                key={f.key}
                label={`${f.label} Link`}
                htmlFor={f.key}
                span={f.wide ? 2 : undefined}
                help={
                  problem ? (
                    <span className="flex items-start gap-1 text-amber-700" data-testid={`${f.key}-problem`}>
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {problem}
                    </span>
                  ) : undefined
                }
              >
                <div className="relative">
                  <Icon className={cn("pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2", f.iconClass)} />
                  <Input
                    id={f.key}
                    value={value}
                    onChange={(e) => onChange(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    className={cn("no-uppercase pl-9", problem && "border-amber-400 focus-visible:ring-amber-400")}
                    title={value || undefined}
                  />
                </div>
              </SettingsField>
            );
          })}
        </div>

        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3" data-testid="bill-links-preview">
          <p className="text-xs font-semibold text-emerald-900">Customer sees at the end of each WhatsApp bill</p>
          {preview.length > 0 ? (
            <div className="mt-2 space-y-1 rounded-md bg-white p-2.5 text-xs leading-relaxed text-slate-800 shadow-sm">
              {preview.map((line) => (
                <p key={line} className="break-all">
                  {line}
                </p>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No links filled, so nothing is added under bills.</p>
          )}
          <p className="mt-2 text-[11px] leading-snug text-emerald-800/80">
            Goes with Sale Bill and POS bills sent on WhatsApp. A link already printed by your message template is not
            added twice. Click Save links after changing.
          </p>
        </div>
      </div>
    </SettingsSection>
  );
}
