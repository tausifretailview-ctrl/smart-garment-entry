import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  fetchPlatformShopErrors,
  SHOP_ERROR_KIND_LABELS,
  type ShopErrorKind,
} from "@/lib/platformShopErrors";

/** A shop with at least this many failed saves / stock checks / backups in 24 h is shown in red. */
export const SHOP_ERRORS_RED_AT = 5;

/**
 * Platform Admin: shops whose bill saves, stock checks or backups failed in the last 24 hours, so a
 * failing shop is seen before it calls (growth plan Phase 1). A shop that newly crosses the red line
 * while the page is open pops a toast. Needs SQL 227 (get_platform_shop_errors).
 */
export function PlatformShopErrorAlerts() {
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["platform-shop-errors", 24],
    queryFn: () => fetchPlatformShopErrors(24),
    refetchInterval: 5 * 60 * 1000,
    staleTime: 2 * 60 * 1000,
    retry: false,
  });

  const shops = useMemo(() => data?.shops ?? [], [data]);
  const red = useMemo(() => shops.filter((s) => s.serious >= SHOP_ERRORS_RED_AT), [shops]);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data?.installed) return;
    const ids = new Set(red.map((s) => s.organizationId ?? s.shop));
    if (seen.current) {
      for (const s of red) {
        if (!seen.current.has(s.organizationId ?? s.shop)) toast.warning(`Failures at ${s.shop}: ${s.serious} in 24 h`);
      }
    }
    seen.current = ids;
  }, [data, red]);

  if (isError) return null;
  if (!data) return null;
  if (!data.installed) {
    return (
      <Card>
        <CardContent className="py-3 text-sm text-muted-foreground">
          Shops with failing bill saves will show here after SQL 227 (get_platform_shop_errors) is run in Supabase.
        </CardContent>
      </Card>
    );
  }
  if (!shops.length) {
    return (
      <Card className="border-green-300 bg-green-50/60 dark:bg-green-950/20">
        <CardContent className="flex items-center justify-between gap-2 py-3 text-sm text-green-800 dark:text-green-300">
          <span>No failed bill saves, stock checks or backups in any shop in the last 24 hours.</span>
          <Button variant="ghost" size="sm" onClick={() => void refetch()} disabled={isFetching} aria-label="Check again">
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
        </CardContent>
      </Card>
    );
  }

  const tone = red.length
    ? "border-red-300 bg-red-50/60 dark:bg-red-950/20"
    : "border-amber-300 bg-amber-50/60 dark:bg-amber-950/20";
  return (
    <Card className={tone}>
      <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
        <div>
          <CardTitle
            className={`flex items-center gap-2 text-base ${red.length ? "text-red-700 dark:text-red-400" : "text-amber-800 dark:text-amber-300"}`}
          >
            <AlertTriangle className="h-4 w-4" />
            Failures in the last 24 hours: {shops.length} shop{shops.length === 1 ? "" : "s"}
          </CardTitle>
          <CardDescription>
            Bill saves, stock checks and backups that failed, from the app's error log. Call a shop in red before it calls you.
          </CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void refetch()} disabled={isFetching} aria-label="Check again">
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {shops.slice(0, 12).map((s) => (
          <div
            key={s.organizationId ?? s.shop}
            className="flex flex-wrap items-start justify-between gap-2 rounded-md border bg-background p-2 text-sm"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {s.shop}
                {(Object.keys(s.byKind) as ShopErrorKind[]).map((k) => (
                  <Badge key={k} variant={s.serious >= SHOP_ERRORS_RED_AT ? "destructive" : "secondary"}>
                    {SHOP_ERROR_KIND_LABELS[k]}: {s.byKind[k]}
                  </Badge>
                ))}
                {s.users > 1 && <span className="text-xs text-muted-foreground">{s.users} logins</span>}
              </div>
              {s.lastMessage && (
                <div className="truncate text-xs text-muted-foreground" title={s.lastMessage}>
                  Last: {s.lastMessage}
                </div>
              )}
            </div>
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {formatDistanceToNow(new Date(s.lastAt), { addSuffix: true })}
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
