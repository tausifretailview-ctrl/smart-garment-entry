import { useState, useMemo } from "react";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { useCreateFormDraftPersistence } from "@/hooks/useCreateFormDraftPersistence";
import { restoreDashboardFilters, WINDOW_FILTER_IDS } from "@/lib/dashboardFilterPersistence";
import { createPortal } from "react-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus, Pencil, Trash2, Search, Smartphone, Link2, MessageCircle, Factory, Target, Truck, KeyRound } from "lucide-react";
import { EmployeeAppLoginsDialog } from "@/components/EmployeeAppLoginsDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useManufacturerERP } from "@/hooks/useManufacturerERP";
import { useMfgStages } from "@/components/manufacturing/mfgData";
import { isMissingMfgAccessColumn, SQL179_HINT } from "@/hooks/useMfgStaffAccess";
import { normalizeOrgSlug } from "@/lib/orgSlug";
import {
  hasAnyMfgProcess,
  mfgProcessAccessToJson,
  mfgProcessOptions,
  NO_MFG_PROCESS_ACCESS,
  parseMfgProcessAccess,
  type MfgProcessAccess,
  type MfgProcessOption,
} from "@/utils/manufacturing";
import { dispatchAppLink, fieldSalesInstallLink, leadsAppLink } from "@/lib/orgPwaManifest";
import { dispatchAppInviteText, isMissingDispatchAppSql, SQL201_HINT } from "@/lib/dispatchApp";
import { isMissingLeadsAppSql, leadsAppInviteText, SQL233_HINT } from "@/lib/leadsApp";
import { whatsappShareUrl } from "@/lib/storefrontShare";
import { useToast } from "@/hooks/use-toast";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ColumnDef } from "@tanstack/react-table";
import { ERPTable } from "@/components/erp-table";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import { cn } from "@/lib/utils";
import { useSettings } from "@/hooks/useSettings";
import { readFieldSalesOwnCustomersOnly } from "@/lib/fieldSalesCustomerScope";
import { useContextMenu, useIsDesktop } from "@/hooks/useContextMenu";
import { DesktopContextMenu, ContextMenuItem } from "@/components/DesktopContextMenu";
import { formatDateDMY } from "@/lib/dateDisplay";
import { staffMasterQueryKey } from "@/lib/data/employees";
import { refreshShopUsersCache, useShopUsers, useVisibleLogins } from "@/lib/data/shopUsers";
import { otherShopSalesmanForMobile, otherShopSalesmanLogins, type OtherShopSalesman } from "@/lib/fieldSalesShops";
import {
  FIELD_SALES_PASSWORD_MIN,
  addSalesmanLoginToShop,
  createFieldSalesMobileLogin,
  fieldSalesLoginEmail,
  loginDisplayName,
  normalizeLoginMobile,
} from "@/lib/fieldSalesLogin";

interface Employee {
  id: string;
  employee_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  designation: string | null;
  joining_date: string | null;
  status: string;
  created_at: string;
  field_sales_access: boolean;
  user_id: string | null;
  commission_percent: number;
  /** SQL 168: may see every customer's balance and ledger in the Field Sales app. */
  field_sales_all_customers?: boolean;
  /** SQL 179: Production app (manufacturing) and the processes this login records. */
  mfg_app_access?: boolean;
  mfg_processes?: unknown;
  /** SQL 201: Dispatch app (packing / dispatch staff). */
  dispatch_app_access?: boolean;
  dispatch_app_only?: boolean;
  /** SQL 233: Leads app (enquiries, follow-ups, quotations). */
  leads_app_access?: boolean;
  leads_app_only?: boolean;
  leads_app_see_all?: boolean;
  /** Highest discount % on a quotation from the app; null = no limit. */
  leads_app_max_discount?: number | null;
  /** SQL 243: devices that may use this Field Sales login (1 = his own phone only). */
  field_sales_max_devices?: number | null;
}

/** Leads app options of the employee being edited (discount as typed). */
const NO_LEADS_APP = { access: false, only: true, seeAll: false, maxDiscount: "" };

interface OrgUser {
  id: string;
  email: string;
  role: string;
}

const EmployeeMaster = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [loginsOpen, setLoginsOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [formData, setFormData] = useState({
    employee_name: "",
    phone: "",
    email: "",
    address: "",
    designation: "",
    joining_date: "",
    status: "active",
    field_sales_access: false,
    user_id: "" as string,
    commission_percent: 1,
  });
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { currentOrganization, organizations } = useOrganization();
  // Settings → Sale → "Salesmen see only their own customers" (SQL 168). The tick is shown and
  // saved only while that is on (the column comes with SQL 168).
  const { data: shopSettings } = useSettings();
  const ownCustomersRule = readFieldSalesOwnCustomersOnly(
    (shopSettings as { sale_settings?: unknown } | null | undefined)?.sale_settings,
  );
  const [allCustomers, setAllCustomers] = useState(false);
  // Field Sales "Phones allowed" (SQL 243). Kept out of formData and sent only when it is, or
  // was, more than 1, so shops without SQL 243 can still save.
  const [maxDevices, setMaxDevices] = useState(1);
  // Production app (manufacturing staff page): shown only while Manufacturer ERP is on. Kept
  // out of formData so shops without SQL 179 never send these columns.
  const mfgOn = useManufacturerERP().enabled;
  const { data: mfgStages = [] } = useMfgStages(mfgOn ? currentOrganization?.id : undefined);
  const mfgOptions = useMemo(() => mfgProcessOptions(mfgStages), [mfgStages]);
  const [mfgAccess, setMfgAccess] = useState(false);
  const [mfgProc, setMfgProc] = useState<MfgProcessAccess>(NO_MFG_PROCESS_ACCESS);
  const mfgOptionOn = (o: MfgProcessOption) =>
    o.key === "cutting" ? mfgProc.cutting
      : o.key === "finish" ? mfgProc.finish
        : o.key === "packing" ? mfgProc.packing
          : !!o.stage_id && mfgProc.stages.includes(o.stage_id);
  const toggleMfgOption = (o: MfgProcessOption, on: boolean) =>
    setMfgProc((p) =>
      o.key === "cutting" ? { ...p, cutting: on }
        : o.key === "finish" ? { ...p, finish: on }
          : o.key === "packing" ? { ...p, packing: on }
            : { ...p, stages: on ? [...new Set([...p.stages, o.stage_id as string])] : p.stages.filter((id) => id !== o.stage_id) });
  /** A login is needed for the Field Sales app and for the Production app. */
  // Dispatch app (SQL 201): the staff who pack and dispatch orders get their own phone app.
  const [dispatchAccess, setDispatchAccess] = useState(false);
  const [dispatchOnly, setDispatchOnly] = useState(true);
  const dispatchLink = () => dispatchAppLink(currentOrganization?.slug || "");
  const dispatchInvite = (employee: { employee_name?: string | null }) =>
    dispatchAppInviteText(employee.employee_name, currentOrganization?.name, dispatchLink());
  const copyDispatchLink = async (employee: { employee_name?: string | null }) => {
    try {
      await navigator.clipboard.writeText(dispatchInvite(employee));
      toast({ title: "Dispatch app link copied", description: dispatchLink() });
    } catch {
      toast({ title: "Copy this link", description: dispatchLink() });
    }
  };
  // Leads app (SQL 233): staff add leads and follow up on their own phone.
  const [leadsApp, setLeadsApp] = useState(NO_LEADS_APP);
  const leadsLink = () => leadsAppLink(currentOrganization?.slug || "");
  const leadsInvite = (employee: { employee_name?: string | null }) =>
    leadsAppInviteText(employee.employee_name, currentOrganization?.name, leadsLink());
  const copyLeadsLink = async (employee: { employee_name?: string | null }) => {
    try {
      await navigator.clipboard.writeText(leadsInvite(employee));
      toast({ title: "Leads app link copied", description: leadsLink() });
    } catch {
      toast({ title: "Copy this link", description: leadsLink() });
    }
  };
  const needsLogin = formData.field_sales_access || (mfgOn && mfgAccess) || dispatchAccess || leadsApp.access;
  const loginPerson = formData.field_sales_access ? "salesman" : "employee";
  const productionLink = (origin?: string) => {
    const base = (origin || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
    return `${base}/${normalizeOrgSlug(currentOrganization?.slug || "")}/production`;
  };
  const productionInviteText = (employee: { employee_name?: string | null }) =>
    [
      `Hi ${employee.employee_name || ""}, your ${currentOrganization?.name || ""} Production page:`.replace(/\s+/g, " "),
      `1. Open this link in Chrome on your phone: ${productionLink()}`,
      "2. Log in with your mobile number and the password the owner gave you.",
      "3. You will see the lots waiting for your process. Open a lot and enter your work.",
    ].join("\n");
  const copyProductionLink = async (employee: { employee_name?: string | null }) => {
    try {
      await navigator.clipboard.writeText(productionInviteText(employee));
      toast({ title: "Production app link copied", description: productionLink() });
    } catch {
      toast({ title: "Copy this link", description: productionLink() });
    }
  };
  // Field Sales login made here from the employee's mobile number (no separate user setup).
  const [loginPassword, setLoginPassword] = useState("");
  const [creatingLogin, setCreatingLogin] = useState(false);
  // A login just made here, listed in "Link User Account" until the users list reloads (a
  // picked value missing from the list would be cleared by the Select).
  const [newLogin, setNewLogin] = useState<OrgUser | null>(null);
  /** What the salesman receives: open in Chrome, log in, install the Field Sales app. */
  const fieldSalesInviteText = (employee: { employee_name?: string | null }) => {
    const link = fieldSalesInstallLink(currentOrganization?.slug || "");
    return [
      `Hi ${employee.employee_name || ""}, install the ${currentOrganization?.name || ""} Field Sales app:`.replace(/\s+/g, " "),
      `1. Open this link in Chrome on your phone: ${link}`,
      "2. Log in with your mobile number and the password the shop gave you.",
      "3. Tap \"Install Field Sales app\" (iPhone: Safari → Share → Add to Home Screen).",
    ].join("\n");
  };
  const copyFieldSalesLink = async (employee: { employee_name?: string | null }) => {
    try {
      await navigator.clipboard.writeText(fieldSalesInviteText(employee));
      toast({ title: "Field Sales app link copied", description: fieldSalesInstallLink(currentOrganization?.slug || "") });
    } catch {
      toast({ title: "Copy this link", description: fieldSalesInstallLink(currentOrganization?.slug || "") });
    }
  };

  const isDesktop = useIsDesktop();
  const rowContextMenu = useContextMenu<Employee>();

  const getEmployeeContextMenuItems = (employee: Employee): ContextMenuItem[] => [
    {
      label: "Edit",
      icon: Pencil,
      onClick: () => handleEdit(employee),
    },
    { label: "", separator: true, onClick: () => {} },
    {
      label: "Delete",
      icon: Trash2,
      onClick: () => handleDelete(employee.id),
      destructive: true,
    },
  ];

  const handleRowContextMenu = (e: React.MouseEvent, employee: Employee) => {
    if (!isDesktop) return;
    rowContextMenu.openMenu(e, employee);
  };

  useCreateFormDraftPersistence(
    `${WINDOW_FILTER_IDS.employees}:create`,
    currentOrganization?.id,
    isDialogOpen,
    formData,
    setIsDialogOpen,
    setFormData,
    { enabled: !editingEmployee },
  );

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    WINDOW_FILTER_IDS.employees,
    currentOrganization?.id,
    useMemo(() => ({ searchQuery }), [searchQuery]),
    (saved) => {
      restoreDashboardFilters(saved, {
        strings: [["searchQuery", setSearchQuery]],
      });
    },
  );

  const employeeFiltersDirty = searchQuery !== "";

  const resetEmployeeFilters = () => {
    setSearchQuery("");
    clearPersistedFilters();
  };

  // Fetch organization users for dropdown
  const { data: shopUsers, isLoading: isLoadingUsers } = useShopUsers();
  const orgUsers = useMemo<OrgUser[]>(
    () => (shopUsers ?? []).map((u) => ({ id: u.id, email: u.email, role: u.role || "user" })),
    [shopUsers],
  );

  const { data: employees = [], isLoading } = useQuery({
    queryKey: staffMasterQueryKey(currentOrganization?.id),
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const allEmployees: Employee[] = [];
      const PAGE_SIZE = 1000;
      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        const { data, error } = await supabase
          .from("employees").select("*").eq("organization_id", currentOrganization.id).is("deleted_at", null)
          .order("created_at", { ascending: false }).range(offset, offset + PAGE_SIZE - 1);
        if (error) throw error;
        if (data && data.length > 0) { allEmployees.push(...(data as Employee[])); offset += PAGE_SIZE; hasMore = data.length === PAGE_SIZE; }
        else { hasMore = false; }
      }
      return allEmployees;
    },
    enabled: !!currentOrganization?.id,
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
    staleTime: 5 * 60 * 1000,
  });

  /** Blank optional fields are saved empty (a blank Joining Date used to fail the save). */
  const employeeRow = (data: typeof formData) => ({
    ...data,
    joining_date: data.joining_date || null,
    user_id: data.user_id || null,
    ...(ownCustomersRule ? { field_sales_all_customers: data.field_sales_access && allCustomers } : {}),
    ...(maxDevices > 1 || (editingEmployee?.field_sales_max_devices ?? 1) > 1
      ? { field_sales_max_devices: data.field_sales_access ? maxDevices : 1 }
      : {}),
    // Sent only when there is something to save (turned on, or turned off after it was on),
    // so a shop that has not run SQL 179 can still save its employees.
    ...(mfgOn && (mfgAccess || editingEmployee?.mfg_app_access === true)
      ? { mfg_app_access: mfgAccess, mfg_processes: mfgProcessAccessToJson(mfgAccess ? mfgProc : NO_MFG_PROCESS_ACCESS) }
      : {}),
    // Same rule for the Dispatch app columns (SQL 201).
    ...(dispatchAccess || editingEmployee?.dispatch_app_access === true
      ? { dispatch_app_access: dispatchAccess, dispatch_app_only: dispatchOnly }
      : {}),
    // Same rule for the Leads app columns (SQL 233).
    ...(leadsApp.access || editingEmployee?.leads_app_access === true
      ? {
          leads_app_access: leadsApp.access,
          leads_app_only: leadsApp.only,
          leads_app_see_all: leadsApp.seeAll,
          leads_app_max_discount: leadsApp.maxDiscount.trim() === "" ? null : Math.min(100, Math.max(0, Number(leadsApp.maxDiscount) || 0)),
        }
      : {}),
  });
  /** SQL 179 / 201 / 233 not run yet: say so instead of the raw "column does not exist". */
  const saveError = (error: { message?: string; code?: string }) =>
    /field_sales_max_devices/i.test(String(error?.message ?? ""))
      ? new Error("Run SQL 243 (Field Sales on more devices) in the database to allow more than 1 phone.")
      : isMissingLeadsAppSql(error) ? new Error(SQL233_HINT) : isMissingMfgAccessColumn(error) ? new Error(SQL179_HINT) : isMissingDispatchAppSql(error) ? new Error(SQL201_HINT) : error;

  const createEmployee = useMutation({
    mutationFn: async (data: typeof formData) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      const { error } = await supabase.from("employees").insert([{ ...employeeRow(data), organization_id: currentOrganization.id }]);
      if (error) throw saveError(error);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["employees"] }); toast({ title: "Employee created successfully" }); resetForm(); setIsDialogOpen(false); },
    onError: (error) => { toast({ title: "Error creating employee", description: error.message, variant: "destructive" }); },
  });

  const updateEmployee = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: typeof formData }) => {
      const { error } = await supabase.from("employees").update(employeeRow(data)).eq("id", id);
      if (error) throw saveError(error);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["employees"] }); toast({ title: "Employee updated successfully" }); resetForm(); setIsDialogOpen(false); },
    onError: (error) => { toast({ title: "Error updating employee", description: error.message, variant: "destructive" }); },
  });

  const { softDelete } = useSoftDelete();

  const deleteEmployee = useMutation({
    mutationFn: async (id: string) => { const success = await softDelete("employees", id); if (!success) throw new Error("Failed to delete employee"); },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["employees"] }); toast({ title: "Employee moved to recycle bin" }); },
    onError: (error: any) => { toast({ title: "Error deleting employee", description: error.message, variant: "destructive" }); },
  });

  // Same salesman / dispatch / leads staff for two of the owner's shops: give the login from the other
  // shop access here too, so the person switches shop in the phone app (a
  // second login would mean a second app, with no shop switch).
  const offerOtherShopLogins =
    isDialogOpen && (formData.field_sales_access || dispatchAccess || leadsApp.access) && organizations.length > 1 && !!currentOrganization?.id;
  const { data: otherShopEmployees = [] } = useQuery({
    queryKey: ["other-shop-salesmen", currentOrganization?.id, "dispatch-leads"],
    queryFn: async () => {
      type Row = { id: string; employee_name: string | null; phone: string | null; user_id: string | null; organization_id: string | null };
      // Row rules: only employees of the owner's own shops come back.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Supabase builder type changes with each filter
      const read = (appFilter: (q: any) => any) =>
        appFilter(
          supabase
            .from("employees")
            .select("id, employee_name, phone, user_id, organization_id")
            .not("user_id", "is", null)
            .is("deleted_at", null)
            .neq("organization_id", currentOrganization!.id),
        ).limit(1000);
      let { data, error } = await read((q) => q.or("field_sales_access.eq.true,dispatch_app_access.eq.true,leads_app_access.eq.true"));
      // SQL 233 not run: no Leads column.
      if (error && isMissingLeadsAppSql(error)) {
        ({ data, error } = await read((q) => q.or("field_sales_access.eq.true,dispatch_app_access.eq.true")));
      }
      // SQL 201 not run: no Dispatch column, salesmen only.
      if (error && isMissingDispatchAppSql(error)) ({ data, error } = await read((q) => q.eq("field_sales_access", true)));
      if (error) throw error;
      return (data ?? []) as Row[];
    },
    enabled: offerOtherShopLogins,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const { data: visibleLogins = [] } = useVisibleLogins(offerOtherShopLogins && otherShopEmployees.length > 0);
  const otherShopLogins = useMemo(
    () =>
      offerOtherShopLogins
        ? otherShopSalesmanLogins({
            employees: otherShopEmployees,
            currentShopId: currentOrganization?.id,
            shops: organizations,
            logins: visibleLogins,
            currentShopUserIds: orgUsers.map((u) => u.id),
          })
        : [],
    [offerOtherShopLogins, otherShopEmployees, currentOrganization?.id, organizations, visibleLogins, orgUsers],
  );
  const sameSalesmanElsewhere = otherShopSalesmanForMobile(otherShopLogins, formData.phone);
  // No login yet: offer the other shop's logins. Already linked to this shop's own login (made
  // before this was offered for Dispatch): offer to move to the other shop's login of the same mobile.
  const showOtherShopLogin =
    otherShopLogins.length > 0 &&
    (!formData.user_id || (!!sameSalesmanElsewhere && sameSalesmanElsewhere.userId !== formData.user_id));
  const otherShopApp = formData.field_sales_access ? "Field Sales" : dispatchAccess ? "Dispatch" : "Leads";
  const [otherShopPick, setOtherShopPick] = useState("");
  const [addingOtherShopLogin, setAddingOtherShopLogin] = useState(false);

  const linkOtherShopLogin = async (salesman: OtherShopSalesman | undefined) => {
    if (!salesman || !currentOrganization?.id) return;
    setAddingOtherShopLogin(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      await addSalesmanLoginToShop({
        supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
        accessToken: session.access_token,
        organizationId: currentOrganization.id,
        email: salesman.email,
      });
      setNewLogin({ id: salesman.userId, email: salesman.email, role: "user" });
      setFormData((f) => ({
        ...f,
        user_id: salesman.userId,
        employee_name: f.employee_name || salesman.employeeName,
        phone: f.phone || salesman.phone || "",
      }));
      setOtherShopPick("");
      void refreshShopUsersCache(queryClient, currentOrganization.id);
      toast({
        title: "Same login linked",
        description: `${editingEmployee ? "Update" : "Create"} Employee to save. ${salesman.employeeName || `The ${loginPerson}`} logs in with the ${salesman.shopName} login and password, and switches shop in the ${otherShopApp} app.`,
      });
    } catch (err) {
      toast({
        title: "Login not added",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setAddingOtherShopLogin(false);
    }
  };

  const mobileLoginEmail = fieldSalesLoginEmail(formData.phone, currentOrganization?.slug);
  const existingMobileLogin = mobileLoginEmail
    ? orgUsers.find((u) => u.email.toLowerCase() === mobileLoginEmail)
    : undefined;

  const createMobileLogin = async () => {
    if (!currentOrganization?.id || !currentOrganization.slug) return;
    setCreatingLogin(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      const result = await createFieldSalesMobileLogin({
        supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
        accessToken: session.access_token,
        organizationId: currentOrganization.id,
        orgSlug: currentOrganization.slug,
        mobile: formData.phone,
        password: loginPassword,
        existingUsers: orgUsers,
      });
      setNewLogin({ id: result.userId, email: result.email, role: "user" });
      setFormData((f) => ({ ...f, user_id: result.userId }));
      setLoginPassword("");
      void refreshShopUsersCache(queryClient, currentOrganization.id);
      toast({
        title: result.existed ? "Mobile login linked" : "Mobile login created",
        description: `${editingEmployee ? "Update" : "Create"} Employee to save. The ${loginPerson} logs in with mobile ${normalizeLoginMobile(formData.phone)}${result.existed ? " and their existing password" : " and the password you set"}.`,
      });
    } catch (err) {
      toast({
        title: "Login not created",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setCreatingLogin(false);
    }
  };

  const resetForm = () => {
    setLoginPassword("");
    setFormData({ employee_name: "", phone: "", email: "", address: "", designation: "", joining_date: "", status: "active", field_sales_access: false, user_id: "", commission_percent: 1 });
    setAllCustomers(false);
    setMaxDevices(1);
    setMfgAccess(false);
    setMfgProc(NO_MFG_PROCESS_ACCESS);
    setDispatchAccess(false);
    setDispatchOnly(true);
    setLeadsApp(NO_LEADS_APP);
    setEditingEmployee(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.field_sales_access && !formData.user_id) {
      toast({
        title: "Link a login account",
        description: "Field Sales App needs a login. Pick one in \"Link User Account\", or create one with the employee's mobile number, otherwise the app will not open for them.",
        variant: "destructive",
      });
      return;
    }
    if (mfgOn && mfgAccess) {
      if (!hasAnyMfgProcess(mfgProc)) {
        toast({
          title: "Tick at least one process",
          description: "Production App needs to know which process this employee records: cutting, a stage, product ready or packing.",
          variant: "destructive",
        });
        return;
      }
      if (!formData.user_id) {
        toast({
          title: "Link a login account",
          description: "Production App needs a login. Pick one in \"Link User Account\", or create one with the employee's mobile number.",
          variant: "destructive",
        });
        return;
      }
    }
    if (dispatchAccess && !formData.user_id) {
      toast({
        title: "Link a login account",
        description: "Dispatch App needs a login. Pick one in \"Link User Account\", or create one with the employee's mobile number.",
        variant: "destructive",
      });
      return;
    }
    if (leadsApp.access && !formData.user_id) {
      toast({
        title: "Link a login account",
        description: "Leads App needs a login. Pick one in \"Link User Account\", or create one with the employee's mobile number.",
        variant: "destructive",
      });
      return;
    }
    if (editingEmployee) { updateEmployee.mutate({ id: editingEmployee.id, data: formData }); }
    else { createEmployee.mutate(formData); }
  };

  const handleEdit = (employee: Employee) => {
    setEditingEmployee(employee);
    setFormData({
      employee_name: employee.employee_name, phone: employee.phone || "", email: employee.email || "",
      address: employee.address || "", designation: employee.designation || "", joining_date: employee.joining_date || "",
      status: employee.status, field_sales_access: employee.field_sales_access || false, user_id: employee.user_id || "",
      commission_percent: employee.commission_percent ?? 1,
    });
    setAllCustomers(employee.field_sales_all_customers === true);
    setMaxDevices(Math.min(5, Math.max(1, Number(employee.field_sales_max_devices) || 1)));
    setMfgAccess(employee.mfg_app_access === true);
    setMfgProc(employee.mfg_app_access === true ? parseMfgProcessAccess(employee.mfg_processes) : NO_MFG_PROCESS_ACCESS);
    setDispatchAccess(employee.dispatch_app_access === true);
    setDispatchOnly(employee.dispatch_app_only !== false);
    setLeadsApp({
      access: employee.leads_app_access === true,
      only: employee.leads_app_only !== false,
      seeAll: employee.leads_app_see_all === true,
      maxDiscount: employee.leads_app_max_discount == null ? "" : String(employee.leads_app_max_discount),
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    if (confirm("Are you sure you want to delete this employee?")) { deleteEmployee.mutate(id); }
  };

  const filteredEmployees = employees.filter((employee) =>
    employee.employee_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    employee.designation?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    employee.phone?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // ERPTable columns
  const tableColumns = useMemo<ColumnDef<Employee, any>[]>(() => [
    {
      accessorKey: "employee_name",
      header: "Employee Name",
      cell: ({ row }) => <span className="font-semibold text-foreground">{row.original.employee_name}</span>,
      size: 220,
    },
    { accessorKey: "designation", header: "Designation", cell: ({ row }) => row.original.designation || "-", size: 160 },
    {
      accessorKey: "commission_percent",
      header: "Commission %",
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 text-center block">
          {(row.original.commission_percent ?? 1).toFixed(1)}%
        </span>
      ),
      size: 120,
    },
    { accessorKey: "phone", header: "Phone", cell: ({ row }) => row.original.phone || "-", size: 140 },
    { accessorKey: "email", header: "Email", cell: ({ row }) => row.original.email || "-", size: 200 },
    {
      accessorKey: "joining_date",
      header: "Joining Date",
      cell: ({ row }) =>
        row.original.joining_date ? formatDateDMY(row.original.joining_date) : "-",
      size: 130,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge
          variant={row.original.status === "active" ? "default" : "secondary"}
          className="text-sm px-2.5 py-0.5"
        >
          {row.original.status}
        </Badge>
      ),
      size: 110,
    },
    {
      id: "field_sales",
      header: "Field Sales",
      cell: ({ row }) =>
        row.original.field_sales_access ? (
          row.original.user_id ? (
            <div className="flex items-center gap-1">
              <Badge
                variant="default"
                className="bg-green-600 text-sm px-2.5 py-0.5"
                title={loginDisplayName(orgUsers.find((u) => u.id === row.original.user_id)?.email) || "Linked"}
              >
                <Smartphone className="h-3.5 w-3.5 mr-1" />
                Enabled
              </Badge>
              {currentOrganization?.slug ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-orange-600"
                    title="Copy Field Sales app link"
                    aria-label={`Copy Field Sales app link for ${row.original.employee_name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void copyFieldSalesLink(row.original);
                    }}
                  >
                    <Link2 className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-green-600"
                    title="Send Field Sales app link on WhatsApp"
                    aria-label={`Send Field Sales app link to ${row.original.employee_name} on WhatsApp`}
                    onClick={(e) => {
                      e.stopPropagation();
                      window.open(
                        whatsappShareUrl(fieldSalesInviteText(row.original), row.original.phone),
                        "_blank",
                        "noopener,noreferrer",
                      );
                    }}
                  >
                    <MessageCircle className="h-4 w-4" />
                  </Button>
                </>
              ) : null}
            </div>
          ) : (
            <Badge
              variant="outline"
              className="border-amber-500 text-amber-700 text-sm px-2.5 py-0.5"
              title="No login account linked. Edit and pick Link User Account."
            >
              <Smartphone className="h-3.5 w-3.5 mr-1" />
              Not linked
            </Badge>
          )
        ) : (
          <Badge variant="outline" className="text-sm text-muted-foreground px-2.5 py-0.5">
            Disabled
          </Badge>
        ),
      meta: { isBlank: (e: Employee) => !e.field_sales_access },
      size: 190,
    },
    ...(mfgOn
      ? [{
          id: "production_app",
          header: "Production",
          cell: ({ row }) => {
            if (!row.original.mfg_app_access) {
              return <Badge variant="outline" className="text-sm text-muted-foreground px-2.5 py-0.5">Disabled</Badge>;
            }
            const acc = parseMfgProcessAccess(row.original.mfg_processes);
            const names = mfgOptions.filter((o) =>
              o.key === "cutting" ? acc.cutting : o.key === "finish" ? acc.finish : o.key === "packing" ? acc.packing
                : !!o.stage_id && acc.stages.includes(o.stage_id)).map((o) => o.label);
            return (
              <div className="flex items-center gap-1">
                <Badge
                  variant="default"
                  className={cn("text-sm px-2.5 py-0.5", row.original.user_id ? "bg-teal-700" : "bg-amber-600")}
                  title={row.original.user_id ? names.join(", ") || "No process ticked" : "No login account linked. Edit and pick Link User Account."}
                >
                  <Factory className="h-3.5 w-3.5 mr-1" />
                  {row.original.user_id ? (names.length === 1 ? names[0] : `${names.length} processes`) : "Not linked"}
                </Badge>
                {row.original.user_id && currentOrganization?.slug ? (
                  <>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-teal-700"
                      title="Copy Production app link" aria-label={`Copy Production app link for ${row.original.employee_name}`}
                      onClick={(e) => { e.stopPropagation(); void copyProductionLink(row.original); }}>
                      <Link2 className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-green-600"
                      title="Send Production app link on WhatsApp" aria-label={`Send Production app link to ${row.original.employee_name} on WhatsApp`}
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(whatsappShareUrl(productionInviteText(row.original), row.original.phone), "_blank", "noopener,noreferrer");
                      }}>
                      <MessageCircle className="h-4 w-4" />
                    </Button>
                  </>
                ) : null}
              </div>
            );
          },
          meta: { isBlank: (e: Employee) => !e.mfg_app_access },
          size: 200,
        } as ColumnDef<Employee, unknown>]
      : []),
    {
      id: "dispatch_app",
      header: "Dispatch",
      cell: ({ row }) =>
        row.original.dispatch_app_access ? (
          <div className="flex items-center gap-1">
            <Badge
              variant="default"
              className={cn("text-sm px-2.5 py-0.5", row.original.user_id ? "bg-emerald-600" : "bg-amber-600")}
              title={row.original.user_id ? "Dispatch app is on for this employee" : "No login account linked. Edit and pick Link User Account."}
            >
              <Truck className="h-3.5 w-3.5 mr-1" />
              {row.original.user_id ? "Enabled" : "Not linked"}
            </Badge>
            {row.original.user_id && currentOrganization?.slug ? (
              <>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-emerald-700"
                  title="Copy Dispatch app link" aria-label={`Copy Dispatch app link for ${row.original.employee_name}`}
                  onClick={(e) => { e.stopPropagation(); void copyDispatchLink(row.original); }}>
                  <Link2 className="h-4 w-4" />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-green-600"
                  title="Send Dispatch app link on WhatsApp" aria-label={`Send Dispatch app link to ${row.original.employee_name} on WhatsApp`}
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(whatsappShareUrl(dispatchInvite(row.original), row.original.phone), "_blank", "noopener,noreferrer");
                  }}>
                  <MessageCircle className="h-4 w-4" />
                </Button>
              </>
            ) : null}
          </div>
        ) : (
          <Badge variant="outline" className="text-sm text-muted-foreground px-2.5 py-0.5">Disabled</Badge>
        ),
      meta: { isBlank: (e: Employee) => !e.dispatch_app_access },
      size: 180,
    },
    {
      id: "leads_app",
      header: "Leads",
      cell: ({ row }) =>
        row.original.leads_app_access ? (
          <div className="flex items-center gap-1">
            <Badge
              variant="default"
              className={cn("text-sm px-2.5 py-0.5", row.original.user_id ? "bg-violet-700" : "bg-amber-600")}
              title={
                !row.original.user_id
                  ? "No login account linked. Edit and pick Link User Account."
                  : row.original.leads_app_see_all
                    ? "Leads app is on. Sees all leads."
                    : "Leads app is on. Sees only own leads."
              }
            >
              <Target className="h-3.5 w-3.5 mr-1" />
              {!row.original.user_id ? "Not linked" : row.original.leads_app_see_all ? "All leads" : "Own leads"}
            </Badge>
            {row.original.user_id && currentOrganization?.slug ? (
              <>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-violet-700"
                  title="Copy Leads app link" aria-label={`Copy Leads app link for ${row.original.employee_name}`}
                  onClick={(e) => { e.stopPropagation(); void copyLeadsLink(row.original); }}>
                  <Link2 className="h-4 w-4" />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-green-600"
                  title="Send Leads app link on WhatsApp" aria-label={`Send Leads app link to ${row.original.employee_name} on WhatsApp`}
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(whatsappShareUrl(leadsInvite(row.original), row.original.phone), "_blank", "noopener,noreferrer");
                  }}>
                  <MessageCircle className="h-4 w-4" />
                </Button>
              </>
            ) : null}
          </div>
        ) : (
          <Badge variant="outline" className="text-sm text-muted-foreground px-2.5 py-0.5">Disabled</Badge>
        ),
      meta: { isBlank: (e: Employee) => !e.leads_app_access },
      size: 180,
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-9 w-9"
            onClick={(e) => {
              e.stopPropagation();
              handleEdit(row.original);
            }}
          >
            <Pencil className="h-5 w-5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 w-9"
            onClick={(e) => {
              e.stopPropagation();
              handleDelete(row.original.id);
            }}
          >
            <Trash2 className="h-5 w-5" />
          </Button>
        </div>
      ),
      size: 110,
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- link helpers read the shop only
  ], [orgUsers, mfgOn, mfgOptions, currentOrganization?.slug, currentOrganization?.name]);

  return (
    <div className="employee-master-workspace erp-master-list flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]">
      <div className="erp-dashboard-readable erp-grid-dashboard flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white p-0 shadow-[0_1px_2px_rgba(15,23,42,0.06)]">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-[6px]">
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900 whitespace-nowrap">Employee Master</h1>
            <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[14px] font-semibold tabular-nums text-slate-600">
              {filteredEmployees.length === employees.length
                ? `${employees.length} records`
                : `${filteredEmployees.length} of ${employees.length}`}
            </span>

            <div className="relative w-72 min-w-[200px] max-w-full xl:w-96">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search name, designation, phone…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 border-slate-300 bg-slate-50 pl-9 text-[15px] uppercase placeholder:normal-case focus:bg-white"
              />
            </div>

            <ResetPersistedFiltersButton
              visible={employeeFiltersDirty}
              onReset={resetEmployeeFilters}
            />

            <div id="erp-toolbar-portal-employee" className="flex items-center gap-1.5" />

            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-9 gap-1.5 px-3.5 text-[14px] font-semibold"
                title="All employee app logins (Field Sales, Dispatch, Leads, Production) and new passwords"
                onClick={() => setLoginsOpen(true)}
              >
                <KeyRound className="h-4 w-4" />
                App Logins
              </Button>
              <EmployeeAppLoginsDialog
                open={loginsOpen}
                onOpenChange={setLoginsOpen}
                employees={employees}
                users={orgUsers}
                usersLoading={isLoadingUsers}
                includeProduction={mfgOn}
                organizationId={currentOrganization?.id}
                orgSlug={currentOrganization?.slug}
                shopName={currentOrganization?.name}
                links={currentOrganization?.slug ? {
                  field_sales: fieldSalesInstallLink(currentOrganization.slug),
                  dispatch: dispatchLink(),
                  leads: leadsLink(),
                  production: productionLink(),
                } : {}}
              />
              <Dialog
                open={isDialogOpen}
                onOpenChange={(open) => {
                  setIsDialogOpen(open);
                  if (!open) resetForm();
                }}
              >
                <DialogTrigger asChild>
                  <Button className="h-9 gap-1.5 px-3.5 text-[14px] font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm">
                    <Plus className="h-4 w-4" />
                    Add Employee
                  </Button>
                </DialogTrigger>
                <DialogContent className="w-[96vw] sm:max-w-4xl max-h-[92dvh] overflow-y-auto gap-3 p-5 sm:p-6">
                  <DialogHeader>
                    <DialogTitle className="text-xl">
                      {editingEmployee ? "Edit Employee" : "Add New Employee"}
                    </DialogTitle>
                  </DialogHeader>
                  <form onSubmit={handleSubmit} className="space-y-3 text-base">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-3">
                    <div>
                      <Label htmlFor="employee_name">Employee Name *</Label>
                      <Input
                        id="employee_name"
                        value={formData.employee_name}
                        onChange={(e) => setFormData({ ...formData, employee_name: e.target.value })}
                        required
                        className="h-10 text-base"
                      />
                    </div>
                    <div>
                      <Label htmlFor="designation">Designation</Label>
                      <Input
                        id="designation"
                        value={formData.designation}
                        onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                        className="h-10 text-base"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="commission_percent">
                        Commission %{" "}
                        <span className="text-xs text-muted-foreground ml-1 font-normal">
                          (default 1%)
                        </span>
                      </Label>
                      <div className="flex items-center gap-3">
                        <Input
                          id="commission_percent"
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={formData.commission_percent}
                          onChange={(e) =>
                            setFormData({ ...formData, commission_percent: parseFloat(e.target.value) || 0 })
                          }
                          className="w-24 h-10 text-base"
                          placeholder="1.0"
                        />
                        <span className="text-sm text-muted-foreground">
                          = ₹{(formData.commission_percent || 0).toFixed(2)} per ₹100 sale
                        </span>
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="phone">Phone</Label>
                      <Input
                        id="phone"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        className="h-10 text-base"
                      />
                    </div>
                    <div>
                      <Label htmlFor="email">Email</Label>
                      <Input
                        id="email"
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        className="h-10 text-base"
                      />
                    </div>
                    <div>
                      <Label htmlFor="joining_date">Joining Date</Label>
                      <Input
                        id="joining_date"
                        type="date"
                        value={formData.joining_date}
                        onChange={(e) => setFormData({ ...formData, joining_date: e.target.value })}
                        className="h-10 text-base"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label htmlFor="address">Address</Label>
                      <Textarea
                        id="address"
                        value={formData.address}
                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        rows={2}
                        className="text-base min-h-[2.5rem]"
                      />
                    </div>
                    <div>
                      <Label htmlFor="status">Status</Label>
                      <Select
                        value={formData.status}
                        onValueChange={(value) => setFormData({ ...formData, status: value })}
                      >
                        <SelectTrigger className="h-10 text-base">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 items-start">
                    <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/50">
                      <div className="space-y-0.5">
                        <Label
                          htmlFor="field_sales_access"
                          className="text-base font-medium flex items-center gap-2"
                        >
                          <Smartphone className="h-4 w-4" />
                          Field Sales App Access
                        </Label>
                        <p className="text-sm text-muted-foreground">
                          Allow this employee to use the Field Sales mobile app
                        </p>
                      </div>
                      <Switch
                        id="field_sales_access"
                        checked={formData.field_sales_access}
                        onCheckedChange={(checked) =>
                          setFormData({ ...formData, field_sales_access: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/50" data-testid="employee-dispatch-access">
                      <div className="space-y-0.5">
                        <Label htmlFor="dispatch_app_access" className="text-base font-medium flex items-center gap-2">
                          <Truck className="h-4 w-4" />
                          Dispatch App Access
                        </Label>
                        <p className="text-sm text-muted-foreground">
                          Phone app to pack, dispatch and deliver orders, with new order alerts
                        </p>
                      </div>
                      <Switch id="dispatch_app_access" checked={dispatchAccess} onCheckedChange={(checked) => setDispatchAccess(checked === true)} />
                    </div>
                    {dispatchAccess && (
                      <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 space-y-3" data-testid="employee-dispatch-options">
                        <label className="flex items-start gap-2 text-sm cursor-pointer">
                          <Checkbox className="mt-0.5" checked={dispatchOnly} onCheckedChange={(v) => setDispatchOnly(v === true)} />
                          <span>
                            <span className="font-medium">This login opens only the Dispatch app</span>
                            <span className="block text-muted-foreground">
                              Untick only if the same login also works in the office software (billing, stock) as per User Rights.
                            </span>
                          </span>
                        </label>
                        {formData.user_id && currentOrganization?.slug && (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-emerald-900/80">Staff open:</span>
                            <span className="font-mono text-emerald-900 break-all">{dispatchLink()}</span>
                            <Button type="button" variant="outline" size="sm" className="h-8 border-emerald-300 text-emerald-800"
                              onClick={() => void copyDispatchLink({ employee_name: formData.employee_name })}>
                              <Link2 className="h-4 w-4 mr-1" /> Copy
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/50" data-testid="employee-leads-access">
                      <div className="space-y-0.5">
                        <Label htmlFor="leads_app_access" className="text-base font-medium flex items-center gap-2">
                          <Target className="h-4 w-4" />
                          Leads App Access
                        </Label>
                        <p className="text-sm text-muted-foreground">
                          Phone app to add leads, follow up, and send WhatsApp and quotations
                        </p>
                      </div>
                      <Switch id="leads_app_access" checked={leadsApp.access} onCheckedChange={(checked) => setLeadsApp((v) => ({ ...v, access: checked === true }))} />
                    </div>
                    {leadsApp.access && (
                      <div className="sm:col-span-2 rounded-lg border border-violet-200 bg-violet-50/60 p-3 space-y-3" data-testid="employee-leads-options">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="flex items-start gap-2 text-sm cursor-pointer">
                            <Checkbox className="mt-0.5" checked={leadsApp.only} onCheckedChange={(v) => setLeadsApp((p) => ({ ...p, only: v === true }))} />
                            <span>
                              <span className="font-medium">This login opens only the Leads app</span>
                              <span className="block text-muted-foreground">
                                Untick only if the same login also works in the office software (billing, stock) as per User Rights.
                              </span>
                            </span>
                          </label>
                          <label className="flex items-start gap-2 text-sm cursor-pointer">
                            <Checkbox className="mt-0.5" checked={leadsApp.seeAll} onCheckedChange={(v) => setLeadsApp((p) => ({ ...p, seeAll: v === true }))} />
                            <span>
                              <span className="font-medium">Can see all leads</span>
                              <span className="block text-muted-foreground">
                                Unticked: only the leads given to this employee or added by them.
                              </span>
                            </span>
                          </label>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <Label htmlFor="leads_app_max_discount" className="text-sm font-medium">Highest discount on a quotation</Label>
                          <Input
                            id="leads_app_max_discount"
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            className="h-9 w-24 bg-white text-base"
                            placeholder="No limit"
                            value={leadsApp.maxDiscount}
                            onChange={(e) => setLeadsApp((p) => ({ ...p, maxDiscount: e.target.value }))}
                          />
                          <span className="text-muted-foreground">% (blank = no limit)</span>
                        </div>
                        {formData.user_id && currentOrganization?.slug && (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-violet-900/80">Staff open:</span>
                            <span className="font-mono text-violet-900 break-all">{leadsLink()}</span>
                            <Button type="button" variant="outline" size="sm" className="h-8 border-violet-300 text-violet-800"
                              onClick={() => void copyLeadsLink({ employee_name: formData.employee_name })}>
                              <Link2 className="h-4 w-4 mr-1" /> Copy
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                    {mfgOn && (
                      <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/50" data-testid="employee-production-access">
                        <div className="space-y-0.5">
                          <Label htmlFor="mfg_app_access" className="text-base font-medium flex items-center gap-2">
                            <Factory className="h-4 w-4" />
                            Production App Access
                          </Label>
                          <p className="text-sm text-muted-foreground">
                            Own login and page for this employee&apos;s manufacturing process
                          </p>
                        </div>
                        <Switch id="mfg_app_access" checked={mfgAccess} onCheckedChange={(checked) => setMfgAccess(checked === true)} />
                      </div>
                    )}
                    {mfgOn && mfgAccess && (
                      <div className="sm:col-span-2 rounded-lg border border-teal-200 bg-teal-50/60 p-3 space-y-3" data-testid="employee-production-processes">
                        <div>
                          <p className="text-sm font-semibold text-teal-900">Which process does this employee record?</p>
                          <p className="text-sm text-teal-900/80">
                            The login sees and updates only the ticked processes. Rates and cost are not shown to it.
                          </p>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {mfgOptions.map((o) => (
                            <label key={o.key} className="flex items-center gap-2 rounded-md border border-teal-200 bg-white px-3 py-2 text-sm font-medium cursor-pointer">
                              <Checkbox checked={mfgOptionOn(o)} onCheckedChange={(v) => toggleMfgOption(o, v === true)} />
                              {o.label}
                            </label>
                          ))}
                        </div>
                        <label className="flex items-start gap-2 text-sm cursor-pointer">
                          <Checkbox className="mt-0.5" checked={mfgProc.appOnly} onCheckedChange={(v) => setMfgProc((p) => ({ ...p, appOnly: v === true }))} />
                          <span>
                            <span className="font-medium">This login opens only the Production app</span>
                            <span className="block text-muted-foreground">
                              Untick only if the same login also works in the office software (billing, stock) as per User Rights.
                            </span>
                          </span>
                        </label>
                        {formData.user_id && currentOrganization?.slug && (
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-teal-900/80">Staff open:</span>
                            <span className="font-mono text-teal-900 break-all">{productionLink()}</span>
                            <Button type="button" variant="outline" size="sm" className="h-8 border-teal-300 text-teal-800"
                              onClick={() => void copyProductionLink({ employee_name: formData.employee_name })}>
                              <Link2 className="h-4 w-4 mr-1" /> Copy
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                    {needsLogin && (
                      <div>
                        <Label htmlFor="user_id">Link User Account *</Label>
                        <Select
                          value={formData.user_id || "none"}
                          onValueChange={(value) => {
                            // The Select reports "" when the picked login is not listed yet
                            // (just created); only "No account linked" unlinks.
                            if (!value) return;
                            setFormData((f) => ({ ...f, user_id: value === "none" ? "" : value }));
                          }}
                        >
                          <SelectTrigger className="h-10 text-base">
                            <SelectValue placeholder="Select user account..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No account linked</SelectItem>
                            {(newLogin && !orgUsers.some((u) => u.id === newLogin.id) ? [...orgUsers, newLogin] : orgUsers).map((user) => (
                              <SelectItem key={user.id} value={user.id}>
                                {loginDisplayName(user.email)} ({user.role})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-sm text-muted-foreground mt-1">
                          Pick an existing login, or create one with the mobile number below
                        </p>
                      </div>
                    )}
                    {formData.field_sales_access && (
                      <div
                        className="flex items-center justify-between gap-3 p-3 border rounded-lg bg-muted/50 sm:col-span-2"
                        data-testid="employee-field-sales-devices"
                      >
                        <div className="space-y-0.5">
                          <Label htmlFor="field_sales_max_devices" className="text-base font-medium">
                            Phones allowed
                          </Label>
                          <p className="text-sm text-muted-foreground">
                            Field Sales app on his phone plus an iPad or extra mobile with the same login. Live location
                            comes only from his first (main) phone.
                          </p>
                        </div>
                        <Select value={String(maxDevices)} onValueChange={(v) => setMaxDevices(Number(v) || 1)}>
                          <SelectTrigger id="field_sales_max_devices" className="w-20 shrink-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <SelectItem key={n} value={String(n)}>
                                {n}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {formData.field_sales_access && ownCustomersRule && (
                      <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/50 sm:col-span-2">
                        <div className="space-y-0.5">
                          <Label htmlFor="field_sales_all_customers" className="text-base font-medium">
                            Can see all customers
                          </Label>
                          <p className="text-sm text-muted-foreground">
                            Field Sales app: balance and ledger of every customer, not only this salesman&apos;s own
                          </p>
                        </div>
                        <Switch
                          id="field_sales_all_customers"
                          checked={allCustomers}
                          onCheckedChange={(checked) => setAllCustomers(checked === true)}
                        />
                      </div>
                    )}
                    {showOtherShopLogin && (
                      <div className="sm:col-span-2 rounded-lg border border-orange-200 bg-orange-50/60 p-3" data-testid="employee-other-shop-login">
                        <p className="text-sm font-semibold text-orange-900">Works for your other shop too?</p>
                        {sameSalesmanElsewhere ? (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <p className="text-sm text-orange-900/80">
                              Mobile {normalizeLoginMobile(formData.phone)} is {sameSalesmanElsewhere.employeeName || `a ${loginPerson}`} of{" "}
                              <b>{sameSalesmanElsewhere.shopName}</b>.{" "}
                              {formData.user_id ? "This employee has a separate login for this shop, so the app shows no shop switch. " : ""}
                              Use the same login, then the {loginPerson} switches shop in the {otherShopApp} app.
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-9 border-orange-300 text-orange-800"
                              disabled={addingOtherShopLogin}
                              onClick={() => void linkOtherShopLogin(sameSalesmanElsewhere)}
                              data-testid="employee-use-other-shop-login"
                            >
                              {addingOtherShopLogin ? "Adding…" : "Use same login"}
                            </Button>
                          </div>
                        ) : (
                          <>
                            <p className="text-sm text-orange-900/80 mt-0.5">
                              Pick the {loginPerson}&apos;s login from your other shop: one login, and the shop is switched in the {otherShopApp} app.
                            </p>
                            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                              <Select value={otherShopPick} onValueChange={setOtherShopPick}>
                                <SelectTrigger className="h-10 text-base sm:max-w-sm bg-white" data-testid="employee-other-shop-pick">
                                  <SelectValue placeholder={`${formData.field_sales_access ? "Salesman" : "Staff"} of another shop...`} />
                                </SelectTrigger>
                                <SelectContent>
                                  {otherShopLogins.map((s) => (
                                    <SelectItem key={s.userId} value={s.userId}>
                                      {s.employeeName || loginDisplayName(s.email)} · {s.shopName} · {loginDisplayName(s.email)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button
                                type="button"
                                variant="outline"
                                className="h-10 border-orange-300 text-orange-800"
                                disabled={!otherShopPick || addingOtherShopLogin}
                                onClick={() => void linkOtherShopLogin(otherShopLogins.find((s) => s.userId === otherShopPick))}
                                data-testid="employee-use-other-shop-login"
                              >
                                {addingOtherShopLogin ? "Adding…" : "Use this login"}
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                    {needsLogin && !formData.user_id && (
                      <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3" data-testid="employee-mobile-login">
                        <p className="text-sm font-semibold text-emerald-900">Or create a login with the mobile number</p>
                        {existingMobileLogin ? (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <p className="text-sm text-emerald-900/80">
                              Mobile {normalizeLoginMobile(formData.phone)} already has a login.
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-9 border-emerald-300 text-emerald-800"
                              onClick={() => setFormData((f) => ({ ...f, user_id: existingMobileLogin.id }))}
                              data-testid="employee-link-mobile-login"
                            >
                              Link it
                            </Button>
                          </div>
                        ) : mobileLoginEmail ? (
                          <>
                            <p className="text-sm text-emerald-900/80 mt-0.5">
                              Login ID: mobile <span className="font-mono font-semibold">{normalizeLoginMobile(formData.phone)}</span>.
                              Set a password and share both with the {loginPerson}.
                            </p>
                            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                              <Input
                                id="field_sales_password"
                                type="text"
                                autoComplete="new-password"
                                placeholder={`Password (min ${FIELD_SALES_PASSWORD_MIN} characters)`}
                                value={loginPassword}
                                onChange={(e) => setLoginPassword(e.target.value)}
                                className="no-uppercase h-10 text-base sm:max-w-xs bg-white"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                className="h-10 border-emerald-300 text-emerald-800"
                                disabled={creatingLogin || loginPassword.length < FIELD_SALES_PASSWORD_MIN}
                                onClick={() => void createMobileLogin()}
                                data-testid="employee-create-mobile-login"
                              >
                                {creatingLogin ? "Creating…" : "Create login"}
                              </Button>
                            </div>
                          </>
                        ) : (
                          <p className="text-sm text-amber-700 mt-0.5">Enter the employee&apos;s mobile number in Phone first.</p>
                        )}
                      </div>
                    )}
                    </div>
                    <div className="flex justify-end pt-1">
                    <Button type="submit" className="w-full sm:w-64 h-11 text-base">
                      {editingEmployee ? "Update" : "Create"} Employee
                    </Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          <div className="employee-master-table-panel min-h-0 flex-1 overflow-y-auto overflow-x-auto tab-scroll-stable">
            <ERPTable<Employee>
              tableId="employee_master"
              columns={tableColumns}
              data={filteredEmployees}
              stickyFirstColumn={false}
              fitToContainer
              autoFitColumns
              hideBlankColumns
              isLoading={isLoading}
              emptyMessage="No employees found"
              defaultDensity="compact"
              showDensityToggle={false}
              showToolbar={false}
              onRowContextMenu={handleRowContextMenu}
              className="employee-master-table purchase-dashboard-table border-0"
              renderToolbar={(toolbar) => {
                const el = document.getElementById("erp-toolbar-portal-employee");
                return el ? createPortal(toolbar, el) : toolbar;
              }}
            />
          </div>
        </Card>
      </div>

      {isDesktop && (
        <DesktopContextMenu
          isOpen={rowContextMenu.isOpen}
          position={rowContextMenu.position}
          items={rowContextMenu.contextData ? getEmployeeContextMenuItems(rowContextMenu.contextData) : []}
          onClose={rowContextMenu.closeMenu}
        />
      )}
    </div>
  );
};

export default EmployeeMaster;
