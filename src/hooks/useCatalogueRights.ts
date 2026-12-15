import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useUserRoles } from "@/hooks/useUserRoles";

/**
 * Product Catalogue (send the catalogue PDF): User Rights → Product Catalogue. Until that box is
 * saved it follows Stock Report, as before Dec 2026.
 */
export function useCanUseCatalogue(): boolean {
  const { hasMenuAccess, isAdmin: isAdminPermissions } = useUserPermissions();
  const { isAdmin } = useUserRoles();
  return isAdmin || isAdminPermissions || hasMenuAccess("product_catalogue");
}

/** Product photos from the phone: who may edit products (Product Master / Product Entry rights). */
export function useCanEditProductPhotos(): boolean {
  const { hasMenuAccess, isAdmin: isAdminPermissions } = useUserPermissions();
  const { isAdmin } = useUserRoles();
  return isAdmin || isAdminPermissions || hasMenuAccess("product_master") || hasMenuAccess("product_entry");
}
