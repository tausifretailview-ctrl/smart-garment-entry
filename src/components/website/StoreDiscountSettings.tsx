import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgePercent } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import {
  STOREFRONT_DISCOUNT_DEFAULT,
  STOREFRONT_DISCOUNT_MAX_PERCENT,
  storefrontDiscountedPrice,
  storefrontDiscountLabel,
  type StorefrontDiscountSetting,
  type StorefrontDiscountType,
} from "@/lib/storefrontDiscount";
import { loadStorefrontDiscount, saveStorefrontDiscount } from "@/lib/storefrontThemeIo";

const EXAMPLE_PRICE = 1000;

/**
 * Website → Theme: "Discount on all products". A percentage or a flat ₹ amount taken off every
 * website price; the store shows the old price struck through. Billing and stock are not touched.
 */
export function StoreDiscountSettings({ orgId }: { orgId?: string }) {
  const queryClient = useQueryClient();
  const key = ["website_discount", orgId];
  const query = useQuery({
    queryKey: key,
    enabled: !!orgId,
    staleTime: STALE_SETTINGS,
    queryFn: () => loadStorefrontDiscount(orgId!),
  });
  const saved = query.data ?? STOREFRONT_DISCOUNT_DEFAULT;
  const [type, setType] = useState<StorefrontDiscountType>(saved.type);
  const [value, setValue] = useState(saved.value > 0 ? String(saved.value) : "");

  useEffect(() => {
    if (!query.data) return;
    setType(query.data.type);
    setValue(query.data.value > 0 ? String(query.data.value) : "");
  }, [query.data]);

  const amount = Number(value);
  const valueOk = value.trim() !== "" && Number.isFinite(amount) && amount > 0 && (type === "amount" || amount <= STOREFRONT_DISCOUNT_MAX_PERCENT);
  const dirty = type !== saved.type || (valueOk ? amount : 0) !== saved.value;

  const save = useMutation({
    mutationFn: async (next: StorefrontDiscountSetting) => {
      await saveStorefrontDiscount(orgId!, next);
      return next;
    },
    onSuccess: (next) => {
      queryClient.setQueryData<StorefrontDiscountSetting>(key, next);
      toast.success(
        next.enabled
          ? `${storefrontDiscountLabel(next)} on all website products. Reload the store to see it.`
          : "Website discount switched off.",
      );
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : "Could not save the discount"),
  });

  const saveWith = (enabled: boolean) => {
    if (enabled && !valueOk) {
      toast.error(type === "percent" ? `Enter a discount between 1 and ${STOREFRONT_DISCOUNT_MAX_PERCENT}%` : "Enter the discount in rupees");
      return;
    }
    save.mutate({ enabled, type, value: valueOk ? amount : 0 });
  };

  const example = valueOk ? storefrontDiscountedPrice(EXAMPLE_PRICE, { type, value: amount }) : null;
  const busy = !orgId || !query.isSuccess || save.isPending;

  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-t border-slate-200 pt-4" data-testid="store-discount-setting">
      <div className="flex max-w-2xl items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
          <BadgePercent className="h-[18px] w-[18px]" />
        </span>
        <div className="space-y-2">
          <div>
            <label htmlFor="store-discount-enabled" className="text-sm font-semibold text-slate-900">
              Discount on all products
            </label>
            <p className="text-sm text-muted-foreground">
              Take a percentage or a flat amount off every product on the website. The store shows the old price struck
              through and the new price; the bag and WhatsApp order use the new price. Bills and stock are not changed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-200 p-0.5" role="group" aria-label="Discount type">
              {(["percent", "amount"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`rounded px-3 py-1 text-sm font-semibold ${type === t ? "bg-slate-900 text-white" : "text-slate-600"}`}
                  aria-pressed={type === t}
                  data-testid={`store-discount-type-${t}`}
                  disabled={busy}
                  onClick={() => setType(t)}
                >
                  {t === "percent" ? "% off" : "₹ off"}
                </button>
              ))}
            </div>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={type === "percent" ? STOREFRONT_DISCOUNT_MAX_PERCENT : undefined}
              step="any"
              className="h-9 w-28"
              placeholder={type === "percent" ? "e.g. 10" : "e.g. 300"}
              value={value}
              disabled={busy}
              onChange={(e) => setValue(e.target.value)}
              aria-label={type === "percent" ? "Discount percent" : "Discount in rupees"}
              data-testid="store-discount-value"
            />
            <span className="text-sm text-slate-600">{type === "percent" ? "%" : "₹"}</span>
            {saved.enabled && dirty ? (
              <Button type="button" size="sm" disabled={busy} onClick={() => saveWith(true)} data-testid="store-discount-save">
                Save discount
              </Button>
            ) : null}
          </div>
          {example != null ? (
            <p className="text-xs text-muted-foreground" data-testid="store-discount-example">
              Example: a ₹{EXAMPLE_PRICE.toLocaleString("en-IN")} product shows <s>₹{EXAMPLE_PRICE.toLocaleString("en-IN")}</s> ₹
              {example.toLocaleString("en-IN")}
              {type === "amount" ? ". A product priced at or below the discount keeps its own price." : "."}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-slate-600">{saved.enabled ? "Enabled" : "Disabled"}</span>
        <Switch
          id="store-discount-enabled"
          checked={saved.enabled}
          disabled={busy}
          onCheckedChange={(next) => saveWith(next)}
          aria-label="Discount on all products"
        />
      </div>
    </div>
  );
}
