import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { einvoiceUnit } from '../_shared/uqc.ts';
import { cleanGstin, firstPin, GSTIN_PATTERN } from '../_shared/einvoiceNote.ts';
import { einvoiceBillTaxType, einvoiceSaleValues, splitCgstSgst } from '../_shared/einvoiceSaleValues.ts';
import { withPortalCredentials } from '../_shared/portalCredentials.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface InvoiceRequest {
  saleId: string;
  organizationId: string;
  testMode?: boolean;
}

interface PeriOneAuthResponse {
  status_cd: string;
  status_desc: string;
  data?: {
    AuthToken: string;
    TokenExpiry: string;
    Sek: string;
  };
  ErrorDetails?: any;
}

interface EInvoicePayload {
  Version: string;
  TranDtls: {
    TaxSch: string;
    SupTyp: string;
    RegRev: string;
    EcmGstin: string | null;
    IgstOnIntra: string;
  };
  DocDtls: {
    Typ: string;
    No: string;
    Dt: string;
  };
  SellerDtls: {
    Gstin: string;
    LglNm: string;
    TrdNm: string;
    Addr1: string;
    Addr2?: string;
    Loc: string;
    Pin: number;
    Stcd: string;
    Ph?: string;
    Em?: string;
  };
  BuyerDtls: {
    Gstin: string;
    LglNm: string;
    TrdNm: string;
    Pos: string;
    Addr1: string;
    Addr2?: string;
    Loc: string;
    Pin: number;
    Stcd: string;
    Ph: string;
    Em: string;
  };
  ItemList: Array<{
    SlNo: string;
    PrdDesc: string;
    IsServc: string;
    HsnCd: string;
    Barcde?: string;
    Qty: number;
    FreeQty: number;
    Unit: string;
    UnitPrice: number;
    TotAmt: number;
    Discount: number;
    PreTaxVal: number;
    AssAmt: number;
    GstRt: number;
    IgstAmt: number;
    CgstAmt: number;
    SgstAmt: number;
    CesRt: number;
    CesAmt: number;
    CesNonAdvlAmt: number;
    StateCesRt: number;
    StateCesAmt: number;
    StateCesNonAdvlAmt: number;
    OthChrg: number;
    TotItemVal: number;
  }>;
  ValDtls: {
    AssVal: number;
    CgstVal: number;
    SgstVal: number;
    IgstVal: number;
    CesVal: number;
    StCesVal: number;
    Discount: number;
    OthChrg: number;
    RndOffAmt: number;
    TotInvVal: number;
    TotInvValFc: number;
  };
  PayDtls: {
    Nm?: string;
    AccDet?: string;
    Mode?: string;
    FinInsBr?: string;
    PayTerm?: string;
    PayInstr?: string;
    CrTrn?: string;
    DirDr?: string;
    CrDay: number;
    PaidAmt: number;
    PaymtDue: number;
  };
  RefDtls?: {
    InvRm: string;
  };
  EwbDtls?: {
    TransId: string;
    TransName: string;
    Distance: number;
    TransDocNo: string;
    TransDocDt: string;
    VehNo: string;
    VehType: string;
    TransMode: string;
  };
}

// Helper function to format date to DD/MM/YYYY
function formatDateForEInvoice(dateString: string): string {
  const date = new Date(dateString);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

// Helper function to extract state code from GSTIN (first 2 digits)
function getStateCodeFromGstin(gstin: string): string {
  if (!gstin || gstin.length < 2) return '29'; // Default to Karnataka
  return gstin.substring(0, 2);
}

// Helper function to get IP address
async function getPublicIP(): Promise<string> {
  try {
    const response = await fetch('https://api.ipify.org?format=json');
    const data = await response.json();
    return data.ip;
  } catch (error) {
    console.log('Could not get public IP, using default');
    return '127.0.0.1';
  }
}

/**
 * Industrial mode only (Platform Admin feature + Settings switch, Phase 2 step 3d): product id → unit
 * typed in the product master, so each IRN line carries its real UQC (KGS, MTR, NOS…), the same
 * unit the GSTR-1 HSN table reports. Every other shop gets null here, makes no extra query and
 * keeps sending PCS. Any lookup problem also returns null (old behaviour).
 */
async function industrialProductUnits(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  organizationId: string,
  // deno-lint-ignore no-explicit-any
  saleSettings: Record<string, any>,
  // deno-lint-ignore no-explicit-any
  items: any[],
): Promise<Map<string, string> | null> {
  if (saleSettings?.industrial_mode?.enabled !== true) return null;
  try {
    const { data: org, error: orgErr } = await supabase
      .from('organizations')
      .select('enabled_features')
      .eq('id', organizationId)
      .maybeSingle();
    if (orgErr) return null;
    const features = Array.isArray(org?.enabled_features) ? org.enabled_features : [];
    if (!features.includes('industrial_mode')) return null;
    const ids = [...new Set((items || []).map((i) => String(i?.product_id ?? '')).filter(Boolean))];
    const units = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase
        .from('products')
        .select('id, uom')
        .eq('organization_id', organizationId)
        .in('id', ids.slice(i, i + 200));
      if (error) return null;
      for (const p of data ?? []) units.set(String(p.id), String(p.uom ?? ''));
    }
    return units;
  } catch (_e) {
    return null;
  }
}

Deno.serve(async (req) => {
  // Handle CORS preflight requests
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

    const { saleId, organizationId, testMode = true }: InvoiceRequest = await req.json();

    // Input validation
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!saleId || !uuidRegex.test(saleId)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid saleId format' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!organizationId || !uuidRegex.test(organizationId)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid organizationId format' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Generating e-Invoice for sale: ${saleId}, org: ${organizationId}, testMode: ${testMode}`);

    // Initialize Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Verify user token
    const supabaseAuth = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: { user }, error: authError } = await supabaseAuth.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // Verify the caller belongs to the target organization
    const { data: membership } = await supabase
      .from('organization_members')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!membership) {
      return new Response(
        JSON.stringify({ success: false, error: 'Forbidden' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch sale data with items
    const { data: sale, error: saleError } = await supabase
      .from('sales')
      .select(`*, sale_items (*), customers:customer_id (gst_number, customer_name, address, print_pincode, phone, email)`)
      .eq('id', saleId)
      .eq('organization_id', organizationId)
      .single();

    if (saleError || !sale) {
      throw new Error(`Failed to fetch sale: ${saleError?.message || 'Sale not found'}`);
    }

    console.log('Sale data fetched:', sale.sale_number);

    // Check if e-invoice already generated
    if (sale.irn) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'E-Invoice already generated for this sale',
          irn: sale.irn 
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch organization name
    const { data: orgData, error: orgError } = await supabase
      .from('organizations')
      .select('name')
      .eq('id', organizationId)
      .single();

    if (orgError) {
      console.error('Organization fetch error:', orgError.message);
    }

    // Fetch settings from the settings table (where GST number and API credentials are stored)
    const { data: settingsData, error: settingsError } = await supabase
      .from('settings')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (settingsError) {
      console.error('Settings fetch error:', settingsError.message);
    }

    const saleSettings = (settingsData?.sale_settings as Record<string, any>) || {};
    // Portal logins from org_portal_credentials (review B24); settings no longer holds them.
    const einvoiceSettings: Record<string, any> = await withPortalCredentials(
      supabase as unknown as Parameters<typeof withPortalCredentials>[0],
      organizationId,
      saleSettings?.einvoice_settings,
    );
    
    console.log('Settings loaded - GST:', settingsData?.gst_number, 'Business:', settingsData?.business_name);

    // Get PeriOne API credentials with priority:
    // 1. Per-organization settings (from UI)
    // 2. Global secrets (fallback)
    const clientId = einvoiceSettings?.api_client_id || Deno.env.get('PERIONE_CLIENT_ID') || '';
    const clientSecret = einvoiceSettings?.api_client_secret || Deno.env.get('PERIONE_CLIENT_SECRET') || '';
    const username = einvoiceSettings?.api_username || Deno.env.get('PERIONE_USERNAME') || '';
    const password = einvoiceSettings?.api_password || Deno.env.get('PERIONE_PASSWORD') || '';
    const apiEmail = einvoiceSettings?.api_email || '';

    console.log('API credentials source:', einvoiceSettings?.api_username ? 'UI Settings' : 'Environment Secrets');

    // Validate required credentials
    if (!clientId) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'PeriOne Client ID not configured. Please add it in Settings → Sale → E-Invoice Settings',
          code: 'MISSING_CLIENT_ID'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!clientSecret) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'PeriOne Client Secret not configured. Please add it in Settings → Sale → E-Invoice Settings',
          code: 'MISSING_CLIENT_SECRET'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!username) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'PeriOne Username not configured. Please add it in Settings → Sale → E-Invoice Settings',
          code: 'MISSING_USERNAME'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!password) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'PeriOne Password not configured. Please add it in Settings → Sale → E-Invoice Settings',
          code: 'MISSING_PASSWORD'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get seller GSTIN with priority:
    // 1. e-Invoice settings override (for sandbox testing)
    // 2. Business details GST number from settings table
    // 3. Environment variable fallback
    // Typed-in GSTINs carry spaces, dashes or small letters; the portal takes none of them.
    const sellerGstin = cleanGstin(einvoiceSettings?.seller_gstin || settingsData?.gst_number || Deno.env.get('SELLER_GSTIN') || '');
    
    if (!sellerGstin) {
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: 'Seller GSTIN not configured. Please add GST Number in Settings → Business Details',
          code: 'MISSING_SELLER_GSTIN'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    
    console.log('Using Seller GSTIN:', sellerGstin);

    // Get buyer GSTIN
    const buyerGstin = cleanGstin(sale.customers?.gst_number);
    if (!buyerGstin) {
      throw new Error('Buyer GSTIN is required for B2B e-Invoice generation');
    }
    // A GSTIN of the wrong length comes back from the portal as a schema error the shop cannot
    // read. Say which one is wrong, and where to fix it, before calling the portal.
    const gstinError = !GSTIN_PATTERN.test(sellerGstin)
      ? `Shop GSTIN ${sellerGstin} doesn't look right (15 characters). Fix it in Settings → Business Details`
      : !GSTIN_PATTERN.test(buyerGstin)
        ? `Customer GSTIN ${buyerGstin} doesn't look right (15 characters). Fix it in the customer master, then try again`
        : null;
    if (gstinError) {
      await supabase
        .from('sales')
        .update({ einvoice_status: 'failed', einvoice_error: gstinError })
        .eq('id', saleId);
      return new Response(
        JSON.stringify({
          success: false,
          error: gstinError,
          code: !GSTIN_PATTERN.test(sellerGstin) ? 'INVALID_SELLER_GSTIN' : 'INVALID_BUYER_GSTIN',
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // The portal checks each PIN against its GST state. A made-up fallback PIN
    // (it used to be 500001, Hyderabad) is rejected for every other state, so
    // stop here with a message the shop can act on.
    const sellerPin = firstPin(settingsData?.address as string);
    // The bill's address first, then the customer master's address and its separate PIN field.
    const buyerPin = firstPin(sale.customer_address, sale.customers?.address, sale.customers?.print_pincode);
    if (!sellerPin || !buyerPin) {
      const error = !sellerPin
        ? 'Shop PIN code missing. Add the 6-digit PIN code to the address in Settings → Business Details'
        : 'Customer PIN code missing. Add the 6-digit PIN code to this customer\'s address (customer master), then try again';
      await supabase
        .from('sales')
        .update({ einvoice_status: 'failed', einvoice_error: error })
        .eq('id', saleId);
      return new Response(
        JSON.stringify({ success: false, error, code: !sellerPin ? 'MISSING_SELLER_PIN' : 'MISSING_BUYER_PIN' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get public IP
    const ipAddress = await getPublicIP();
    console.log('Using IP address:', ipAddress);

    // Determine API base URL based on test mode
    const baseUrl = testMode 
      ? 'https://staging.perione.in' 
      : 'https://api.perione.in';

    // Step 1: Authenticate with PeriOne API
    console.log('Authenticating with PeriOne API...');
    console.log('Using email:', apiEmail, 'username:', username);
    const authUrl = `${baseUrl}/einvoice/authenticate?email=${encodeURIComponent(apiEmail)}`;
    
    const authResponse = await fetch(authUrl, {
      method: 'GET',
      headers: {
        'username': username,
        'password': password,
        'ip_address': ipAddress,
        'client_id': clientId,
        'client_secret': clientSecret,
        'gstin': sellerGstin,
        'Content-Type': 'application/json',
      },
    });

    const authData: PeriOneAuthResponse = await authResponse.json();
    // Status only: the response body holds the e-invoice AuthToken.
    console.log('Auth response status:', authData.status_cd);

    if (authData.status_cd !== 'Success' || !authData.data?.AuthToken) {
      const extractErrorMsg = (details: any): string => {
        if (!details) return '';
        if (typeof details === 'string') return details;
        if (Array.isArray(details)) return details.map((e: any) => e.ErrorMessage || JSON.stringify(e)).join('; ');
        return details.ErrorMessage || details.message || JSON.stringify(details);
      };
      const errorMsg = authData.status_desc || 
                       extractErrorMsg(authData.ErrorDetails) ||
                       'Authentication failed - check credentials';
      console.error('Authentication failed:', errorMsg);
      
      // Update sale with error
      await supabase
        .from('sales')
        .update({ 
          einvoice_status: 'failed',
          einvoice_error: `Auth Error: ${errorMsg}`
        })
        .eq('id', saleId);

      // Return 200 with error details for better UI handling
      return new Response(
        JSON.stringify({ 
          success: false, 
          error: `PeriOne authentication failed: ${errorMsg}`,
          code: 'AUTH_FAILED'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const authToken = authData.data!.AuthToken;
    console.log('Authentication successful, token received');

    // Step 2: Build e-Invoice payload in NIC format
    const sellerStateCode = getStateCodeFromGstin(sellerGstin);
    const buyerStateCode = getStateCodeFromGstin(buyerGstin);
    const isInterState = sellerStateCode !== buyerStateCode;

    // Industrial mode: real unit per line; null (PCS for every line, as before) for other shops.
    const productUnits = await industrialProductUnits(supabase, organizationId, saleSettings, sale.sale_items);

    // Values as the bill and GSTR-1 have them: bill discount taken off before tax, freight as
    // other charges, points as the invoice discount (review B5, _shared/einvoiceSaleValues.ts).
    const billValues = einvoiceSaleValues(
      sale,
      (sale.sale_items || []) as Array<Record<string, any>>,
      einvoiceBillTaxType(sale.tax_type, sale.sale_type, saleSettings),
      { intraState: !isInterState },
    );

    // Build item list
    const itemList = billValues.lines.map(({ line: item, values }, index: number) => {
      const halves = splitCgstSgst(values.gst);
      const prdDesc = (item.product_name || 'Product').substring(0, 100);
      const safeDesc = prdDesc.length < 3 ? prdDesc.padEnd(3, ' ') : prdDesc;
      return {
        SlNo: String(index + 1),
        PrdDesc: safeDesc,
        HsnCd: item.hsn_code || '62099000',
        IsServc: (item.hsn_code || '').startsWith('99') ? 'Y' : 'N',
        ...(item.barcode && item.barcode.length >= 3 ? { Barcde: item.barcode.substring(0, 30) } : {}),
        Qty: values.qty,
        FreeQty: 0,
        Unit: productUnits ? einvoiceUnit(productUnits.get(String(item.product_id ?? '')), item.hsn_code) : 'PCS',
        UnitPrice: values.unitPrice,
        TotAmt: values.totAmt,
        Discount: values.discount,
        PreTaxVal: values.assAmt,
        AssAmt: values.assAmt,
        GstRt: values.gstRate,
        IgstAmt: isInterState ? values.gst : 0,
        CgstAmt: !isInterState ? halves.cgst : 0,
        SgstAmt: !isInterState ? halves.sgst : 0,
        CesRt: 0,
        CesAmt: 0,
        CesNonAdvlAmt: 0,
        StateCesRt: 0,
        StateCesAmt: 0,
        StateCesNonAdvlAmt: 0,
        OthChrg: 0,
        TotItemVal: values.totItemVal,
      };
    });

    // Calculate totals
    const totalTaxableValue = billValues.assVal;
    const totalCgst = itemList.reduce((sum: number, item: any) => sum + item.CgstAmt, 0);
    const totalSgst = itemList.reduce((sum: number, item: any) => sum + item.SgstAmt, 0);
    const totalIgst = itemList.reduce((sum: number, item: any) => sum + item.IgstAmt, 0);

    const einvoicePayload: EInvoicePayload = {
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: 'B2B',
        RegRev: 'N',
        EcmGstin: null,
        IgstOnIntra: 'N',
      },
      DocDtls: {
        Typ: 'INV',
        No: sale.sale_number,
        Dt: formatDateForEInvoice(sale.sale_date),
      },
      SellerDtls: (() => {
        const sellerAddr = (settingsData?.address as string || '').substring(0, 100);
        const safeSellerAddr = sellerAddr.length >= 3 ? sellerAddr : 'Address Line 1';
        const rawSellerPhone = (settingsData?.mobile_number || '').replace(/\D/g, '');
        const sellerPhone = rawSellerPhone.length > 12 ? rawSellerPhone.slice(-10) : rawSellerPhone;
        const sellerLoc = ((settingsData?.address as string || '').split(',').pop()?.trim() || 'City').substring(0, 50);
        const safeSellerLoc = sellerLoc.length >= 3 ? sellerLoc : 'City';
        return {
          Gstin: sellerGstin,
          LglNm: (settingsData?.business_name || orgData?.name || 'Business Name').substring(0, 100),
          TrdNm: (settingsData?.business_name || orgData?.name || 'Business Name').substring(0, 100),
          Addr1: safeSellerAddr,
          Loc: safeSellerLoc,
          Pin: sellerPin,
          Stcd: sellerStateCode,
          ...(sellerPhone.length >= 6 ? { Ph: sellerPhone } : {}),
          ...(settingsData?.email_id ? { Em: settingsData.email_id } : {}),
        };
      })(),
      BuyerDtls: ((): any => {
        const buyerAddr = (sale.customer_address || sale.customers?.address || '').substring(0, 100);
        const safeAddr = buyerAddr.length >= 3 ? buyerAddr : 'Address Not Provided';
        const rawBuyerPhone = (sale.customer_phone || sale.customers?.phone || '').replace(/\D/g, '');
        const buyerPhone = rawBuyerPhone.length > 12 ? rawBuyerPhone.slice(-10) : rawBuyerPhone;
        const safePhone = (buyerPhone.length >= 6 && buyerPhone.length <= 12) ? buyerPhone : undefined;
        const buyerLoc = (sale.customer_address?.split(',').pop()?.trim() || 'City').substring(0, 50);
        const safeLoc = buyerLoc.length >= 3 ? buyerLoc : 'City';
        return {
          Gstin: buyerGstin,
          LglNm: (sale.customer_name || sale.customers?.customer_name || 'Customer').substring(0, 100),
          TrdNm: (sale.customer_name || sale.customers?.customer_name || 'Customer').substring(0, 100),
          Pos: buyerStateCode,
          Addr1: safeAddr,
          Loc: safeLoc,
          Pin: buyerPin,
          Stcd: buyerStateCode,
          ...(safePhone ? { Ph: safePhone } : {}),
          ...(sale.customers?.email ? { Em: sale.customers.email } : {}),
        };
      })(),
      ItemList: itemList,
      ValDtls: {
        AssVal: Number(totalTaxableValue.toFixed(2)),
        CgstVal: Number(totalCgst.toFixed(2)),
        SgstVal: Number(totalSgst.toFixed(2)),
        IgstVal: Number(totalIgst.toFixed(2)),
        CesVal: 0,
        StCesVal: 0,
        Discount: billValues.discount,
        OthChrg: billValues.othChrg,
        RndOffAmt: billValues.rndOffAmt,
        TotInvVal: billValues.totInvVal,
        TotInvValFc: 0,
      },
      PayDtls: {
        CrDay: 0,
        PaidAmt: Number((sale.paid_amount || 0).toFixed(2)),
        PaymtDue: Number(Math.max(0, (sale.net_amount || 0) - (sale.paid_amount || 0)).toFixed(2)),
      },
      ...(sale.notes ? { RefDtls: { InvRm: sale.notes.substring(0, 100) } } : {}),
      // EwbDtls omitted — empty strings cause PeriOne 5002 validation errors
    };

    console.log('E-Invoice payload built, generating...');

    // Step 3: Generate e-Invoice
    const generateUrl = `${baseUrl}/einvoice/type/GENERATE/version/V1_03?email=${encodeURIComponent(apiEmail)}`;
    
    const generateResponse = await fetch(generateUrl, {
      method: 'POST',
      headers: {
        'email': apiEmail,
        'username': username,
        'ip_address': ipAddress,
        'client_id': clientId,
        'client_secret': clientSecret,
        'gstin': sellerGstin,
        'auth-token': authToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(einvoicePayload),
    });

    const generateText = await generateResponse.text();
    console.log('Generate raw response:', generateText);
    
    let generateData: any;
    try {
      generateData = JSON.parse(generateText);
    } catch {
      console.error('Non-JSON generate response:', generateText);
      const errorMsg = `API returned non-JSON response (HTTP ${generateResponse.status}): ${generateText.substring(0, 200)}`;
      await supabase.from('sales').update({ einvoice_status: 'failed', einvoice_error: errorMsg }).eq('id', saleId);
      return new Response(JSON.stringify({ success: false, error: errorMsg }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    console.log('Generate response status:', generateData.status_cd);
    console.log('Generate response full:', JSON.stringify(generateData));

    // PeriOne may return success with status_cd='Success', '1', or even with Irn in data
    const isSuccess = generateData.status_cd === 'Success' 
      || generateData.status_cd === '1'
      || (generateData.data && generateData.data.Irn);

    if (!isSuccess) {
      // Extract error from all possible PeriOne response formats
      const extractErr = (details: any): string => {
        if (!details) return '';
        if (typeof details === 'string') return details;
        if (Array.isArray(details)) return details.map((e: any) => e.ErrorMessage || JSON.stringify(e)).join('; ');
        return details.ErrorMessage || details.message || JSON.stringify(details);
      };
      const errorMsg = extractErr(generateData.ErrorDetails)
        || generateData.status_desc
        || (typeof generateData.error === 'string' ? generateData.error : extractErr(generateData.error))
        || generateData.message
        || 'E-Invoice generation failed';
      console.error('E-Invoice generation failed:', errorMsg);
      
      // Update sale with error
      await supabase
        .from('sales')
        .update({ 
          einvoice_status: 'failed',
          einvoice_error: errorMsg
        })
        .eq('id', saleId);

      return new Response(
        JSON.stringify({ success: false, error: errorMsg }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Step 4: Save e-Invoice data to sales table
    const einvoiceData = generateData.data;
    const { error: updateError } = await supabase
      .from('sales')
      .update({
        irn: einvoiceData.Irn,
        ack_no: einvoiceData.AckNo?.toString(),
        ack_date: einvoiceData.AckDt ? new Date(einvoiceData.AckDt.split('/').reverse().join('-')).toISOString() : null,
        signed_invoice: einvoiceData.SignedInvoice,
        einvoice_qr_code: einvoiceData.SignedQRCode,
        einvoice_status: 'generated',
        einvoice_error: null,
        einvoice_test_mode: testMode,
      })
      .eq('id', saleId);

    if (updateError) {
      console.error('Failed to update sale with e-invoice data:', updateError);
      throw new Error(`Failed to save e-invoice data: ${updateError.message}`);
    }

    console.log('E-Invoice generated successfully:', einvoiceData.Irn);

    return new Response(
      JSON.stringify({
        success: true,
        irn: einvoiceData.Irn,
        ackNo: einvoiceData.AckNo,
        ackDate: einvoiceData.AckDt,
        qrCode: einvoiceData.SignedQRCode,
        message: 'E-Invoice generated successfully',
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('E-Invoice generation error:', error);
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error occurred' 
      }),
      { 
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    );
  }
});
