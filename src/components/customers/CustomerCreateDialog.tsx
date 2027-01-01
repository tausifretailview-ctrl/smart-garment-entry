import { useEffect, useState } from "react";
import { handleEnterToNextField } from "@/lib/enterToNextField";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/hooks/useSettings";
import { useToast } from "@/hooks/use-toast";
import { useDashboardInvalidation } from "@/hooks/useDashboardInvalidation";
import { useCustomerCreditControl } from "@/hooks/useIndustrialMode";
import { creditTermsPatch } from "@/utils/customerCreditControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerPhoneLookupInput, type CustomerPhoneLookupRow } from "@/components/CustomerPhoneLookupInput";
import { CustomerPrintDetailsFields } from "@/components/customers/CustomerPrintDetailsFields";
import { CustomerAddressGroupFields } from "@/components/customers/CustomerAddressGroupFields";
import {
  CUSTOMER_GROUP_MAP_QUERY_KEY,
  EMPTY_ADDRESS_GROUP,
  customerAddressGroupPatch,
  isMissingAddressGroupColumn,
  stateFromGstin,
  type CustomerAddressGroup,
} from "@/lib/customerAddressGroup";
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
import {
  type CustomerFormOptionalField,
  customerFormHiddenFieldLabels,
  readCustomerFormHiddenFields,
  writeCustomerFormHiddenFields,
} from "@/lib/customerFormHiddenFields";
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

function HideButton({ onHide }: { onHide: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={onHide}
      className="rounded p-0.5 text-muted-foreground/60 hover:bg-muted hover:text-destructive"
      title="Hide this field (bring it back from Hidden fields below)"
      aria-label="Hide this field"
    >
      <X className="h-3 w-3" />
    </button>
  );
}

function FieldLabel({ onHide, htmlFor, children }: { onHide: () => void; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-1">
      <Label htmlFor={htmlFor} className="text-xs">{children}</Label>
      <HideButton onHide={onHide} />
    </div>
  );
}

function HideableSection({ onHide, children }: { onHide: () => void; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-1">
      <div className="min-w-0 flex-1">{children}</div>
      <div className="pt-2">
        <HideButton onHide={onHide} />
      </div>
    </div>
  );
}

/**
 * "Add New Customer" from a bill: the same fields and save rules as Masters → Customer Master's
 * create form, laid out in columns so it fits on one screen. Customer Name comes first and wide;
 * the shop hides optional fields it never uses with their × (customerFormHiddenFields.ts).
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
  const creditControl = useCustomerCreditControl();
  const { data: orgSettings } = useSettings();
  const saleSettings = (orgSettings as { sale_settings?: any } | null)?.sale_settings;
  const ownCustomersRule = readFieldSalesOwnCustomersOnly(saleSettings);
  const enablePointsSystem = !!saleSettings?.enable_points_system;
  const allowManualPoints = enablePointsSystem && saleSettings?.allow_manual_points_edit === true;

  const [formData, setFormData] = useState(EMPTY_FORM);
  const [printDetails, setPrintDetails] = useState<CustomerPrintDetails>(EMPTY_PRINT_DETAILS);
  const [addressGroup, setAddressGroup] = useState<CustomerAddressGroup>(EMPTY_ADDRESS_GROUP);
  const [shippingAddresses, setShippingAddresses] = useState<CustomerShippingAddress[]>([]);
  const [creditTermsForm, setCreditTermsForm] = useState<CustomerCreditTermsForm>(EMPTY_CREDIT_TERMS_FORM);
  const [salesmanId, setSalesmanId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const orgId = currentOrganization?.id;
  const [hiddenFields, setHiddenFields] = useState<CustomerFormOptionalField[]>(() => readCustomerFormHiddenFields(orgId));
  useEffect(() => {
    if (open) setHiddenFields(readCustomerFormHiddenFields(orgId));
  }, [open, orgId]);
  const shown = (field: CustomerFormOptionalField) => !hiddenFields.includes(field);
  const setFieldHidden = (field: CustomerFormOptionalField, hide: boolean) => {
    setHiddenFields((prev) => {
      const next = hide ? [...new Set([...prev, field])] : prev.filter((f) => f !== field);
      writeCustomerFormHiddenFields(orgId, next);
      return next;
    });
  };
  const showAllFields = () => {
    writeCustomerFormHiddenFields(orgId, []);
    setHiddenFields([]);
  };


  const reset = () => {
    setFormData(EMPTY_FORM);
    setPrintDetails(EMPTY_PRINT_DETAILS);
    setAddressGroup(EMPTY_ADDRESS_GROUP);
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
  const saveExtras = async (orgId: string, customerId: string, creditTerms: Partial<ReturnType<typeof parseCustomerCreditTermsInput>> | null) => {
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

    const partsPatch = customerAddressGroupPatch(addressGroup);
    if (Object.keys(partsPatch).length > 0) {
      const { error } = await supabase.from("customers").update(partsPatch).eq("id", customerId).eq("organization_id", orgId);
      if (error) {
        toast({
          title: "State / Pin / Country / Group not saved",
          description: isMissingAddressGroupColumn(error)
            ? "Run SQL 245 first. The rest of the customer was saved."
            : error.message,
          variant: "destructive",
        });
      } else if (partsPatch.customer_group) {
        void queryClient.invalidateQueries({ queryKey: [CUSTOMER_GROUP_MAP_QUERY_KEY] });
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
      const creditTerms = creditControl.fieldsVisible
        ? creditTermsPatch(parseCustomerCreditTermsInput(creditTermsForm), creditControl.industrial)
        : null;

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
        <form key={formKey} onSubmit={handleSubmit} onKeyDown={handleEnterToNextField} className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="col-span-2">
              <Label htmlFor="cc-customer_name" className="text-xs">Customer Name</Label>
              <Input
                id="cc-customer_name"
                value={formData.customer_name}
                onChange={(e) => set("customer_name", e.target.value)}
                placeholder="Enter customer name (optional)"
                className="h-9"
                autoFocus
              />
            </div>
            <div>
              <Label htmlFor="cc-phone" className="text-xs">Mobile Number</Label>
              <CustomerPhoneLookupInput
                name="phone"
                value={formData.phone}
                onChange={(v) => set("phone", v)}
                className="h-9"
                onExistingCustomerSelect={(customer) => {
                  reset();
                  onExistingCustomerSelect(customer);
                }}
              />
            </div>
            {shown("email") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("email", true)} htmlFor="cc-email">Email</FieldLabel>
                <Input id="cc-email" type="email" value={formData.email} onChange={(e) => set("email", e.target.value)} placeholder="Enter email address" className="h-9" />
              </div>
            )}
            {shown("gst_number") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("gst_number", true)} htmlFor="cc-gst_number">GST Number</FieldLabel>
                <Input id="cc-gst_number" value={formData.gst_number} onChange={(e) => {
                  const gst = e.target.value;
                  set("gst_number", gst);
                  const st = stateFromGstin(gst.trim());
                  if (st) setAddressGroup((prev) => (prev.state.trim() ? prev : { ...prev, state: st }));
                }} placeholder="Enter GST number" className="h-9" />
              </div>
            )}
            {shown("address") && (
              <div className="col-span-2 lg:col-span-3">
                <FieldLabel onHide={() => setFieldHidden("address", true)} htmlFor="cc-address">Address</FieldLabel>
                <Textarea id="cc-address" value={formData.address} onChange={(e) => set("address", e.target.value)} className="min-h-[36px] h-9 py-1.5" rows={1} />
              </div>
            )}
            {shown("birthday") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("birthday", true)} htmlFor="cc-birthday">Birthday</FieldLabel>
                <Input id="cc-birthday" type="date" value={formData.birthday} onChange={(e) => set("birthday", e.target.value)} className="h-9" />
              </div>
            )}
            {shown("anniversary") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("anniversary", true)} htmlFor="cc-anniversary">Anniversary</FieldLabel>
                <Input id="cc-anniversary" type="date" value={formData.anniversary} onChange={(e) => set("anniversary", e.target.value)} className="h-9" />
              </div>
            )}
            {shown("opening_balance") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("opening_balance", true)} htmlFor="cc-opening_balance">Opening Balance (₹)</FieldLabel>
                <Input id="cc-opening_balance" type="number" step="0.01" value={formData.opening_balance} onChange={(e) => set("opening_balance", e.target.value)} placeholder="Positive = Receivable" className="h-9" />
              </div>
            )}
            {shown("discount_percent") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("discount_percent", true)} htmlFor="cc-discount_percent">Discount %</FieldLabel>
                <Input id="cc-discount_percent" type="number" step="0.01" min="0" max="100" value={formData.discount_percent} onChange={(e) => set("discount_percent", e.target.value)} placeholder="Fixed, auto-applied" className="h-9" />
              </div>
            )}
            {shown("transporter") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("transporter", true)} htmlFor="cc-transporter_id">Transporter</FieldLabel>
                <TransporterSelect id="cc-transporter_id" orgId={currentOrganization?.id} value={formData.transporter_id} onChange={pickTransporter} />
              </div>
            )}
            {shown("transport_details") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("transport_details", true)} htmlFor="cc-transport_details">Transport (printed on bill)</FieldLabel>
                <Input id="cc-transport_details" value={formData.transport_details} onChange={(e) => set("transport_details", e.target.value)} placeholder="e.g., VRL" className="h-9" />
              </div>
            )}
            {shown("fssai_number") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("fssai_number", true)} htmlFor="cc-fssai_number">FSSAI Number</FieldLabel>
                <Input id="cc-fssai_number" inputMode="numeric" value={formData.fssai_number} onChange={(e) => set("fssai_number", e.target.value)} placeholder="Food shops (optional)" className="h-9" />
              </div>
            )}
            {ownCustomersRule && (
              <div>
                <Label htmlFor="cc-salesman" className="text-xs">Salesman (Field Sales)</Label>
                <CustomerSalesmanSelect id="cc-salesman" orgId={currentOrganization?.id} value={salesmanId} onChange={setSalesmanId} />
              </div>
            )}
            {enablePointsSystem && shown("points_balance") && (
              <div>
                <FieldLabel onHide={() => setFieldHidden("points_balance", true)} htmlFor="cc-points_balance">Reward Points</FieldLabel>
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

          {shown("address_parts") && (
            <HideableSection onHide={() => setFieldHidden("address_parts", true)}>
              <CustomerAddressGroupFields value={addressGroup} onChange={setAddressGroup} orgId={orgId} idPrefix="cc-cag" compact />
            </HideableSection>
          )}
          {shown("print_details") && (
            <HideableSection onHide={() => setFieldHidden("print_details", true)}>
              <CustomerPrintDetailsFields
                idPrefix="cc-print"
                value={printDetails}
                onChange={setPrintDetails}
                customerName={formData.customer_name}
                customerAddress={formData.address}
              />
            </HideableSection>
          )}
          {shown("shipping_addresses") && (
            <HideableSection onHide={() => setFieldHidden("shipping_addresses", true)}>
              <CustomerShippingAddressesEditor value={shippingAddresses} onChange={setShippingAddresses} compact />
            </HideableSection>
          )}
          {creditControl.fieldsVisible && (
            <CustomerCreditTermsFields value={creditTermsForm} onChange={setCreditTermsForm} compact idPrefix="cc-ct" showContactPan={creditControl.industrial} />
          )}

          {shown("portal") && (
            <HideableSection onHide={() => setFieldHidden("portal", true)}>
              <div className="flex items-center justify-between rounded-lg border p-2.5">
                <div>
                  <Label className="text-xs font-medium">Buyer Portal Access</Label>
                  <p className="text-[10px] text-muted-foreground">Customer can login to portal and place orders</p>
                </div>
                <Switch checked={formData.portal_enabled} onCheckedChange={(checked) => set("portal_enabled", !!checked)} />
              </div>
            </HideableSection>
          )}

          {hiddenFields.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">
              <span>Hidden fields:</span>
              {customerFormHiddenFieldLabels(hiddenFields).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFieldHidden(f.key, false)}
                  className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 hover:bg-muted hover:text-foreground"
                  title={`Show ${f.label} again`}
                >
                  <Plus className="h-3 w-3" />
                  {f.label}
                </button>
              ))}
              <button type="button" onClick={showAllFields} className="ml-auto text-primary hover:underline">
                Show all
              </button>
            </div>
          )}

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
