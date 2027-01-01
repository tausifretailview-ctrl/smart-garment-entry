import { useState, useEffect } from "react";
import { Plus, Trash2, Edit, Check, X, Merge, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { withJwtRetry } from "@/lib/jwtRetry";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SizeGroupDeleteDialog } from "@/components/SizeGroupDeleteDialog";
import { SizeGroupMergeDialog } from "@/components/SizeGroupMergeDialog";
import { SizeGroupSplitDialog } from "@/components/SizeGroupSplitDialog";
import { readSizeGroupParts, sizeGroupPartLabel, type SizeGroupPart } from "@/lib/sizeGroupParts";
import {
  findDuplicateSizeGroup,
  friendlySizeGroupError,
  normalizeSizeGroupName,
} from "@/lib/sizeGroupActions";
import { insertSizeGroup, readSizeGroups, refreshSizeGroupsCache, updateSizeGroup } from "@/lib/data/sizeGroups";
import { useQueryClient } from "@tanstack/react-query";

interface SizeGroup {
  id: string;
  group_name: string;
  sizes: string[];
  /** Split into parts for the qty windows (SQL 246), [] when not split. */
  parts: SizeGroupPart[];
}

export function SizeGroupManagement() {
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const [sizeGroups, setSizeGroups] = useState<SizeGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<SizeGroup | null>(null);
  const [merging, setMerging] = useState(false);
  const [splitting, setSplitting] = useState<SizeGroup | null>(null);
  const [newGroup, setNewGroup] = useState({ group_name: "", sizes: "" });
  const [editGroup, setEditGroup] = useState({ group_name: "", sizes: "" });

  useEffect(() => {
    fetchSizeGroups();
  }, [currentOrganization?.id]);

  const fetchSizeGroups = async () => {
    if (!currentOrganization?.id) return;
    
    try {
      const { data, error } = await readSizeGroups(queryClient, currentOrganization.id);

      if (error) throw error;
      
      const typedData = (data || []).map(group => ({
        id: group.id,
        group_name: group.group_name,
        sizes: Array.isArray(group.sizes) ? group.sizes.map(s => String(s)) : [],
        parts: readSizeGroupParts((group as { parts?: unknown }).parts),
      }));
      
      // Check if "Free Size" group exists, if not create it
      const freeSizeExists = typedData.some(g => g.group_name.toLowerCase() === 'free size');
      if (!freeSizeExists) {
        const newGroup = await insertSizeGroup(currentOrganization.id, "Free Size", ["Free"]).catch(() => null);

        if (newGroup) {
          void refreshSizeGroupsCache(queryClient, currentOrganization.id);
          typedData.push({
            id: newGroup.id,
            group_name: newGroup.group_name,
            sizes: Array.isArray(newGroup.sizes) ? newGroup.sizes.map(s => String(s)) : [],
            parts: [],
          });
        }
      }
      
      setSizeGroups(typedData);
    } catch (error) {
      console.error("Error fetching size groups:", error);
      toast({
        title: "Error",
        description: "Failed to fetch size groups",
        variant: "destructive",
      });
    }
  };

  const handleAdd = async () => {
    if (!newGroup.group_name || !newGroup.sizes) {
      toast({
        title: "Validation Error",
        description: "Please fill in all fields",
        variant: "destructive",
      });
      return;
    }

    if (!currentOrganization?.id) {
      toast({
        title: "Error",
        description: "No organization selected",
        variant: "destructive",
      });
      return;
    }

    const duplicate = findDuplicateSizeGroup(sizeGroups, newGroup.group_name);
    if (duplicate) {
      toast({
        title: "Name already used",
        description: `Size group "${duplicate.group_name}" already exists. Please use a different name.`,
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    try {
      const sizesArray = newGroup.sizes.split(",").map(s => s.trim()).filter(s => s);
      
      const { error } = await withJwtRetry(() =>
        supabase
          .from("size_groups")
          .insert({
            group_name: normalizeSizeGroupName(newGroup.group_name),
            sizes: sizesArray,
            organization_id: currentOrganization.id,
          })
      );

      if (error) {
        console.error("Database error details:", error);
        throw error;
      }
      await refreshSizeGroupsCache(queryClient, currentOrganization.id);

      toast({
        title: "Success",
        description: "Size group added successfully",
      });

      setNewGroup({ group_name: "", sizes: "" });
      fetchSizeGroups();
    } catch (error: any) {
      console.error("Error adding size group:", error);
      const errorMessage = friendlySizeGroupError(error, "Failed to add size group");
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (group: SizeGroup) => {
    setEditingId(group.id);
    setEditGroup({
      group_name: group.group_name,
      sizes: group.sizes.join(", "),
    });
  };

  const handleSaveEdit = async () => {
    if (!editingId || !currentOrganization?.id) return;
    const orgId = currentOrganization.id;

    const sizesArray = editGroup.sizes.split(",").map(s => s.trim()).filter(s => s);
    if (!normalizeSizeGroupName(editGroup.group_name) || sizesArray.length === 0) {
      toast({
        title: "Validation Error",
        description: "Please enter group name and sizes",
        variant: "destructive",
      });
      return;
    }

    const duplicate = findDuplicateSizeGroup(sizeGroups, editGroup.group_name, editingId);
    if (duplicate) {
      toast({
        title: "Name already used",
        description: `Size group "${duplicate.group_name}" already exists. Please use a different name.`,
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    try {
      const { error } = await withJwtRetry(() =>
        updateSizeGroup(orgId, editingId, {
          group_name: normalizeSizeGroupName(editGroup.group_name),
          sizes: sizesArray,
        })
      );

      if (error) throw error;
      await refreshSizeGroupsCache(queryClient, currentOrganization?.id);

      toast({
        title: "Success",
        description: "Size group updated successfully",
      });

      setEditingId(null);
      fetchSizeGroups();
    } catch (error) {
      console.error("Error updating size group:", error);
      toast({
        title: "Error",
        description: friendlySizeGroupError(error, "Failed to update size group"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditGroup({ group_name: "", sizes: "" });
  };

  return (
    <>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Size Group Management</CardTitle>
          <CardDescription>
            Create and manage size groups for your products
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Add New Size Group */}
          <div className="border rounded-lg p-4 space-y-4">
            <h3 className="font-medium">Add New Size Group</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="new_group_name">Group Name</Label>
                <Input
                  id="new_group_name"
                  placeholder="e.g., S-XXL"
                  value={newGroup.group_name}
                  onChange={(e) =>
                    setNewGroup({ ...newGroup, group_name: e.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new_sizes">Sizes (comma separated)</Label>
                <Input
                  id="new_sizes"
                  placeholder="e.g., S, M, L, XL, XXL"
                  value={newGroup.sizes}
                  onChange={(e) =>
                    setNewGroup({ ...newGroup, sizes: e.target.value })
                  }
                />
              </div>
            </div>
            <Button onClick={handleAdd} disabled={loading}>
              <Plus className="h-4 w-4 mr-2" />
              Add Size Group
            </Button>
          </div>

          {/* Size Groups List */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {sizeGroups.length} size group{sizeGroups.length === 1 ? "" : "s"}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMerging(true)}
              disabled={sizeGroups.length < 2}
              data-testid="size-group-merge-button"
              title="Made the same size group twice? Merge them into one; their products move with them."
            >
              <Merge className="h-4 w-4 mr-2" />
              Merge size groups
            </Button>
          </div>
          <div className="border rounded-lg">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Group Name</TableHead>
                  <TableHead>Sizes</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sizeGroups.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground">
                      No size groups found. Add one to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  sizeGroups.map((group) => (
                    <TableRow key={group.id}>
                      <TableCell>
                        {editingId === group.id ? (
                          <Input
                            value={editGroup.group_name}
                            onChange={(e) =>
                              setEditGroup({ ...editGroup, group_name: e.target.value })
                            }
                          />
                        ) : (
                          <span className="font-medium">{group.group_name}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {editingId === group.id ? (
                          <Input
                            value={editGroup.sizes}
                            onChange={(e) =>
                              setEditGroup({ ...editGroup, sizes: e.target.value })
                            }
                            placeholder="e.g., S, M, L"
                          />
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {group.sizes.map((size, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center px-2 py-1 rounded-md bg-secondary text-secondary-foreground text-xs"
                              >
                                {size}
                              </span>
                            ))}
                            {group.parts.length ? (
                              <div className="w-full text-xs font-semibold text-violet-700" data-testid="size-group-parts">
                                Split: {group.parts.map((p, i) => sizeGroupPartLabel(p, i)).join(" | ")}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {editingId === group.id ? (
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={handleSaveEdit}
                              disabled={loading}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={handleCancelEdit}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleEdit(group)}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setSplitting(group)}
                              disabled={group.sizes.length < 2}
                              title="Split into 2-3 parts (each part its own table in the size window)"
                              data-testid="size-group-split-button"
                            >
                              <Scissors className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeletingGroup(group)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Delete (moves products off the group first when in use) */}
      <SizeGroupDeleteDialog
        organizationId={currentOrganization?.id}
        group={deletingGroup}
        allGroups={sizeGroups}
        onClose={() => setDeletingGroup(null)}
        onDeleted={() => fetchSizeGroups()}
      />

      <SizeGroupSplitDialog
        organizationId={currentOrganization?.id}
        group={splitting}
        onClose={() => setSplitting(null)}
        onSaved={async () => {
          await refreshSizeGroupsCache(queryClient, currentOrganization?.id);
          fetchSizeGroups();
        }}
      />

      <SizeGroupMergeDialog
        organizationId={currentOrganization?.id}
        open={merging}
        allGroups={sizeGroups}
        onClose={() => setMerging(false)}
        onMerged={async () => {
          await refreshSizeGroupsCache(queryClient, currentOrganization?.id);
          fetchSizeGroups();
        }}
      />
    </>
  );
}
