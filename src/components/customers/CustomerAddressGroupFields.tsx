import { useCustomerGroups } from "@/hooks/useCustomerGroups";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { INDIAN_STATE_NAMES, type CustomerAddressGroup } from "@/lib/customerAddressGroup";

/**
 * State / Pin code / Country boxes under the address, and the Customer Group box (type a new
 * group or pick one the shop already uses). Used by Customer Master and the bill's Add New Customer.
 */
export function CustomerAddressGroupFields({
  value,
  onChange,
  orgId,
  idPrefix = "cag",
  compact = false,
}: {
  value: CustomerAddressGroup;
  onChange: (next: CustomerAddressGroup) => void;
  orgId: string | null | undefined;
  idPrefix?: string;
  compact?: boolean;
}) {
  const { data: groups } = useCustomerGroups(orgId);
  const set = (key: keyof CustomerAddressGroup, v: string) => onChange({ ...value, [key]: v });
  const id = (key: string) => `${idPrefix}-${key}`;
  const labelCls = compact ? "text-xs" : undefined;
  const inputCls = compact ? "h-9" : undefined;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div>
        <Label htmlFor={id("state")} className={labelCls}>State</Label>
        <Input
          id={id("state")}
          list={id("state-list")}
          value={value.state}
          onChange={(e) => set("state", e.target.value)}
          placeholder="e.g. Maharashtra"
          maxLength={60}
          autoComplete="off"
          className={inputCls}
        />
        <datalist id={id("state-list")}>
          {INDIAN_STATE_NAMES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <div>
        <Label htmlFor={id("pincode")} className={labelCls}>Pin Code</Label>
        <Input
          id={id("pincode")}
          inputMode="numeric"
          value={value.pincode}
          onChange={(e) => set("pincode", e.target.value)}
          placeholder="e.g. 400001"
          maxLength={12}
          autoComplete="off"
          className={inputCls}
        />
      </div>
      <div>
        <Label htmlFor={id("country")} className={labelCls}>Country</Label>
        <Input
          id={id("country")}
          value={value.country}
          onChange={(e) => set("country", e.target.value)}
          placeholder="India"
          maxLength={60}
          className={inputCls}
        />
      </div>
      <div>
        <Label htmlFor={id("group")} className={labelCls}>Customer Group</Label>
        <Input
          id={id("group")}
          list={id("group-list")}
          value={value.customer_group}
          onChange={(e) => set("customer_group", e.target.value.toUpperCase())}
          placeholder="Area / route / type"
          maxLength={60}
          autoComplete="off"
          className={inputCls}
        />
        <datalist id={id("group-list")}>
          {(groups ?? []).map((g) => (
            <option key={g.name} value={g.name}>{`${g.count} customer${g.count === 1 ? "" : "s"}`}</option>
          ))}
        </datalist>
      </div>
    </div>
  );
}
