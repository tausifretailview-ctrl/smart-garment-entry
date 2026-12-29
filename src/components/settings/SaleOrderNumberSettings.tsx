import { Hash } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SettingsField, SettingsGrid, SettingsSection } from "@/components/settings/settingsLayout";
import { previewSaleOrderNumber } from "@/utils/saleOrderNumber";

type Patch = { sale_order_numbering_format?: string; sale_order_series_start?: string };

/** Settings → Sale → Sale Order number. The number itself is given by the database (SQL 236). */
export function SaleOrderNumberSettings({
  format,
  start,
  onChange,
}: {
  format?: string;
  start?: string;
  onChange: (patch: Patch) => void;
}) {
  return (
    <SettingsSection
      title="Sale Order number"
      subtitle="Format and first number for new Sale Orders (office, Field Sales and Leads app)"
      icon={Hash}
      tone="violet"
    >
      <SettingsGrid cols={2}>
        <SettingsField
          label="Sale Order Number Format"
          htmlFor="sale_order_numbering_format"
          help="{N} = order number, {####} = with zeros (0001), {FY} = financial year (26-27), {YYYY} = year, {MM} = month. Type only {N} for plain 1, 2, 3. Leave empty for SO/26-27/1."
        >
          <Input
            id="sale_order_numbering_format"
            value={format || ""}
            onChange={(e) => onChange({ sale_order_numbering_format: e.target.value })}
            placeholder="Default: SO/{FY}/{N}"
          />
        </SettingsField>
        <SettingsField
          label="Sale Order Start From"
          htmlFor="sale_order_series_start"
          help="The first order number, e.g. 1 or 500. If orders are already saved in this format, the next one follows the highest. To begin again from 1, change the format too."
        >
          <Input
            id="sale_order_series_start"
            value={start || ""}
            onChange={(e) => onChange({ sale_order_series_start: e.target.value })}
            placeholder="1"
          />
        </SettingsField>
      </SettingsGrid>
      <p className="px-4 pb-3 text-sm text-muted-foreground" data-testid="sale-order-number-preview">
        First number in this format:{" "}
        <span className="font-mono font-semibold text-foreground">{previewSaleOrderNumber(format, start)}</span>
      </p>
    </SettingsSection>
  );
}
