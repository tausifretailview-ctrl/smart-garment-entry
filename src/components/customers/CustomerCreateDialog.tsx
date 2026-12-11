import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/hooks/useSettings";
import { useToast } from "@/hooks/use-toast";
import { useDashboardInvalidation } from "@/hooks/useDashboardInvalidation";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerPhoneLookupInput, type CustomerPhoneLookupRow } from "@/components/CustomerPhoneLookupInput";
import { CustomerPrintDetailsFields } from "@/components/customers/CustomerPrintDetailsFields";
import { CustomerShippingAddressesEditor } from "@/components/CustomerShippingAddressesEditor";
import {
  CustomerCreditTermsFields,
  EMPTY_CREDIT_TERMS_FORM,
  type CustomerCreditTermsForm,
} from "@/components/customers/CustomerCreditTermsFields";
import { CustomerSalesmanSelect, customerSalesmanPatch } from "@/components/customers/CustomerSalesmanSelect";
import { TransporterSelect } from "@/components/transport/TransporterSelect";
import { customerTransporterPatch, transporterInvoiceText } from "@/lib/data/transporters";
import {
  EMPTY_PRINT_DETAILS,
  customerPrintDetailsPatch,
  type CustomerPrintDetails,
} from "@/lib/customerPrintDetails";
import { readFieldSalesOwnCustomersOnly } from "@/lib/fieldSalesCustomerScope";
import { normalizePhoneNumber } from "@/utils/excelImportUtils";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
import { assertNoCustomerDuplicate, findExistingCustomerByNameOrPhone } from "@/utils/customerUtils";
import { customerFssaiPatch } from "@/utils/fssai";
import { parseCustomerCreditTermsInput } from "@/utils/industrialMode";
import { isMissingSpecialDayColumnError, toDateInputValue } from "@/utils/customerSpecialDays";
import {
  type CustomerShippingAddress,
  cleanCustomerShippingAddresses,
  isMissingShippingAddressesColumnError,
  saveCustomerShippingAddresses,
} from "@/utils/customerShippingAddresses";
import { invalidateCustomerPointsRelatedQueries } from "@/utils/customerPointsQueryInvalidation";

const EMPTY_FORM = {
  customer_name: "",
  phone: "",
  email: "",
  address: "",
  gst_number: "",
  fssai_number: "",
  opening_balance: "",
  discount_percent: "",
  transport_details: "",
  transporter_id: "",
  portal_enabled: false,
  points_balance: "",
  birthday: "",
  anniversary: "",
};

function parsePointsInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Math.floor(Number(trimmed));
  if (!Number.isFinite(n) || n < 0) throw new Error("Points must be a whole number of 0 or more");
  return n;
}

/**
 * "Add New Customer" from a bill: the same fields and save rules as Masters → Customer Master's
 * create form, laid out in columns so it fits on one screen.
 */
export function CustomerCreateDialog({
  open,
  onOpenChange,
  initialValues,
  onCreated,
  onExistingCustomerSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Prefill (e.g. what was typed in the customer search). Applied each time the dialog opens. */
  initialValues?: { customer_name?: string; phone?: string };
  /** The new customer row, read back after it is saved. */
  onCreated: (customer: any) => void;
  /** Picked an already registered customer from the mobile number lookup. */
  onExistingCustomerSelect: (customer: CustomerPhoneLookupRow) => void;
}) {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { invalidateCustomers } = useDashboardInvalidation();
  const industrialMode = useIndustrialMode();
  const { data: orgSettings } = useSettings();
  const saleSettings = (orgSettings as { sale_settings?: any } | null)?.sale_settings;
  const ownCustomersRule = readFieldSalesOwnCustomersOnly(saleSettings);
  const enablePointsSystem = !!saleSettings?.enable_points_system;
  const allowManualPoints = enablePointsSystem && saleSettings?.allow_manual_points_edit === true;

  const [formData, setFormData] = useState(EMPTY_FORM);
  const [printDetails, setPrintDetails] = useState<CustomerPrintDetails>(EMPTY_PRINT_DETAILS);
  const [shippingAddresses, setShippingAddresses] = useState<CustomerShippingAddress[]>([]);
  const [creditTermsForm, setCreditTermsForm] = useState<CustomerCreditTermsForm>(EMPTY_CREDIT_TERMS_FORM);
  const [salesmanId, setSalesmanId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const reset = () => {
    setFormData(EMPTY_FORM);
    setPrintDetails(EMPTY_PRINT_DETAILS);
    setShippingAddresses([]);
    setCreditTermsForm(EMPTY_CREDIT_TERMS_FORM);
    setSalesmanId("");
    setFormKey((k) => k + 1);
  };

  useEffect(() => {
    if (!open) return;
    reset();
    setFormData({
      ...EMPTY_FORM,
      customer_name: initialValues?.customer_name ?? "",
      phone: initialValues?.phone ?? "",
    });
    // Only on open: later prop changes must not wipe what the user typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) =>
    setFormData((prev) => ({ ...prev, [key]: value }));

  const pickTransporter = (
    transporterId: string,
    transporter: { transporter_name: string; phone: string | null; transporter_gstin: string | null } | null,
  ) => {
    setFormData((prev) => ({
      ...prev,
      transporter_id: transporterId,
      transport_details: transporter ? transporterInvoiceText(transporter) : prev.transport_details,
    }));
  };

  /** Second-step saves (like Customer Master) so shops without the newer SQL still save customers. */
  const saveExtras = async (orgId: string, customerId: string, creditTerms: ReturnType<typeof parseCustomerCreditTermsInput> | null) => {
    const days: { birthday?: string | null; anniversary?: string | null } = {};
    const birthday = toDateInputValue(formData.birthday);
    const anniversary = toDateInputValue(formData.anniversary);
    if (birthday) days.birthday = birthday;
    if (anniversary) days.anniversary = anniversary;
    if (Object.keys(days).length > 0) {
      const { error } = await supabase.from("customers").update(days).eq("id", customerId).eq("organization_id", orgId);
      if (error) {
        toast({
          title: "Birthday / anniversary not saved",
          description: isMissingSpecialDayColumnError(error)
            ? "Run the birthday SQL first. The rest of the customer was saved."
            : error.message,
          variant: "destructive",
        });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["customer-special-days"] });
      }
    }

    const addresses = cleanCustomerShippingAddresses(shippingAddresses);
    if (addresses.length > 0) {
      const { error } = await saveCustomerShippingAddresses(orgId, customerId, addresses);
      if (error) {
        toast({
          title: "Shipping addresses not saved",
          description: isMissingShippingAddressesColumnError(error)
            ? "Run the shipping addresses SQL first. The rest of the customer was saved."
            : error.message,
          variant: "destructive",
        });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["customer-shipping-addresses"] });
      }
    }

    if (creditTerms) {
      const { error } = await supabase
        .from("customers" as any)
        .update(creditTerms)
        .eq("id", customerId)
        .eq("organization_id", orgId);
      if (error) {
        toast({ title: "Credit terms not saved", description: error.message, variant: "destructive" });
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const orgId = currentOrganization?.id;
      if (!orgId) throw new Error("No organization selected");
      const data = formData;
      if (!data.customer_name.trim() && !data.phone.trim()) throw new Error("Either customer name or phone number is required");
      const phoneError = mobileNumberError(data.phone);
      if (phoneError) throw new Error(phoneError);
      const normalizedPhone = data.phone.trim() ? normalizePhoneNumber(data.phone) : null;

      const duplicateCheck = await findExistingCustomerByNameOrPhone(orgId, {
        customer_name: data.customer_name,
        phone: data.phone,
      });
      assertNoCustomerDuplicate(duplicateCheck);

      const pointsBalance = allowManualPoints ? parsePointsInput(data.points_balance) : 0;
      const creditTerms = industrialMode.enabled ? parseCustomerCreditTermsInput(creditTermsForm) : null;

      const customerData: any = {
        customer_name: (data.customer_name.trim() || normalizedPhone || "WALK-IN").toUpperCase(),
        phone: normalizedPhone || null,
        email: data.email || null,
        address: data.address || null,
        gst_number: data.gst_number || null,
        opening_balance: data.opening_balance ? parseFloat(data.opening_balance) : 0,
        discount_percent: data.discount_percent ? parseFloat(data.discount_percent) : 0,
        transport_details: data.transport_details || null,
        portal_enabled: data.portal_enabled || false,
        organization_id: orgId,
        ...customerFssaiPatch(data.fssai_number),
        ...customerTransporterPatch(data.transporter_id),
        ...(ownCustomersRule ? customerSalesmanPatch(salesmanId) : {}),
        ...customerPrintDetailsPatch(printDetails),
      };
      if (enablePointsSystem) customerData.points_balance = pointsBalance;

      const { data: inserted, error } = await supabase.from("customers").insert([customerData]).select().single();
      if (error) throw error;

      await saveExtras(orgId, inserted.id, creditTerms);

      if (enablePointsSystem && pointsBalance > 0) {
        const { error: historyError } = await supabase.from("customer_points_history").insert({
          organization_id: orgId,
          customer_id: inserted.id,
          transaction_type: "adjusted",
          points: pointsBalance,
          description: "Opening points balance (Customer Master)",
          created_by: user?.id,
        });
        if (historyError) throw historyError;
        invalidateCustomerPointsRelatedQueries(queryClient, { organizationId: orgId });
      }

      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-locations"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-segments"] });
      void queryClient.invalidateQueries({ queryKey: ["customers-count"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-segment-counts"] });
      invalidateCustomers(orgId);

      toast({ title: "Customer Created", description: `${inserted.customer_name} has been added successfully` });
      onCreated(inserted);
      reset();
      onOpenChange(false);
    } catch (error: any) {
      toast({ variant: "destructive", title: "Error creating customer", description: error?.message || "Failed to create customer" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="w-[96vw] sm:max-w-5xl max-h-[92dvh] overflow-y-auto gap-3 p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>Add New Customer</DialogTitle>
        </DialogHeader>
        <form key={formKey} onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <Label htmlFor="cc-phone" className="text-xs">Mobile Number</Label>
              <CustomerPhoneLookupInput
                name="phone"
                value={formData.phone}
                onChange={(v) => set("phone", v)}
                autoFocus
                className="h-9"
                onExistingCustomerSelect={(customer) => {
                  reset();
                  onExistingCustomerSelect(customer);
                }}
              />
            </div>
            <div>
              <Label htmlFor="cc-customer_name" className="text-xs">Customer Name</Label>
              <Input id="cc-customer_name" value={formData.customer_name} onChange={(e) => set("customer_name", e.target.value)} placeholder="Enter customer name (optional)" className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-email" className="text-xs">Email</Label>
              <Input id="cc-email" type="email" value={formData.email} onChange={(e) => set("email", e.target.value)} placeholder="Enter email address" className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-gst_number" className="text-xs">GST Number</Label>
              <Input id="cc-gst_number" value={formData.gst_number} onChange={(e) => set("gst_number", e.target.value)} placeholder="Enter GST number" className="h-9" />
            </div>
          </div>

          <div>
            <Label htmlFor="cc-address" className="text-xs">Address</Label>
            <Textarea id="cc-address" value={formData.address} onChange={(e) => set("address", e.target.value)} className="min-h-[56px]" />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <Label htmlFor="cc-birthday" className="text-xs">Birthday</Label>
              <Input id="cc-birthday" type="date" value={formData.birthday} onChange={(e) => set("birthday", e.target.value)} className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-anniversary" className="text-xs">Anniversary</Label>
              <Input id="cc-anniversary" type="date" value={formData.anniversary} onChange={(e) => set("anniversary", e.target.value)} className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-opening_balance" className="text-xs">Opening Balance (₹)</Label>
              <Input id="cc-opening_balance" type="number" step="0.01" value={formData.opening_balance} onChange={(e) => set("opening_balance", e.target.value)} placeholder="Positive = Receivable" className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-discount_percent" className="text-xs">Discount %</Label>
              <Input id="cc-discount_percent" type="number" step="0.01" min="0" max="100" value={formData.discount_percent} onChange={(e) => set("discount_percent", e.target.value)} placeholder="Fixed, auto-applied" className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-transporter_id" className="text-xs">Transporter</Label>
              <TransporterSelect id="cc-transporter_id" orgId={currentOrganization?.id} value={formData.transporter_id} onChange={pickTransporter} />
            </div>
            <div>
              <Label htmlFor="cc-transport_details" className="text-xs">Transport (printed on bill)</Label>
              <Input id="cc-transport_details" value={formData.transport_details} onChange={(e) => set("transport_details", e.target.value)} placeholder="e.g., VRL" className="h-9" />
            </div>
            <div>
              <Label htmlFor="cc-fssai_number" className="text-xs">FSSAI Number</Label>
              <Input id="cc-fssai_number" inputMode="numeric" value={formData.fssai_number} onChange={(e) => set("fssai_number", e.target.value)} placeholder="Food shops (optional)" className="h-9" />
            </div>
            {ownCustomersRule && (
              <div>
                <Label htmlFor="cc-salesman" className="text-xs">Salesman (Field Sales)</Label>
                <CustomerSalesmanSelect id="cc-salesman" orgId={currentOrganization?.id} value={salesmanId} onChange={setSalesmanId} />
              </div>
            )}
            {enablePointsSystem && (
              <div>
                <Label htmlFor="cc-points_balance" className="text-xs">Reward Points</Label>
                <Input
                  id="cc-points_balance"
                  type="number"
                  min={0}
                  step={1}
                  value={formData.points_balance}
                  onChange={(e) => set("points_balance", e.target.value)}
                  placeholder="0"
                  className="h-9 tabular-nums"
                  disabled={!allowManualPoints}
                  title={allowManualPoints ? "Manual balance for legacy customers" : "Changes only from bills. To edit by hand, turn it on in Settings → Sale."}
                />
              </div>
            )}
          </div>

          <CustomerPrintDetailsFields
            idPrefix="cc-print"
            value={printDetails}
            onChange={setPrintDetails}
            customerName={formData.customer_name}
            customerAddress={formData.address}
          />
          <CustomerShippingAddressesEditor value={shippingAddresses} onChange={setShippingAddresses} compact />
          {industrialMode.enabled && (
            <CustomerCreditTermsFields value={creditTermsForm} onChange={setCreditTermsForm} compact idPrefix="cc-ct" />
          )}

          <div className="flex items-center justify-between rounded-lg border p-2.5">
            <div>
              <Label className="text-xs font-medium">Buyer Portal Access</Label>
              <p className="text-[10px] text-muted-foreground">Customer can login to portal and place orders</p>
            </div>
            <Switch checked={formData.portal_enabled} onCheckedChange={(checked) => set("portal_enabled", !!checked)} />
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating…" : "Create Customer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
