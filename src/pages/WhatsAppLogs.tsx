import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subDays, startOfDay, endOfDay, parse, isValid } from "date-fns";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useWhatsAppAPI, WhatsAppLog } from "@/hooks/useWhatsAppAPI";
import { useOrganization } from "@/contexts/OrganizationContext";
import { WhatsAppMessageBalance } from "@/components/whatsapp/WhatsAppMessageBalance";
import { WhatsAppPhoneAppButton } from "@/components/whatsapp/WhatsAppPhoneAppButton";
import { AllShopsWhatsAppHealth } from "@/components/whatsapp/AllShopsWhatsAppHealth";
import { useTabCacheLayout } from "@/contexts/TabCacheLayoutContext";
import { useSharedAppShell } from "@/contexts/SharedAppShellContext";
import { onWheelScrollContainer } from "@/lib/scrollWheel";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { 
  MessageSquare, 
  Send, 
  CheckCircle, 
  XCircle, 
  Clock,
  RefreshCw,
  Eye,
  Loader2,
  Search,
  FileText,
  Download,
  Calendar,
  Info
} from "lucide-react";
import { toast } from "sonner";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { getWhatsAppErrorHint } from "@/utils/whatsappErrorHints";
import { getEffectiveWhatsAppLogStatus } from "@/utils/whatsappLogStatus";
import { ListTableSkeleton } from "@/components/skeletons/ListPageSkeleton";
import { useGroupShops } from "@/hooks/useGroupShops";

/** @deprecated use getWhatsAppErrorHint — kept as alias for this file */
const getFriendlyErrorHint = (
  errorMessage?: string | null,
  providerResponse?: unknown,
  provider?: string | null,
) => getWhatsAppErrorHint(errorMessage, providerResponse, provider);

const getProviderBadge = (provider?: string | null) => {
  if (provider === 'wappconnect') {
    return <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300">WappConnect</Badge>;
  }
  if (provider === 'builtin') {
    return <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300">Ezzy ERP WhatsApp</Badge>;
  }
  if (provider === 'existing') {
    return <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-300">Meta/BSP</Badge>;
  }
  return <Badge variant="outline" className="text-muted-foreground">Legacy</Badge>;
};

const getWappConnectLogDetails = (providerResponse?: Record<string, unknown> | null) => {
  if (!providerResponse) return null;
  const endpoint = String(providerResponse.endpoint || '');
  const requestUrl = String(providerResponse.requestUrl || '');
  if (!endpoint && !requestUrl) return null;
  return { endpoint, requestUrl };
};

// Same grid as the Sale Order Dashboard: dark header, thin column + row lines, columns as wide as their content.
const WA_TH =
  "h-9 border-r border-slate-600 px-2.5 py-0 text-[13px] font-bold uppercase tracking-wide text-white whitespace-nowrap last:border-r-0";
const WA_TD =
  "border-b border-r border-slate-200 px-2.5 py-1 align-middle text-[15px] last:border-r-0";
const FILTER_TRIGGER = "h-9 text-[14px] border-slate-300 bg-white hover:bg-slate-50";

type LogRange = "1" | "yesterday" | "7" | "30" | "date" | "range";
const LOG_FETCH_LIMIT = 1000;

const WhatsAppLogs = () => {
  const { fetchMessageLogs, retryMessage, isRetrying } = useWhatsAppAPI();
  const { currentOrganization, organizationRole } = useOrganization();
  const orgId = currentOrganization?.id;
  // Owner of several shops (admin in each): see their WhatsApp messages here too.
  const groupShops = useGroupShops(organizationRole === "admin");
  const multiShop = groupShops.length > 1;
  /** "this" (default), "all", or one shop's id. */
  const [shopScope, setShopScope] = useState<string>("this");
  const scopeShops = useMemo(() => {
    if (!orgId) return [] as string[];
    if (!multiShop || shopScope === "this") return [orgId];
    if (shopScope === "all") return groupShops.map((s) => s.id);
    return groupShops.some((s) => s.id === shopScope) ? [shopScope] : [orgId];
  }, [orgId, multiShop, shopScope, groupShops]);
  const showShopCol = scopeShops.length > 1 || scopeShops[0] !== orgId;
  const shopName = (id: string | null | undefined) => groupShops.find((s) => s.id === id)?.name ?? "This shop";
  
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLog, setSelectedLog] = useState<WhatsAppLog | null>(null);
  const [logRange, setLogRange] = useState<LogRange>("7");
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const [pickedDate, setPickedDate] = useState(todayStr);
  const [rangeFrom, setRangeFrom] = useState(format(subDays(new Date(), 6), 'yyyy-MM-dd'));
  const [rangeTo, setRangeTo] = useState(todayStr);
  const [pageView, setPageView] = useState<"logs" | "all-shops">("logs");
  const inTabCache = useTabCacheLayout();
  const sharedShell = useSharedAppShell();

  // "All shops health" tab: only for Admin / Manager of a health-viewer shop (DEMO), checked by the database.
  const { data: canViewAllShops = false } = useQuery({
    queryKey: ['whatsapp-health-viewer', orgId],
    enabled: !!orgId,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('whatsapp_health_viewer' as never, { p_organization_id: orgId } as never);
      if (error) return false;
      return (data as unknown) === true;
    },
  });

  // Local-day bounds for the chosen range (default: last 7 days — single-day default hid yesterday's sends)
  const { dateStart, dateEnd } = useMemo(() => {
    const now = new Date();
    const day = (v: string) => parse(v, 'yyyy-MM-dd', new Date());
    let from: Date;
    let to: Date;
    if (logRange === 'date' && isValid(day(pickedDate))) {
      from = to = day(pickedDate);
    } else if (logRange === 'range' && isValid(day(rangeFrom)) && isValid(day(rangeTo))) {
      from = day(rangeFrom);
      to = day(rangeTo);
      if (from > to) [from, to] = [to, from];
    } else if (logRange === 'yesterday') {
      from = to = subDays(now, 1);
    } else {
      const days = logRange === '30' ? 30 : logRange === '1' ? 1 : 7;
      from = subDays(now, days - 1);
      to = now;
    }
    return { dateStart: startOfDay(from).toISOString(), dateEnd: endOfDay(to).toISOString() };
  }, [logRange, pickedDate, rangeFrom, rangeTo]);

  const { data: logs, isLoading: logsQueryLoading, isFetching, refetch } = useQuery({
    // Org in the key: without it a shop switch showed the other shop's logs, and a
    // fetch made before the org loaded cached an empty list.
    queryKey: ['whatsapp-logs', orgId, statusFilter, typeFilter, dateStart, dateEnd, scopeShops.join(',')],
    enabled: !!orgId,
    // Coming back to the page (or changing a filter) shows the last list at once
    // and refreshes it, instead of skeleton rows every time.
    staleTime: 30_000,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[1] === orgId ? prev : undefined,
    queryFn: () =>
      fetchMessageLogs({
        status: statusFilter,
        templateType: typeFilter,
        limit: LOG_FETCH_LIMIT,
        startDate: dateStart,
        endDate: dateEnd,
        shops: scopeShops,
      }),
  });

  // The query waits for the org; show skeleton rows meanwhile, not "no messages".
  const isLoading = logsQueryLoading || !orgId;

  // Calculate stats from the fetched logs for the selected date
  const stats = useMemo(() => {
    if (!logs) return null;
    const withEffectiveStatus = logs.map((log) => ({
      ...log,
      effectiveStatus: getEffectiveWhatsAppLogStatus(log),
    }));
    return {
      total: logs.length,
      sent: withEffectiveStatus.filter((l) => l.effectiveStatus === 'sent').length,
      delivered: withEffectiveStatus.filter((l) => l.effectiveStatus === 'delivered').length,
      read: withEffectiveStatus.filter((l) => l.effectiveStatus === 'read').length,
      failed: withEffectiveStatus.filter((l) => l.effectiveStatus === 'failed').length,
      pending: withEffectiveStatus.filter((l) => l.effectiveStatus === 'pending').length,
      retried: withEffectiveStatus.filter((l) => l.effectiveStatus === 'retried').length,
    };
  }, [logs]);

  const filteredLogs = logs?.filter(log => {
    if (providerFilter !== 'all') {
      const logProvider = log.provider || 'existing';
      if (providerFilter === 'wappconnect' && logProvider !== 'wappconnect') return false;
      if (providerFilter === 'builtin' && logProvider !== 'builtin') return false;
      if (providerFilter === 'existing' && logProvider !== 'existing') return false;
    }
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return (
      log.phone_number.includes(query) ||
      log.message?.toLowerCase().includes(query) ||
      log.template_type.toLowerCase().includes(query)
    );
  }) || [];

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'sent':
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-blue-100 text-blue-800 border-blue-300 hover:bg-blue-100">Sent</Badge>;
      case 'delivered':
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-green-100 text-green-800 border-green-300 hover:bg-green-100">Delivered</Badge>;
      case 'read':
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-teal-100 text-teal-800 border-teal-300 hover:bg-teal-100">Read</Badge>;
      case 'failed':
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-red-100 text-red-800 border-red-300 hover:bg-red-100">Failed</Badge>;
      case 'pending':
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-100">Pending</Badge>;
      case 'retried':
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-orange-100 text-orange-800 border-orange-300 hover:bg-orange-100">Retried</Badge>;
      default:
        return <Badge className="min-w-[84px] justify-center rounded-full border font-semibold bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-100">{status}</Badge>;
    }
  };

  const getTypeBadge = (type: string) => {
    const typeColors: Record<string, string> = {
      'sales_invoice': 'bg-purple-100 text-purple-800',
      'quotation': 'bg-blue-100 text-blue-800',
      'sale_order': 'bg-orange-100 text-orange-800',
      'payment_reminder': 'bg-yellow-100 text-yellow-800',
      'test': 'bg-gray-100 text-gray-800',
    };
    return (
      <Badge variant="outline" className={typeColors[type] || ''}>
        {type.replace(/_/g, ' ')}
      </Badge>
    );
  };

  const handleRetry = (logId: string) => {
    retryMessage(logId);
  };

  const handleReload = async () => {
    await refetch();
    toast.success("Logs refreshed");
  };

  const handleExport = async () => {
    if (!filteredLogs.length) {
      toast.error("No logs to export");
      return;
    }

    const exportData = filteredLogs.map(log => ({
      ...(showShopCol ? { 'Shop': shopName(log.organization_id) } : {}),
      'Date': format(new Date(log.created_at), 'dd/MM/yyyy HH:mm'),
      'Phone': log.phone_number,
      'Type': log.template_type,
      'Status': log.status,
      'Provider': log.provider || 'existing',
      'Message': log.message?.substring(0, 100) || '',
      'Error': log.error_message || '',
      'Message ID': log.wamid || '',
    }));

    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "WhatsApp Logs");
    XLSX.writeFile(wb, `WhatsApp_Logs_${format(new Date(dateStart), 'yyyy-MM-dd')}_to_${format(new Date(dateEnd), 'yyyy-MM-dd')}.xlsx`);
    toast.success("Logs exported successfully");
  };

  const messageDialog = (
        <Dialog open={!!selectedLog} onOpenChange={() => setSelectedLog(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Message Details
              </DialogTitle>
            </DialogHeader>
            {selectedLog && (() => {
              const effectiveStatus = getEffectiveWhatsAppLogStatus(selectedLog);
              return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Phone</label>
                    <p className="font-mono">{selectedLog.phone_number}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Status</label>
                    <div className="mt-1">{getStatusBadge(effectiveStatus)}</div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Type</label>
                    <div className="mt-1">{getTypeBadge(selectedLog.template_type)}</div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Provider</label>
                    <div className="mt-1">{getProviderBadge(selectedLog.provider)}</div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Sent At</label>
                    <p>{selectedLog.sent_at ? format(new Date(selectedLog.sent_at), 'dd/MM/yyyy HH:mm:ss') : '-'}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Delivered At</label>
                    <p className={selectedLog.delivered_at ? 'text-green-600' : ''}>
                      {selectedLog.delivered_at ? format(new Date(selectedLog.delivered_at), 'dd/MM/yyyy HH:mm:ss') : 'Not yet'}
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Read At</label>
                    <p className={selectedLog.read_at ? 'text-blue-600 font-medium' : ''}>
                      {selectedLog.read_at ? format(new Date(selectedLog.read_at), 'dd/MM/yyyy HH:mm:ss') : 'Not yet'}
                    </p>
                  </div>
                  {selectedLog.wamid && (
                    <div className="col-span-2">
                      <label className="text-sm font-medium text-muted-foreground">WhatsApp Message ID</label>
                      <p className="font-mono text-xs break-all">{selectedLog.wamid}</p>
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Message</label>
                  <div className="mt-1 p-3 bg-muted rounded-lg whitespace-pre-wrap text-sm">
                    {selectedLog.message}
                  </div>
                </div>
                {selectedLog.status === 'retried' && (
                  <div>
                    <label className="text-sm font-medium text-amber-600">Retry Status</label>
                    <div className="mt-1 p-3 bg-amber-50 text-amber-800 rounded-lg text-sm">
                      ✅ This message was retried. A new message attempt has been created - check the logs for the new entry with the same phone number.
                    </div>
                  </div>
                )}
                {effectiveStatus === 'failed' && selectedLog.status !== 'retried' && (
                  <div>
                    <label className="text-sm font-medium text-red-600">Error</label>
                    <div className="mt-1 p-3 bg-red-50 text-red-800 rounded-lg text-sm">
                      {selectedLog.error_message || getFriendlyErrorHint(selectedLog.error_message, selectedLog.provider_response, selectedLog.provider)?.reason || 'WappConnect rejected the send.'}
                    </div>
                    {(() => {
                      const hint = getFriendlyErrorHint(selectedLog.error_message, selectedLog.provider_response, selectedLog.provider);
                      if (!hint) return null;
                      return (
                        <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm space-y-2">
                          <div className="flex items-start gap-2">
                            <Info className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                            <div className="font-semibold text-amber-900">{hint.title}</div>
                          </div>
                          <div className="text-amber-800 pl-6">
                            <strong>Why:</strong> {hint.reason}
                          </div>
                          <div className="text-amber-800 pl-6">
                            <strong>What to do:</strong> {hint.action}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
                {selectedLog.error_message && selectedLog.status === 'retried' && (
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Original Error (before retry)</label>
                    <div className="mt-1 p-3 bg-muted rounded-lg text-sm text-muted-foreground">
                      {selectedLog.error_message}
                    </div>
                  </div>
                )}
                {selectedLog.provider === 'wappconnect' && (() => {
                  const wc = getWappConnectLogDetails(selectedLog.provider_response as Record<string, unknown> | null);
                  if (!wc) return null;
                  return (
                    <div className="rounded-lg border bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2">
                      <p className="text-sm font-medium text-emerald-900 dark:text-emerald-100">WappConnect send details</p>
                      {wc.endpoint && (
                        <div>
                          <label className="text-xs text-muted-foreground">API endpoint</label>
                          <p className="font-mono text-xs">{wc.endpoint}</p>
                        </div>
                      )}
                      {wc.requestUrl && (
                        <div>
                          <label className="text-xs text-muted-foreground">Request URL (instance id redacted)</label>
                          <p className="font-mono text-xs break-all">{wc.requestUrl}</p>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {selectedLog.provider_response && (
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">API Response</label>
                    <pre className="mt-1 p-3 bg-muted rounded-lg text-xs overflow-auto max-h-[200px]">
                      {JSON.stringify(selectedLog.provider_response, null, 2)}
                    </pre>
                    {(selectedLog.provider_response as Record<string, unknown>)?.delivery_callback && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        See <code className="bg-muted px-1 rounded">delivery_callback</code> above for the Meta/BSP delivery failure details (when status is Failed after queued).
                      </p>
                    )}
                  </div>
                )}
              </div>
            );})()}
          </DialogContent>
      </Dialog>
  );

  const statusTiles: {
    key: string;
    label: string;
    value: number;
    icon: typeof Send;
    chip: string;
    active: string;
  }[] = [
    { key: "all", label: "Total", value: stats?.total || 0, icon: MessageSquare, chip: "bg-slate-100 text-slate-700", active: "border-slate-500 ring-1 ring-slate-400" },
    { key: "sent", label: "Sent", value: stats?.sent || 0, icon: Send, chip: "bg-blue-100 text-blue-700", active: "border-blue-500 ring-1 ring-blue-300" },
    { key: "delivered", label: "Delivered", value: stats?.delivered || 0, icon: CheckCircle, chip: "bg-green-100 text-green-700", active: "border-green-500 ring-1 ring-green-300" },
    { key: "read", label: "Read", value: stats?.read || 0, icon: Eye, chip: "bg-teal-100 text-teal-700", active: "border-teal-500 ring-1 ring-teal-300" },
    { key: "pending", label: "Pending", value: stats?.pending || 0, icon: Clock, chip: "bg-amber-100 text-amber-700", active: "border-amber-500 ring-1 ring-amber-300" },
    { key: "failed", label: "Failed", value: stats?.failed || 0, icon: XCircle, chip: "bg-rose-100 text-rose-700", active: "border-rose-500 ring-1 ring-rose-300" },
  ];

  const periodLabel =
    format(new Date(dateStart), 'dd/MM/yyyy') +
    (format(new Date(dateStart), 'yyyy-MM-dd') !== format(new Date(dateEnd), 'yyyy-MM-dd')
      ? ` – ${format(new Date(dateEnd), 'dd/MM/yyyy')}`
      : '');

  const showAllShops = canViewAllShops && !!orgId && pageView === "all-shops";

  const viewSwitch = canViewAllShops && !!orgId && (
    <div className="flex h-9 items-center rounded-md border border-slate-300 bg-white p-0.5" role="tablist">
      {([
        ["logs", "This shop's logs"],
        ["all-shops", "All shops health"],
      ] as const).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={pageView === value}
          onClick={() => setPageView(value)}
          className={cn(
            "h-full whitespace-nowrap rounded px-3 text-[14px] font-semibold transition-colors",
            pageView === value ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className={cn(
        "whatsapp-logs-page relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-100 pl-[18px] pr-[8px] py-[6px]",
        !inTabCache && !sharedShell && "h-[calc(100vh-3.5rem)]",
      )}
    >
      <div className="erp-dashboard-readable flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[6px]">
        {/* Header: title, balance chip, actions — one row */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquare className="h-5 w-5 shrink-0 text-green-600" />
            <h1 className="text-[20px] font-bold leading-7 tracking-tight text-slate-900 whitespace-nowrap">
              WhatsApp Message Logs
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewSwitch}
            {!showAllShops && <WhatsAppMessageBalance compact />}
            <WhatsAppPhoneAppButton size="sm" className="h-9 px-3 text-[14px] font-semibold border-slate-300" />
            {!showAllShops && (
              <>
                <Button
                  variant="outline"
                  className="h-9 gap-1.5 px-3 text-[14px] font-semibold border-slate-300"
                  onClick={() => void handleReload()}
                  disabled={isFetching}
                >
                  {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  Reload
                </Button>
                <Button
                  className="h-9 gap-1.5 px-3.5 text-[14px] font-semibold bg-green-600 hover:bg-green-700 text-white shadow-sm"
                  onClick={handleExport}
                >
                  <Download className="h-4 w-4" />
                  Export
                </Button>
              </>
            )}
          </div>
        </div>

        {showAllShops ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-slate-300 bg-white p-3">
            <AllShopsWhatsAppHealth viewerOrganizationId={orgId!} />
          </div>
        ) : (
          <>
            {/* Status tiles — click to filter the list */}
            <div className="grid shrink-0 grid-cols-3 gap-[6px] lg:grid-cols-6 w-full">
              {statusTiles.map((tile) => {
                const Icon = tile.icon;
                const active = statusFilter === tile.key;
                return (
                  <button
                    key={tile.key}
                    type="button"
                    aria-pressed={active}
                    data-testid={`whatsapp-logs-tile-${tile.key}`}
                    title={tile.key === "all" ? "Show all messages" : `Show only ${tile.label.toLowerCase()} messages`}
                    onClick={() => setStatusFilter(tile.key === statusFilter && tile.key !== "all" ? "all" : tile.key)}
                    className={cn(
                      "flex min-w-0 items-center gap-[9px] rounded-lg border bg-white px-[9px] py-[6px] shadow-[0_1px_2px_rgba(15,23,42,0.06)] cursor-pointer transition-colors hover:border-slate-400",
                      active ? tile.active : "border-slate-200",
                    )}
                  >
                    <span className={cn("flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md", tile.chip)}>
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-[13px] font-semibold leading-4 text-slate-600">{tile.label}</span>
                      <span className="block truncate text-[22px] font-bold leading-7 text-slate-900 tabular-nums">
                        {isLoading ? "…" : tile.value.toLocaleString("en-IN")}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Filters + list in one panel; the list scrolls inside it */}
            <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] p-0">
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-[8px] py-[6px]">
                <div className="relative flex-1 min-w-[200px] max-w-full sm:max-w-md md:max-w-lg">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by phone, message, type..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-9 text-[14px] border-slate-300 bg-white no-uppercase"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-slate-500" />
                  <Select value={logRange} onValueChange={(v) => setLogRange(v as LogRange)}>
                    <SelectTrigger className={FILTER_TRIGGER + " w-[150px]"}>
                      <SelectValue placeholder="Date range" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">Today only</SelectItem>
                      <SelectItem value="yesterday">Yesterday</SelectItem>
                      <SelectItem value="7">Last 7 days</SelectItem>
                      <SelectItem value="30">Last 30 days</SelectItem>
                      <SelectItem value="date">Select date</SelectItem>
                      <SelectItem value="range">From – To</SelectItem>
                    </SelectContent>
                  </Select>
                  {logRange === 'date' && (
                    <Input
                      type="date"
                      value={pickedDate}
                      max={todayStr}
                      onChange={(e) => setPickedDate(e.target.value)}
                      className="h-9 w-[150px] text-[14px] border-slate-300"
                      aria-label="Message date"
                    />
                  )}
                  {logRange === 'range' && (
                    <>
                      <Input
                        type="date"
                        value={rangeFrom}
                        max={todayStr}
                        onChange={(e) => setRangeFrom(e.target.value)}
                        className="h-9 w-[145px] text-[14px] border-slate-300"
                        aria-label="From date"
                      />
                      <span className="text-[14px] text-slate-500">to</span>
                      <Input
                        type="date"
                        value={rangeTo}
                        max={todayStr}
                        onChange={(e) => setRangeTo(e.target.value)}
                        className="h-9 w-[145px] text-[14px] border-slate-300"
                        aria-label="To date"
                      />
                    </>
                  )}
                </div>
                {multiShop && (
                  <Select value={shopScope} onValueChange={setShopScope}>
                    <SelectTrigger className={FILTER_TRIGGER + " w-[180px]"} aria-label="Shops" data-testid="whatsapp-logs-shops">
                      <SelectValue placeholder="Shops" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="this">This shop</SelectItem>
                      <SelectItem value="all">All my shops ({groupShops.length})</SelectItem>
                      {groupShops
                        .filter((s) => s.id !== orgId)
                        .map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className={FILTER_TRIGGER + " w-[140px]"}>
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="sent">Sent</SelectItem>
                    <SelectItem value="delivered">Delivered</SelectItem>
                    <SelectItem value="read">Read</SelectItem>
                    <SelectItem value="failed">Failed</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger className={FILTER_TRIGGER + " w-[170px]"}>
                    <SelectValue placeholder="Message Type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    <SelectItem value="sales_invoice">Sales Invoice</SelectItem>
                    <SelectItem value="quotation">Quotation</SelectItem>
                    <SelectItem value="sale_order">Sale Order</SelectItem>
                    <SelectItem value="payment_reminder">Payment Reminder</SelectItem>
                    <SelectItem value="test">Test</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={providerFilter} onValueChange={setProviderFilter}>
                  <SelectTrigger className={FILTER_TRIGGER + " w-[170px]"}>
                    <SelectValue placeholder="Provider" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Providers</SelectItem>
                    <SelectItem value="wappconnect">WappConnect</SelectItem>
                    <SelectItem value="builtin">Ezzy ERP WhatsApp</SelectItem>
                    <SelectItem value="existing">Meta/BSP</SelectItem>
                  </SelectContent>
                </Select>
                <span className="ml-auto whitespace-nowrap text-[14px] text-slate-600 tabular-nums">
                  {periodLabel} · <b className="text-slate-900">{filteredLogs.length.toLocaleString("en-IN")}</b> messages
                </span>
              </div>
              {logs && logs.length >= LOG_FETCH_LIMIT && (
                <p className="shrink-0 border-b border-amber-200 bg-amber-50 px-2 py-1 text-[13px] text-amber-800">
                  Showing the latest {LOG_FETCH_LIMIT} messages for this period. Pick a single date to see the rest.
                </p>
              )}

              <div className="flex min-h-0 flex-1 flex-col">
                {isLoading ? (
                  <ListTableSkeleton rows={10} columns={7} className="py-1" />
                ) : filteredLogs.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center py-10 text-muted-foreground">
                    <MessageSquare className="h-12 w-12 mb-3 opacity-40" />
                    <p className="text-[15px]">No messages found</p>
                  </div>
                ) : (
                  <div
                    className="whatsapp-logs-table-panel flex-1 min-h-0 overflow-y-auto overflow-x-auto tab-scroll-stable overscroll-y-contain"
                    onWheel={onWheelScrollContainer}
                  >
                    <Table className="border-separate border-spacing-0">
                      <TableHeader className="sticky top-0 z-10 bg-slate-800">
                        <TableRow className="bg-slate-800 hover:bg-slate-800 even:bg-slate-800">
                          <TableHead className={cn(WA_TH, "w-px text-center")}>#</TableHead>
                          {showShopCol && <TableHead className={cn(WA_TH, "w-px")}>Shop</TableHead>}
                          <TableHead className={cn(WA_TH, "w-px")}>Date / Time</TableHead>
                          <TableHead className={cn(WA_TH, "w-px")}>Phone</TableHead>
                          <TableHead className={cn(WA_TH, "w-px")}>Type</TableHead>
                          <TableHead className={cn(WA_TH, "w-px")}>Provider</TableHead>
                          <TableHead className={cn(WA_TH, "w-px text-center")}>Status</TableHead>
                          <TableHead className={WA_TH}>Message</TableHead>
                          <TableHead className={cn(WA_TH, "w-px text-center")}>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredLogs.map((log, index) => {
                          const effectiveStatus = getEffectiveWhatsAppLogStatus(log);
                          const errorHint = getFriendlyErrorHint(log.error_message, log.provider_response, log.provider);
                          return (
                            <TableRow
                              key={log.id}
                              data-testid="whatsapp-log-row"
                              className="even:bg-slate-50 hover:bg-sky-50 cursor-pointer"
                              onDoubleClick={() => setSelectedLog(log)}
                            >
                              <TableCell className={cn(WA_TD, "text-center text-slate-500 tabular-nums")}>{index + 1}</TableCell>
                              {showShopCol && (
                                <TableCell className={cn(WA_TD, "whitespace-nowrap font-semibold")} data-testid="whatsapp-log-shop">
                                  {shopName(log.organization_id)}
                                </TableCell>
                              )}
                              <TableCell className={cn(WA_TD, "whitespace-nowrap tabular-nums")}>
                                {format(new Date(log.created_at), 'dd/MM/yyyy')}
                                <span className="ml-1.5 text-slate-500">{format(new Date(log.created_at), 'HH:mm')}</span>
                              </TableCell>
                              <TableCell className={cn(WA_TD, "whitespace-nowrap font-mono")}>{log.phone_number}</TableCell>
                              <TableCell className={cn(WA_TD, "whitespace-nowrap")}>{getTypeBadge(log.template_type)}</TableCell>
                              <TableCell className={cn(WA_TD, "whitespace-nowrap")}>{getProviderBadge(log.provider)}</TableCell>
                              <TableCell className={cn(WA_TD, "whitespace-nowrap text-center")}>{getStatusBadge(effectiveStatus)}</TableCell>
                              <TableCell className={cn(WA_TD, "max-w-0 w-full")}>
                                {effectiveStatus === 'failed' && errorHint ? (
                                  <span className="flex items-center gap-1 truncate text-red-600" title={errorHint.reason}>
                                    <Info className="h-4 w-4 shrink-0" />
                                    <span className="truncate">{errorHint.title}</span>
                                  </span>
                                ) : (
                                  <span className="block truncate text-slate-700" title={log.message ?? ''}>
                                    {log.message?.replace(/\s+/g, ' ') || '-'}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className={cn(WA_TD, "whitespace-nowrap text-center")}>
                                <div className="flex items-center justify-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 w-7 p-0"
                                    title="View message"
                                    onClick={() => setSelectedLog(log)}
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                  {/* Retry sends from this shop's WhatsApp: only for this shop's messages. */}
                                  {effectiveStatus === 'failed' && log.organization_id === orgId && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 w-7 p-0"
                                      title="Send again"
                                      onClick={() => handleRetry(log.id)}
                                      disabled={isRetrying}
                                    >
                                      <RefreshCw className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`} />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </Card>
          </>
        )}
      </div>
      {messageDialog}
    </div>
  );
};

export default WhatsAppLogs;
