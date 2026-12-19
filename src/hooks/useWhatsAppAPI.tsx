import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { bestEffortWrite } from "@/lib/rollbackStep";
import { useOrganization } from "@/contexts/OrganizationContext";
import { toast } from "sonner";
import {
  type WhatsAppSendProvider,
  isWappConnectSendProvider,
  normalizeSendProvider,
} from "@/constants/whatsappSendProvider";
import { uploadWappConnectInvoicePdfFromBase64 } from "@/utils/wappConnectPdfUrl";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";
import { resolveWhatsAppCustomerName } from "@/lib/posBilling/buildSaleData";

export interface TemplateParam {
  index: number;
  field: string;
  label: string;
  customValue?: string;
}

export interface SocialLinks {
  website?: string;
  instagram?: string;
  facebook?: string;
  google_review?: string;
  whatsapp_group?: string;
}

export interface WhatsAppSettings {
  id: string;
  organization_id: string;
  provider: string;
  phone_number_id: string | null;
  waba_id: string | null;
  access_token: string | null;
  business_name: string | null;
  is_active: boolean;
  use_default_api: boolean;
  // Third-party provider fields
  api_provider: string;
  custom_api_url: string | null;
  api_version: string;
  business_id?: string | null;
  auto_send_invoice: boolean;
  auto_send_quotation: boolean;
  auto_send_sale_order: boolean;
  auto_send_payment_reminder: boolean;
  webhook_verify_token: string | null;
  invoice_template_name: string | null;
  quotation_template_name: string | null;
  sale_order_template_name: string | null;
  payment_reminder_template_name: string | null;
  fee_receipt_template_name: string | null;
  fee_reminder_template_name: string | null;
  // Template parameter mappings
  invoice_template_params: TemplateParam[] | null;
  quotation_template_params: TemplateParam[] | null;
  sale_order_template_params: TemplateParam[] | null;
  payment_reminder_template_params: TemplateParam[] | null;
  fee_receipt_template_params: TemplateParam[] | null;
  fee_reminder_template_params: TemplateParam[] | null;
  // Auto-send fee settings
  auto_send_fee_receipt: boolean;
  /** Missing until the 20270419120000 SQL is run (treated as on). */
  auto_send_payment_receipt?: boolean;
  auto_send_fee_reminder: boolean;
  // AI Chatbot settings
  chatbot_enabled: boolean;
  chatbot_greeting: string | null;
  chatbot_system_prompt: string | null;
  business_hours_enabled: boolean;
  business_hours_start: string | null;
  business_hours_end: string | null;
  outside_hours_message: string | null;
  handoff_keywords: string[] | null;
  // Button click follow-up settings (WhatsApp 24h compliant)
  send_followup_on_button_click: boolean;
  button_followup_message: string | null;
  followup_menu_message: string | null;
  followup_invoice_message: string | null;
  followup_social_message: string | null;
  followup_review_message: string | null;
  followup_chat_message: string | null;
  social_links: SocialLinks | null;
  // Invoice PDF attachment settings
  send_invoice_pdf: boolean;
  invoice_pdf_template: string | null;
  pdf_min_amount?: number | null;
  // Document header template (PDF embedded in template - bypasses 24h window)
  use_document_header_template: boolean;
  invoice_document_template_name: string | null;
  invoice_document_template_params: TemplateParam[] | null;
  send_provider: WhatsAppSendProvider;
  builtin_connected_number?: string | null;
  builtin_status?: string | null;
  wappconnect_connected_number: string | null;
  wappconnect_pdf_invoice_template: string | null;
  /** Missing until the 20270117120000 migration runs. */
  wappconnect_single_message?: boolean;
  /** Settings > WhatsApp > "Website only". Missing until the 20271229120000 SQL is run (treated as off). */
  website_only?: boolean;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppLastSendStatus {
  status: string;
  sent_at: string | null;
  created_at: string;
  error_message: string | null;
  provider?: string | null;
  provider_response?: Record<string, unknown> | null;
}

export interface WhatsAppLog {
  id: string;
  organization_id: string;
  phone_number: string;
  message: string | null;
  template_name: string | null;
  template_type: string;
  status: string;
  wamid: string | null;
  reference_id: string | null;
  reference_type: string | null;
  provider_response: Record<string, unknown> | null;
  error_message: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  provider?: string | null;
  created_at: string;
}

export interface SendMessageParams {
  phone: string;
  message: string;
  templateType: string;
  templateName?: string;
  templateParams?: string[];
  saleData?: Record<string, unknown>;
  referenceId?: string;
  referenceType?: string;
  // Document attachment for PDF
  documentUrl?: string;
  documentFilename?: string;
  documentCaption?: string;
  // Image attachment (e.g., logo)
  imageUrl?: string;
  imageCaption?: string;
  // Document header template (PDF embedded in template)
  useDocumentHeaderTemplate?: boolean;
  documentHeaderTemplateName?: string;
  pdfBlob?: string; // Base64 encoded PDF
  /** Manual resend from dashboard/POS — bypasses 60-minute duplicate guard. */
  manualResend?: boolean;
}

export const useWhatsAppAPI = () => {
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();

  // Fetch WhatsApp API settings
  const { data: settings, isLoading: settingsLoading, refetch: refetchSettings } = useQuery({
    queryKey: ['whatsapp-api-settings', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;
      
      const { data, error } = await supabase
        .from('whatsapp_api_settings')
        .select('*')
        .eq('organization_id', currentOrganization.id)
        .maybeSingle();
      
      if (error) throw error;
      if (!data) return null;
      
      // Parse JSONB template params from DB format to our interface
      return {
        ...data,
        invoice_template_params: Array.isArray(data.invoice_template_params) 
          ? data.invoice_template_params as unknown as TemplateParam[] 
          : [],
        quotation_template_params: Array.isArray(data.quotation_template_params) 
          ? data.quotation_template_params as unknown as TemplateParam[] 
          : [],
        sale_order_template_params: Array.isArray(data.sale_order_template_params) 
          ? data.sale_order_template_params as unknown as TemplateParam[] 
          : [],
        payment_reminder_template_params: Array.isArray(data.payment_reminder_template_params) 
          ? data.payment_reminder_template_params as unknown as TemplateParam[] 
          : [],
        fee_receipt_template_params: Array.isArray(data.fee_receipt_template_params)
          ? data.fee_receipt_template_params as unknown as TemplateParam[]
          : [],
        fee_reminder_template_params: Array.isArray(data.fee_reminder_template_params)
          ? data.fee_reminder_template_params as unknown as TemplateParam[]
          : [],
        // Parse document header template params
        invoice_document_template_params: Array.isArray(data.invoice_document_template_params)
          ? data.invoice_document_template_params as unknown as TemplateParam[]
          : [],
        // Parse social_links JSONB
        social_links: data.social_links && typeof data.social_links === 'object'
          ? data.social_links as unknown as SocialLinks
          : { website: '', instagram: '', facebook: '' },
        send_provider: normalizeSendProvider((data as { send_provider?: string }).send_provider),
        wappconnect_connected_number:
          (data as { wappconnect_connected_number?: string | null }).wappconnect_connected_number ?? null,
        builtin_connected_number:
          (data as { builtin_connected_number?: string | null }).builtin_connected_number ?? null,
        builtin_status: (data as { builtin_status?: string | null }).builtin_status ?? null,
      } as WhatsAppSettings;
    },
    enabled: !!currentOrganization?.id,
  });

  const { data: maskedWappConnectInstanceId, refetch: refetchMaskedWappConnectInstance } = useQuery({
    queryKey: ['wappconnect-instance-masked', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;

      const { data, error } = await supabase.rpc('get_wappconnect_instance_masked', {
        p_organization_id: currentOrganization.id,
      });

      if (error) throw error;
      return (data as string | null) ?? null;
    },
    enabled: !!currentOrganization?.id,
  });

  const { data: lastSendStatus, refetch: refetchLastSendStatus } = useQuery({
    queryKey: ['whatsapp-last-send', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;

      const { data, error } = await supabase
        .from('whatsapp_logs')
        .select('status, sent_at, created_at, error_message, provider, provider_response')
        .eq('organization_id', currentOrganization.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      return data as WhatsAppLastSendStatus | null;
    },
    enabled: !!currentOrganization?.id,
    staleTime: 60 * 1000,
  });

  const saveWappConnectInstanceMutation = useMutation({
    mutationFn: async (instanceId: string) => {
      if (!currentOrganization?.id) throw new Error('No organization selected');

      const trimmed = instanceId.trim();
      const { error } = await supabase.rpc('upsert_wappconnect_instance_secret', {
        p_organization_id: currentOrganization.id,
        p_instance_id: trimmed,
      });

      if (error) throw error;
      return trimmed.length > 0 ? ('saved' as const) : ('cleared' as const);
    },
    onSuccess: (action) => {
      queryClient.invalidateQueries({ queryKey: ['wappconnect-instance-masked'] });
      if (action === 'cleared') {
        toast.success('WappConnect instance id cleared');
      } else {
        toast.success('WappConnect instance id updated');
      }
    },
    onError: (error) => {
      console.error('Error saving WappConnect instance id:', error);
      toast.error('Failed to update WappConnect instance id');
    },
  });

  // Update or create WhatsApp settings
  const updateSettingsMutation = useMutation({
    mutationFn: async (newSettings: Partial<WhatsAppSettings>) => {
      if (!currentOrganization?.id) throw new Error('No organization selected');

      // Convert template params back to plain JSON for Supabase
      const settingsData = {
        ...newSettings,
        organization_id: currentOrganization.id,
        updated_at: new Date().toISOString(),
        // Ensure template params are stored as JSON arrays
        invoice_template_params: newSettings.invoice_template_params 
          ? JSON.parse(JSON.stringify(newSettings.invoice_template_params)) 
          : undefined,
        quotation_template_params: newSettings.quotation_template_params 
          ? JSON.parse(JSON.stringify(newSettings.quotation_template_params)) 
          : undefined,
        sale_order_template_params: newSettings.sale_order_template_params 
          ? JSON.parse(JSON.stringify(newSettings.sale_order_template_params)) 
          : undefined,
        payment_reminder_template_params: newSettings.payment_reminder_template_params 
          ? JSON.parse(JSON.stringify(newSettings.payment_reminder_template_params)) 
          : undefined,
        fee_receipt_template_params: newSettings.fee_receipt_template_params
          ? JSON.parse(JSON.stringify(newSettings.fee_receipt_template_params))
          : undefined,
        fee_reminder_template_params: newSettings.fee_reminder_template_params
          ? JSON.parse(JSON.stringify(newSettings.fee_reminder_template_params))
          : undefined,
        invoice_document_template_params: newSettings.invoice_document_template_params
          ? JSON.parse(JSON.stringify(newSettings.invoice_document_template_params))
          : undefined,
      };

      if (settings?.id) {
        // Update existing
        const { data, error } = await supabase
          .from('whatsapp_api_settings')
          .update(settingsData as any)
          .eq('id', settings.id)
          .select()
          .single();
        
        if (error) throw error;
        return data;
      } else {
        // Insert new
        const { data, error } = await supabase
          .from('whatsapp_api_settings')
          .insert(settingsData as any)
          .select()
          .single();
        
        if (error) throw error;
        return data;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['whatsapp-api-settings'] });
      toast.success('WhatsApp API settings saved successfully');
    },
    onError: (error) => {
      console.error('Error saving WhatsApp settings:', error);
      toast.error('Failed to save WhatsApp API settings');
    },
  });

  // Send WhatsApp message via edge function
  const sendMessageMutation = useMutation({
    mutationFn: async (params: SendMessageParams) => {
      if (!currentOrganization?.id) throw new Error('No organization selected');

      const useWappConnect = isWappConnectSendProvider(settings?.send_provider);
      let documentUrl = params.documentUrl;
      let pdfBlob = params.pdfBlob;

      // Upload PDF client-side so WappConnect gets serve-wappconnect-pdf URL even when
      // production still runs an older send-whatsapp build that returns signed URLs.
      if (useWappConnect && pdfBlob) {
        documentUrl = await uploadWappConnectInvoicePdfFromBase64(
          pdfBlob,
          currentOrganization.id,
          params.documentFilename || 'Invoice.pdf',
        );
        pdfBlob = undefined;
      }

      const { data, error } = await supabase.functions.invoke('send-whatsapp', {
        body: {
          organizationId: currentOrganization.id,
          phone: params.phone,
          message: params.message,
          templateType: params.templateType,
          templateName: params.templateName,
          referenceId: params.referenceId,
          referenceType: params.referenceType,
          saleData: params.saleData, // Pass saleData for template parameter building
          // Document attachment for PDF
          documentUrl,
          documentFilename: params.documentFilename,
          documentCaption: params.documentCaption,
          // Image attachment (e.g., logo)
          imageUrl: params.imageUrl,
          imageCaption: params.imageCaption,
          // Document header template (PDF embedded in template)
          useDocumentHeaderTemplate: params.useDocumentHeaderTemplate,
          documentHeaderTemplateName: params.documentHeaderTemplateName,
          pdfBlob,
          useWappConnect,
          manualResend: params.manualResend === true,
        },
      });

      if (error) {
        throw new Error(await getEdgeFunctionErrorMessage(error, data, "Failed to send message"));
      }
      if (data?.skipped) {
        throw new Error(
          data.reason || data.error || "Message was not sent (duplicate within the last hour)",
        );
      }
      if (!data.success) throw new Error(data.error || 'Failed to send message');
      
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['whatsapp-logs'] });
      queryClient.invalidateQueries({ queryKey: ['whatsapp-recent-wappconnect-logs'] });
      queryClient.invalidateQueries({ queryKey: ['whatsapp-last-send'] });
      queryClient.invalidateQueries({ queryKey: ['whatsapp-stats'] });
    },
  });

  // Test connection
  const testConnectionMutation = useMutation({
    mutationFn: async (testPhone: string) => {
      if (!currentOrganization?.id) throw new Error('No organization selected');
      
      const useWappConnect = isWappConnectSendProvider(settings?.send_provider);

      if (useWappConnect) {
        if (!settings?.is_active) {
          throw new Error('Enable WhatsApp API integration first');
        }
      } else {
        // Allow test if using platform default API OR if own credentials are configured
        const useDefaultApi = settings?.use_default_api !== false;
        const hasOwnCredentials = settings?.phone_number_id && settings?.access_token;

        if (!useDefaultApi && !hasOwnCredentials) {
          throw new Error('Please configure API credentials first');
        }
      }

      const { data, error } = await supabase.functions.invoke('send-whatsapp', {
        body: {
          organizationId: currentOrganization.id,
          phone: testPhone,
          message: `🔔 Test message from ${settings?.business_name || 'WhatsApp API Integration'}\n\nYour WhatsApp Business API is configured correctly!`,
          templateType: 'test',
          useWappConnect: useWappConnect,
        },
      });

      if (error) {
        console.error('Edge function error:', error);
        // Show the server's reason (e.g. "not connected", "integration is disabled"), not "non-2xx".
        throw new Error(await getEdgeFunctionErrorMessage(error, data, 'Edge function returned an error'));
      }
      if (!data?.success) {
        throw new Error(data?.error || 'Connection test failed');
      }
      
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['whatsapp-last-send'] });
      toast.success('Test message sent successfully! Check your WhatsApp.');
    },
    onError: (error) => {
      console.error('Connection test failed:', error);
      toast.error(`Connection test failed: ${error.message}`);
    },
  });

  // Fetch message logs
  const fetchMessageLogs = async (filters?: {
    status?: string;
    templateType?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
    offset?: number;
    /**
     * Owner of several shops (WhatsApp Logs → Shops): read these shops' logs together. Each must
     * be a shop of this login (the row rules only return the shops it belongs to). Default: this shop.
     */
    shops?: string[];
  }) => {
    if (!currentOrganization?.id) return [];
    const shops = filters?.shops?.length ? [...new Set(filters.shops)] : [currentOrganization.id];

    let query = supabase
      .from('whatsapp_logs')
      .select('*')
      .order('created_at', { ascending: false });
    // One id per shop (a short, fixed list).
    query = shops.length === 1 ? query.eq('organization_id', shops[0]) : query.in('organization_id', shops);

    if (filters?.status && filters.status !== 'all') {
      query = query.eq('status', filters.status);
    }
    if (filters?.templateType && filters.templateType !== 'all') {
      query = query.eq('template_type', filters.templateType);
    }
    if (filters?.startDate) {
      query = query.gte('created_at', filters.startDate);
    }
    if (filters?.endDate) {
      query = query.lte('created_at', filters.endDate);
    }
    if (filters?.limit) {
      query = query.limit(filters.limit);
    }
    if (filters?.offset) {
      query = query.range(filters.offset, filters.offset + (filters.limit || 50) - 1);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data as WhatsAppLog[];
  };

  // Retry failed message
  const retryMessageMutation = useMutation({
    mutationFn: async (logId: string) => {
      if (!currentOrganization?.id) throw new Error('No organization selected');

      // Fetch the original log entry
      const { data: logEntry, error: fetchError } = await supabase
        .from('whatsapp_logs')
        .select('*')
        .eq('id', logId)
        .single();

      if (fetchError || !logEntry) throw new Error('Message log not found');
      if (logEntry.status !== 'failed') throw new Error('Only failed messages can be retried');

      let templateNameToUse: string | null = logEntry.template_name;
      let saleData: Record<string, unknown> | undefined;

      // For sales invoices, rebuild complete saleData so the edge function can use configured param mapping
      if (logEntry.template_type === 'sales_invoice' && logEntry.reference_id) {
        // Fetch sale with all necessary fields
        const { data: sale } = await supabase
          .from('sales')
          .select('id, sale_number, sale_date, net_amount, gross_amount, discount_amount, payment_status, customer_name, customer_id, salesman')
          .eq('id', logEntry.reference_id)
          .maybeSingle();

        if (sale && templateNameToUse) {
          // Fetch sale items to calculate items_count
          const { data: saleItems } = await supabase
            .from('sale_items')
            .select('quantity')
            .eq('sale_id', logEntry.reference_id);

          const itemsCount = saleItems?.reduce((sum, item) => sum + (item.quantity || 0), 0) || 0;

          // Build complete saleData object - edge function will use this with configured param mapping
          saleData = {
            sale_id: sale.id,
            org_slug: currentOrganization.slug,
            sale_number: sale.sale_number,
            customer_name: resolveWhatsAppCustomerName(sale.customer_name),
            customer_phone: logEntry.phone_number,
            sale_date: sale.sale_date,
            net_amount: sale.net_amount,
            gross_amount: sale.gross_amount,
            discount_amount: sale.discount_amount,
            payment_status: sale.payment_status,
            salesman: sale.salesman,
            items_count: itemsCount,
          };
        } else {
          // Cannot rebuild sale data - don't use template
          templateNameToUse = null;
        }
      }

      // For quotations, rebuild saleData
      if (logEntry.template_type === 'quotation' && logEntry.reference_id) {
        const { data: quotation } = await supabase
          .from('quotations')
          .select('id, quotation_number, quotation_date, net_amount, gross_amount, customer_name, salesman')
          .eq('id', logEntry.reference_id)
          .maybeSingle();

        if (quotation && templateNameToUse) {
          const { data: quotationItems } = await supabase
            .from('quotation_items')
            .select('quantity')
            .eq('quotation_id', logEntry.reference_id);

          const itemsCount = quotationItems?.reduce((sum, item) => sum + (item.quantity || 0), 0) || 0;

          saleData = {
            quotation_id: quotation.id,
            org_slug: currentOrganization.slug,
            quotation_number: quotation.quotation_number,
            customer_name: resolveWhatsAppCustomerName(quotation.customer_name),
            customer_phone: logEntry.phone_number,
            quotation_date: quotation.quotation_date,
            net_amount: quotation.net_amount,
            gross_amount: quotation.gross_amount,
            salesman: quotation.salesman,
            items_count: itemsCount,
          };
        } else {
          templateNameToUse = null;
        }
      }

      // For sale orders, rebuild saleData
      if (logEntry.template_type === 'sale_order' && logEntry.reference_id) {
        const { data: order } = await supabase
          .from('sale_orders')
          .select('id, order_number, order_date, net_amount, gross_amount, customer_name, salesman')
          .eq('id', logEntry.reference_id)
          .maybeSingle();

        if (order && templateNameToUse) {
          const { data: orderItems } = await supabase
            .from('sale_order_items')
            .select('order_qty')
            .eq('order_id', logEntry.reference_id);

          const itemsCount = orderItems?.reduce((sum, item) => sum + (item.order_qty || 0), 0) || 0;

          saleData = {
            order_id: order.id,
            org_slug: currentOrganization.slug,
            order_number: order.order_number,
            customer_name: resolveWhatsAppCustomerName(order.customer_name),
            customer_phone: logEntry.phone_number,
            order_date: order.order_date,
            net_amount: order.net_amount,
            gross_amount: order.gross_amount,
            salesman: order.salesman,
            items_count: itemsCount,
          };
        } else {
          templateNameToUse = null;
        }
      }

      // send-whatsapp validates that `message` is present; ensure we always send a non-empty fallback
      const messageToSend = (logEntry.message && logEntry.message.trim()) ? logEntry.message : 'WhatsApp notification';

      // If the original send included a PDF attachment, reuse the already-uploaded
      // serve-wappconnect-pdf URL so the retry attaches the PDF (not text-only).
      let retryDocumentUrl: string | undefined;
      let retryDocumentFilename: string | undefined;
      const providerResp = (logEntry.provider_response ?? null) as Record<string, unknown> | null;
      const previousReqUrl = providerResp ? String(providerResp.requestUrl ?? '').trim() : '';
      if (previousReqUrl && previousReqUrl.includes('serve-wappconnect-pdf')) {
        retryDocumentUrl = previousReqUrl;
        try {
          const parsed = new URL(previousReqUrl);
          const pathParam = parsed.searchParams.get('path') || '';
          const baseName = pathParam.split('/').pop() || '';
          // Strip the leading "<timestamp>_" prefix added by resolveWappConnectFileUrl
          retryDocumentFilename = baseName.replace(/^\d+_/, '') || undefined;
        } catch {
          // ignore parse errors — server can derive a name
        }
      }

      // Resend the message - pass saleData instead of templateParams
      // The edge function will build params dynamically from the configured mapping
      const { data, error } = await supabase.functions.invoke('send-whatsapp', {
        body: {
          organizationId: currentOrganization.id,
          phone: logEntry.phone_number,
          message: messageToSend,
          templateType: logEntry.template_type,
          templateName: templateNameToUse,
          saleData, // Edge function will use configured param mapping
          referenceId: logEntry.reference_id,
          referenceType: logEntry.reference_type,
          useWappConnect: isWappConnectSendProvider(settings?.send_provider),
          documentUrl: retryDocumentUrl,
          documentFilename: retryDocumentFilename,
        },
      });

      if (error) throw error;
      if (!data.success) throw new Error(data.error || 'Retry failed');

      // Mark original log as retried
      await bestEffortWrite('whatsapp-retry:mark-retried', () => supabase.from('whatsapp_logs').update({ status: 'retried' }).eq('id', logId), {
        recordId: logId,
      });

      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['whatsapp-logs'] });
      toast.success('Message retry initiated');
    },
    onError: (error) => {
      toast.error(`Retry failed: ${error.message}`);
    },
  });

  // Get message stats
  const getMessageStats = async () => {
    if (!currentOrganization?.id) return null;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayISOString = today.toISOString();

    const { data: todayLogs, error } = await supabase
      .from('whatsapp_logs')
      .select('status')
      .eq('organization_id', currentOrganization.id)
      .gte('created_at', todayISOString);

    if (error) {
      console.error('Error fetching stats:', error);
      return null;
    }

    const stats = {
      todaySent: todayLogs?.filter(l => l.status === 'sent').length || 0,
      todayDelivered: todayLogs?.filter(l => l.status === 'delivered').length || 0,
      todayRead: todayLogs?.filter(l => l.status === 'read').length || 0,
      todayFailed: todayLogs?.filter(l => l.status === 'failed').length || 0,
      todayPending: todayLogs?.filter(l => l.status === 'pending').length || 0,
      todayTotal: todayLogs?.length || 0,
    };

    return stats;
  };

  // "Website only": the shop's number sends website order messages only, so every bill,
  // quotation, receipt and pick list screen sees WhatsApp as off. The settings page reads
  // savedSettings (the row as saved).
  const sendSettings = useMemo(
    () => (settings && settings.website_only === true ? { ...settings, is_active: false } : settings),
    [settings],
  );

  return {
    settings: sendSettings,
    savedSettings: settings,
    settingsLoading,
    refetchSettings,
    maskedWappConnectInstanceId,
    refetchMaskedWappConnectInstance,
    lastSendStatus,
    refetchLastSendStatus,
    saveWappConnectInstance: saveWappConnectInstanceMutation.mutate,
    saveWappConnectInstanceAsync: saveWappConnectInstanceMutation.mutateAsync,
    clearWappConnectInstanceAsync: () => saveWappConnectInstanceMutation.mutateAsync(''),
    isSavingWappConnectInstance: saveWappConnectInstanceMutation.isPending,
    updateSettings: updateSettingsMutation.mutate,
    updateSettingsAsync: updateSettingsMutation.mutateAsync,
    isUpdating: updateSettingsMutation.isPending,
    sendMessage: sendMessageMutation.mutate,
    sendMessageAsync: sendMessageMutation.mutateAsync,
    isSending: sendMessageMutation.isPending,
    testConnection: testConnectionMutation.mutate,
    testConnectionAsync: testConnectionMutation.mutateAsync,
    isTesting: testConnectionMutation.isPending,
    fetchMessageLogs,
    retryMessage: retryMessageMutation.mutate,
    isRetrying: retryMessageMutation.isPending,
    getMessageStats,
  };
};
