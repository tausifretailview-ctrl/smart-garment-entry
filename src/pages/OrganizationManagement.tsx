import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { supabase } from "@/integrations/supabase/client";
import {
  createAdditionalOrganization,
  persistAdditionalOrgSession,
  type CreateOrganizationRpcClient,
} from "@/utils/createAdditionalOrganization";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "sonner";
import { BackToDashboard } from "@/components/BackToDashboard";
import { OrganizationSelector } from "@/components/OrganizationSelector";
import { Building2, Clock, Crown, Users, Plus, Loader2, UserX, Copy, Eye, EyeOff, CheckCircle2, XCircle, Save, AlertTriangle } from "lucide-react";
import { shopNameToSlug } from "@/lib/myShopLinks";
import { Checkbox } from "@/components/ui/checkbox";
import { ListTableSkeleton } from "@/components/skeletons/ListPageSkeleton";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchOrganizationLoginHistory, formatOrgLoginAt } from "@/utils/orgLoginAudit";
import { DC_USER_ORG_ROLE, DC_USER_ROLE_OPTION } from "@/constants/dcUserPermissionsPreset";
import { applyDcUserPreset, clearDcUserFlag, fetchDcOnlyModeReady, fetchDcUserIds } from "@/utils/dcUserRole";
import { formatDateDMY } from "@/lib/dateDisplay";
import { refreshShopUsersCache } from "@/lib/data/shopUsers";

type OrgRole = "admin" | "manager" | "user";
/** Role picker value: an org role, or "dc_user" (manager + DC User rights). */
type RoleChoice = OrgRole | typeof DC_USER_ROLE_OPTION;

const toOrgRole = (choice: RoleChoice): OrgRole =>
  choice === DC_USER_ROLE_OPTION ? DC_USER_ORG_ROLE : choice;

const AVAILABLE_FEATURES = [
  { id: "advanced_reports", name: "Advanced Reports", tier: "professional" },
  { id: "loyalty_points", name: "Loyalty Points System", tier: "professional" },
  { id: "multi_location", name: "Multi-Location Support", tier: "enterprise" },
  { id: "custom_branding", name: "Custom Branding", tier: "basic" },
  { id: "api_access", name: "API Access", tier: "enterprise" },
  { id: "bulk_operations", name: "Bulk Operations", tier: "professional" },
];

export default function OrganizationManagement() {
  const { user } = useAuth();
  const { currentOrganization, organizationRole, organizations } = useOrganization();
  const queryClient = useQueryClient();
  const [orgName, setOrgName] = useState(currentOrganization?.name || "");
  const [selectedTier, setSelectedTier] = useState<string>(currentOrganization?.subscription_tier || "free");
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const [isAddExistingUserOpen, setIsAddExistingUserOpen] = useState(false);
  const [isCreateAdditionalOrgOpen, setIsCreateAdditionalOrgOpen] = useState(false);
  const [additionalOrgName, setAdditionalOrgName] = useState("");
  /** A shop with this name already exists (in this login's list, or anywhere by its link). */
  const [duplicateShop, setDuplicateShop] = useState<{ name: string; slug: string; mine: boolean } | null>(null);
  const [duplicateAck, setDuplicateAck] = useState(false);
  const [isCreatingAdditionalOrg, setIsCreatingAdditionalOrg] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [existingUserEmail, setExistingUserEmail] = useState("");
  const [newUserRole, setNewUserRole] = useState<RoleChoice>("user");
  const [existingUserRole, setExistingUserRole] = useState<RoleChoice>("user");

  // Slug editing state
  const [editableSlug, setEditableSlug] = useState(currentOrganization?.slug || "");
  const [isCheckingSlug, setIsCheckingSlug] = useState(false);
  const [isSlugAvailable, setIsSlugAvailable] = useState<boolean | null>(null);
  const [isSavingSlug, setIsSavingSlug] = useState(false);

  const isAdmin = organizationRole === "admin";
  // Members (get-users pages through every login) and login history only load
  // once their tab is opened, so the default General tab opens without them.
  const [activeTab, setActiveTab] = useState("general");
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(["general"]));
  const handleTabChange = (value: string) => {
    setActiveTab(value);
    setVisitedTabs((prev) => (prev.has(value) ? prev : new Set(prev).add(value)));
  };

  // Sync editableSlug when org changes
  useEffect(() => {
    setEditableSlug(currentOrganization?.slug || "");
    setIsSlugAvailable(null);
  }, [currentOrganization?.slug]);

  // Debounced slug availability check (only when slug differs from current)
  useEffect(() => {
    const slug = editableSlug.trim();
    if (!slug || slug === currentOrganization?.slug) {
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
          .eq("slug", slug)
          .neq("id", currentOrganization?.id || "");
        setIsSlugAvailable(count === 0);
      } catch {
        setIsSlugAvailable(null);
      } finally {
        setIsCheckingSlug(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [editableSlug, currentOrganization?.slug, currentOrganization?.id]);

  // Fetch organization members with user details
  const { data: members = [], isLoading: membersLoading } = useQuery({
    queryKey: ["organization-members", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization) return [];
      
      const { data: memberData, error: memberError } = await supabase
        .from("organization_members")
        .select("*")
        .eq("organization_id", currentOrganization.id);

      if (memberError) throw memberError;
      
      // Fetch user emails using the edge function
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return memberData;

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-users`,
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        }
      );

      if (response.ok) {
        const { users } = await response.json();
        return memberData.map(member => ({
          ...member,
          email: users.find((u: any) => u.id === member.user_id)?.email || 'Unknown',
          created_at_user: users.find((u: any) => u.id === member.user_id)?.created_at
        }));
      }
      
      return memberData;
    },
    enabled: !!currentOrganization && visitedTabs.has("members"),
  });

  const { data: loginHistory, isLoading: loginHistoryLoading } = useQuery({
    queryKey: ["org-login-history", currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization) return [];
      return fetchOrganizationLoginHistory(supabase, currentOrganization.id);
    },
    enabled: !!currentOrganization && visitedTabs.has("activity"),
  });

  const updateOrgMutation = useMutation({
    mutationFn: async (updates: any) => {
      if (!currentOrganization) throw new Error("No organization selected");
      
      const { error } = await supabase
        .from("organizations")
        .update(updates)
        .eq("id", currentOrganization.id);

      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Organization updated successfully");
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
    },
    onError: (error: any) => {
      toast.error(error.message || "Failed to update organization");
    },
  });

  const handleSaveSettings = () => {
    updateOrgMutation.mutate({
      name: orgName,
      subscription_tier: selectedTier,
    });
  };

  // Patel R Choice (Nov 2026): shops were added again with the same names; each became a second,
  // empty shop with a "-1" link, and staff added there could not sign in at the shop's own link.
  useEffect(() => {
    setDuplicateAck(false);
    const name = additionalOrgName.trim();
    const slug = shopNameToSlug(name);
    if (!name || !slug || !isCreateAdditionalOrgOpen) {
      setDuplicateShop(null);
      return;
    }
    const mine = organizations.find((o) => o.name.trim().toLowerCase() === name.toLowerCase() || o.slug === slug);
    if (mine) {
      setDuplicateShop({ name: mine.name, slug: mine.slug, mine: true });
      return;
    }
    setDuplicateShop(null);
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await supabase.rpc("get_org_public_info" as never, { p_slug: slug } as never);
        const found = data as { name?: string; slug?: string } | null;
        if (!cancelled && found?.slug) setDuplicateShop({ name: found.name || name, slug: found.slug, mine: false });
      } catch {
        /* no warning when the check cannot run */
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [additionalOrgName, isCreateAdditionalOrgOpen, organizations]);

  const handleCreateAdditionalOrganization = async () => {
    if (duplicateShop && !duplicateAck) {
      toast.error(`A shop named ${duplicateShop.name} already exists. Tick the box to create a separate new shop.`);
      return;
    }
    if (!user) {
      toast.error("You must be signed in to create an organization");
      return;
    }
    const name = additionalOrgName.trim();
    if (!name) {
      toast.error("Please enter an organization name");
      return;
    }
    setIsCreatingAdditionalOrg(true);
    try {
      const org = await createAdditionalOrganization(
        supabase as unknown as CreateOrganizationRpcClient,
        {
          name,
          userId: user.id,
        },
      );
      const path = persistAdditionalOrgSession(user.id, org);
      queryClient.clear();
      toast.success(`${org.name} created. You are its administrator.`, {
        description: `Its login link: ${window.location.host}/${org.slug}`,
      });
      setIsCreateAdditionalOrgOpen(false);
      setAdditionalOrgName("");
      // Full load so OrganizationContext refetches memberships (both orgs) before
      // OrgLayout evaluates the new slug — a client navigate with a stale list
      // would look like cross-org access and sign the user out.
      window.location.assign(path);
    } catch (error: any) {
      console.error("Error creating additional organization:", error);
      toast.error(error.message || "Failed to create organization");
    } finally {
      setIsCreatingAdditionalOrg(false);
    }
  };

  const handleSaveSlug = async () => {
    const slug = editableSlug.trim();
    if (!slug) { toast.error("Slug cannot be empty"); return; }
    if (slug === currentOrganization?.slug) { toast.info("Slug is unchanged"); return; }
    if (isSlugAvailable === false) { toast.error("This slug is already taken"); return; }
    if (!/^[a-z0-9-]+$/.test(slug)) { toast.error("Slug can only contain lowercase letters, numbers, and hyphens"); return; }

    setIsSavingSlug(true);
    try {
      const { error } = await supabase
        .from("organizations")
        .update({ slug })
        .eq("id", currentOrganization!.id);
      if (error) throw error;
      toast.success("Login URL slug updated! Users must now use the new URL.");
      queryClient.invalidateQueries({ queryKey: ["organizations"] });
    } catch (err: any) {
      const msg = err.message || "";
      if (msg.includes("unique") || msg.includes("duplicate")) {
        toast.error("This slug is already taken by another organization.");
      } else {
        toast.error(msg || "Failed to update slug");
      }
    } finally {
      setIsSavingSlug(false);
    }
  };

  const toggleFeature = (featureId: string, enabled: boolean) => {
    if (!currentOrganization) return;

    const currentFeatures = currentOrganization.enabled_features || [];
    const newFeatures = enabled
      ? [...currentFeatures, featureId]
      : currentFeatures.filter((f) => f !== featureId);

    updateOrgMutation.mutate({
      enabled_features: newFeatures,
    });
  };

  // DC User role: offered once the 25 Oct 2026 DC User SQL is on the database.
  const { data: dcOnlyReady = false } = useQuery({
    queryKey: ["dc-only-ready", currentOrganization?.id],
    queryFn: () => fetchDcOnlyModeReady(supabase),
    enabled: !!currentOrganization && visitedTabs.has("members"),
    staleTime: (query) => (query.state.data === true ? Infinity : 60_000),
    retry: 1,
  });

  const { data: dcUserIds = [] } = useQuery({
    queryKey: ["org-dc-users", currentOrganization?.id],
    queryFn: () => fetchDcUserIds(supabase, currentOrganization!.id),
    enabled: !!currentOrganization && visitedTabs.has("members"),
  });

  const refreshDcUsers = () => {
    void queryClient.invalidateQueries({ queryKey: ["org-dc-users"] });
    void queryClient.invalidateQueries({ queryKey: ["user-permissions"] });
    void queryClient.invalidateQueries({ queryKey: ["user_permissions"] });
  };

  const createUserMutation = useMutation({
    mutationFn: async (userData: { email: string; password: string; role: RoleChoice }) => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");
      if (!currentOrganization?.id) throw new Error("No organization selected");

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-org-user`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: userData.email,
            password: userData.password,
            role: toOrgRole(userData.role),
            organizationId: currentOrganization.id,
          }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create user');
      }

      const result = await response.json();
      if (userData.role === DC_USER_ROLE_OPTION) {
        const userId = result?.user?.id as string | undefined;
        try {
          if (!userId) throw new Error("no user id");
          await applyDcUserPreset(supabase, currentOrganization.id, userId);
        } catch {
          void queryClient.invalidateQueries({ queryKey: ["organization-members"] });
          void refreshShopUsersCache(queryClient);
          throw new Error(
            'User was created as Manager, but DC User rights were not saved. Pick "DC User" in their Role box to try again.',
          );
        }
      }
      return result;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["organization-members"] });
      void refreshShopUsersCache(queryClient);
      if (variables.role === DC_USER_ROLE_OPTION) refreshDcUsers();
      setIsCreateUserOpen(false);
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserRole("user");
      toast.success(
        variables.role === DC_USER_ROLE_OPTION
          ? "DC User created. This login sees only DC purchases, stock, sales and reports."
          : "User created successfully. They can now log in with their credentials.",
      );
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const addExistingUserMutation = useMutation({
    mutationFn: async (userData: { email: string; role: RoleChoice }) => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");
      if (!currentOrganization?.id) throw new Error("No organization selected");

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/add-existing-user`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: userData.email,
            role: toOrgRole(userData.role),
            organizationId: currentOrganization.id,
          }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to add user');
      }

      const result = await response.json();
      if (userData.role === DC_USER_ROLE_OPTION) {
        const userId = result?.user?.id as string | undefined;
        try {
          if (!userId) throw new Error("no user id");
          await applyDcUserPreset(supabase, currentOrganization.id, userId);
        } catch {
          void queryClient.invalidateQueries({ queryKey: ["organization-members"] });
          void refreshShopUsersCache(queryClient);
          throw new Error(
            'User was added as Manager, but DC User rights were not saved. Pick "DC User" in their Role box to try again.',
          );
        }
      }
      return result;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["organization-members"] });
      void refreshShopUsersCache(queryClient);
      if (variables.role === DC_USER_ROLE_OPTION) refreshDcUsers();
      setIsAddExistingUserOpen(false);
      setExistingUserEmail("");
      setExistingUserRole("user");
      toast.success(
        variables.role === DC_USER_ROLE_OPTION
          ? "DC User added. This login sees only DC purchases, stock, sales and reports."
          : "User added to organization successfully",
      );
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (userId: string) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      
      const { error } = await supabase
        .from("organization_members")
        .delete()
        .eq("organization_id", currentOrganization.id)
        .eq("user_id", userId);
      
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["organization-members"] });
      void refreshShopUsersCache(queryClient);
      toast.success("User removed from organization");
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const updateMemberRoleMutation = useMutation({
    mutationFn: async ({ userId, role: choice }: { userId: string; role: RoleChoice }) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      const role = toOrgRole(choice);
      
      const { error } = await supabase
        .from("organization_members")
        .update({ role })
        .eq("organization_id", currentOrganization.id)
        .eq("user_id", userId);
      
      if (error) throw error;

      // Also update user_roles table
      const { error: deleteError } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", userId);

      if (!deleteError) {
        // Checked: the old role row is already gone, so a failed insert would leave the user with none.
        const { error: roleInsertError } = await supabase
          .from("user_roles")
          .insert({ user_id: userId, role: role as any });
        if (roleInsertError) throw roleInsertError;
      }

      // DC User = manager + DC User rights; any other role turns "DC User (only DC)" off.
      if (choice === DC_USER_ROLE_OPTION) {
        await applyDcUserPreset(supabase, currentOrganization.id, userId);
      } else if (dcUserIds.includes(userId)) {
        await clearDcUserFlag(supabase, currentOrganization.id, userId);
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["organization-members"] });
      void refreshShopUsersCache(queryClient);
      refreshDcUsers();
      toast.success(
        variables.role === DC_USER_ROLE_OPTION
          ? "Now a DC User: sees only DC purchases, stock, sales and reports."
          : "User role updated successfully",
      );
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  if (!currentOrganization) {
    return (
      <div className="w-full px-6 py-6">
        <BackToDashboard />
        <Card className="mt-6">
          <CardContent className="pt-6">
            <p className="text-center text-muted-foreground">No organization selected</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="w-full px-6 py-6">
        <BackToDashboard />
        <Card className="mt-6">
          <CardContent className="pt-6">
            <p className="text-center text-muted-foreground">
              Only administrators can manage organization settings
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full px-6 py-6 space-y-6">
      <BackToDashboard />

      <div className="flex items-center gap-3">
        <Building2 className="h-8 w-8 text-primary" />
        <div>
          <h1 className="text-3xl font-bold">Organization Management</h1>
          <p className="text-muted-foreground">Manage your organization settings and features</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
        <TabsList>
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="features">Features</TabsTrigger>
          <TabsTrigger value="members">Members</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="space-y-6">
          {organizations.length > 1 && (
            <Card>
              <CardHeader>
                <CardTitle>Switch to another company</CardTitle>
                <CardDescription>
                  You have access to multiple organizations. Switch without leaving the dashboard.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <OrganizationSelector />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Add another organization</CardTitle>
              <CardDescription>
                Create a fully independent firm with its own GSTIN, stock, customers, products, and accounts. It starts on the Free plan and can be billed separately from this organization.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Dialog open={isCreateAdditionalOrgOpen} onOpenChange={setIsCreateAdditionalOrgOpen}>
                <DialogTrigger asChild>
                  <Button type="button">
                    <Plus className="h-4 w-4 mr-2" />
                    Add another organization
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add another organization</DialogTitle>
                    <DialogDescription>
                      This does not replace or merge with {currentOrganization.name}. You will be the administrator of the new firm. Existing companies stay in the switcher.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="additional-org-name">Organization Name</Label>
                      <Input
                        id="additional-org-name"
                        type="text"
                        placeholder="Enter organization name"
                        value={additionalOrgName}
                        onChange={(e) => setAdditionalOrgName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleCreateAdditionalOrganization();
                          }
                        }}
                        disabled={isCreatingAdditionalOrg}
                      />
                    </div>
                    {duplicateShop && (
                      <div
                        className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
                        data-testid="duplicate-shop-warning"
                      >
                        <p className="flex items-start gap-2 font-semibold">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          A shop named {duplicateShop.name} already exists
                          {duplicateShop.mine ? " in your list" : ""} (link /{duplicateShop.slug}).
                        </p>
                        <p>
                          Creating it here makes a <b>new, empty shop</b> with a different link (/{duplicateShop.slug}-1),
                          with its own stock, customers and staff. Staff added to it cannot sign in at /{duplicateShop.slug}.
                        </p>
                        <p>
                          {duplicateShop.mine
                            ? "To work in the existing shop, pick it in the shop switcher."
                            : "To work in the existing shop, ask its admin to add your login (Members → Add Existing User)."}
                        </p>
                        <label className="flex items-center gap-2 font-medium">
                          <Checkbox
                            checked={duplicateAck}
                            onCheckedChange={(v) => setDuplicateAck(v === true)}
                            aria-label="Create a separate new shop anyway"
                          />
                          Create a separate new shop anyway
                        </label>
                      </div>
                    )}
                  </div>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setIsCreateAdditionalOrgOpen(false)}
                      disabled={isCreatingAdditionalOrg}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      onClick={handleCreateAdditionalOrganization}
                      disabled={isCreatingAdditionalOrg || (!!duplicateShop && !duplicateAck)}
                    >
                      {isCreatingAdditionalOrg ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Creating...
                        </>
                      ) : (
                        "Create organization"
                      )}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Organization Details</CardTitle>
              <CardDescription>Update your organization information</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="orgName">Organization Name</Label>
                <Input
                  id="orgName"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tier">Subscription Tier</Label>
                <Select value={selectedTier} onValueChange={setSelectedTier}>
                  <SelectTrigger id="tier">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="free">Free</SelectItem>
                    <SelectItem value="basic">Basic</SelectItem>
                    <SelectItem value="professional">Professional</SelectItem>
                    <SelectItem value="enterprise">Enterprise</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Login URL Slug</Label>
                <div className="flex gap-2 items-center">
                  <span className="text-sm text-muted-foreground font-mono shrink-0">{window.location.origin}/</span>
                  <div className="relative flex-1">
                    <Input
                      value={editableSlug}
                      onChange={(e) => setEditableSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      className="font-mono"
                      placeholder={currentOrganization.slug}
                    />
                  </div>
                  <Button
                    variant="outline"
                    onClick={handleSaveSlug}
                    disabled={isSavingSlug || isCheckingSlug || editableSlug.trim() === currentOrganization.slug}
                  >
                    {isSavingSlug ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`${window.location.origin}/${currentOrganization.slug}`);
                      toast.success("Login URL copied!");
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                {/* Availability indicator */}
                {editableSlug.trim() && editableSlug.trim() !== currentOrganization.slug && (
                  <div className="flex items-center gap-2 mt-1">
                    {isCheckingSlug && <><Loader2 className="h-3 w-3 animate-spin text-muted-foreground" /><span className="text-xs text-muted-foreground">Checking...</span></>}
                    {!isCheckingSlug && isSlugAvailable === true && (
                      <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3 w-3" /> Available</span>
                    )}
                    {!isCheckingSlug && isSlugAvailable === false && (
                      <span className="flex items-center gap-1 text-xs text-destructive"><XCircle className="h-3 w-3" /> Already taken by another organization</span>
                    )}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  This is your organization's login URL. Only lowercase letters, numbers, and hyphens. 
                  <strong className="text-foreground"> Changing this will break existing bookmarks.</strong>
                </p>
              </div>

              <Button onClick={handleSaveSettings}>Save Changes</Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="features" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Crown className="h-5 w-5" />
                Feature Management
              </CardTitle>
              <CardDescription>
                Enable or disable features for your organization
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {AVAILABLE_FEATURES.map((feature) => {
                const isEnabled = currentOrganization.enabled_features?.includes(feature.id);
                return (
                  <div
                    key={feature.id}
                    className="flex items-center justify-between p-4 border rounded-lg"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{feature.name}</span>
                        <Badge variant="secondary" className="capitalize">
                          {feature.tier}
                        </Badge>
                      </div>
                    </div>
                    <Switch
                      checked={isEnabled}
                      onCheckedChange={(checked) => toggleFeature(feature.id, checked)}
                    />
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="members" className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Organization Members
                </CardTitle>
                <CardDescription>Manage who has access to this organization</CardDescription>
              </div>
              <div className="flex gap-2">
                <Dialog open={isAddExistingUserOpen} onOpenChange={setIsAddExistingUserOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline">
                      <Users className="h-4 w-4 mr-2" />
                      Add Existing User
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add Existing User</DialogTitle>
                      <DialogDescription>
                        Add a user who already has an account to your organization.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <div className="space-y-2">
                        <Label htmlFor="existing-email">Email Address</Label>
                        <Input
                          id="existing-email"
                          type="email"
                          placeholder="user@example.com"
                          value={existingUserEmail}
                          onChange={(e) => setExistingUserEmail(e.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="existing-role">Role</Label>
                        <Select value={existingUserRole} onValueChange={(value: any) => setExistingUserRole(value)}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="user">User</SelectItem>
                            <SelectItem value="manager">Manager</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem value={DC_USER_ROLE_OPTION} disabled={!dcOnlyReady}>
                              {dcOnlyReady ? "DC User (only DC)" : "DC User (run DC User SQL first)"}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        {existingUserRole === DC_USER_ROLE_OPTION && <DcUserRoleNote />}
                      </div>
                    </div>
                    <DialogFooter>
                      <Button
                        variant="outline"
                        onClick={() => setIsAddExistingUserOpen(false)}
                        disabled={addExistingUserMutation.isPending}
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={() => {
                          if (!existingUserEmail) {
                            toast.error("Please enter an email address");
                            return;
                          }
                          addExistingUserMutation.mutate({
                            email: existingUserEmail,
                            role: existingUserRole,
                          });
                        }}
                        disabled={addExistingUserMutation.isPending}
                      >
                        {addExistingUserMutation.isPending && (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        )}
                        Add User
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                <Dialog open={isCreateUserOpen} onOpenChange={setIsCreateUserOpen}>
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
                      Add a new user to your organization. They will be able to log in immediately with the provided credentials.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label htmlFor="email">Email</Label>
                      <Input
                        id="email"
                        type="email"
                        placeholder="user@example.com"
                        value={newUserEmail}
                        onChange={(e) => setNewUserEmail(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="password">Temporary Password</Label>
                      <div className="relative">
                        <Input
                          id="password"
                          type={showNewUserPassword ? "text" : "password"}
                          placeholder="Enter a secure password"
                          value={newUserPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                          className="pr-10 no-uppercase"
                        />
                        <button
                          type="button"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          onClick={() => setShowNewUserPassword(!showNewUserPassword)}
                          tabIndex={-1}
                        >
                          {showNewUserPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        User can change this after first login
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="role">Role</Label>
                      <Select value={newUserRole} onValueChange={(value: any) => setNewUserRole(value)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="user">User</SelectItem>
                          <SelectItem value="manager">Manager</SelectItem>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value={DC_USER_ROLE_OPTION} disabled={!dcOnlyReady}>
                            {dcOnlyReady ? "DC User (only DC)" : "DC User (run DC User SQL first)"}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      {newUserRole === "manager" && (
                        <div className="mt-2 p-3 bg-muted rounded-md text-xs space-y-1">
                          <p className="font-medium">Manager Permissions:</p>
                          <p className="text-muted-foreground">✅ Access: Purchases, Reports, Customers, Suppliers, Employees</p>
                          <p className="text-muted-foreground">❌ Cannot: Manage settings or organization</p>
                        </div>
                      )}
                      {newUserRole === DC_USER_ROLE_OPTION && <DcUserRoleNote />}
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => setIsCreateUserOpen(false)}
                      disabled={createUserMutation.isPending}
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={() => {
                        if (!newUserEmail || !newUserPassword) {
                          toast.error("Please fill in all fields");
                          return;
                        }
                        createUserMutation.mutate({
                          email: newUserEmail,
                          password: newUserPassword,
                          role: newUserRole,
                        });
                      }}
                      disabled={createUserMutation.isPending}
                    >
                      {createUserMutation.isPending && (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      )}
                      Create User
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              {membersLoading ? (
                <ListTableSkeleton rows={5} columns={4} />
              ) : (
                <div className="space-y-4">
                  {members.map((member: any) => (
                    <div key={member.id} className="flex items-center justify-between py-3 border-b last:border-0">
                      <div className="flex-1">
                        <p className="font-medium">{member.email || `User ID: ${member.user_id}`}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <Badge variant="secondary" className="capitalize">
                            {member.role}
                          </Badge>
                          {dcUserIds.includes(member.user_id) && (
                            <Badge className="bg-orange-100 text-orange-800 hover:bg-orange-100 dark:bg-orange-950 dark:text-orange-200">
                              DC User
                            </Badge>
                          )}
                          <span className="text-xs text-muted-foreground">
                            Joined {formatDateDMY(member.created_at)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Select
                          value={dcUserIds.includes(member.user_id) ? DC_USER_ROLE_OPTION : member.role}
                          onValueChange={(newRole) => {
                            if (
                              newRole === DC_USER_ROLE_OPTION &&
                              !confirm(
                                `Make ${member.email || "this user"} a DC User?\n\nTheir User Rights are replaced with the DC User set: only DC purchases, DC stock, DC sales and DC reports. GST bills are hidden from this login.`,
                              )
                            ) {
                              return;
                            }
                            updateMemberRoleMutation.mutate({
                              userId: member.user_id,
                              role: newRole as RoleChoice,
                            });
                          }}
                        >
                          <SelectTrigger className="w-36">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="user">User</SelectItem>
                            <SelectItem value="manager">Manager</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem
                              value={DC_USER_ROLE_OPTION}
                              disabled={!dcOnlyReady && !dcUserIds.includes(member.user_id)}
                            >
                              DC User
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            if (confirm(`Remove ${member.email || 'this user'} from the organization?`)) {
                              removeMemberMutation.mutate(member.user_id);
                            }
                          }}
                          disabled={removeMemberMutation.isPending}
                        >
                          <UserX className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                Recent Logins
              </CardTitle>
              <CardDescription>Who signed in, and when — most recent first</CardDescription>
            </CardHeader>
            <CardContent>
              {loginHistoryLoading ? (
                <ListTableSkeleton rows={5} columns={2} />
              ) : (
                <>
                  {loginHistory?.map((entry) => (
                    <div key={`${entry.user_email}-${entry.logged_in_at}`} className="flex items-center justify-between py-3 border-b last:border-0">
                      <span className="text-sm">{entry.user_email}</span>
                      <span className="text-sm text-muted-foreground">
                        {formatOrgLoginAt(entry.logged_in_at)}
                      </span>
                    </div>
                  ))}
                  {(!loginHistory || loginHistory.length === 0) && (
                    <p className="text-sm text-muted-foreground py-4">No login activity recorded yet.</p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function DcUserRoleNote() {
  return (
    <div className="mt-2 p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900 rounded-md text-xs space-y-1">
      <p className="font-medium">DC User (saved as Manager):</p>
      <p className="text-muted-foreground">✅ Sees only DC (No GST) purchases, DC stock, DC sales and DC reports</p>
      <p className="text-muted-foreground">✅ Purchase Entry opens with DC Purchase ticked</p>
      <p className="text-muted-foreground">❌ GST bills, Accounts and Settings stay hidden (change in User Rights)</p>
    </div>
  );
}
