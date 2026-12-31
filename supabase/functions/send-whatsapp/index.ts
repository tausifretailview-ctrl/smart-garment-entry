import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildWhatsAppAuthHeaders,
  normalizeWhatsAppAccessToken,
  parseWhatsAppProviderError,
} from "../_shared/whatsappAuth.ts";
import { isPublicHttpsUrl, normalizeWhatsAppApiBaseUrl, normalizeWhatsAppApiVersion } from "../_shared/whatsappUrl.ts";
import { buildPublicInvoiceViewUrl, WHATSAPP_FALLBACK_HEADER_IMAGE_URL } from "../_shared/publicInvoiceLink.ts";
import { formatPhoneNumber, isWhatsAppGroupId } from "../_shared/whatsappPhone.ts";
import { getGatewayConfig, sendViaBuiltinGateway } from "../_shared/builtinGatewaySend.ts";
import { groupInviteLine, joinBillCustomer, runInBackground } from "../_shared/builtinCustomerJoin.ts";
import { isRetryableBuiltinError, resendFailedBillsAfterSend } from "../_shared/builtinResend.ts";
import { loadCreditBlockReason } from "../_shared/whatsappCredits.ts";
import { isBspSendAccepted } from "../_shared/whatsappStatusWebhook.ts";
import {
  missingWhatsAppTemplateError,
  pickSyncedWhatsAppMetaTemplate,
} from "../_shared/whatsappMetaTemplateResolve.ts";
import {
  ensureWappConnectPdfUrl,
  redactWappConnectInstanceId,
  resolveWappConnectFileUrl,
  sendViaWappConnect,
} from "../_shared/wappConnectSend.ts";
import { buildMessageFromWhatsAppTemplate, buildWappConnectInvoiceFallbackCaption } from "../_shared/whatsappMessageTemplate.ts";
import {
  applyShopIdentityToSaleData,
  invoiceTemplateOmitsShopLogo,
  resolveShopAddress,
  resolveShopContactNumber,
  sanitizeWhatsAppTemplateParam,
} from "../_shared/officialMetaInvoiceTemplate.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface TemplateParamMapping {
  index: number;
  field: string;
  label: string;
  customValue?: string;
}

interface SendWhatsAppRequest {
  organizationId: string;
  phone: string;
  message: string;
  messageType?: string; // 'text' for manual messages, 'template' for template messages
  templateType?: string; // Type of template: sales_invoice, quotation, etc.
  templateName?: string;
  templateParams?: string[]; // Direct parameters (legacy support)
  saleData?: Record<string, unknown>; // Dynamic data for parameter building
  referenceId?: string;
  referenceType?: string;
  // Document attachment for PDF sending
  documentUrl?: string; // Public URL of PDF document
  documentFilename?: string; // Display filename for the document
  documentCaption?: string; // Caption for the document message
  // Image attachment (e.g., school logo)
  imageUrl?: string; // Public URL of image
  imageCaption?: string; // Caption for the image message
  // Document header template (direct PDF in template - bypasses 24h window)
  useDocumentHeaderTemplate?: boolean;
  documentHeaderTemplateName?: string;
  pdfBlob?: string; // Base64 encoded PDF for Meta upload
  /** Client requests WappConnect instance API (api.wappconnect.com) — not Meta BSP. */
  useWappConnect?: boolean;
  /** Manual resend from POS/Sale dashboard — bypass 60-minute duplicate guard. */
  manualResend?: boolean;
  /** Reply typed in WhatsApp Inbox: still allowed when the shop uses WhatsApp for website only. */
  inboxReply?: boolean;
}

async function resolveOutboundSendProvider(
  supabase: ReturnType<typeof createClient>,
  organizationId: string,
  orgSettings: Record<string, unknown> | null,
  requestUseWappConnect: boolean,
): Promise<'wappconnect' | 'existing' | 'builtin'> {
  const fromSettings = String(orgSettings?.send_provider ?? '').trim();

  if (fromSettings === 'builtin') {
    return 'builtin';
  }

  if (fromSettings === 'wappconnect') {
    return 'wappconnect';
  }

  // Client + saved instance id — use instance API even if DB still says 'existing'
  if (requestUseWappConnect) {
    const { data: secret } = await supabase
      .from('whatsapp_wappconnect_secrets')
      .select('instance_id')
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (String((secret as { instance_id?: string } | null)?.instance_id ?? '').trim()) {
      return 'wappconnect';
    }
  }

  if (fromSettings === 'existing') {
    return 'existing';
  }

  return 'existing';
}


async function fetchNamedTemplateParamNames(opts: {
  accessToken: string;
  wabaId?: string | null;
  templateName: string;
  apiBaseUrl?: string;
  apiVersion?: string;
}): Promise<string[] | null> {
  const wabaId = String(opts.wabaId ?? '').trim();
  if (!wabaId) return null;

  const baseUrl = opts.apiBaseUrl || 'https://graph.facebook.com';
  const version = opts.apiVersion || 'v21.0';
  
  // Fetch template metadata to detect NAMED parameter format
  const url = `${baseUrl}/${version}/${wabaId}/message_templates?name=${encodeURIComponent(
    opts.templateName
  )}&limit=1`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
      },
    });

    const data = await res.json();
    const tpl = data?.data?.[0];

    if (!tpl || tpl.parameter_format !== 'NAMED') return null;

    // Meta returns named params inside example.body_text_named_params for BODY component
    const bodyComponent = Array.isArray(tpl.components)
      ? tpl.components.find((c: any) => String(c?.type ?? '').toUpperCase() === 'BODY')
      : null;

    const named = bodyComponent?.example?.body_text_named_params;
    if (!Array.isArray(named) || named.length === 0) return null;

    const names = named
      .map((p: any) => String(p?.param_name ?? '').trim())
      .filter((n: string) => n.length > 0);

    return names.length > 0 ? names : null;
  } catch (_e) {
    return null;
  }
}


// Build template parameters dynamically from saleData and param mapping
function buildTemplateParams(
  paramMapping: TemplateParamMapping[],
  saleData: Record<string, unknown>,
  orgName: string
): string[] {
  if (!paramMapping || paramMapping.length === 0) {
    return [];
  }

  return paramMapping.map((param) => {
    const field = param.field;
    
    switch (field) {
      case 'customer_name':
        // Walk-in POS bills may have no customer name; Meta rejects empty params.
        return String(saleData.customer_name || '').trim() || 'Valued Customer';
      case 'invoice_number':
      case 'quotation_number':
      case 'order_number':
        return String(saleData.sale_number || saleData.quotation_number || saleData.order_number || '');
      case 'invoice_date':
      case 'quotation_date':
      case 'order_date':
        const dateVal = saleData.sale_date || saleData.quotation_date || saleData.order_date;
        if (dateVal) {
          return new Date(String(dateVal)).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
        }
        return '';
      case 'amount':
        const amount = saleData.net_amount || saleData.amount || 0;
        return Math.round(Number(amount) || 0).toLocaleString('en-IN');
      case 'gross_amount':
        return Number(saleData.gross_amount || 0).toLocaleString('en-IN');
      case 'discount':
        return Number(saleData.discount_amount || saleData.discount || 0).toLocaleString('en-IN');
      case 'payment_status':
        return String(saleData.payment_status || 'Pending');
      case 'organization_name':
        return sanitizeWhatsAppTemplateParam(orgName || saleData.organization_name, 'Our Company');
      case 'shop_address':
      case 'address':
        return resolveShopAddress(saleData);
      case 'contact_number':
        return resolveShopContactNumber(saleData);
      case 'items_count':
        return String(saleData.items_count || 0);
      case 'due_date':
        const dueDateVal = saleData.due_date;
        if (dueDateVal) {
          return new Date(String(dueDateVal)).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
        }
        return '';
      case 'valid_until':
        const validUntilVal = saleData.valid_until;
        if (validUntilVal) {
          return new Date(String(validUntilVal)).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
        }
        return '';
      case 'delivery_date':
        const deliveryDateVal = saleData.delivery_date;
        if (deliveryDateVal) {
          return new Date(String(deliveryDateVal)).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
        }
        return '';
      case 'salesman':
        return String(saleData.salesman || '');
      case 'days_overdue':
        return String(saleData.days_overdue || 0);
      case 'invoice_link': {
        const orgSlug = String(saleData.org_slug || '');
        const saleId = String(saleData.sale_id || saleData.id || '');
        const billContext =
          String(saleData.bill_context || saleData.sale_source || 'sale') === 'pos'
            ? 'pos'
            : 'sale';
        return buildPublicInvoiceViewUrl({
          orgSlug,
          saleId,
          billContext,
          saleSettings: {
            invoice_paper_format: saleData.invoice_paper_format,
            sales_bill_format: saleData.sales_bill_format,
            pos_bill_format: saleData.pos_bill_format,
            invoice_template: saleData.invoice_template,
          },
        });
      }
      case 'payment_link':
        return String(saleData.payment_link || '');
      case 'website':
        return String(saleData.website || '');
      case 'instagram':
      case 'instagram_link':
        return String(saleData.instagram || saleData.instagram_link || '');
      case 'facebook':
      case 'facebook_link':
        return String(saleData.facebook || saleData.facebook_link || '');
      case 'google_review_link':
      case 'google_review':
        return String(saleData.google_review_link || saleData.google_review || '');
      case 'whatsapp_group_link':
      case 'whatsapp_group':
        return String(saleData.whatsapp_group_link || saleData.whatsapp_group || '');
      case 'custom_text':
        return param.customValue || '';
      case 'balance':
      case 'remaining_balance':
        // Use ?? instead of || so that 0 is preserved (0 is a valid balance)
        return Number(saleData.balance ?? saleData.remaining_balance ?? 0).toLocaleString('en-IN');
      case 'student_name':
        return String(saleData.student_name || '');
      case 'admission_number':
        return String(saleData.admission_number || '');
      case 'class_name':
        return String(saleData.class_name || '');
      case 'receipt_number':
        return String(saleData.receipt_number || '');
      case 'date':
        return String(saleData.date || '');
      case 'fee_heads':
        return String(saleData.fee_heads || '');
      case 'payment_method':
        return String(saleData.payment_method || '');
      default:
        // Try to get the value directly from saleData using ?? to preserve falsy values like 0
        const val = saleData[field];
        if (val !== null && val !== undefined && val !== '') {
          return String(val);
        }
        return String(param.customValue || '');
    }
  });
}

// Upload PDF to Meta's media endpoint and get media_id for template with document header
async function uploadPdfToMeta(
  pdfBlob: string, // Base64 encoded PDF
  filename: string,
  phoneNumberId: string,
  accessToken: string,
  apiBaseUrl?: string,
  apiVersion?: string,
): Promise<string | null> {
  try {
    console.log('Uploading PDF to Meta media endpoint...');
    
    // Decode base64 to binary
    const binaryString = atob(pdfBlob);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    // Create form data for upload
    const formData = new FormData();
    formData.append('file', new Blob([bytes], { type: 'application/pdf' }), filename);
    formData.append('messaging_product', 'whatsapp');
    formData.append('type', 'application/pdf');
    
    const uploadUrl = `${apiBaseUrl || 'https://graph.facebook.com'}/${apiVersion || 'v21.0'}/${phoneNumberId}/media`;
    
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
      },
      body: formData,
    });
    
    const data = await response.json();
    
    if (response.ok && data.id) {
      console.log('PDF uploaded to Meta, media_id:', data.id);
      return data.id;
    } else {
      console.error('Meta media upload failed:', data);
      return null;
    }
  } catch (error) {
    console.error('Error uploading PDF to Meta:', error);
    return null;
  }
}

// Send template message with document header (PDF embedded in template)
async function sendDocumentHeaderTemplate(
  phoneNumberId: string,
  accessToken: string,
  toPhone: string,
  templateName: string,
  templateLanguage: string,
  mediaId: string,
  filename: string,
  bodyParameters: Array<Record<string, string>>,
  apiBaseUrl?: string,
  apiVersion?: string,
): Promise<{ success: boolean; messageId?: string; error?: string; responseData?: any }> {
  const metaApiUrl = `${apiBaseUrl || 'https://graph.facebook.com'}/${apiVersion || 'v21.0'}/${phoneNumberId}/messages`;
  
  const components: Array<Record<string, unknown>> = [
    {
      type: "header",
      parameters: [
        {
          type: "document",
          document: {
            id: mediaId,
            filename: filename,
          },
        },
      ],
    },
  ];
  
  // Add body parameters if present
  if (bodyParameters.length > 0) {
    components.push({
      type: "body",
      parameters: bodyParameters,
    });
  }
  
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toPhone,
    type: "template",
    template: {
      name: templateName,
      language: { code: templateLanguage },
      components: components,
    },
  };
  
  console.log('Sending document header template:', JSON.stringify(payload));
  
  const response = await fetch(metaApiUrl, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  
  const responseData = await response.json();
  console.log('Document header template response:', JSON.stringify(responseData));
  
  if (response.ok && responseData.messages?.[0]?.id) {
    return { success: true, messageId: responseData.messages[0].id, responseData };
  } else {
    return { 
      success: false, 
      error: responseData.error?.message || 'Failed to send document header template',
      responseData 
    };
  }
}

// Save outbound message to whatsapp_conversations + whatsapp_messages for inbox visibility
async function saveOutboundToInbox(
  supabase: any,
  organizationId: string,
  formattedPhone: string,
  saleData: Record<string, unknown> | undefined,
  messageText: string,
  wamid: string | null,
  messageType: string,
) {
  try {
    const customerName = saleData ? String(saleData.customer_name || '') : '';

    // Upsert conversation (unique on organization_id + customer_phone)
    const { data: conversation, error: convError } = await supabase
      .from('whatsapp_conversations')
      .upsert(
        {
          organization_id: organizationId,
          customer_phone: formattedPhone,
          customer_name: customerName || null,
          last_message_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          status: 'active',
        },
        { onConflict: 'organization_id,customer_phone' }
      )
      .select('id')
      .single();

    if (convError || !conversation) {
      console.error('Error upserting conversation:', convError);
      return;
    }

    // Also update last_message_at in case upsert didn't (existing row)
    await supabase
      .from('whatsapp_conversations')
      .update({ last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', conversation.id);

    // Insert outbound message
    const { error: msgError } = await supabase
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversation.id,
        organization_id: organizationId,
        direction: 'outbound',
        message_type: messageType,
        message_text: messageText,
        wamid: wamid,
        status: 'sent',
        sent_at: new Date().toISOString(),
      });

    if (msgError) {
      console.error('Error inserting outbound message:', msgError);
    } else {
      console.log('Outbound message saved to inbox for conversation:', conversation.id);
    }
  } catch (err) {
    console.error('Error saving outbound to inbox:', err);
  }
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Authenticate the requesting user
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: 'No authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Verify the user's token
    const supabaseAuth = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: { user: authUser }, error: authError } = await supabaseAuth.auth.getUser();
    if (authError || !authUser) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    // deno-lint-ignore no-explicit-any
    const supabase: any = createClient(supabaseUrl, supabaseServiceKey);

    const { 
      organizationId, 
      phone, 
      message,
      messageType,
      templateType,
      templateName,
      templateParams,
      saleData,
      referenceId, 
      referenceType,
      documentUrl,
      documentFilename,
      documentCaption,
      imageUrl,
      imageCaption,
      useDocumentHeaderTemplate,
      documentHeaderTemplateName,
      pdfBlob,
      useWappConnect,
      manualResend,
      inboxReply,
    }: SendWhatsAppRequest = await req.json();

    // Validate required fields - message is optional for template messages
    if (!organizationId || !phone) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'Missing required fields: organizationId, phone' 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Verify the caller belongs to the target organization
    const { data: membership } = await supabase
      .from('organization_members')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('user_id', authUser.id)
      .maybeSingle();
    if (!membership) {
      return new Response(
        JSON.stringify({ success: false, error: 'Forbidden' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // A file link from the caller is fetched by this server (WappConnect / gateway sends):
    // only an https link to a public host is accepted, never one into the server's own network.
    if (String(documentUrl ?? '').trim() && !isPublicHttpsUrl(documentUrl)) {
      return new Response(
        JSON.stringify({ success: false, error: 'documentUrl must be a public https link' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // For non-template messages, message is required unless a file attachment is provided
    const isTemplateMessage = templateType || templateName;
    const hasFileAttachment = !!(documentUrl || pdfBlob);
    if (!isTemplateMessage && !message && !hasFileAttachment) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'Message is required for non-template messages' 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Determine if this is a text message or template message
    const isTextMessage = messageType === 'text' || (!templateName && !templateType);

    // Fetch WhatsApp API settings for the organization
    const { data: orgSettings, error: settingsError } = await supabase
      .from('whatsapp_api_settings')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (settingsError) {
      console.error('Error fetching org settings:', settingsError);
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'Error fetching WhatsApp API settings' 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Settings > WhatsApp > "Website only": the shop's number is kept for website order
    // messages (storefront-order-whatsapp). Test messages and Inbox replies still go.
    if (orgSettings?.website_only === true && templateType !== 'test' && inboxReply !== true) {
      return new Response(
        JSON.stringify({
          success: false,
          skipped: true,
          websiteOnly: true,
          reason: 'WhatsApp is set to website orders only (Settings > WhatsApp)',
          error: 'WhatsApp is set to website orders only (Settings > WhatsApp)',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const sendProvider = await resolveOutboundSendProvider(
      supabase,
      organizationId,
      orgSettings as Record<string, unknown> | null,
      useWappConnect === true,
    );
    console.log('[send-whatsapp] provider:', sendProvider, {
      useWappConnect,
      settingsSendProvider: orgSettings?.send_provider,
    });

    // ========== WappConnect instance API path (per-org opt-in) ==========
    if (sendProvider === 'wappconnect' || sendProvider === 'builtin') {
      const isBuiltin = sendProvider === 'builtin';
      if (!orgSettings?.is_active) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'WhatsApp API integration is disabled',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const formattedPhone = formatPhoneNumber(phone);
      if (!formattedPhone || formattedPhone.length < 10) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Invalid phone number format',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      // WhatsApp group (pick list to the staff group): only the shop's own linked number can post there.
      const toGroup = isWhatsAppGroupId(formattedPhone);
      if (toGroup && !isBuiltin) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sending to a WhatsApp group needs Ezzy ERP WhatsApp (Settings > WhatsApp)' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      let instanceId = '';
      if (isBuiltin) {
        if (!getGatewayConfig()) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Ezzy ERP WhatsApp server is not set up yet (WA_GATEWAY_URL / WA_GATEWAY_KEY secrets missing)',
            }),
            { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
        // No builtin_status check here: the saved status can lag a reconnect; the gateway answers live.
        const creditBlock = await loadCreditBlockReason(supabase, organizationId);
        if (creditBlock) {
          return new Response(
            JSON.stringify({ success: false, code: 'whatsapp_credits_over', error: creditBlock }),
            { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      } else {
        const { data: wappConnectSecret, error: secretError } = await supabase
          .from('whatsapp_wappconnect_secrets')
          .select('instance_id')
          .eq('organization_id', organizationId)
          .maybeSingle();

        if (secretError) {
          console.error('Error fetching WappConnect instance id:', secretError);
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Failed to load WappConnect configuration',
            }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }

        instanceId = String(wappConnectSecret?.instance_id ?? '').trim();
        if (!instanceId) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'WappConnect instance id is not configured for this organization',
            }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      }

      if (referenceId && referenceType === 'sale' && manualResend !== true) {
        const { data: existingLog } = await supabase
          .from('whatsapp_logs')
          .select('id, status, created_at')
          .eq('reference_id', referenceId)
          .eq('template_type', templateType || 'sales_invoice')
          .in('status', ['sent', 'delivered', 'read', 'pending'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (existingLog) {
          const hoursSinceLastSend =
            (Date.now() - new Date(existingLog.created_at).getTime()) / (1000 * 60 * 60);
          if (hoursSinceLastSend < 1) {
            return new Response(
              JSON.stringify({
                success: false,
                skipped: true,
                error: 'Message already sent for this invoice within the last 60 minutes',
                reason: 'Message already sent for this invoice within the last 60 minutes',
              }),
              { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
            );
          }
        }
      }

      let resolvedMessage = String(message ?? '').trim();
      if (!resolvedMessage && saleData && templateType) {
        const { data: companySettings } = await supabase
          .from('settings')
          .select('business_name')
          .eq('organization_id', organizationId)
          .maybeSingle();
        const orgName = companySettings?.business_name || orgSettings?.business_name || 'Our Company';

        const templateMessage = await buildMessageFromWhatsAppTemplate({
          supabase,
          organizationId,
          templateType,
          saleData,
          orgName,
        });
        if (templateMessage?.trim()) {
          resolvedMessage = templateMessage.trim();
        }
      }
      if (!resolvedMessage && saleData && orgSettings && templateType) {
        const paramMappingKey = `${templateType.replace('sales_', '')}_template_params`;
        const paramMapping = orgSettings[paramMappingKey] as TemplateParamMapping[] | null;
        if (paramMapping && paramMapping.length > 0) {
          const { data: companySettings } = await supabase
            .from('settings')
            .select('business_name')
            .eq('organization_id', organizationId)
            .maybeSingle();
          const orgName = companySettings?.business_name || 'Our Company';
          const builtParams = buildTemplateParams(paramMapping, saleData, orgName)
            .map((value) => String(value ?? '').trim())
            .filter(Boolean);
          if (builtParams.length > 0) {
            resolvedMessage = builtParams.join('\n');
          }
        }
      }
      if (!resolvedMessage) {
        resolvedMessage = String(documentCaption ?? '').trim();
      }
      let resolvedFileUrl = String(documentUrl ?? '').trim();
      if (pdfBlob) {
        try {
          resolvedFileUrl = await resolveWappConnectFileUrl(
            supabase,
            organizationId,
            pdfBlob,
            documentFilename || 'Invoice.pdf',
            Deno.env.get('SUPABASE_URL') ?? '',
          );
        } catch (uploadError) {
          const errMsg = uploadError instanceof Error ? uploadError.message : 'PDF upload failed';
          return new Response(
            JSON.stringify({ success: false, error: errMsg }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      }

      if (resolvedFileUrl) {
        try {
          resolvedFileUrl = await ensureWappConnectPdfUrl(
            supabase,
            organizationId,
            resolvedFileUrl,
            documentFilename || 'Invoice.pdf',
            Deno.env.get('SUPABASE_URL') ?? '',
          );
        } catch (normalizeError) {
          const errMsg = normalizeError instanceof Error ? normalizeError.message : 'PDF URL normalization failed';
          return new Response(
            JSON.stringify({ success: false, error: errMsg }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      }

      // PDF + description: WappConnect drops captions on documents. sendViaWappConnect
      // POSTs sendText (description in the body, not the query string) then the PDF.
      if (resolvedFileUrl && !resolvedMessage) {
        const { data: companySettings } = await supabase
          .from('settings')
          .select('business_name')
          .eq('organization_id', organizationId)
          .maybeSingle();
        const orgName = companySettings?.business_name || orgSettings?.business_name || 'Our Company';
        if (saleData) {
          resolvedMessage = buildWappConnectInvoiceFallbackCaption(saleData, orgName);
        } else {
          resolvedMessage = String(documentCaption ?? '').trim()
            || `Invoice ${documentFilename || 'attached'}`;
        }
      }
      if (resolvedFileUrl && !resolvedMessage) {
        resolvedMessage = 'Please find your invoice attached.';
      }
      if (!resolvedMessage && (templateName || templateType)) {
        resolvedMessage = `WhatsApp notification (${templateName || templateType})`;
      }

      if (!resolvedMessage && !resolvedFileUrl) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'WappConnect send requires a message and/or file URL',
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      const { data: logEntry, error: logError } = await supabase
        .from('whatsapp_logs')
        .insert({
          organization_id: organizationId,
          phone_number: formattedPhone,
          message: resolvedMessage || (resolvedFileUrl ? `File: ${documentFilename || 'attachment'}` : null),
          template_name: templateName || null,
          template_type: templateType || (isTextMessage ? 'manual_message' : 'unknown'),
          status: 'pending',
          reference_id: referenceId || null,
          reference_type: referenceType || null,
          provider: isBuiltin ? 'builtin' : 'wappconnect',
        })
        .select()
        .single();

      if (logError) {
        console.error('Error creating WappConnect log entry:', logError);
      }

      // Bill text as the PDF caption (1 message per customer) when the shop turned it on.
      // Ezzy ERP WhatsApp always does this: WhatsApp keeps document captions, and fewer sends
      // per bill lowers the ban risk on the shop's number.
      const wantsSingleMessage = isBuiltin || orgSettings?.wappconnect_single_message === true;
      // Shop's WhatsApp group: its join link goes at the end of the bill (customers join themselves).
      if (isBuiltin && referenceType === 'sale') {
        const inviteLine = await groupInviteLine(organizationId, orgSettings as Record<string, unknown> | null);
        if (inviteLine) resolvedMessage = [resolvedMessage, inviteLine].filter(Boolean).join('\n\n');
      }
      const wappConnectResult = isBuiltin
        ? {
            ...(await sendViaBuiltinGateway(organizationId, formattedPhone, {
              message: resolvedMessage || undefined,
              fileUrl: resolvedFileUrl || undefined,
              filename: documentFilename || 'Invoice.pdf',
              singleMessage: wantsSingleMessage,
            })),
            endpoint: 'wa-gateway',
            requestUrlRedacted: 'wa-gateway',
          }
        : await sendViaWappConnect(instanceId, formattedPhone, {
            message: resolvedMessage || undefined,
            fileUrl: resolvedFileUrl || undefined,
            filename: documentFilename || 'Invoice.pdf',
            singleMessage: wantsSingleMessage,
          });

      const redactedResponse = redactWappConnectInstanceId(
        {
          ...(typeof wappConnectResult.responseData === 'object' && wappConnectResult.responseData !== null
            ? wappConnectResult.responseData as Record<string, unknown>
            : { raw: wappConnectResult.responseData }),
          endpoint: wappConnectResult.endpoint,
          requestUrl: wappConnectResult.requestUrlRedacted,
        },
        instanceId,
      ) as Record<string, unknown>;

      if (logEntry) {
        await supabase
          .from('whatsapp_logs')
          .update({
            status: wappConnectResult.success ? 'sent' : 'failed',
            wamid: wappConnectResult.messageId || null,
            sent_at: new Date().toISOString(),
            error_message: wappConnectResult.error || null,
            // Ezzy ERP WhatsApp not linked or failing: keep what to send so the bill goes out by itself
            // (one by one with a gap) after the shop links again or its next bill is sent.
            // 31 Dec 2026: also a server-side failure (disk full, server restarting, timeout): resent by itself
            // after the shop's next bill goes out or the number reconnects (_shared/builtinResend.ts).
            provider_response: isBuiltin && !wappConnectResult.success && !toGroup && isRetryableBuiltinError(wappConnectResult.error)
              ? {
                  ...redactedResponse,
                  retry: {
                    message: resolvedMessage || null,
                    fileUrl: resolvedFileUrl || null,
                    filename: documentFilename || 'Invoice.pdf',
                    singleMessage: wantsSingleMessage,
                  },
                }
              : redactedResponse,
            provider: isBuiltin ? 'builtin' : 'wappconnect',
          })
          .eq('id', logEntry.id);
      }

      if (!wappConnectResult.success) {
        return new Response(
          JSON.stringify({
            success: false,
            error: wappConnectResult.error || 'WappConnect send failed',
            details: redactedResponse,
            logId: logEntry?.id,
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      // The server works again: earlier bills that failed go out now, one by one with a gap.
      if (isBuiltin) runInBackground(resendFailedBillsAfterSend(supabase, organizationId));

      // Bill customers: save as contact (Settings > WhatsApp, off by default).
      if (isBuiltin && referenceType === 'sale') {
        runInBackground(joinBillCustomer(
          supabase,
          organizationId,
          orgSettings as Record<string, unknown> | null,
          formattedPhone,
          String(saleData?.customer_name ?? ''),
        ));
      }

      const inboxText = resolvedMessage
        || (resolvedFileUrl ? `File: ${documentFilename || 'attachment'}` : 'WhatsApp message');
      // A group is not a customer chat: keep it out of the WhatsApp inbox.
      if (!toGroup) {
        await saveOutboundToInbox(
          supabase,
          organizationId,
          formattedPhone,
          saleData,
          inboxText,
          wappConnectResult.messageId || null,
          resolvedFileUrl ? 'document' : 'text',
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          messageId: wappConnectResult.messageId,
          provider: isBuiltin ? 'builtin' : 'wappconnect',
          logId: logEntry?.id,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
    // ===================================================================

    // Determine which credentials to use
    let apiCredentials: {
      phone_number_id: string;
      access_token: string;
      waba_id?: string | null;
      business_id?: string | null;
      api_provider?: string | null;
      custom_api_url?: string | null;
      api_version?: string | null;
    };

    const useDefaultApi = orgSettings?.use_default_api !== false; // Default to true if not set

    if (useDefaultApi || !orgSettings?.phone_number_id || !orgSettings?.access_token) {
      // Use platform default credentials
      console.log('Using platform default WhatsApp API credentials');
      
      const { data: platformSettings, error: platformError } = await supabase
        .from('platform_settings')
        .select('setting_value')
        .eq('setting_key', 'default_whatsapp_api')
        .single();

      if (platformError || !platformSettings) {
        console.error('Platform settings not found:', platformError);
        return new Response(
          JSON.stringify({ 
            success: false, 
            error: 'Platform default WhatsApp API not configured' 
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const defaultCreds = platformSettings.setting_value as Record<string, unknown>;
      
      if (!defaultCreds.phone_number_id || !defaultCreds.access_token) {
        return new Response(
          JSON.stringify({ 
            success: false, 
            error: 'Platform default WhatsApp API credentials not configured' 
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      apiCredentials = {
        phone_number_id: defaultCreds.phone_number_id as string,
        access_token: defaultCreds.access_token as string,
        waba_id: defaultCreds.waba_id as string | null,
        business_id: defaultCreds.business_id as string | null,
        api_provider: 'third_party',
        custom_api_url: defaultCreds.custom_api_url as string | null,
        api_version: defaultCreds.api_version as string | null,
      };
    } else {
      // Use organization's own credentials
      console.log('Using organization-specific WhatsApp API credentials');
      
      if (!orgSettings.is_active) {
        return new Response(
          JSON.stringify({ 
            success: false, 
            error: 'WhatsApp API integration is disabled' 
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      apiCredentials = {
        phone_number_id: orgSettings.phone_number_id,
        access_token: orgSettings.access_token,
        waba_id: orgSettings.waba_id,
        business_id: orgSettings.business_id,
        api_provider: orgSettings.api_provider,
        custom_api_url: orgSettings.custom_api_url,
        api_version: orgSettings.api_version,
      };
    }

    const resolveApiBaseUrl = (): string => {
      // Platform standard: third-party provider only.
      const custom = String(apiCredentials.custom_api_url ?? '').trim();
      if (!custom) return 'https://graph.facebook.com';
      return normalizeWhatsAppApiBaseUrl(custom);
    };

    const resolveWabaId = (): string | null => {
      const waba = String(apiCredentials.waba_id ?? '').trim();
      const businessId = String(apiCredentials.business_id ?? '').trim();
      return waba || businessId || null;
    };

    // Create a merged settings object for template fetching
    const apiBaseUrl = resolveApiBaseUrl();
    const apiVersion = normalizeWhatsAppApiVersion(apiCredentials.api_version);
    const resolvedWabaId = resolveWabaId();
    
    const normalizedAccessToken = normalizeWhatsAppAccessToken(apiCredentials.access_token);

    const settings = {
      ...orgSettings,
      phone_number_id: apiCredentials.phone_number_id,
      access_token: normalizedAccessToken,
      waba_id: resolvedWabaId,
      business_id: apiCredentials.business_id,
      api_provider: apiCredentials.api_provider,
      custom_api_url: apiCredentials.custom_api_url,
      api_version: apiCredentials.api_version,
    };

    const whatsappSendErrorFallback = "Failed to send WhatsApp message via provider API";

    const formattedPhone = formatPhoneNumber(phone);
    
    if (!formattedPhone || formattedPhone.length < 10 || isWhatsAppGroupId(formattedPhone)) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'Invalid phone number format' 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ========== DUPLICATE MESSAGE PREVENTION ==========
    // Atomic: insert a pending log entry with a dedup key, skip if one already exists
    // This prevents race conditions where two near-simultaneous calls both pass the read check
    if (referenceId && referenceType === 'sale' && manualResend !== true) {
      const { data: existingLog } = await supabase
        .from('whatsapp_logs')
        .select('id, status, created_at')
        .eq('reference_id', referenceId)
        .eq('template_type', templateType || 'sales_invoice')
        .in('status', ['sent', 'delivered', 'read', 'pending'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingLog) {
        const hoursSinceLastSend = (Date.now() - new Date(existingLog.created_at).getTime()) / (1000 * 60 * 60);
        
        // Block if message was sent within last 60 minutes
        if (hoursSinceLastSend < 1) {
          console.log(`Duplicate message blocked for sale ${referenceId} - message already sent ${hoursSinceLastSend.toFixed(2)} hours ago`);
          return new Response(
            JSON.stringify({ 
              success: false,
              skipped: true,
              error: 'Message already sent for this invoice within the last 60 minutes',
              reason: 'Message already sent for this invoice within the last 60 minutes',
            }),
            { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          );
        }
      }
    }
    // ===================================================

    // Create pending log entry
    const { data: logEntry, error: logError } = await supabase
      .from('whatsapp_logs')
      .insert({
        organization_id: organizationId,
        phone_number: formattedPhone,
        message: message,
        template_name: templateName || null,
        template_type: templateType || (isTextMessage ? 'manual_message' : 'unknown'),
        status: 'pending',
        reference_id: referenceId || null,
        reference_type: referenceType || null,
        provider: 'existing',
      })
      .select()
      .single();

    // After inserting, check if another pending/sent log already exists for this reference
    // This catches race conditions where two calls insert nearly simultaneously
    if (logEntry && referenceId && referenceType === 'sale') {
      const { data: allLogs } = await supabase
        .from('whatsapp_logs')
        .select('id, created_at')
        .eq('reference_id', referenceId)
        .eq('template_type', templateType || 'sales_invoice')
        .in('status', ['sent', 'delivered', 'read', 'pending'])
        .order('created_at', { ascending: true })
        .limit(2);

      // If this log entry is NOT the first one, it's a duplicate — delete it and skip
      if (allLogs && allLogs.length > 1 && allLogs[0].id !== logEntry.id) {
        console.log(`Race condition duplicate detected for sale ${referenceId} — skipping this call`);
        await supabase.from('whatsapp_logs').delete().eq('id', logEntry.id);
        return new Response(
          JSON.stringify({ success: true, skipped: true, reason: 'Duplicate prevented (race condition)' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    if (logError) {
      console.error('Error creating log entry:', logError);
    }

    // Hoisted: image attachment state. The IMAGE-header template branch may set
    // headerLogoEmbedded=true to suppress sending the logo as a separate image
    // message, since it's already embedded in the template header.
    let finalImageUrl: string | undefined = imageUrl;
    let finalImageCaption: string | undefined = imageCaption;
    let headerLogoEmbedded = false;

    // Check if we should use document header template (PDF embedded in template header)
    // This bypasses the 24-hour window restriction since it's a template message
    console.log('Document header check - useDocumentHeaderTemplate:', useDocumentHeaderTemplate);
    console.log('Document header check - pdfBlob present:', !!pdfBlob, pdfBlob ? `length: ${pdfBlob.length}` : 'N/A');
    console.log('Document header check - documentHeaderTemplateName:', documentHeaderTemplateName);
    console.log('Document header check - orgSettings template:', orgSettings?.invoice_document_template_name);
    
    const shouldUseDocumentHeader = useDocumentHeaderTemplate && 
      pdfBlob && 
      (documentHeaderTemplateName || orgSettings?.invoice_document_template_name);
    
    console.log('shouldUseDocumentHeader:', shouldUseDocumentHeader);
    
    if (shouldUseDocumentHeader) {
      console.log('Using document header template for direct PDF delivery');
      
      const docTemplateName = documentHeaderTemplateName || orgSettings?.invoice_document_template_name;
      
      // Fetch template language — never guess en_US if the template is not synced.
      const { data: docMetaTemplates } = await supabase
        .from('whatsapp_meta_templates')
        .select('template_language, template_status')
        .eq('organization_id', organizationId)
        .eq('template_name', docTemplateName);

      const pickedDoc = pickSyncedWhatsAppMetaTemplate(docMetaTemplates);
      if (!pickedDoc?.template_language) {
        const missing = missingWhatsAppTemplateError(String(docTemplateName || ''));
        if (logEntry) {
          await supabase
            .from('whatsapp_logs')
            .update({
              status: 'failed',
              sent_at: new Date().toISOString(),
              error_message: missing,
              provider_response: { error: { code: 'TEMPLATE_NOT_SYNCED', templateName: docTemplateName } },
            })
            .eq('id', logEntry.id);
        }
        return new Response(
          JSON.stringify({ success: false, error: missing, code: 'TEMPLATE_NOT_SYNCED' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      const docTemplateLanguage = pickedDoc.template_language;
      
      // Upload PDF to Meta
      const mediaId = await uploadPdfToMeta(
        pdfBlob,
        documentFilename || 'Invoice.pdf',
        settings.phone_number_id,
        settings.access_token,
        apiBaseUrl,
        apiVersion
      );
      
      if (!mediaId) {
        console.error('Failed to upload PDF to Meta, falling back to regular template');
        // Continue with regular flow below
      } else {
        // Build body parameters for document header template
        let docBodyParams: Array<Record<string, string>> = [];
        
        // Get param mapping from orgSettings if available
        const docParamMapping = orgSettings?.invoice_document_template_params as any[] | null;
        
        if (docParamMapping && docParamMapping.length > 0 && saleData) {
          const { data: companySettings } = await supabase
            .from('settings')
            .select('business_name')
            .eq('organization_id', organizationId)
            .maybeSingle();
          
          const orgName = companySettings?.business_name || 'Our Company';
          const params = buildTemplateParams(docParamMapping, saleData, orgName);
          docBodyParams = params.map((text) => ({ type: 'text', text }));
        }
        
        // Send document header template
        const docResult = await sendDocumentHeaderTemplate(
          settings.phone_number_id,
          settings.access_token,
          formattedPhone,
          docTemplateName,
          docTemplateLanguage,
          mediaId,
          documentFilename || 'Invoice.pdf',
          docBodyParams,
          apiBaseUrl,
          apiVersion
        );
        
        // Update log entry
        if (logEntry) {
          await supabase
            .from('whatsapp_logs')
            .update({
              status: docResult.success ? 'sent' : 'failed',
              wamid: docResult.messageId || null,
              sent_at: new Date().toISOString(),
              error_message: docResult.error || null,
              provider_response: docResult.responseData,
              template_name: docTemplateName,
            })
            .eq('id', logEntry.id);
        }
        
        if (docResult.success) {
          // Save outbound message to inbox tables
          await saveOutboundToInbox(supabase, organizationId, formattedPhone, saleData, message || `Document template: ${docTemplateName}`, docResult.messageId || null, isTextMessage ? 'text' : 'template');
          
          // Mark pending follow-up for button click (Order Details / Feedback)
          if (templateType === 'sales_invoice' && orgSettings?.send_followup_on_button_click && logEntry) {
            try {
              const saleId = saleData?.sale_id || referenceId;
              let orgSlug = saleData?.org_slug;
              if (!orgSlug && organizationId) {
                const { data: org } = await supabase
                  .from('organizations')
                  .select('slug')
                  .eq('id', organizationId)
                  .single();
                orgSlug = org?.slug;
              }
              if (saleId && orgSlug) {
                const invoiceLink = buildPublicInvoiceViewUrl({
                  orgSlug: String(orgSlug),
                  saleId: String(saleId),
                  billContext:
                    String(saleData?.bill_context || saleData?.sale_source || 'sale') === 'pos'
                      ? 'pos'
                      : 'sale',
                  saleSettings: {
                    invoice_paper_format: saleData?.invoice_paper_format,
                    sales_bill_format: saleData?.sales_bill_format,
                    pos_bill_format: saleData?.pos_bill_format,
                    invoice_template: saleData?.invoice_template,
                  },
                });
                const whatsappLink = `https://wa.me/${orgSettings.phone_number_id?.replace(/\D/g, '')}`;
                await supabase
                  .from('whatsapp_logs')
                  .update({
                    pending_followup: true,
                    followup_data: {
                      invoice_link: invoiceLink,
                      customer_name: String(saleData?.customer_name || ''),
                      sale_number: String(saleData?.sale_number || ''),
                      website: String(saleData?.website || orgSettings.social_links?.website || ''),
                      instagram: String(saleData?.instagram || orgSettings.social_links?.instagram || ''),
                      facebook: String(saleData?.facebook || orgSettings.social_links?.facebook || ''),
                      google_review: String(orgSettings.social_links?.google_review || ''),
                      whatsapp_link: whatsappLink,
                      message_template: orgSettings.button_followup_message || '📄 Thank you for viewing your invoice!\n\nHere are your links:\n🌐 Website: {website}\n📷 Instagram: {instagram}\n\nRate us: ⭐⭐⭐⭐⭐',
                    }
                  })
                  .eq('id', logEntry.id);
                console.log('Pending follow-up marked (doc header path) with invoice link:', invoiceLink);
              }
            } catch (e) {
              console.error('Failed to mark pending follow-up (doc header path):', e);
            }
          }
          
          return new Response(
            JSON.stringify({ 
              success: true, 
              messageId: docResult.messageId,
              documentEmbedded: true,
              logId: logEntry?.id
            }),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        } else {
          return new Response(
            JSON.stringify({ 
              success: false, 
              error: docResult.error || 'Failed to send document header template',
              details: docResult.responseData
            }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      }
    }

    // Call Meta WhatsApp Business API
    const metaApiUrl = `${apiBaseUrl}/${apiVersion}/${settings.phone_number_id}/messages`;
    
    // Build the request payload
    // Use template message if templateName is provided (required for business-initiated messages)
    // Otherwise use text message (only works within 24-hour customer service window)
    let payload: Record<string, unknown>;
    
    const rawTemplateName = typeof templateName === 'string' ? templateName : '';
    const cleanedTemplateName = rawTemplateName.trim();

    if (cleanedTemplateName !== '') {
      // Template message - required for business-initiated messages outside 24-hour window
      console.log('Sending template message:', cleanedTemplateName);
      console.log('Template params received:', JSON.stringify(templateParams));
      console.log('SaleData received:', JSON.stringify(saleData));

      // Fetch template info from synced Meta templates. Do not guess en_US —
      // that is what fails Adeeba/WABA sends when invoice_1 is not on the account.
      let templateLanguage = '';
      let templateComponents: any[] | null = null;
      
      const { data: metaTemplates } = await supabase
        .from('whatsapp_meta_templates')
        .select('template_language, template_status, components')
        .eq('organization_id', organizationId)
        .eq('template_name', cleanedTemplateName);

      const picked = pickSyncedWhatsAppMetaTemplate(metaTemplates);
      if (!picked?.template_language) {
        const missing = missingWhatsAppTemplateError(cleanedTemplateName);
        console.error(missing);
        if (logEntry) {
          await supabase
            .from('whatsapp_logs')
            .update({
              status: 'failed',
              sent_at: new Date().toISOString(),
              error_message: missing,
              provider_response: {
                error: { code: 'TEMPLATE_NOT_SYNCED', templateName: cleanedTemplateName },
              },
            })
            .eq('id', logEntry.id);
        }
        return new Response(
          JSON.stringify({ success: false, error: missing, code: 'TEMPLATE_NOT_SYNCED' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      templateLanguage = picked.template_language;
      templateComponents = (picked.components as any[]) || null;
      console.log('Using stored template language:', templateLanguage);

      // Check if this template requires a DOCUMENT header - if so, we need PDF
      const headerComponent = templateComponents?.find((c: any) => c?.type?.toUpperCase() === 'HEADER');
      const requiresDocumentHeader = headerComponent?.format?.toUpperCase() === 'DOCUMENT';
      
      if (requiresDocumentHeader) {
        // This template has DOCUMENT header but no pdfBlob was provided
        // This is a configuration error - user should use "Direct PDF Delivery" instead
        console.error('Template requires DOCUMENT header but pdfBlob was not provided');
        console.log('This template should be configured in "Direct PDF Delivery" settings, not "Invoice Template"');
        
        // Return a helpful error message without blocking
        if (logEntry) {
          await supabase
            .from('whatsapp_logs')
            .update({
              status: 'failed',
              sent_at: new Date().toISOString(),
              error_message: 'Template has DOCUMENT header - requires PDF. Move this template to "Direct PDF Delivery" settings.',
              provider_response: {
                error: {
                  code: 'DOCUMENT_HEADER_REQUIRED',
                  message: 'This template has DOCUMENT header type. Configure it in "Direct PDF Delivery" settings with PDF enabled.',
                  templateName: cleanedTemplateName,
                  headerType: 'DOCUMENT',
                  suggestion: 'In WhatsApp Settings: 1) Enable "Direct PDF Delivery", 2) Select this template there, 3) Use a TEXT/NONE header template for "Invoice Template"',
                },
              },
            })
            .eq('id', logEntry.id);
        }
        
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Template has DOCUMENT header - configure it in "Direct PDF Delivery" settings instead.',
            code: 'DOCUMENT_HEADER_REQUIRED',
            details: {
              templateName: cleanedTemplateName,
              headerType: 'DOCUMENT',
              solution: 'Use "Direct PDF Delivery" setting for DOCUMENT header templates. Select a TEXT/NONE header template for "Invoice Template".',
            },
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Determine which params to use - either directly provided or built from saleData
      let finalTemplateParams: string[] = [];
      
      if (templateParams && Array.isArray(templateParams) && templateParams.length > 0) {
        // Use directly provided params (legacy support)
        finalTemplateParams = templateParams;
      } else if (saleData && orgSettings && templateType) {
        // Build params dynamically from saleData using param mapping from settings
        const paramMappingKey = `${templateType.replace('sales_', '')}_template_params`;
        const paramMapping = orgSettings[paramMappingKey] as TemplateParamMapping[] | null;
        
        // Fetch org name for the organization_name field
        const { data: companySettings } = await supabase
          .from('settings')
          .select('business_name, address, mobile_number, owner_phone, sale_settings')
          .eq('organization_id', organizationId)
          .maybeSingle();
        
        const orgName = companySettings?.business_name || 'Our Company';
        const saleSettingsRow = (companySettings?.sale_settings as Record<string, unknown> | null) ?? {};

        // Enrich saleData with org-level social links so params like
        // instagram / facebook / google_review_link / website auto-fill.
        const socialLinks = (orgSettings as any)?.social_links || {};
        // Use '-' as a safe placeholder so messages don't fail when an org
        // hasn't filled social links yet. WhatsApp rejects empty params.
        const enrichedSaleData: Record<string, unknown> = applyShopIdentityToSaleData({
          ...saleData,
          invoice_paper_format:
            saleData.invoice_paper_format ?? saleSettingsRow.invoice_paper_format ?? '',
          sales_bill_format:
            saleData.sales_bill_format ?? saleSettingsRow.sales_bill_format ?? '',
          pos_bill_format:
            saleData.pos_bill_format ?? saleSettingsRow.pos_bill_format ?? '',
          invoice_template:
            saleData.invoice_template ?? saleSettingsRow.invoice_template ?? '',
          website: saleData.website || socialLinks.website || '-',
          instagram: saleData.instagram || socialLinks.instagram || '-',
          facebook: saleData.facebook || socialLinks.facebook || '-',
          google_review_link: (saleData as any).google_review_link || socialLinks.google_review || socialLinks.google_review_link || '-',
          whatsapp_group_link: (saleData as any).whatsapp_group_link || socialLinks.whatsapp_group || '-',
        }, {
          business_name: orgName,
          address: companySettings?.address,
          mobile_number: companySettings?.mobile_number,
          owner_phone: companySettings?.owner_phone,
        });

        if (paramMapping && paramMapping.length > 0) {
          finalTemplateParams = buildTemplateParams(paramMapping, enrichedSaleData, orgName);
          console.log('Built dynamic params:', JSON.stringify(finalTemplateParams));
        }
      }

      const templatePayload: Record<string, unknown> = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedPhone,
        type: "template",
        template: {
          name: cleanedTemplateName,
          language: { code: templateLanguage },
        }
      };

      // Add template parameters if we have any
      if (finalTemplateParams.length > 0) {
        const normalizedParams = finalTemplateParams.map((p) => String(p ?? '').trim());
        const missingParamIndexes = normalizedParams
          .map((val, idx) => ({ val, idx }))
          .filter(({ val }) => val.length === 0)
          .map(({ idx }) => idx);

        if (missingParamIndexes.length > 0) {
          // Resolve human-readable field names from the active param mapping
          let missingFieldNames: string[] = [];
          try {
            const paramMappingKey = `${(templateType || '').replace('sales_', '')}_template_params`;
            const paramMapping = (orgSettings as any)?.[paramMappingKey] as TemplateParamMapping[] | null;
            if (paramMapping && Array.isArray(paramMapping)) {
              missingFieldNames = missingParamIndexes.map(
                (idx) => paramMapping[idx]?.field || `param_${idx + 1}`
              );
            }
          } catch (_) { /* ignore */ }

          console.log('ERROR: Template params contain empty values at indexes:', missingParamIndexes, 'fields:', missingFieldNames);
          console.log('Template params (normalized):', JSON.stringify(normalizedParams));

          const fieldsLabel = missingFieldNames.length > 0
            ? missingFieldNames.join(', ')
            : `index(es) ${missingParamIndexes.join(', ')}`;

          // Update log entry so UI shows exactly what's missing
          if (logEntry) {
            await supabase
              .from('whatsapp_logs')
              .update({
                status: 'failed',
                sent_at: new Date().toISOString(),
                error_message: `Empty template field(s): ${fieldsLabel}. Fill these in WhatsApp Settings.`,
                provider_response: {
                  error: {
                    code: 'TEMPLATE_PARAMS_EMPTY',
                    message: 'One or more WhatsApp template parameters are empty',
                    missingParamIndexes,
                    missingFieldNames,
                    templateName,
                    templateType,
                  },
                },
              })
              .eq('id', logEntry.id);
          }

          return new Response(
            JSON.stringify({
              success: false,
              error: 'One or more template parameters are empty',
              details: {
                missingParamIndexes,
                templateName,
                templateType,
              },
            }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const namedParamNames = await fetchNamedTemplateParamNames({
          accessToken: settings.access_token,
          wabaId: resolvedWabaId,
          templateName: cleanedTemplateName,
          apiBaseUrl,
          apiVersion,
        });

        const bodyParameters = normalizedParams.map((text, idx) => {
          const base: Record<string, string> = {
            type: 'text',
            text,
          };

          // If template is configured as NAMED, Meta requires `parameter_name`.
          // We fetch the expected names from template metadata.
          if (namedParamNames && namedParamNames[idx]) {
            base.parameter_name = namedParamNames[idx];
          }

          return base;
        });
 
        console.log('Body parameters:', JSON.stringify(bodyParameters));

        // Build components array
        const components: Array<Record<string, unknown>> = [];

        // If the template has an IMAGE header, embed the org logo as the
        // header component (per-organization). This is required for IMAGE
        // header templates — the logo cannot be sent as a separate message.
        const tplHeader = templateComponents?.find(
          (c: any) => String(c?.type ?? '').toUpperCase() === 'HEADER'
        );
        const headerFormat = String(tplHeader?.format ?? '').toUpperCase();
        // invoice_shop_details is text-only. Do not put the shop logo in its header.
        if (headerFormat === 'IMAGE' && !invoiceTemplateOmitsShopLogo(cleanedTemplateName)) {
          let shopLogoUrl: string | undefined;
          try {
            const { data: logoSettings } = await supabase
              .from('settings')
              .select('bill_barcode_settings')
              .eq('organization_id', organizationId)
              .maybeSingle();
            shopLogoUrl = (logoSettings?.bill_barcode_settings as Record<string, any> | null)?.logo_url || undefined;
          } catch (logoErr) {
            console.error('Failed to fetch org logo for IMAGE header:', logoErr);
          }
          // Meta rejects an IMAGE-header template sent without a header image
          // (error 132012), so a shop with no logo gets a neutral image instead.
          const headerLogoUrl = shopLogoUrl || WHATSAPP_FALLBACK_HEADER_IMAGE_URL;
          components.push({
            type: 'header',
            parameters: [
              { type: 'image', image: { link: headerLogoUrl } },
            ],
          });
          // Avoid sending the logo again as a separate image message
          headerLogoEmbedded = true;
          finalImageUrl = undefined;
          finalImageCaption = undefined;
          if (shopLogoUrl) {
            console.log('Embedded org logo into IMAGE header:', headerLogoUrl);
          } else {
            console.warn('Template has IMAGE header but no org logo_url; using fallback header image');
          }
        }

        // Add body component if we have body parameters
        if (bodyParameters.length > 0) {
          components.push({
            type: "body",
            parameters: bodyParameters
          });
        }

        // Check if template has FLOW buttons and add button component if needed
        // FLOW buttons require explicit button component with sub_type: "flow"
        if (templateComponents && Array.isArray(templateComponents)) {
          const buttonsComponent = templateComponents.find(
            (c: any) => c?.type?.toUpperCase() === 'BUTTONS'
          );
          
          if (buttonsComponent?.buttons && Array.isArray(buttonsComponent.buttons)) {
            buttonsComponent.buttons.forEach((btn: any, idx: number) => {
              if (btn?.type?.toUpperCase() === 'FLOW') {
                // For FLOW buttons, we need to include the button component
                // with the button text as parameter
                components.push({
                  type: "button",
                  sub_type: "flow",
                  index: String(idx),
                  parameters: [
                    {
                      type: "action",
                      action: {
                        flow_token: "unused" // Required but can be any string for navigate flows
                      }
                    }
                  ]
                });
                console.log(`Added FLOW button component at index ${idx}`);
              }
            });
          }
        }

        // Set components on template payload
        if (components.length > 0) {
          (templatePayload.template as Record<string, unknown>).components = components;
        }
        
        console.log('Components being sent:', JSON.stringify(components));
      } else {
        console.log('WARNING: No template params provided for template message!');
      }
      
      console.log('Final payload:', JSON.stringify(templatePayload));
      payload = templatePayload;
    } else {
      // Text message - only works if customer has messaged within 24 hours
      console.log('Sending text message (24-hour window required)');
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedPhone,
        type: "text",
        text: {
          preview_url: true,
          body: message
        }
      };
    }

    console.log('Sending WhatsApp message to:', formattedPhone);
    console.log('Using phone_number_id:', settings.phone_number_id);

    const response = await fetch(metaApiUrl, {
      method: 'POST',
      headers: buildWhatsAppAuthHeaders(settings.access_token),
      body: JSON.stringify(payload),
    });

    const responseData = await response.json();
    console.log('WhatsApp API Response:', JSON.stringify(responseData));

    // Update log entry with response
    if (logEntry) {
      const updateData: Record<string, unknown> = {
        provider_response: responseData,
        sent_at: new Date().toISOString(),
      };

      const metaId = responseData?.messages?.[0]?.id;
      const successId = metaId || responseData?.message?.queue_id || '';
      const sendAccepted = isBspSendAccepted(responseData, response.ok);

      if (sendAccepted) {
        updateData.status = 'sent';
        updateData.wamid = successId;
      } else {
        updateData.status = 'failed';
        updateData.error_message = parseWhatsAppProviderError(
          responseData,
          response.status,
          whatsappSendErrorFallback,
        );
      }

      await supabase
        .from('whatsapp_logs')
        .update(updateData)
        .eq('id', logEntry.id);
    }

    const sendAccepted = isBspSendAccepted(responseData, response.ok);

    if (!sendAccepted) {
      console.error('WhatsApp API Error:', responseData);
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: parseWhatsAppProviderError(responseData, response.status, whatsappSendErrorFallback),
          details: responseData
        }),
        { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Mark pending follow-up when customer clicks the CTA button (WhatsApp 24h policy compliant)
    // The follow-up will be sent by whatsapp-webhook when customer clicks the template button
    if (
      sendAccepted && 
      templateType === 'sales_invoice' && 
      orgSettings?.send_followup_on_button_click && 
      logEntry
    ) {
      try {
        console.log('Marking pending follow-up for button click...');
        
        // Get sale_id and org_slug - either from saleData or fallback to referenceId
        const saleId = saleData?.sale_id || referenceId;
        let orgSlug = saleData?.org_slug;
        
        // If no org_slug in saleData, fetch from organization
        if (!orgSlug && organizationId) {
          const { data: org } = await supabase
            .from('organizations')
            .select('slug')
            .eq('id', organizationId)
            .single();
          orgSlug = org?.slug;
        }
        
        if (saleId && orgSlug) {
          const invoiceLink = buildPublicInvoiceViewUrl({
            orgSlug: String(orgSlug),
            saleId: String(saleId),
            billContext:
              String(saleData?.bill_context || saleData?.sale_source || 'sale') === 'pos'
                ? 'pos'
                : 'sale',
            saleSettings: {
              invoice_paper_format: saleData?.invoice_paper_format,
              sales_bill_format: saleData?.sales_bill_format,
              pos_bill_format: saleData?.pos_bill_format,
              invoice_template: saleData?.invoice_template,
            },
          });
          
          // Store follow-up data with the log entry - will be sent when customer clicks button
          const whatsappLink = `https://wa.me/${orgSettings.phone_number_id?.replace(/\D/g, '')}`;
          
          await supabase
            .from('whatsapp_logs')
            .update({
              pending_followup: true,
              followup_data: {
                invoice_link: invoiceLink,
                customer_name: String(saleData?.customer_name || ''),
                sale_number: String(saleData?.sale_number || ''),
                website: String(saleData?.website || orgSettings.social_links?.website || ''),
                instagram: String(saleData?.instagram || orgSettings.social_links?.instagram || ''),
                facebook: String(saleData?.facebook || orgSettings.social_links?.facebook || ''),
                google_review: String(orgSettings.social_links?.google_review || ''),
                whatsapp_link: whatsappLink,
                message_template: orgSettings.button_followup_message || '📄 Thank you for viewing your invoice!\n\nHere are your links:\n🌐 Website: {website}\n📷 Instagram: {instagram}\n\nRate us: ⭐⭐⭐⭐⭐',
                // If a PDF was generated for this invoice, store it so we can send it after user interaction
                document_url: String(documentUrl || ''),
                document_filename: String(documentFilename || ''),
                document_caption: String(documentCaption || ''),
              }
            })
            .eq('id', logEntry.id);
            
          console.log('Pending follow-up marked successfully with invoice link:', invoiceLink);
        } else {
          console.log('Could not mark pending follow-up - missing saleId or orgSlug');
        }
      } catch (followUpError) {
        // Don't fail the main request if marking fails
        console.error('Failed to mark pending follow-up:', followUpError);
      }
    }

    // Auto-fetch logo from settings if imageUrl not provided by caller.
    // Skip when the logo was already embedded as the template's IMAGE header.
    // Shop-details invoice template is text-only. Also skip the extra logo image on
    // every sales-invoice send so the shop logo is not attached under the message.
    const omitShopLogo = invoiceTemplateOmitsShopLogo(
      typeof cleanedTemplateName === 'string' ? cleanedTemplateName : '',
    ) || templateType === 'sales_invoice';
    if (!finalImageUrl && !headerLogoEmbedded && response.ok && !omitShopLogo) {
      try {
        const { data: logoSettings } = await supabase
          .from('settings')
          .select('business_name, bill_barcode_settings')
          .eq('organization_id', organizationId)
          .maybeSingle();
        
        const logoUrl = (logoSettings?.bill_barcode_settings as Record<string, any> | null)?.logo_url;
        if (logoUrl) {
          finalImageUrl = logoUrl;
          finalImageCaption = finalImageCaption || logoSettings?.business_name || '';
          console.log('Auto-fetched org logo for WhatsApp:', logoUrl);
        }
      } catch (logoErr) {
        console.error('Failed to fetch org logo:', logoErr);
      }
    }

    // Send image attachment if available (e.g., org logo - sent before text/document)
    // Skip when logo is already in the template IMAGE header (invoice_1 etc.)
    if (finalImageUrl && response.ok && !headerLogoEmbedded) {
      console.log('Sending image attachment:', finalImageUrl);
      
      const imagePayload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedPhone,
        type: "image",
        image: {
          link: finalImageUrl,
          caption: finalImageCaption || ""
        }
      };

      try {
        const imgResponse = await fetch(metaApiUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${settings.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(imagePayload),
        });

        const imgResponseData = await imgResponse.json();
        console.log('Image API Response:', JSON.stringify(imgResponseData));

        const imgMetaId = imgResponseData?.messages?.[0]?.id;
        const imgBspQueued =
          imgResponseData?.message?.message_status === 'queued' ||
          !!imgResponseData?.message?.queue_id;
        if (imgResponse.ok && (imgMetaId || imgBspQueued)) {
          console.log('Image sent successfully:', imgMetaId || imgResponseData?.message?.queue_id);
        } else {
          console.error('Image send failed:', imgResponseData);
        }
      } catch (imgError) {
        console.error('Error sending image:', imgError);
        // Don't fail the main request if image fails
      }
    }

    // Send document attachment if provided (after template message)
    let documentMessageId: string | undefined;
    let documentError: string | undefined;
    if (documentUrl && response.ok) {
      console.log('Sending document attachment:', documentUrl);
      
      const documentPayload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedPhone,
        type: "document",
        document: {
          link: documentUrl,
          filename: documentFilename || "Invoice.pdf",
          caption: documentCaption || ""
        }
      };

      try {
        const docResponse = await fetch(metaApiUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${settings.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(documentPayload),
        });

        const docResponseData = await docResponse.json();
        console.log('Document API Response:', JSON.stringify(docResponseData));

        const docMetaId = docResponseData?.messages?.[0]?.id;
        const docBspQueued =
          docResponseData?.message?.message_status === 'queued' ||
          !!docResponseData?.message?.queue_id;
        if (docResponse.ok && (docMetaId || docBspQueued)) {
          documentMessageId = docMetaId || docResponseData?.message?.queue_id;
          console.log('Document sent successfully:', documentMessageId);
          
          // Log the document message separately with success status
          await supabase
            .from('whatsapp_logs')
            .insert({
              organization_id: organizationId,
              phone_number: formattedPhone,
              message: `PDF Document: ${documentFilename || 'Invoice.pdf'}`,
              template_type: 'document_attachment',
              status: 'sent',
              wamid: documentMessageId,
              reference_id: referenceId || null,
              reference_type: referenceType || null,
              sent_at: new Date().toISOString(),
              provider_response: docResponseData,
            });
        } else {
          // Document failed - extract error details
          const errorCode = docResponseData?.error?.code || 'UNKNOWN';
          const errorTitle = docResponseData?.error?.message || docResponseData?.error?.title || 'Document send failed';
          documentError = `${errorCode}: ${errorTitle}`;
          console.error('Document send failed:', documentError, docResponseData);
          
          // Log the failed document attempt - but DON'T let it affect the main success
          // Error 131047 = "Re-engagement message" - customer hasn't replied in 24h so document (non-template) can't be sent
          const isReEngagementError = errorCode === 131047 || 
            docResponseData?.error?.title === 'Re-engagement message' ||
            String(docResponseData?.error?.message || '').includes('Re-engagement');
          
          await supabase
            .from('whatsapp_logs')
            .insert({
              organization_id: organizationId,
              phone_number: formattedPhone,
              message: `PDF Document: ${documentFilename || 'Invoice.pdf'}`,
              template_type: 'document_attachment',
              status: 'failed',
              reference_id: referenceId || null,
              reference_type: referenceType || null,
              sent_at: new Date().toISOString(),
              provider_response: docResponseData,
              error_message: isReEngagementError 
                ? 'Document not sent: Customer must reply first (24-hour window expired). Template message was sent successfully.'
                : documentError,
            });
        }
      } catch (docError) {
        const errMsg = docError instanceof Error ? docError.message : 'Unknown error';
        documentError = errMsg;
        console.error('Error sending document:', docError);
        
        // Log the exception
        await supabase
          .from('whatsapp_logs')
          .insert({
            organization_id: organizationId,
            phone_number: formattedPhone,
            message: `PDF Document: ${documentFilename || 'Invoice.pdf'}`,
            template_type: 'document_attachment',
            status: 'failed',
            reference_id: referenceId || null,
            reference_type: referenceType || null,
            sent_at: new Date().toISOString(),
            error_message: `Exception: ${errMsg}`,
          });
        // Don't fail the main request if document fails
      }
    }

    // Save outbound message to inbox tables (whatsapp_conversations + whatsapp_messages)
    const mainWamid = responseData.messages?.[0]?.id;
    await saveOutboundToInbox(supabase, organizationId, formattedPhone, saleData, message || `Template: ${templateName || templateType}`, mainWamid || null, isTextMessage ? 'text' : 'template');

    return new Response(
      JSON.stringify({ 
        success: true, 
        messageId: mainWamid,
        documentMessageId,
        logId: logEntry?.id
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Error in send-whatsapp function:', error);
    const errorMessage = error instanceof Error ? error.message : 'Internal server error';
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: errorMessage 
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
