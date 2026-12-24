import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import { loadStorePoliciesAreLive, loadStorefrontPolicies, saveStorefrontPolicies } from "@/lib/storefrontThemeIo";
import {
  DEFAULT_STOREFRONT_POLICIES,
  POLICY_IDS,
  POLICY_TITLES,
  cleanPolicyRules,
  policyBlocksToText,
  standardPolicyBlocks,
  storefrontPoliciesShown,
  type PolicyId,
  type StorefrontPolicies,
  type StorefrontPolicyRules,
} from "@/lib/storefrontPolicies";

/** Rules are typed as text, so a half-typed number does not jump back while typing. */
type RuleTexts = Record<keyof StorefrontPolicyRules, string>;

function toTexts(rules: StorefrontPolicyRules): RuleTexts {
  return Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, String(v)])) as RuleTexts;
}

/**
 * Website → Policies: the five pages payment gateways (Razorpay, PhonePe) check. Every store has
 * them with standard text; the shop changes the rules here or writes a page itself.
 */
export function StorePoliciesSettings({
  orgId,
  orgSlug,
  storeUrl,
  customDomain,
  shopName,
  address,
  whatsapp,
}: {
  orgId?: string;
  orgSlug?: string;
  storeUrl: string;
  customDomain?: string | null;
  shopName: string;
  address?: string | null;
  whatsapp?: string | null;
}) {
  const queryClient = useQueryClient();
  const key = ["website_policies", orgId];
  const query = useQuery({
    queryKey: key,
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStorefrontPolicies(orgId!),
  });
  const liveQuery = useQuery({
    queryKey: ["website_policies_live", orgSlug],
    enabled: !!orgSlug,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStorePoliciesAreLive(orgSlug!),
  });

  const [rules, setRules] = useState<RuleTexts>(toTexts(DEFAULT_STOREFRONT_POLICIES.rules));
  const [custom, setCustom] = useState<Record<PolicyId, string>>(DEFAULT_STOREFRONT_POLICIES.custom);
  const [openPage, setOpenPage] = useState<PolicyId | null>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setEnabled(storefrontPoliciesShown(query.data, orgSlug));
    setRules(toTexts(query.data.rules));
    setCustom(query.data.custom);
  }, [query.data, orgSlug]);

  const cleanRules = useMemo(() => cleanPolicyRules(rules), [rules]);
  const facts = { shopName, address, whatsapp, websiteUrl: customDomain ? `https://${customDomain}` : storeUrl };

  const save = useMutation({
    mutationFn: async () => {
      const next: StorefrontPolicies = { enabled, rules: cleanRules, custom };
      await saveStorefrontPolicies(orgId!, next);
      return next;
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(key, saved);
      toast.success("Policy pages saved. The website shows them within about a minute.");
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : "Could not save"),
  });

  const base = customDomain ? `https://${customDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "")}` : storeUrl.replace(/\/+$/, "");
  const linkFor = (id: PolicyId) => `${base}/policy/${id}`;
  const copyAll = async () => {
    const text = POLICY_IDS.map((id) => `${POLICY_TITLES[id]}: ${linkFor(id)}`).join("\n");
    await navigator.clipboard.writeText(text);
    toast.success("Policy links copied");
  };

  const field = (name: keyof StorefrontPolicyRules, label: string, hint?: string, placeholder?: string) => (
    <div className="space-y-1">
      <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500" htmlFor={`pol-${name}`}>
        {label}
      </Label>
      <Input
        id={`pol-${name}`}
        className="h-9 text-sm no-uppercase"
        value={rules[name]}
        placeholder={placeholder}
        onChange={(e) => setRules({ ...rules, [name]: e.target.value })}
      />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );

  return (
    <div className="max-w-3xl space-y-5 p-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">Show policy pages on my website</p>
          <p className="text-xs text-muted-foreground">
            Adds the five pages below and their links in the website footer. Check your rules first: customers rely on them.
          </p>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Show policy pages on my website" />
      </div>
      <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-sm">
        <p className="font-semibold text-slate-900">Links for Razorpay / PhonePe</p>
        {!enabled ? <p className="text-xs text-amber-700">Switch on and save first; until then these links open your shop home page.</p> : null}
        <p className="text-xs text-muted-foreground">
          These pages are in your website footer. Paste these links where the payment gateway asks for policy pages.
        </p>
        <ul className="mt-2 space-y-1">
          {POLICY_IDS.map((id) => (
            <li key={id} className="flex flex-wrap items-center gap-2">
              <span className="w-48 shrink-0 text-slate-700">{POLICY_TITLES[id]}</span>
              <a className="break-all text-blue-700 hover:underline" href={linkFor(id)} target="_blank" rel="noreferrer">
                {linkFor(id)}
              </a>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </li>
          ))}
        </ul>
        <Button type="button" size="sm" variant="outline" className="mt-2 h-8 bg-white" onClick={copyAll}>
          <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy all links
        </Button>
        {liveQuery.data === false ? (
          <p className="mt-2 text-xs text-amber-700">
            Your changes here (and the switch above) reach the website only after the database update (SQL 219) is
            run. Until then the website keeps its current setting with the standard rules.
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Your shop's rules</h3>
        <p className="text-xs text-muted-foreground">
          The standard pages are written from these. Leave a box as it is to keep the standard rule.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("email", "Customer care email", "Gateways usually ask for an email on the Contact page.", "care@yourshop.in")}
          {field("phone", "Customer care phone", "Empty = your website WhatsApp number.", "+91 98XXX XXXXX")}
          {field("hours", "Shop hours")}
          {field("city", "City for legal disputes", "Empty = the city in your address.")}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500" htmlFor="pol-return_days">
              Return / exchange within (days)
            </Label>
            <Input
              id="pol-return_days"
              type="number"
              min={0}
              max={90}
              className="h-9 text-sm"
              value={rules.return_days}
              onChange={(e) => setRules({ ...rules, return_days: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">0 = no returns or exchanges (only damaged or wrong items).</p>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Size / choice returns get</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={cleanRules.return_type === "refund" ? "default" : "outline"}
                onClick={() => setRules({ ...rules, return_type: "refund" })}
              >
                Money back or exchange
              </Button>
              <Button
                type="button"
                size="sm"
                variant={cleanRules.return_type === "exchange" ? "default" : "outline"}
                onClick={() => setRules({ ...rules, return_type: "exchange" })}
              >
                Exchange / credit only
              </Button>
            </div>
          </div>
          {field("refund_days", "Refund reaches customer within (working days)")}
          {field("dispatch_days", "Order dispatched within (working days)")}
          {field("delivery_time", "Delivery time after dispatch")}
          {field("ship_to", "Where you deliver")}
        </div>
        {field("shipping_charge", "Delivery charge", "Example: Free delivery all over India. / ₹100 per order, free above ₹2,999.")}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">Pages</h3>
        <p className="text-xs text-muted-foreground">
          Open a page to read it. To write a page yourself, press “Write my own”: lines starting with # are headings, lines
          starting with - are points. Empty the box to go back to the standard text.
        </p>
        {POLICY_IDS.map((id) => {
          const own = custom[id].trim().length > 0;
          const open = openPage === id;
          return (
            <div key={id} className="rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="text-sm font-medium text-slate-900">
                  {POLICY_TITLES[id]}{" "}
                  <span className={own ? "text-xs text-blue-700" : "text-xs text-muted-foreground"}>
                    {own ? "· your own text" : "· standard text"}
                  </span>
                </div>
                <div className="flex gap-2">
                  {!own ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => {
                        setCustom({ ...custom, [id]: policyBlocksToText(standardPolicyBlocks(id, cleanRules, facts)) });
                        setOpenPage(id);
                      }}
                    >
                      Write my own
                    </Button>
                  ) : (
                    <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setCustom({ ...custom, [id]: "" })}>
                      Use standard text
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setOpenPage(open ? null : id)}>
                    {open ? "Close" : "Open"}
                  </Button>
                </div>
              </div>
              {open ? (
                <div className="border-t border-slate-200 p-3">
                  {own ? (
                    <Textarea
                      rows={14}
                      className="no-uppercase text-sm"
                      value={custom[id]}
                      onChange={(e) => setCustom({ ...custom, [id]: e.target.value })}
                    />
                  ) : (
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-slate-700">
                      {policyBlocksToText(standardPolicyBlocks(id, cleanRules, facts))}
                    </pre>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <Button type="button" size="sm" disabled={!orgId || !query.isSuccess || save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? "Saving…" : "Save policy pages"}
      </Button>
    </div>
  );
}
