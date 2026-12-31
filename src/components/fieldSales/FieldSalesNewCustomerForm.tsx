import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSettings } from "@/hooks/useSettings";
import { useFieldSalesAccess } from "@/hooks/useFieldSalesAccess";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
import { normalizePhoneNumber } from "@/utils/excelImportUtils";
import { assertNoCustomerDuplicate, findExistingCustomerByNameOrPhone } from "@/utils/customerUtils";
import { FIELD_SALES_CUSTOMER_SCOPE_QUERY_KEY, readFieldSalesOwnCustomersOnly } from "@/lib/fieldSalesCustomerScope";
import { SALESMAN_CUSTOMER_LIST_QUERY_KEY } from "@/utils/salesmanCustomerList";
import { splitCustomerSearchText } from "@/utils/fieldSalesNewCustomer";

export interface FieldSalesNewCustomer {
  id: string;
  customer_name: string;
  phone: string | null;
  address: string | null;
  opening_balance: number | null;
}

/**
 * Field Sales app: add a new customer from the phone (name, mobile, area/address, GST no.).
 * Same duplicate check as Customer Master. With "Salesmen see only their own customers" on, the
 * customer is assigned to the salesman who adds it.
 */
export function FieldSalesNewCustomerForm({
  initialText = "",
  onCreated,
  onCancel,
}: {
  initialText?: string;
  onCreated: (customer: FieldSalesNewCustomer) => void;
  onCancel: () => void;
}) {
  const { currentOrganization } = useOrganization();
  const { data: settingsData } = useSettings();
  const { employeeId } = useFieldSalesAccess();
  const queryClient = useQueryClient();
  const start = splitCustomerSearchText(initialText);
  const [name, setName] = useState(start.name);
  const [phone, setPhone] = useState(start.phone);
  const [address, setAddress] = useState("");
  const [gst, setGst] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (saving) return;
    setError(null);
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    if (!name.trim()) return setError("Enter the customer name.");
    const phoneError = mobileNumberError(phone);
    if (phoneError) return setError(phoneError);
    setSaving(true);
    try {
      const normalizedPhone = phone.trim() ? normalizePhoneNumber(phone) : null;
      assertNoCustomerDuplicate(await findExistingCustomerByNameOrPhone(orgId, { customer_name: name, phone }));
      const ownCustomers = readFieldSalesOwnCustomersOnly(
        (settingsData as { sale_settings?: unknown } | null)?.sale_settings,
      );
      const row: Record<string, unknown> = {
        organization_id: orgId,
        customer_name: name.trim().toUpperCase(),
        phone: normalizedPhone || null,
        address: address.trim() || null,
        gst_number: gst.trim().toUpperCase() || null,
        opening_balance: 0,
        ...(ownCustomers && employeeId ? { salesman_employee_id: employeeId } : {}),
      };
      const { data, error: insertError } = await supabase
        .from("customers")
        .insert([row as never])
        .select("id, customer_name, phone, address, opening_balance")
        .single();
      if (insertError) throw insertError;
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: [SALESMAN_CUSTOMER_LIST_QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: [FIELD_SALES_CUSTOMER_SCOPE_QUERY_KEY] });
      toast.success(`${data.customer_name} added`);
      onCreated(data as FieldSalesNewCustomer);
    } catch (e) {
      setError(e instanceof Error ? e.message : String((e as { message?: string })?.message || "Could not add customer"));
    } finally {
      setSaving(false);
    }
  };

  const input =
    "h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-200";
  const label = "mb-1 block px-1 text-xs font-semibold text-slate-600";

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      data-testid="fs-new-customer-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-3">
        <div>
          <label className={label} htmlFor="fs-nc-name">Customer / shop name *</label>
          <input id="fs-nc-name" className={input} value={name} onChange={(e) => setName(e.target.value)} autoFocus={!start.phone} autoCapitalize="characters" />
        </div>
        <div>
          <label className={label} htmlFor="fs-nc-phone">Mobile number</label>
          <input id="fs-nc-phone" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoFocus={!!start.phone} />
        </div>
        <div>
          <label className={label} htmlFor="fs-nc-address">Address / area</label>
          <textarea id="fs-nc-address" className={`${input} h-20 py-2.5`} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div>
          <label className={label} htmlFor="fs-nc-gst">GST number</label>
          <input id="fs-nc-gst" className={input} value={gst} onChange={(e) => setGst(e.target.value)} autoCapitalize="characters" />
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600" data-testid="fs-new-customer-error">{error}</p>}
      </div>
      <div className="flex shrink-0 gap-2 border-t border-slate-100 px-4 py-3">
        <button type="button" onClick={onCancel} className="h-12 flex-1 rounded-2xl border border-slate-200 text-sm font-semibold text-slate-700 active:bg-slate-100">
          Back
        </button>
        <button
          type="submit"
          disabled={saving}
          className="h-12 flex-[2] rounded-2xl bg-orange-500 text-sm font-bold text-white active:bg-orange-600 disabled:opacity-60"
          data-testid="fs-new-customer-save"
        >
          {saving ? "Saving…" : "Save customer"}
        </button>
      </div>
    </form>
  );
}
