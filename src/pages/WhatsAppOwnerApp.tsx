import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useWaAppManifest } from "@/hooks/useWaAppManifest";
import { fetchEveryShop, isSoftwareOwner } from "@/lib/data/waOwner";
import { WA_APP_NAME, WA_OWNER_SLUG, waAppHomePath } from "@/lib/waApp";
import { isWaAppMode, rememberWaOwnerView } from "@/lib/waAppMode";
import { ownerScope } from "@/lib/waAppScope";
import { WaAppBootSplash } from "@/components/waapp/WaAppBootSplash";
import { WaOwnerProvider } from "@/components/waapp/WaAppContext";
import { Notice, Screens } from "@/components/waapp/WaAppScreens";

/**
 * "Every shop" in the WhatsApp phone app (/platform-admin/whatsapp-app): the software owner sees
 * the message logs, analysis and customers' replies of all shops on Ezzy ERP, with the shop named
 * on each line, or of one shop picked from the list. Only a platform admin login: the database
 * checks it on every read, this page only decides what to draw. It answers nobody and marks
 * nothing as read.
 */
export default function WhatsAppOwnerApp() {
  const { user, loading, signOut } = useAuth();
  const userId = user?.id ?? "";
  const navigate = useNavigate();
  const [picked, setPicked] = useState<string | null>(null);
  useWaAppManifest(WA_OWNER_SLUG, "All shops");

  const owner = useQuery({ queryKey: ["wa-app-owner", userId], queryFn: () => isSoftwareOwner(userId), enabled: !!userId, staleTime: Infinity, retry: 2 });
  const shops = useQuery({ queryKey: ["wa-app-every-shop"], queryFn: fetchEveryShop, enabled: owner.data === true, staleTime: 10 * 60_000, retry: 2 });
  useEffect(() => {
    if (owner.data !== undefined) rememberWaOwnerView(owner.data);
  }, [owner.data]);
  useEffect(() => {
    document.title = `${WA_APP_NAME} · All shops`;
  }, []);

  const choose = useCallback(
    (id: string | null, sub = "") => {
      setPicked(id);
      navigate(`${waAppHomePath(WA_OWNER_SLUG)}${sub ? `/${sub}` : ""}`, { replace: true });
    },
    [navigate],
  );
  const scope = useMemo(() => ownerScope(shops.data ?? [], picked, choose), [shops.data, picked, choose]);

  if (loading) return <WaAppBootSplash />;
  if (!user) return <Navigate to={isWaAppMode() ? "/" : "/auth"} replace />;
  if (owner.data === false) return <Navigate to="/" replace />;
  if (owner.isError || shops.isError) {
    return (
      <Notice title="No connection" text="Could not load the shops. Check the internet and try again.">
        <button type="button" className="la-cta" onClick={() => void (owner.isError ? owner.refetch() : shops.refetch())}>
          Try again
        </button>
      </Notice>
    );
  }
  if (!owner.data || !shops.data) return <WaAppBootSplash />;
  return (
    // `key`: another shop starts fresh, as in a shop's own app.
    <WaOwnerProvider key={picked ?? "every"} scope={scope} userId={userId}>
      <Screens onLogout={() => void signOut()} />
    </WaOwnerProvider>
  );
}
