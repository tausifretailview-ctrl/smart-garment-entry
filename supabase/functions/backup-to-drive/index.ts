import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchAllRows } from "../_shared/backupFetch.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface BackupRequest {
  organizationId: string;
  backupType: 'manual' | 'automatic';
}

async function getAccessToken(): Promise<string> {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');
  const refreshToken = Deno.env.get('GOOGLE_REFRESH_TOKEN');

  console.log('Checking Google credentials...');
  // Presence only: no part of a key or token is written to the function logs.
  console.log('Client ID present:', !!clientId);
  console.log('Client Secret present:', !!clientSecret);
  console.log('Refresh Token present:', !!refreshToken);

  if (!clientId || !clientSecret || !refreshToken) {
    const missing = [];
    if (!clientId) missing.push('GOOGLE_CLIENT_ID');
    if (!clientSecret) missing.push('GOOGLE_CLIENT_SECRET');
    if (!refreshToken) missing.push('GOOGLE_REFRESH_TOKEN');
    throw new Error(`Missing Google API credentials: ${missing.join(', ')}`);
  }

  console.log('Requesting access token from Google...');
  
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const responseText = await response.text();
  // Status only: the response body holds the access token.
  console.log('Google OAuth response status:', response.status);

  if (!response.ok) {
    throw new Error(`Failed to refresh Google access token: ${responseText}`);
  }

  const data = JSON.parse(responseText);
  if (!data.access_token) {
    throw new Error('No access token in Google response');
  }
  
  console.log('Successfully obtained access token');
  return data.access_token;
}

async function uploadToGoogleDrive(accessToken: string, fileName: string, content: string): Promise<{ id: string; webViewLink: string }> {
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
  };

  const boundary = '-------314159265358979323846';
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const body = 
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json\r\n\r\n' +
    content +
    closeDelimiter;

  const uploadResponse = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (!uploadResponse.ok) {
    const error = await uploadResponse.text();
    console.error('Upload failed:', error);
    throw new Error('Failed to upload to Google Drive');
  }

  return await uploadResponse.json();
}

async function markBackupFailed(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  backupLogId: string | null,
  organizationId: string,
  errorMessage: string,
): Promise<void> {
  await supabase.from('backup_logs').update({
    status: 'failed',
    error_message: errorMessage,
    completed_at: new Date().toISOString(),
  }).eq('id', backupLogId);

  await supabase.from('app_error_logs').insert({
    organization_id: organizationId,
    operation: 'backup_to_drive',
    error_message: errorMessage,
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let backupLogId: string | null = null;
  // deno-lint-ignore no-explicit-any
  let supabase: any = null;
  let organizationId: string | null = null;

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      throw new Error('Missing authorization header');
    }

    // Verify user token
    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } }
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      throw new Error('Unauthorized');
    }

    const { organizationId: orgId, backupType = 'manual' } = await req.json() as BackupRequest;
    organizationId = orgId;

    if (!organizationId) {
      throw new Error('Organization ID is required');
    }

    // A full export of the shop's data: the shop's admin or manager only (the Backup screen
    // is theirs), not every staff login.
    const { data: membership } = await supabase
      .from('organization_members')
      .select('id, role')
      .eq('organization_id', organizationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!membership) {
      throw new Error('User does not belong to this organization');
    }
    if (!['admin', 'manager'].includes(String(membership.role))) {
      throw new Error('Only the shop admin or manager can take a backup');
    }

    // Get organization name
    const { data: org } = await supabase
      .from('organizations')
      .select('name')
      .eq('id', organizationId)
      .single();

    const orgName = org?.name || 'Organization';

    // Create backup log entry
    const { data: backupLog, error: logError } = await supabase
      .from('backup_logs')
      .insert({
        organization_id: organizationId,
        backup_type: backupType,
        status: 'in_progress',
      })
      .select()
      .single();

    if (logError) {
      console.error('Failed to create backup log:', logError);
      throw new Error('Failed to create backup log');
    }
    backupLogId = backupLog.id;

    console.log('Starting backup for organization:', organizationId);

    // Tables with organization_id column
    const orgScopedTables = [
      'customers',
      'suppliers',
      'products',
      'product_variants',
      'sales',
      'sale_returns',
      'purchase_bills',
      'purchase_returns',
      'quotations',
      'sale_orders',
      'credit_notes',
      'voucher_entries',
      'account_ledgers',
      'employees',
      'settings',
    ];

    // Line item tables that need to be fetched via parent relationship
    const lineItemTables = {
      'sale_items': { parent: 'sales', foreignKey: 'sale_id' },
      'sale_return_items': { parent: 'sale_returns', foreignKey: 'return_id' },
      'purchase_items': { parent: 'purchase_bills', foreignKey: 'bill_id' },
      'purchase_return_items': { parent: 'purchase_returns', foreignKey: 'return_id' },
      'quotation_items': { parent: 'quotations', foreignKey: 'quotation_id' },
      'sale_order_items': { parent: 'sale_orders', foreignKey: 'order_id' },
    };

    const backupData: Record<string, unknown[]> = {};
    const recordsCounts: Record<string, number> = {};

    for (const table of orgScopedTables) {
      const { rows, error: fetchError } = await fetchAllRows(
        supabase,
        table,
        { column: 'organization_id', value: organizationId },
      );
      if (fetchError) {
        const errorMessage = `table ${table}: ${fetchError}`;
        await markBackupFailed(supabase, backupLogId, organizationId, errorMessage);
        return new Response(
          JSON.stringify({ success: false, error: errorMessage }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      backupData[table] = rows;
      recordsCounts[table] = rows.length;
    }

    for (const [table, config] of Object.entries(lineItemTables)) {
      const parentData = backupData[config.parent] as { id: string }[];
      if (!parentData?.length) {
        backupData[table] = [];
        recordsCounts[table] = 0;
        continue;
      }

      const parentIds = parentData.map((p) => p.id);
      const { rows, error: fetchError } = await fetchAllRows(
        supabase,
        table,
        { column: config.foreignKey, inValues: parentIds },
      );
      if (fetchError) {
        const errorMessage = `table ${table}: ${fetchError}`;
        await markBackupFailed(supabase, backupLogId, organizationId, errorMessage);
        return new Response(
          JSON.stringify({ success: false, error: errorMessage }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
      backupData[table] = rows;
      recordsCounts[table] = rows.length;
    }

    const allTables = [...orgScopedTables, ...Object.keys(lineItemTables)];

    // Create backup JSON
    const backupContent = JSON.stringify({
      metadata: {
        organization_id: organizationId,
        organization_name: orgName,
        backup_date: new Date().toISOString(),
        backup_type: backupType,
        tables_included: allTables,
        records_count: recordsCounts,
      },
      data: backupData,
    }, null, 2);

    const fileSize = new TextEncoder().encode(backupContent).length;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `${orgName.replace(/[^a-zA-Z0-9]/g, '_')}_backup_${timestamp}.json`;

    console.log('Uploading to Google Drive...');

    // Get access token and upload
    let accessToken: string;
    try {
      accessToken = await getAccessToken();
    } catch (tokenError) {
      console.error('Failed to get Google access token:', tokenError);
      
      // Update backup log with failure
      await markBackupFailed(
        supabase,
        backupLogId,
        organizationId,
        'Google Drive authentication failed. Please verify your API credentials (Client ID, Client Secret, and Refresh Token) are correct.',
      );

      throw new Error('Google Drive authentication failed. Please check your credentials in Settings.');
    }

    const { id: driveFileId, webViewLink } = await uploadToGoogleDrive(accessToken, fileName, backupContent);

    console.log('Upload successful. File ID:', driveFileId);

    // Update backup log with success
    await supabase
      .from('backup_logs')
      .update({
        status: 'completed',
        file_name: fileName,
        drive_file_id: driveFileId,
        drive_file_link: webViewLink,
        file_size: fileSize,
        tables_included: allTables,
        records_count: recordsCounts,
        completed_at: new Date().toISOString(),
      })
      .eq('id', backupLogId as string);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Backup completed successfully',
        file_name: fileName,
        drive_file_link: webViewLink,
        file_size: fileSize,
        records_count: recordsCounts,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Backup error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Backup failed';

    if (backupLogId && supabase) {
      try {
        await supabase.from('backup_logs').update({
          status: 'failed',
          error_message: errorMessage,
          completed_at: new Date().toISOString(),
        }).eq('id', backupLogId);
      } catch (logErr) {
        console.error('Failed to update backup_logs on error:', logErr);
      }
    }
    
    return new Response(
      JSON.stringify({
        success: false,
        error: errorMessage,
      }),
      { 
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
