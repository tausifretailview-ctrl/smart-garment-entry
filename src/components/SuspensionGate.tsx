import { ReactNode, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { movedToShopSlug } from "@/lib/myShopLinks";
import { storeOrgSlug } from "@/lib/orgSlug";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useUserRoles } from "@/hooks/useUserRoles";
import { SuspendedOrgScreen } from "./SuspendedOrgScreen";

// Routes that must stay accessible even when the org is suspended.
const ALLOW_PATHS = ["/auth", "/reset-password", "/platform-admin", "/pay", "/invoice/view", "/i/"];

export const SuspensionGate = ({ children }: { children: ReactNode }) => {
  const { currentOrganization, organizations, switchOrganization } = useOrganization();
  const { isPlatformAdmin } = useUserRoles();
  const location = useLocation();
  const navigate = useNavigate();

  // A suspended old copy of a shop that moved, opened by a login that is also in the present
  // shop (its admin, the owner): go to the present shop instead of the "suspended" screen.
  const movedTo = currentOrganization?.is_suspended
    ? movedToShopSlug(currentOrganization.settings, currentOrganization.slug)
    : null;
  const presentShop = movedTo ? organizations.find((o) => o.slug === movedTo && !o.is_suspended) : undefined;
  const presentShopId = presentShop?.id;
  const presentShopSlug = presentShop?.slug;
  useEffect(() => {
    if (!presentShopId || !presentShopSlug) return;
    storeOrgSlug(presentShopSlug);
    switchOrganization(presentShopId);
    navigate(`/${presentShopSlug}`, { replace: true });
  }, [presentShopId, presentShopSlug, switchOrganization, navigate]);

  const onAllowedPath =
    ALLOW_PATHS.some((p) => location.pathname.startsWith(p)) ||
    /\/[^/]+\/store(\/|$)/.test(location.pathname);

  if (presentShop) return null; // moving to the present shop (the effect above)

  if (
    currentOrganization?.is_suspended &&
    !isPlatformAdmin &&
    !onAllowedPath
  ) {
    return (
      <SuspendedOrgScreen
        orgName={currentOrganization.name}
        reason={currentOrganization.suspension_reason}
      />
    );
  }

  return <>{children}</>;
};

export default SuspensionGate;