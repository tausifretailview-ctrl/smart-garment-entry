import { PlatformTargetOrgNote, platformTargetOrgButtonLabel } from "@/components/platform/PlatformTargetOrgNote";
import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { DASHBOARD_TAB_RETURN_QUERY_OPTIONS } from "@/lib/dashboardQueryOptions";
import { useCreateFormDraftPersistence } from "@/hooks/useCreateFormDraftPersistence";
import { supabase } from "@/integrations/supabase/client";
import { WA_OWNER_HOME } from "@/lib/waAppMode";
import { PlatformAdminLayout } from "@/components/PlatformAdminLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Building2, Users, Plus, Shield, Edit, UserX, Link2, Settings, Database, FileText, Activity, Download, Eye, EyeOff, CheckCircle2, XCircle, Loader2, Search, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { StockReconciliation } from "@/components/StockReconciliation";
import { PlatformWhatsAppSettings } from "@/components/PlatformWhatsAppSettings";
import { PlatformOfficialWhatsApp } from "@/components/PlatformOfficialWhatsApp";
import { PlatformWhatsAppLogs } from "@/components/PlatformWhatsAppLogs";
import { PlatformWhatsAppShops } from "@/components/PlatformWhatsAppShops";
import { PlatformSupportTokens } from "@/components/PlatformSupportTokens";
import { PlatformShopErrorAlerts } from "@/components/PlatformShopErrorAlerts";
import { PlatformWhatsAppLinkAlerts } from "@/components/PlatformWhatsAppLinkAlerts";
import { CloudUsageWidget } from "@/components/dashboard/CloudUsageWidget";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { formatDateDMY, formatDateTimeDMY } from "@/lib/dateDisplay";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";

/** Most shops the platform admin can create (raised from 100 to 1000, Nov 2026). */
const MAX_ORGANIZATIONS = 1000;

const WHATSAPP_SITE_URL = ((import.meta.env.VITE_WHATSAPP_SITE_URL as string | undefined)?.trim() || "").replace(/\/+$/, "");

const ORG_PAGE_SIZE = 12;

interface Organization {
  id: string;
  name: string;
  slug: string;
  subscription_tier: string;
  enabled_features: string[];
  created_at: string;
  /** NULL for WhatsApp-only shops: they never print barcodes, so they take no barcode series. */
  organization_number: number | null;
  organization_type?: "business" | "school" | "whatsapp";
  is_suspended?: boolean | null;
}

interface User {
  id: string;
  email: string;
  created_at: string;
}

interface OrgMember {
  organization_id: string;
  user_id: string;
  role: string;
  user_email?: string;
  org_name?: string;
}

const STICKY_TAB_CONTENT_CLASS = "space-y-4 outline-none data-[state=inactive]:hidden";

const AVAILABLE_FEATURES = [
  "advanced_reports",
  "loyalty_points",
  "multi_location",
  "custom_branding",
  "api_access",
  "bulk_operations",
  // Manufacturer ERP (fabric roll → stages → ready piece): DEMO first, then shops on request.
  "manufacturer_erp",
  // Industrial mode (B2B: credit limits, quotations, e-way bill, godowns): DEMO first.
  "industrial_mode",
  // Amazon stock sync (Ezzy stock pushed to the shop's Amazon.in listings): DEMO first.
  "amazon_sync",
];

// Audit Log Section Component
const AuditLogSection = () => {
  const [filterAction, setFilterAction] = useState<string>("all");
  
  const { data: auditLogs = [], isLoading } = useQuery({
    queryKey: ["platform-audit-logs", filterAction],
    queryFn: async () => {
      let query = supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      
      if (filterAction !== "all") {
        query = query.eq("action", filterAction);
      }
      
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });

  const exportAuditLogs = () => {
    const csvContent = [
      ["Date", "User", "Action", "Entity Type", "Entity ID"].join(","),
      ...auditLogs.map(log => [
        formatDateTimeDMY(log.created_at || ""),
        log.user_email || "System",
        log.action,
        log.entity_type,
        log.entity_id || ""
      ].join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Audit logs exported successfully!");
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Select value={filterAction} onValueChange={setFilterAction}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Filter by action" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Actions</SelectItem>
            <SelectItem value="CREATE">Create</SelectItem>
            <SelectItem value="UPDATE">Update</SelectItem>
            <SelectItem value="DELETE">Delete</SelectItem>
            <SelectItem value="SALE_CREATED">Sales</SelectItem>
            <SelectItem value="PURCHASE_CREATED">Purchases</SelectItem>
            <SelectItem value="ROLE_ASSIGNED">Role Changes</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={exportAuditLogs}>
          <Download className="h-4 w-4 mr-2" />
          Export CSV
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-8 text-muted-foreground">Loading audit logs...</div>
      ) : auditLogs.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">No audit logs found</div>
      ) : (
        <div className="border rounded-lg overflow-hidden max-h-96 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Entity Type</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {auditLogs.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="text-xs">
                    {formatDateTimeDMY(log.created_at || "")}
                  </TableCell>
                  <TableCell className="text-sm">{log.user_email || "System"}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-xs">
                      {log.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm capitalize">{log.entity_type}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-48 truncate">
                    {log.metadata ? JSON.stringify(log.metadata).substring(0, 50) : "-"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
};

// Database Statistics Section Component
const DatabaseStatsSection = ({ organizations }: { organizations: any[] }) => {
  const { data: stats, isLoading } = useQuery({
    queryKey: ["platform-db-stats"],
    queryFn: async () => {
      const [products, sales, purchases, customers, suppliers] = await Promise.all([
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("sales").select("id", { count: "exact", head: true }),
        supabase.from("purchase_bills").select("id", { count: "exact", head: true }),
        supabase.from("customers").select("id", { count: "exact", head: true }),
        supabase.from("suppliers").select("id", { count: "exact", head: true }),
      ]);

      return {
        products: products.count || 0,
        sales: sales.count || 0,
        purchases: purchases.count || 0,
        customers: customers.count || 0,
        suppliers: suppliers.count || 0,
      };
    },
  });

  if (isLoading) {
    return <div className="text-center py-8 text-muted-foreground">Loading statistics...</div>;
  }

  return (
    <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
      <Card className="bg-muted/50">
        <CardContent className="pt-6">
          <div className="text-2xl font-bold">{stats?.products || 0}</div>
          <p className="text-xs text-muted-foreground">Total Products</p>
        </CardContent>
      </Card>
      <Card className="bg-muted/50">
        <CardContent className="pt-6">
          <div className="text-2xl font-bold">{stats?.sales || 0}</div>
          <p className="text-xs text-muted-foreground">Total Sales</p>
        </CardContent>
      </Card>
      <Card className="bg-muted/50">
        <CardContent className="pt-6">
          <div className="text-2xl font-bold">{stats?.purchases || 0}</div>
          <p className="text-xs text-muted-foreground">Total Purchases</p>
        </CardContent>
      </Card>
      <Card className="bg-muted/50">
        <CardContent className="pt-6">
          <div className="text-2xl font-bold">{stats?.customers || 0}</div>
          <p className="text-xs text-muted-foreground">Total Customers</p>
        </CardContent>
      </Card>
      <Card className="bg-muted/50">
        <CardContent className="pt-6">
          <div className="text-2xl font-bold">{stats?.suppliers || 0}</div>
          <p className="text-xs text-muted-foreground">Total Suppliers</p>
        </CardContent>
      </Card>
    </div>
  );
};

// All Users Table Component
const AllUsersTable = ({ organizations }: { organizations: Organization[] }) => {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const [editOpen, setEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<{ userId: string; email: string } | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [search, setSearch] = useState("");

  const openEdit = (userId: string, email: string) => {
    setEditTarget({ userId, email });
    setEditEmail(email);
    setEditPassword("");
    setShowEditPassword(false);
    setEditOpen(true);
  };

  const submitEdit = async () => {
    if (!editTarget) return;
    const emailChanged = editEmail.trim().toLowerCase() !== editTarget.email.toLowerCase();
    const passwordChanged = editPassword.length > 0;
    if (!emailChanged && !passwordChanged) {
      toast.error("Change email or password to update");
      return;
    }
    setSavingEdit(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-update-user", {
        body: {
          target_user_id: editTarget.userId,
          new_email: emailChanged ? editEmail.trim() : undefined,
          new_password: passwordChanged ? editPassword : undefined,
        },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      toast.success("User updated");
      setEditOpen(false);
      queryClient.invalidateQueries({ queryKey: ["platform-all-users-details"] });
      queryClient.invalidateQueries({ queryKey: ["platform-members"] });
    } catch (e: any) {
      toast.error(e?.message || "Failed to update user");
    } finally {
      setSavingEdit(false);
    }
  };

  const { data, isLoading } = useQuery({
    queryKey: ["platform-all-users-details"],
    queryFn: async () => {
      if (!session?.access_token) throw new Error("Login session required");
      // Fetch users via edge function
      const { data: result, error } = await supabase.functions.invoke("get-users", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (error) throw error;
      
      const users = result?.users || [];

      // Fetch all org memberships
      const { data: allMembers, error: memError } = await supabase
        .from("organization_members")
        .select("organization_id, user_id, role");
      if (memError) throw memError;

      // Build enriched list: one row per user-org membership
      const rows: { email: string; orgName: string; role: string; userId: string }[] = [];
      for (const member of (allMembers || [])) {
        const user = users.find((u: any) => u.id === member.user_id);
        const org = organizations.find((o) => o.id === member.organization_id);
        rows.push({
          userId: member.user_id,
          email: user?.email || "Unknown",
          orgName: org?.name || "Unknown",
          role: member.role,
        });
      }
      return rows;
    },
    enabled: !!session?.access_token,
  });

  if (isLoading) {
    return <div className="text-center py-8 text-muted-foreground">Loading users...</div>;
  }

  const q = search.trim().toLowerCase();
  const filteredRows = !q
    ? data || []
    : (data || []).filter(
        (row) =>
          row.email.toLowerCase().includes(q) ||
          row.orgName.toLowerCase().includes(q) ||
          row.role.toLowerCase().includes(q) ||
          row.userId.toLowerCase().includes(q),
      );

  return (
    <div className="space-y-3">
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search email, org, role…"
          className="pl-9"
        />
      </div>
    <div className="border rounded-lg overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Email / User ID</TableHead>
            <TableHead>Organization</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Password</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredRows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                {q ? "No users match your search" : "No users found"}
              </TableCell>
            </TableRow>
          ) : (
            filteredRows.map((row, index) => (
              <TableRow key={`${row.userId}-${row.orgName}-${index}`}>
                <TableCell className="font-mono text-muted-foreground">{index + 1}</TableCell>
                <TableCell>
                  <div className="font-medium">{row.email}</div>
                  <div className="text-xs text-muted-foreground font-mono">{row.userId}</div>
                </TableCell>
                <TableCell>{row.orgName}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="capitalize">{row.role}</Badge>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground italic">
                  🔒 Encrypted (security protected)
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(row.userId, row.email)}
                  >
                    <Edit className="h-3.5 w-3.5 mr-1" />
                    Edit
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>
              Update the login email and/or password for this user. Leave password blank to keep unchanged.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                placeholder="user@example.com"
              />
            </div>
            <div className="space-y-2">
              <Label>New Password (optional)</Label>
              <div className="relative">
                <Input
                  type={showEditPassword ? "text" : "password"}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Leave blank to keep current"
                  className="no-uppercase"
                />
                <button
                  type="button"
                  onClick={() => setShowEditPassword((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                >
                  {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button onClick={submitEdit} disabled={savingEdit}>
              {savingEdit ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </div>
  );
};

export default function PlatformAdmin() {
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  // Heavy tabs (WhatsApp logs, WhatsApp shop activity, settings stats) load only once opened,
  // so landing on Organizations does not fire every platform query at once.
  const [activeTab, setActiveTab] = useState("organizations");
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(["organizations"]));
  const openTab = (tab: string) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  };
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [editFeaturesOpen, setEditFeaturesOpen] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<Organization | null>(null);
  
  const [editMemberOpen, setEditMemberOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<OrgMember | null>(null);
  const [newRole, setNewRole] = useState<"admin" | "manager" | "user" | "pos">("user");
  const [removeUserId, setRemoveUserId] = useState<string | null>(null);
  const [removeOrgId, setRemoveOrgId] = useState<string | null>(null);
  const [assignUserOpen, setAssignUserOpen] = useState(false);
  const [assignOrgId, setAssignOrgId] = useState<string>("");
  const [assignUserEmail, setAssignUserEmail] = useState("");
  const [assignUserRole, setAssignUserRole] = useState<"admin" | "manager" | "user" | "pos">("user");
  
  const [orgName, setOrgName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  // Admin login made in the same window as the shop: a new login, an existing one, or none.
  const [adminMode, setAdminMode] = useState<"new" | "existing" | "none">("new");
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [orgType, setOrgType] = useState<"business" | "school" | "whatsapp">("business");
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([]);
  const [customSlug, setCustomSlug] = useState("");
  const [isCheckingSlug, setIsCheckingSlug] = useState(false);
  const [isSlugAvailable, setIsSlugAvailable] = useState<boolean | null>(null);
  
  const [userEmail, setUserEmail] = useState("");
  const [userPassword, setUserPassword] = useState("");
  const [showUserPassword, setShowUserPassword] = useState(false);
  const [userOrgId, setUserOrgId] = useState("");
  const [userRole, setUserRole] = useState<"admin" | "manager" | "user" | "pos">("user");
  const [allUsersOpen, setAllUsersOpen] = useState(false);
  const [orgPage, setOrgPage] = useState(1);
  const [orgSearch, setOrgSearch] = useState("");
  const [userSearch, setUserSearch] = useState("");

  const createUserDraft = useMemo(
    () => ({ userEmail, userPassword, userOrgId, userRole }),
    [userEmail, userPassword, userOrgId, userRole],
  );

  useCreateFormDraftPersistence(
    "platform-admin:create-user",
    undefined,
    createUserOpen,
    createUserDraft,
    setCreateUserOpen,
    (draft) => {
      if (typeof draft.userEmail === "string") setUserEmail(draft.userEmail);
      if (typeof draft.userPassword === "string") setUserPassword(draft.userPassword);
      if (typeof draft.userOrgId === "string") setUserOrgId(draft.userOrgId);
      if (
        draft.userRole === "admin" ||
        draft.userRole === "manager" ||
        draft.userRole === "user" ||
        draft.userRole === "pos"
      ) {
        setUserRole(draft.userRole);
      }
    },
  );

  const queryClient = useQueryClient();

  // Slug utility: mirrors the DB function logic
  const generateSlug = (name: string) =>
    name.toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .trim();

  // The effective slug to use: custom override or auto-generated from name
  const slugPreview = customSlug.trim() || generateSlug(orgName);

  // Debounced slug availability check
  useEffect(() => {
    if (!slugPreview || !createOrgOpen) {
      setIsSlugAvailable(null);
      return;
    }
    setIsCheckingSlug(true);
    setIsSlugAvailable(null);
    const timer = setTimeout(async () => {
      try {
        const { count } = await supabase
          .from("organizations")
          .select("id", { count: "exact", head: true })
          .eq("slug", slugPreview);
        setIsSlugAvailable(count === 0);
      } catch {
        setIsSlugAvailable(null);
      } finally {
        setIsCheckingSlug(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [slugPreview, createOrgOpen]);

  // Fetch all organizations
  const { data: organizations = [], isLoading: orgsLoading } = useQuery({
    queryKey: ["platform-organizations"],
    queryFn: async () => {
      // The server returns at most 1,000 rows per read: read in pages so every shop is counted.
      const data = await fetchAllRows(() =>
        supabase
          .from("organizations")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id", { ascending: true }),
      );
      return data as Organization[];
    },
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });

  // Fetch all organization members with user emails (via platform-admin edge function)
  const { data: members = [] } = useQuery({
    queryKey: ["platform-members"],
    queryFn: async () => {
      // Paged: more than 1,000 members or shops must not be cut off silently.
      const [memberRows, orgRows] = await Promise.all([
        fetchAllRows(() =>
          supabase.from("organization_members").select("organization_id, user_id, role").order("id", { ascending: true }),
        ),
        fetchAllRows(() => supabase.from("organizations").select("id, name").order("id", { ascending: true })),
      ]);

      const orgById = new Map((orgRows ?? []).map((o) => [o.id, o.name]));
      const userIds = [
        ...new Set(
          (memberRows ?? [])
            .map((m) => m.user_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];

      const { data: emailResult, error: emailError } = await supabase.functions.invoke(
        "platform-admin-list-emails",
        { body: { userIds } },
      );
      if (emailError) throw emailError;

      const emails = (emailResult?.emails ?? {}) as Record<string, string | null>;

      return (memberRows as OrgMember[]).map((member) => ({
        ...member,
        user_email: emails[member.user_id] || "Unknown",
        org_name: orgById.get(member.organization_id) || "Unknown",
      }));
    },
    ...DASHBOARD_TAB_RETURN_QUERY_OPTIONS,
  });

  // Create organization mutation
  const createOrgMutation = useMutation({
    mutationFn: async () => {
      // If a custom slug was provided, first manually set it after creation
      // Features start off; they are switched on later from the shop's settings.
      const { data, error } = await supabase.rpc("platform_create_organization", {
        p_name: orgName,
        p_enabled_features: [],
        p_admin_email: adminMode === "existing" && adminEmail ? adminEmail : null,
        p_organization_type: orgType,
      });

      if (error) throw error;

      // If a custom slug override was provided and differs from auto-generated, update it
      const autoSlug = generateSlug(orgName);
      const orgData = data as any;
      if (customSlug.trim() && customSlug.trim() !== autoSlug && orgData?.id) {
        const { error: slugError } = await supabase
          .from("organizations")
          .update({ slug: customSlug.trim() })
          .eq("id", orgData.id);
        if (slugError) throw slugError;
      }

      // New admin login for this shop, created right after the shop itself.
      let loginError: string | null = null;
      if (adminMode === "new" && orgData?.id) {
        const { data: userData, error: userError } = await supabase.functions.invoke("create-user", {
          body: { email: adminEmail, password: adminPassword, orgId: orgData.id, role: "admin", applyPosPreset: false },
        });
        if (userError || userData?.error) {
          const { getEdgeFunctionErrorMessage } = await import("@/utils/edgeFunctionError");
          loginError = await getEdgeFunctionErrorMessage(userError, userData, "Failed to create login");
        }
      }

      return { data, loginError };
    },
    onSuccess: (result) => {
      if (result?.loginError) {
        toast.warning(`Organization created, but the admin login was not: ${result.loginError}. Add it from the Users tab.`);
      } else {
        toast.success(adminMode === "new" ? "Organization and admin login created!" : "Organization created successfully!");
      }
      setAdminPassword("");
      setShowAdminPassword(false);
      setAdminMode("new");
      queryClient.invalidateQueries({ queryKey: ["platform-members"] });
      setCreateOrgOpen(false);
      setOrgName("");
      setAdminEmail("");
      setOrgType("business");
      setSelectedFeatures([]);
      setCustomSlug("");
      setIsSlugAvailable(null);
      // Newest orgs are first (descending created_at) — stay on page 1
      setOrgPage(1);
      queryClient.invalidateQueries({ queryKey: ["platform-organizations"] });
      queryClient.invalidateQueries({ queryKey: ["platform-whatsapp-shop-activity"] });
    },
    onError: (error: any) => {
      const msg = error.message || "";
      if (msg.includes("unique") || msg.includes("duplicate") || msg.includes("already exists")) {
        toast.error(`Slug "${slugPreview}" is already taken. Please choose a different name or custom slug.`);
      } else {
        toast.error(msg || "Failed to create organization");
      }
    },
  });

  // Create user and assign to organization
  const createUserMutation = useMutation({
    mutationFn: async () => {
      // "pos" is a UI-only role type. Internally, the user is created as "user"
      // and a restricted POS-only permissions preset is applied right after.
      const isPos = userRole === "pos";
      const effectiveRole = isPos ? "user" : userRole;

      // Create user via edge function — POS preset applied server-side (service role)
      // because platform admins are not org admins and RLS blocks client upserts.
      const { data, error } = await supabase.functions.invoke("create-user", {
        body: {
          email: userEmail,
          password: userPassword,
          orgId: userOrgId,
          role: effectiveRole,
          applyPosPreset: isPos,
        },
      });

      if (error || data?.error) {
        const { getEdgeFunctionErrorMessage } = await import("@/utils/edgeFunctionError");
        throw new Error(
          await getEdgeFunctionErrorMessage(error, data, "Failed to create user"),
        );
      }

      if (isPos && !(data as any)?.posPermissionsApplied) {
        throw new Error(
          "User created but POS-only permissions were not applied. Use Edit Role → POS, or redeploy create-user edge function.",
        );
      }

      return data;
    },
    onSuccess: () => {
      const shop = organizations.find((o) => o.id === userOrgId)?.name;
      toast.success(
        userRole === "pos"
          ? `POS-only user created${shop ? ` in ${shop}` : ""} — Saleem-style menu rights applied`
          : `User created${shop ? ` in ${shop}` : " successfully"}`,
      );
      setCreateUserOpen(false);
      setUserEmail("");
      setUserPassword("");
      setUserOrgId("");
      setUserRole("user");
      queryClient.invalidateQueries({ queryKey: ["platform-members"] });
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to create user");
    },
  });

  // Update organization features
  const updateFeaturesMutation = useMutation({
    mutationFn: async (features: string[]) => {
      if (!selectedOrg) throw new Error("No organization selected");

      const { error } = await supabase
        .from("organizations")
        .update({ enabled_features: features })
        .eq("id", selectedOrg.id);

      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Features updated successfully!");
      setEditFeaturesOpen(false);
      setSelectedOrg(null);
      queryClient.invalidateQueries({ queryKey: ["platform-organizations"] });
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to update features");
    },
  });

  // Update user role mutation
  const updateRoleMutation = useMutation({
    mutationFn: async () => {
      if (!selectedMember) throw new Error("No member selected");

      // "pos" is UI-only — stored as "user" + POS permissions via service-role edge fn
      const isPos = newRole === "pos";
      const effectiveRole = isPos ? "user" : newRole;

      const { error } = await supabase
        .from("organization_members")
        .update({ role: effectiveRole })
        .eq("user_id", selectedMember.user_id)
        .eq("organization_id", selectedMember.organization_id);

      if (error) throw error;

      // Also update user_roles table
      const { error: roleError } = await supabase
        .from("user_roles")
        .upsert({ user_id: selectedMember.user_id, role: effectiveRole }, { onConflict: "user_id,role" });

      if (roleError) throw roleError;

      if (isPos) {
        const { data, error: posErr } = await supabase.functions.invoke(
          "apply-pos-user-permissions",
          {
            body: {
              userId: selectedMember.user_id,
              organizationId: selectedMember.organization_id,
              email: selectedMember.user_email,
            },
          },
        );
        if (posErr || (data as any)?.error) {
          const { getEdgeFunctionErrorMessage } = await import("@/utils/edgeFunctionError");
          throw new Error(
            await getEdgeFunctionErrorMessage(posErr, data, "Failed to apply POS permissions"),
          );
        }
        if (!(data as any)?.posPermissionsApplied) {
          throw new Error("POS permissions were not applied. Redeploy apply-pos-user-permissions.");
        }
      }
    },
    onSuccess: () => {
      toast.success(
        newRole === "pos"
          ? "POS-only rights applied (Saleem-style menu)"
          : "User role updated successfully!",
      );
      setEditMemberOpen(false);
      setSelectedMember(null);
      queryClient.invalidateQueries({ queryKey: ["platform-members"] });
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to update user role");
    },
  });

  // Remove user from organization mutation
  const removeUserMutation = useMutation({
    mutationFn: async ({ userId, orgId }: { userId: string; orgId: string }) => {
      const { error } = await supabase
        .from("organization_members")
        .delete()
        .eq("user_id", userId)
        .eq("organization_id", orgId);

      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("User removed from organization successfully!");
      setRemoveUserId(null);
      setRemoveOrgId(null);
      queryClient.invalidateQueries({ queryKey: ["platform-members"] });
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to remove user");
    },
  });

  // Assign existing user to organization mutation
  const assignUserMutation = useMutation({
    mutationFn: async () => {
      // POS preset applied inside add-existing-user (service role) — client RLS cannot write it.
      const isPos = assignUserRole === "pos";
      const email = assignUserEmail.trim();

      const { data, error } = await supabase.functions.invoke("add-existing-user", {
        body: {
          email,
          organizationId: assignOrgId,
          role: isPos ? "pos" : assignUserRole,
          applyPosPreset: isPos,
        },
      });

      if (error || (data as any)?.error) {
        const { getEdgeFunctionErrorMessage } = await import("@/utils/edgeFunctionError");
        throw new Error(
          await getEdgeFunctionErrorMessage(error, data, "Failed to assign user"),
        );
      }

      if (isPos && !(data as any)?.posPermissionsApplied) {
        throw new Error(
          "User assigned but POS-only permissions were not applied. Use Edit Role → POS, or redeploy add-existing-user.",
        );
      }

      return data;
    },
    onSuccess: () => {
      toast.success(
        assignUserRole === "pos"
          ? "POS-only user assigned — Saleem-style menu rights applied"
          : "User assigned to organization successfully!",
      );
      setAssignUserOpen(false);
      setAssignUserEmail("");
      setAssignUserRole("user");
      setAssignOrgId("");
      queryClient.invalidateQueries({ queryKey: ["platform-members"] });
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to assign user");
    },
  });

  const handleCreateOrg = () => {
    if (!orgName.trim()) {
      toast.error("Organization name is required");
      return;
    }
    if (organizations.length >= MAX_ORGANIZATIONS) {
      toast.error(`Maximum ${MAX_ORGANIZATIONS} organizations allowed`);
      return;
    }
    if (adminMode !== "none" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
      toast.error("Enter the admin email, or choose Skip");
      return;
    }
    if (adminMode === "new" && adminPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (isSlugAvailable === false) {
      toast.error(`Slug "${slugPreview}" is already taken. Please choose a different name or custom slug.`);
      return;
    }
    createOrgMutation.mutate();
  };

  // The shop each dialog is about to add a login to, shown large so the wrong shop is not picked.
  const createTargetOrg = organizations.find((o) => o.id === userOrgId) ?? null;
  const assignTargetOrg = organizations.find((o) => o.id === assignOrgId) ?? null;

  const handleCreateUser = () => {
    if (!userEmail || !userPassword || !userOrgId) {
      toast.error("All fields are required");
      return;
    }
    createUserMutation.mutate();
  };

  const handleEditFeatures = (org: Organization) => {
    setSelectedOrg(org);
    setSelectedFeatures(Array.isArray(org.enabled_features) ? org.enabled_features : []);
    setEditFeaturesOpen(true);
  };

  const toggleFeature = (feature: string) => {
    setSelectedFeatures(prev =>
      prev.includes(feature)
        ? prev.filter(f => f !== feature)
        : [...prev, feature]
    );
  };

  const handleEditRole = (member: OrgMember) => {
    setSelectedMember(member);
    setNewRole(member.role as "admin" | "manager" | "user" | "pos");
    setEditMemberOpen(true);
  };

  const handleRemoveUser = (userId: string, orgId: string) => {
    setRemoveUserId(userId);
    setRemoveOrgId(orgId);
  };

  const handleAssignUser = (orgId: string) => {
    setAssignOrgId(orgId);
    setAssignUserOpen(true);
  };

  const handleSubmitAssignUser = () => {
    if (!assignUserEmail || !assignOrgId) {
      toast.error("Email and organization are required");
      return;
    }
    assignUserMutation.mutate();
  };

  const orgCount = organizations.length;
  const userCount = members.length;

  // WhatsApp-only shops have their own tab; the Organizations tab lists ERP shops only.
  const erpOrganizations = useMemo(
    () => organizations.filter((org) => org.organization_type !== "whatsapp"),
    [organizations],
  );
  const whatsappOrganizations = useMemo(
    () => organizations.filter((org) => org.organization_type === "whatsapp"),
    [organizations],
  );

  const openCreateOrg = (type: "business" | "whatsapp") => {
    setOrgType(type);
    setCreateOrgOpen(true);
  };

  const filteredOrganizations = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    if (!q) return erpOrganizations;
    return erpOrganizations.filter((org) => {
      const num = String(org.organization_number ?? "");
      const name = (org.name || "").toLowerCase();
      const slug = (org.slug || "").toLowerCase();
      const tier = (org.subscription_tier || "").toLowerCase();
      const type = (org.organization_type || "").toLowerCase();
      return (
        name.includes(q) ||
        slug.includes(q) ||
        num.includes(q) ||
        tier.includes(q) ||
        type.includes(q) ||
        `#${num}`.includes(q)
      );
    });
  }, [erpOrganizations, orgSearch]);

  const filteredOrgCount = filteredOrganizations.length;
  const orgTotalPages = Math.max(1, Math.ceil(filteredOrgCount / ORG_PAGE_SIZE));
  const safeOrgPage = Math.min(Math.max(1, orgPage), orgTotalPages);

  useEffect(() => {
    if (orgPage !== safeOrgPage) setOrgPage(safeOrgPage);
  }, [orgPage, safeOrgPage]);

  useEffect(() => {
    setOrgPage(1);
  }, [orgSearch]);

  const paginatedOrganizations = useMemo(() => {
    const start = (safeOrgPage - 1) * ORG_PAGE_SIZE;
    return filteredOrganizations.slice(start, start + ORG_PAGE_SIZE);
  }, [filteredOrganizations, safeOrgPage]);

  const filteredMembers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        (m.user_email || "").toLowerCase().includes(q) ||
        (m.org_name || "").toLowerCase().includes(q) ||
        (m.role || "").toLowerCase().includes(q) ||
        (m.user_id || "").toLowerCase().includes(q),
    );
  }, [members, userSearch]);

  const orgPageNumbers = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (orgTotalPages <= 7) {
      for (let i = 1; i <= orgTotalPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeOrgPage > 3) pages.push("ellipsis");
    const start = Math.max(2, safeOrgPage - 1);
    const end = Math.min(orgTotalPages - 1, safeOrgPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safeOrgPage < orgTotalPages - 2) pages.push("ellipsis");
    pages.push(orgTotalPages);
    return pages;
  }, [orgTotalPages, safeOrgPage]);

  return (
    <PlatformAdminLayout>
      <div className="w-full px-6 py-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2">
              <Shield className="h-8 w-8 text-primary" />
              Platform Admin Dashboard
            </h1>
            <p className="text-muted-foreground mt-1">
              Manage all organizations and users
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to={WA_OWNER_HOME}>
              <Smartphone className="mr-2 h-4 w-4" />
              WhatsApp of all shops
            </Link>
          </Button>
        </div>

        {/* Stats Cards */}
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Organizations</CardTitle>
              <Building2 className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{orgCount} / {MAX_ORGANIZATIONS}</div>
              <p className="text-xs text-muted-foreground">
                {Math.max(0, MAX_ORGANIZATIONS - orgCount)} slots remaining
              </p>
            </CardContent>
          </Card>

          <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setAllUsersOpen(true)}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Users</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{userCount}</div>
              <p className="text-xs text-muted-foreground">Across all organizations • Click to view</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Status</CardTitle>
              <Shield className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-success">Active</div>
              <p className="text-xs text-muted-foreground">All systems operational</p>
            </CardContent>
          </Card>
        </div>

        <PlatformWhatsAppLinkAlerts />
        <PlatformShopErrorAlerts />

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={openTab} className="space-y-4">
          <TabsList>
            <TabsTrigger value="organizations">Organizations</TabsTrigger>
            <TabsTrigger value="whatsapp-shops">WhatsApp Only</TabsTrigger>
            <TabsTrigger value="users">Users</TabsTrigger>
            <TabsTrigger value="whatsapp">WhatsApp API</TabsTrigger>
            <TabsTrigger value="whatsapp-logs">WhatsApp Logs</TabsTrigger>
            <TabsTrigger value="support-tokens">Support Tokens</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
            <Link
              to="/platform-admin/data-integrity"
              className="ml-auto inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
            >
              Data Integrity →
            </Link>
          </TabsList>

          {/* WhatsApp-only shops Tab */}
          <TabsContent value="whatsapp-shops" forceMount className={STICKY_TAB_CONTENT_CLASS}>
            {visitedTabs.has("whatsapp-shops") && (
              <>
                <PlatformWhatsAppShops
                  shops={whatsappOrganizations}
                  members={members}
                  loading={orgsLoading}
                  siteUrl={WHATSAPP_SITE_URL}
                  onCreate={() => openCreateOrg("whatsapp")}
                  onCreateUser={(orgId) => {
                    setUserOrgId(orgId);
                    setCreateUserOpen(true);
                  }}
                  onAssignUser={handleAssignUser}
                  onEditFeatures={(orgId) => {
                    const org = organizations.find((o) => o.id === orgId);
                    if (org) handleEditFeatures(org);
                  }}
                />
              </>
            )}
          </TabsContent>

          {/* WhatsApp Tab */}
          <TabsContent value="whatsapp" forceMount className={STICKY_TAB_CONTENT_CLASS}>
            {visitedTabs.has("whatsapp") && (
              <div className="space-y-4">
                <PlatformOfficialWhatsApp organizations={organizations} />
                <PlatformWhatsAppSettings />
              </div>
            )}
          </TabsContent>

          {/* WhatsApp Logs Tab */}
          <TabsContent value="whatsapp-logs" forceMount className={STICKY_TAB_CONTENT_CLASS}>
            {visitedTabs.has("whatsapp-logs") && <PlatformWhatsAppLogs />}
          </TabsContent>

          {/* Support Tokens Tab */}
          <TabsContent value="support-tokens" forceMount className={STICKY_TAB_CONTENT_CLASS}>
            {visitedTabs.has("support-tokens") && <PlatformSupportTokens />}
          </TabsContent>

          {/* Organizations Tab */}
          <TabsContent value="organizations" forceMount className={STICKY_TAB_CONTENT_CLASS}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold">Organizations</h2>
                {filteredOrgCount > 0 && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Showing {(safeOrgPage - 1) * ORG_PAGE_SIZE + 1}–
                    {Math.min(safeOrgPage * ORG_PAGE_SIZE, filteredOrgCount)} of {filteredOrgCount}
                    {orgSearch.trim() ? ` (filtered from ${erpOrganizations.length})` : ""}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                    placeholder="Search name, slug, #…"
                    className="pl-9"
                  />
                </div>
              <Button disabled={orgCount >= MAX_ORGANIZATIONS} onClick={() => openCreateOrg("business")}>
                <Plus className="h-4 w-4 mr-2" />
                Create Organization
              </Button>
              <Dialog open={createOrgOpen} onOpenChange={setCreateOrgOpen}>
                <DialogContent className="max-w-3xl gap-0 overflow-hidden p-0 max-h-[92vh] flex flex-col">
                  <DialogHeader className="space-y-1 border-b bg-gradient-to-r from-primary/10 via-primary/5 to-transparent px-6 py-5 text-left">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div>
                        <DialogTitle className="text-xl">
                          {orgType === "whatsapp" ? "Create WhatsApp Only Shop" : "Create New Organization"}
                        </DialogTitle>
                        <DialogDescription>
                          Set up the shop and its admin login in one step.
                        </DialogDescription>
                      </div>
                    </div>
                  </DialogHeader>

                  <div className="grid flex-1 gap-5 overflow-y-auto px-6 py-5 md:grid-cols-2">
                    {/* Step 1: organization */}
                    <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">1</span>
                        <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">Organization</h3>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="orgName">Organization name <span className="text-destructive">*</span></Label>
                        <Input
                          id="orgName"
                          value={orgName}
                          onChange={(e) => { setOrgName(e.target.value); setCustomSlug(""); }}
                          placeholder="e.g. Patel R Choice"
                          className="h-10"
                          autoFocus
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="customSlug">Login URL</Label>
                        <div className="flex h-10 items-center overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring">
                          <span className="flex h-full items-center border-r bg-muted px-3 text-xs text-muted-foreground">/</span>
                          <input
                            id="customSlug"
                            value={customSlug}
                            onChange={(e) => setCustomSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                            placeholder={generateSlug(orgName) || "auto from name"}
                            className="no-uppercase h-full flex-1 bg-transparent px-3 font-mono text-sm outline-none placeholder:text-muted-foreground/70"
                          />
                          <span className="flex h-full items-center px-3">
                            {isCheckingSlug && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                            {!isCheckingSlug && isSlugAvailable === true && <CheckCircle2 className="h-4 w-4 text-success" />}
                            {!isCheckingSlug && isSlugAvailable === false && <XCircle className="h-4 w-4 text-destructive" />}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {isSlugAvailable === false
                            ? "This URL is already taken. Type a different one."
                            : "Filled from the name. Type here only to change it."}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <Label>Type <span className="text-destructive">*</span></Label>
                        <div className="grid grid-cols-3 gap-2">
                          {([
                            { value: "business", label: "Business ERP", icon: Building2 },
                            { value: "school", label: "School ERP", icon: FileText },
                            { value: "whatsapp", label: "WhatsApp only", icon: Activity },
                          ] as const).map(({ value, label, icon: Icon }) => (
                            <button
                              key={value}
                              type="button"
                              onClick={() => setOrgType(value)}
                              className={cn(
                                "flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-xs font-medium transition-all",
                                orgType === value
                                  ? "border-primary bg-primary/10 text-primary shadow-sm ring-1 ring-primary"
                                  : "border-border text-muted-foreground hover:border-primary/50 hover:bg-muted/50",
                              )}
                            >
                              <Icon className="h-4 w-4" />
                              {label}
                            </button>
                          ))}
                        </div>
                        {orgType === "whatsapp" && (
                          <p className="text-xs text-muted-foreground">
                            Bulk WhatsApp site only, no ERP and no barcode series. The login below signs in on the WhatsApp site.
                          </p>
                        )}
                      </div>
                    </section>

                    {/* Step 2: admin login */}
                    <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">2</span>
                        <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">Admin login</h3>
                      </div>

                      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                        {([
                          { value: "new", label: "New user" },
                          { value: "existing", label: "Existing user" },
                          { value: "none", label: "Skip" },
                        ] as const).map(({ value, label }) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setAdminMode(value)}
                            className={cn(
                              "rounded-md px-2 py-1.5 text-xs font-medium transition-all",
                              adminMode === value
                                ? "bg-background text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {adminMode !== "none" ? (
                        <>
                          <div className="space-y-1.5">
                            <Label htmlFor="adminEmail">Email <span className="text-destructive">*</span></Label>
                            <Input
                              id="adminEmail"
                              type="email"
                              value={adminEmail}
                              onChange={(e) => setAdminEmail(e.target.value.trim().toLowerCase())}
                              placeholder="owner@example.com"
                              className="no-uppercase h-10"
                            />
                          </div>
                          {adminMode === "new" ? (
                            <div className="space-y-1.5">
                              <Label htmlFor="adminPassword">Password <span className="text-destructive">*</span></Label>
                              <div className="relative">
                                <Input
                                  id="adminPassword"
                                  type={showAdminPassword ? "text" : "password"}
                                  value={adminPassword}
                                  onChange={(e) => setAdminPassword(e.target.value)}
                                  placeholder="At least 6 characters"
                                  className="no-uppercase h-10 pr-10"
                                />
                                <button
                                  type="button"
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                                  tabIndex={-1}
                                >
                                  {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              This login already exists. It will be added to the new shop as Admin.
                            </p>
                          )}
                          <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
                            <Shield className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span>
                              Role: <span className="font-semibold text-foreground">Admin</span>. More users can be added later from the Users tab.
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                          <Users className="h-6 w-6" />
                          Only the organization is created. Add its login later from the Users tab.
                        </div>
                      )}
                    </section>
                  </div>

                  <DialogFooter className="flex-row items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4 sm:justify-between">
                    <p className="hidden text-xs text-muted-foreground sm:block">
                      Features are switched on later from the shop's Settings.
                    </p>
                    <div className="flex gap-2">
                      <Button variant="outline" onClick={() => setCreateOrgOpen(false)}>
                        Cancel
                      </Button>
                      <Button onClick={handleCreateOrg} disabled={createOrgMutation.isPending} className="min-w-[150px]">
                        {createOrgMutation.isPending ? (
                          <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Creating...</>
                        ) : adminMode === "none" ? "Create organization" : "Create shop & login"}
                      </Button>
                    </div>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              </div>
            </div>

            {filteredOrgCount === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10 border rounded-lg">
                {orgSearch.trim() ? "No organizations match your search" : "No organizations yet"}
              </p>
            ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {paginatedOrganizations.map((org) => {
                const orgMembers = members.filter(m => m.organization_id === org.id);
                const features = Array.isArray(org.enabled_features) ? org.enabled_features : [];
                
                return (
                  <Card key={org.id}>
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {org.organization_number != null && (
                            <Badge variant="outline" className="font-mono">
                              #{org.organization_number}
                            </Badge>
                          )}
                          <span>{org.name}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Badge
                            variant={org.organization_type === "school" ? "default" : "secondary"}
                            className={org.organization_type === "whatsapp" ? "bg-emerald-600 text-white hover:bg-emerald-600" : undefined}
                          >
                            {org.organization_type === "school"
                              ? "🎓 School"
                              : org.organization_type === "whatsapp"
                                ? "WhatsApp only"
                                : "Business"}
                          </Badge>
                        </div>
                      </CardTitle>
                      <CardDescription className="flex items-center justify-between">
                        <span>Created {formatDateDMY(org.created_at)}</span>
                        <Badge variant="outline" className="text-xs">{org.subscription_tier}</Badge>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {org.organization_type === "whatsapp" ? (
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Barcode Series:</span>
                          <span className="text-xs text-muted-foreground">None (WhatsApp only)</span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Barcode Series:</span>
                          <div className="flex items-center gap-2">
                            <span className="font-medium font-mono">{`${org.organization_number}0001001`}</span>
                            <Badge variant="outline" className="text-xs">
                              {(org.organization_number ?? 0) >= 10 ? "9-digit" : "8-digit"}
                            </Badge>
                          </div>
                        </div>
                      )}
                      {org.organization_type === "whatsapp" && WHATSAPP_SITE_URL ? (
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="shrink-0 text-muted-foreground">Login Link:</span>
                          <button
                            type="button"
                            className="truncate font-mono text-xs font-medium text-emerald-700 hover:underline"
                            title="Copy login link"
                            onClick={() => {
                              const link = `${WHATSAPP_SITE_URL}/${org.slug}`;
                              void navigator.clipboard?.writeText(link).then(
                                () => toast.success("Login link copied"),
                                () => toast.message(link),
                              );
                            }}
                          >
                            {WHATSAPP_SITE_URL.replace(/^https?:\/\//, "")}/{org.slug}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Login Slug:</span>
                          <span className="font-medium font-mono text-xs">/{org.slug}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">Users:</span>
                        <span className="font-medium">{orgMembers.length}</span>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">Features:</span>
                        <span className="font-medium">{features.length} enabled</span>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleAssignUser(org.id)}
                          className="flex-1"
                        >
                          <Users className="h-3 w-3 mr-1" />
                          Assign User
                        </Button>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const loginUrl = `${window.location.origin}/${org.slug}`;
                                  navigator.clipboard.writeText(loginUrl);
                                  toast.success("Login URL copied to clipboard!");
                                }}
                              >
                                <Link2 className="h-3 w-3" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Copy Login URL</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleEditFeatures(org)}
                        >
                          <Edit className="h-3 w-3" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
            )}

            {filteredOrgCount > 0 && orgTotalPages > 1 && (
              <Pagination className="pt-2">
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      href="#"
                      aria-disabled={safeOrgPage <= 1}
                      className={cn(safeOrgPage <= 1 && "pointer-events-none opacity-50")}
                      onClick={(e) => {
                        e.preventDefault();
                        if (safeOrgPage > 1) setOrgPage(safeOrgPage - 1);
                      }}
                    />
                  </PaginationItem>
                  {orgPageNumbers.map((p, idx) =>
                    p === "ellipsis" ? (
                      <PaginationItem key={`e-${idx}`}>
                        <PaginationEllipsis />
                      </PaginationItem>
                    ) : (
                      <PaginationItem key={p}>
                        <PaginationLink
                          href="#"
                          isActive={p === safeOrgPage}
                          onClick={(e) => {
                            e.preventDefault();
                            setOrgPage(p);
                          }}
                        >
                          {p}
                        </PaginationLink>
                      </PaginationItem>
                    ),
                  )}
                  <PaginationItem>
                    <PaginationNext
                      href="#"
                      aria-disabled={safeOrgPage >= orgTotalPages}
                      className={cn(safeOrgPage >= orgTotalPages && "pointer-events-none opacity-50")}
                      onClick={(e) => {
                        e.preventDefault();
                        if (safeOrgPage < orgTotalPages) setOrgPage(safeOrgPage + 1);
                      }}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </TabsContent>

          {/* Users Tab */}
          <TabsContent value="users" forceMount className={STICKY_TAB_CONTENT_CLASS}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold">Users</h2>
                {filteredMembers.length > 0 && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {filteredMembers.length} of {userCount} memberships
                    {userSearch.trim() ? " (filtered)" : ""}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search email, org, role…"
                    className="pl-9"
                  />
                </div>
              <Dialog open={createUserOpen} onOpenChange={setCreateUserOpen}>
                <DialogTrigger asChild>
                  <Button>
                    <Plus className="h-4 w-4 mr-2" />
                    Create User
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create New User</DialogTitle>
                    <DialogDescription>
                      Create a user account and assign to organization
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="userEmail">Email *</Label>
                      <Input
                        id="userEmail"
                        type="email"
                        value={userEmail}
                        onChange={(e) => setUserEmail(e.target.value)}
                        placeholder="user@example.com"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="userPassword">Temporary Password *</Label>
                      <div className="relative">
                        <Input
                          id="userPassword"
                          type={showUserPassword ? "text" : "password"}
                          value={userPassword}
                          onChange={(e) => setUserPassword(e.target.value)}
                          placeholder="Enter temporary password"
                          className="pr-10 no-uppercase"
                        />
                        <button
                          type="button"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          onClick={() => setShowUserPassword(!showUserPassword)}
                          tabIndex={-1}
                        >
                          {showUserPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="userOrg">Organization *</Label>
                      <Select value={userOrgId} onValueChange={setUserOrgId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select organization" />
                        </SelectTrigger>
                        <SelectContent>
                          {organizations.map((org) => (
                            <SelectItem key={org.id} value={org.id}>
                              {org.organization_number != null ? `#${org.organization_number} - ` : ""}{org.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <PlatformTargetOrgNote org={createTargetOrg} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="userRole">Role *</Label>
                      <Select value={userRole} onValueChange={(value: any) => setUserRole(value)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="manager">Manager</SelectItem>
                          <SelectItem value="user">User</SelectItem>
                          <SelectItem value="pos">POS (POS-only access)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setCreateUserOpen(false)}>
                      Cancel
                    </Button>
                    <Button onClick={handleCreateUser} disabled={createUserMutation.isPending}>
                      {createUserMutation.isPending ? "Creating..." : platformTargetOrgButtonLabel("Create user", createTargetOrg)}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              </div>
            </div>

            <Card>
              <CardContent className="pt-6">
                <div className="space-y-4">
                  {filteredMembers.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">
                      {userSearch.trim() ? "No users match your search" : "No users found"}
                    </p>
                  ) : (
                  filteredMembers.map((member) => (
                    <div
                      key={`${member.user_id}-${member.organization_id}`}
                      className="flex items-center justify-between p-4 border rounded-lg"
                    >
                      <div className="flex-1">
                        <p className="font-medium">{member.user_email}</p>
                        <p className="text-sm text-muted-foreground">
                          {member.org_name} • {member.role}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="capitalize">
                          {member.role}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleEditRole(member)}
                        >
                          <Edit className="h-3 w-3 mr-1" />
                          Edit Role
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleRemoveUser(member.user_id, member.organization_id)}
                        >
                          <UserX className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Settings Tab */}
          <TabsContent value="settings" forceMount className={`${STICKY_TAB_CONTENT_CLASS} space-y-6`}>
            {visitedTabs.has("settings") && (
              <>
                {/* Cloud Usage Widget */}
                <CloudUsageWidget />

                {/* Audit Log Section */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <FileText className="h-5 w-5" />
                      Audit Log
                    </CardTitle>
                    <CardDescription>
                      View recent platform activities across all organizations
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <AuditLogSection />
                  </CardContent>
                </Card>

                {/* Database Statistics */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Database className="h-5 w-5" />
                      Database Statistics
                    </CardTitle>
                    <CardDescription>
                      Overview of data across all organizations
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <DatabaseStatsSection organizations={organizations} />
                  </CardContent>
                </Card>

                {/* Stock Reconciliation */}
                <StockReconciliation />
              </>
            )}
          </TabsContent>
        </Tabs>

        {/* Assign User Dialog */}
        <Dialog open={assignUserOpen} onOpenChange={setAssignUserOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Assign User to Organization</DialogTitle>
              <DialogDescription>
                Add an existing user to {organizations.find(o => o.id === assignOrgId)?.name || "this organization"}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <PlatformTargetOrgNote org={assignTargetOrg} />
              <div className="space-y-2">
                <Label htmlFor="assignEmail">User Email *</Label>
                <Input
                  id="assignEmail"
                  type="email"
                  value={assignUserEmail}
                  onChange={(e) => setAssignUserEmail(e.target.value)}
                  placeholder="user@example.com"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="assignRole">Role *</Label>
                <Select value={assignUserRole} onValueChange={(value: any) => setAssignUserRole(value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="manager">Manager</SelectItem>
                    <SelectItem value="user">User</SelectItem>
                    <SelectItem value="pos">POS (POS-only access)</SelectItem>
                  </SelectContent>
                </Select>
                {assignUserRole === "pos" && (
                  <p className="text-xs text-muted-foreground">
                    Restricted to POS Sales / Sale Return. Same preset as Create User → POS.
                  </p>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAssignUserOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleSubmitAssignUser} disabled={assignUserMutation.isPending}>
                {assignUserMutation.isPending ? "Assigning..." : platformTargetOrgButtonLabel("Add user", assignTargetOrg)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit Features Dialog */}
        <Dialog open={editFeaturesOpen} onOpenChange={setEditFeaturesOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Features - {selectedOrg?.name}</DialogTitle>
              <DialogDescription>
                Toggle features on or off for this organization
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {AVAILABLE_FEATURES.map((feature) => (
                <div key={feature} className="flex items-center justify-between">
                  <Label htmlFor={`edit-${feature}`} className="capitalize">
                    {feature.replace(/_/g, " ")}
                  </Label>
                  <Switch
                    id={`edit-${feature}`}
                    checked={selectedFeatures.includes(feature)}
                    onCheckedChange={() => toggleFeature(feature)}
                  />
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditFeaturesOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => updateFeaturesMutation.mutate(selectedFeatures)}
                disabled={updateFeaturesMutation.isPending}
              >
                {updateFeaturesMutation.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>


        {/* Edit User Role Dialog */}
        <Dialog open={editMemberOpen} onOpenChange={setEditMemberOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit User Role</DialogTitle>
              <DialogDescription>
                Change the role for {selectedMember?.user_email} in {selectedMember?.org_name}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="editRole">New Role</Label>
                <Select value={newRole} onValueChange={(value: any) => setNewRole(value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="manager">Manager</SelectItem>
                    <SelectItem value="user">User</SelectItem>
                    <SelectItem value="pos">POS (POS-only access)</SelectItem>
                  </SelectContent>
                </Select>
                {newRole === "pos" && (
                  <p className="text-xs text-muted-foreground">
                    Applies POS-only menu permissions (stored as User role + preset).
                  </p>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditMemberOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => updateRoleMutation.mutate()}
                disabled={updateRoleMutation.isPending}
              >
                {updateRoleMutation.isPending ? "Updating..." : "Update Role"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Remove User Confirmation */}
        <AlertDialog open={!!removeUserId} onOpenChange={() => { setRemoveUserId(null); setRemoveOrgId(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove User from Organization</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to remove this user from the organization? They will lose access to all organization data.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => removeUserId && removeOrgId && removeUserMutation.mutate({ userId: removeUserId, orgId: removeOrgId })}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* All Users Dialog */}
        <Dialog open={allUsersOpen} onOpenChange={setAllUsersOpen}>
          <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                All Organization Users
              </DialogTitle>
              <DialogDescription>
                Complete list of users across all organizations with their details
              </DialogDescription>
            </DialogHeader>
            <AllUsersTable organizations={organizations} />
          </DialogContent>
        </Dialog>
      </div>
    </PlatformAdminLayout>
  );
}
