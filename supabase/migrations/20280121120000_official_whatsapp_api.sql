-- SQL 238: official WhatsApp API for bulk messages (Meta Cloud API, Embedded Signup).
-- A shop connects its own WhatsApp API account from the Bulk WhatsApp page; bulk offers then go
-- out as Meta-approved templates. Campaigns and reports stay in bulk_whatsapp_campaigns /
-- bulk_whatsapp_recipients; everything here is only the extra an official campaign needs.
-- Safe to run more than once. Nothing shows to shops until Platform Admin turns it on.

-- 1. The connected account: what the shop may see.
CREATE TABLE IF NOT EXISTS public.whatsapp_official_accounts (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  waba_id text NOT NULL,
  business_id text,
  phone_number_id text NOT NULL,
  display_phone_number text,
  verified_name text,
  quality_rating text,
  messaging_limit text,
  on_business_app boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected')),
  status_note text,
  token_expires_at timestamptz,
  first_delivered_at timestamptz,
  -- Poster last used per template name, so the next offer opens with it.
  template_media jsonb NOT NULL DEFAULT '{}'::jsonb,
  checked_at timestamptz,
  connected_by uuid,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Webhooks from Meta carry only the phone number id, so one number belongs to one shop.
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_official_accounts_phone_idx
  ON public.whatsapp_official_accounts (phone_number_id);
CREATE INDEX IF NOT EXISTS whatsapp_official_accounts_waba_idx
  ON public.whatsapp_official_accounts (waba_id);

ALTER TABLE public.whatsapp_official_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_official_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.whatsapp_official_accounts TO authenticated;
GRANT ALL ON public.whatsapp_official_accounts TO service_role;
DROP POLICY IF EXISTS whatsapp_official_accounts_select ON public.whatsapp_official_accounts;
CREATE POLICY whatsapp_official_accounts_select ON public.whatsapp_official_accounts
  FOR SELECT TO authenticated
  USING (organization_id IN (
    SELECT om.organization_id FROM public.organization_members om WHERE om.user_id = (SELECT auth.uid())));

-- 2. The shop's Meta key and PIN: only the server functions can read them (no policy, no grant).
CREATE TABLE IF NOT EXISTS public.whatsapp_official_secrets (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  access_token text,
  pin text,
  -- A sign-up not finished yet (number or PIN still to be picked) never replaces a working one.
  pending_token text,
  pending_waba_id text,
  pending_business_id text,
  pending_expires_at timestamptz,
  pending_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_official_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_official_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.whatsapp_official_secrets TO service_role;

-- 3. The sending job of an official campaign. next_run_at NULL = nothing left to do.
CREATE TABLE IF NOT EXISTS public.whatsapp_official_campaigns (
  campaign_id uuid PRIMARY KEY REFERENCES public.bulk_whatsapp_campaigns(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  template jsonb NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  next_run_at timestamptz DEFAULT now(),
  lease_until timestamptz,
  -- Ticks came in from Meta: the report totals are added up again within a minute.
  counts_dirty boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS whatsapp_official_campaigns_due_idx
  ON public.whatsapp_official_campaigns (next_run_at) WHERE next_run_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS whatsapp_official_campaigns_org_idx
  ON public.whatsapp_official_campaigns (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_official_campaigns_dirty_idx
  ON public.whatsapp_official_campaigns (campaign_id) WHERE counts_dirty;
ALTER TABLE public.whatsapp_official_campaigns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_official_campaigns FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.whatsapp_official_campaigns TO service_role;

ALTER TABLE public.bulk_whatsapp_recipients
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempts smallint NOT NULL DEFAULT 0;

-- 4. One sender at a time per shop, so the 24-hour limit is counted right.
CREATE OR REPLACE FUNCTION public.official_bulk_claim_campaign(p_campaign_id uuid, p_lease_seconds int DEFAULT 120)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
BEGIN
  SELECT organization_id INTO v_org FROM whatsapp_official_campaigns WHERE campaign_id = p_campaign_id;
  IF v_org IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('official_bulk'), hashtext(v_org::text));
  IF EXISTS (
    SELECT 1 FROM whatsapp_official_campaigns
    WHERE organization_id = v_org AND lease_until > now()
  ) THEN
    RETURN false;
  END IF;
  UPDATE whatsapp_official_campaigns o
  SET lease_until = now() + make_interval(secs => p_lease_seconds)
  FROM bulk_whatsapp_campaigns c
  WHERE o.campaign_id = p_campaign_id
    AND c.id = o.campaign_id
    AND c.status = 'running'
    AND o.next_run_at <= now();
  RETURN FOUND;
END;
$$;

-- 5. Next numbers to send. A number is handed out once: if the sender stops before writing its
-- result, it is closed as failed after 10 minutes instead of being sent twice.
CREATE OR REPLACE FUNCTION public.official_bulk_claim_recipients(p_campaign_id uuid, p_limit int)
RETURNS TABLE (id uuid, phone text, name text, attempts smallint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  UPDATE bulk_whatsapp_recipients r
  SET status = 'failed', error = 'No answer from Meta. Not sent again, so nobody gets it twice'
  WHERE r.campaign_id = p_campaign_id AND r.status = 'pending' AND r.claimed_at < now() - interval '10 minutes';

  UPDATE bulk_whatsapp_recipients r
  SET status = 'skipped', error = 'Unsubscribed (replied STOP)'
  FROM bulk_whatsapp_optouts x
  WHERE r.campaign_id = p_campaign_id AND r.status = 'pending' AND r.claimed_at IS NULL
    AND x.organization_id = r.organization_id AND x.phone = r.phone;

  RETURN QUERY
  UPDATE bulk_whatsapp_recipients r
  SET claimed_at = now()
  WHERE r.id IN (
    SELECT p.id FROM bulk_whatsapp_recipients p
    WHERE p.campaign_id = p_campaign_id AND p.status = 'pending' AND p.claimed_at IS NULL
    ORDER BY p.position
    LIMIT GREATEST(p_limit, 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING r.id, r.phone, r.name, r.attempts;
END;
$$;

-- 6. Results of one batch. outcome: sent, failed, retry (try again later), release (nothing sent:
-- the campaign is being paused). Meta's ticks can arrive before this, so they are never undone.
CREATE OR REPLACE FUNCTION public.official_bulk_save_results(p_campaign_id uuid, p_results jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE bulk_whatsapp_recipients r
  SET status = CASE
        WHEN x.outcome = 'sent' AND r.status IN ('pending', 'skipped') THEN 'sent'
        WHEN x.outcome = 'failed' AND r.status = 'pending' THEN 'failed'
        ELSE r.status END,
      error = CASE
        WHEN x.outcome = 'sent' AND r.status IN ('pending', 'skipped') THEN NULL
        WHEN x.outcome = 'failed' AND r.status = 'pending' THEN left(x.error, 300)
        ELSE r.error END,
      wa_message_id = COALESCE(x.message_id, r.wa_message_id),
      sent_at = CASE WHEN x.outcome = 'sent' THEN COALESCE(r.sent_at, now()) ELSE r.sent_at END,
      claimed_at = CASE WHEN x.outcome IN ('retry', 'release') THEN NULL ELSE r.claimed_at END,
      attempts = r.attempts + CASE WHEN x.outcome = 'retry' THEN 1 ELSE 0 END
  FROM jsonb_to_recordset(p_results) AS x(id uuid, outcome text, message_id text, error text)
  WHERE r.id = x.id AND r.campaign_id = p_campaign_id;
  PERFORM refresh_bulk_whatsapp_counts(p_campaign_id);
END;
$$;

-- 7. Delivered / read / failed ticks from Meta, for campaign messages and Inbox replies.
-- Returns the campaign rows that changed.
CREATE OR REPLACE FUNCTION public.official_bulk_apply_statuses(p_statuses jsonb)
RETURNS TABLE (recipient_id uuid, campaign_id uuid, organization_id uuid, phone text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  s record;
  v_row bulk_whatsapp_recipients%ROWTYPE;
BEGIN
  FOR s IN
    SELECT * FROM jsonb_to_recordset(p_statuses)
      AS x(ref uuid, message_id text, status text, at timestamptz, error text)
  LOOP
    UPDATE bulk_whatsapp_recipients r
    SET status = s.status,
        error = CASE WHEN s.status = 'failed' THEN left(s.error, 300) END,
        wa_message_id = COALESCE(r.wa_message_id, s.message_id),
        sent_at = COALESCE(r.sent_at, s.at),
        delivered_at = CASE WHEN s.status = 'failed' THEN r.delivered_at ELSE COALESCE(r.delivered_at, s.at) END,
        read_at = CASE WHEN s.status = 'read' THEN s.at ELSE r.read_at END
    WHERE r.id = COALESCE(s.ref, (SELECT q.id FROM bulk_whatsapp_recipients q WHERE q.wa_message_id = s.message_id LIMIT 1))
      AND CASE s.status
        WHEN 'read' THEN r.status <> 'read'
        WHEN 'delivered' THEN r.status NOT IN ('delivered', 'read')
        WHEN 'failed' THEN r.status IN ('pending', 'sent')
        ELSE false END
    RETURNING r.* INTO v_row;
    IF FOUND THEN
      recipient_id := v_row.id;
      campaign_id := v_row.campaign_id;
      organization_id := v_row.organization_id;
      phone := v_row.phone;
      RETURN NEXT;
      UPDATE whatsapp_official_campaigns o SET counts_dirty = true
      WHERE o.campaign_id = v_row.campaign_id AND NOT o.counts_dirty;
      IF s.status <> 'failed' THEN
        UPDATE whatsapp_official_accounts a SET first_delivered_at = s.at
        WHERE a.organization_id = v_row.organization_id AND a.first_delivered_at IS NULL;
      END IF;
    ELSIF s.ref IS NULL THEN
      UPDATE bulk_whatsapp_messages m
      SET status = s.status, error = CASE WHEN s.status = 'failed' THEN left(s.error, 300) END
      WHERE m.wa_message_id = s.message_id
        AND m.direction = 'out'
        AND (m.status = 'sent' OR (m.status = 'delivered' AND s.status = 'read'));
    END IF;
  END LOOP;
END;
$$;

-- 8. Meta's limit counts different people in the last 24 hours.
CREATE OR REPLACE FUNCTION public.official_bulk_day_usage(p_organization_id uuid)
RETURNS TABLE (used int, frees_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(DISTINCT r.phone)::int, min(r.sent_at) + interval '24 hours'
  FROM whatsapp_official_campaigns o
  JOIN bulk_whatsapp_recipients r ON r.campaign_id = o.campaign_id
  WHERE o.organization_id = p_organization_id
    AND o.created_at > now() - interval '45 days'
    AND r.status IN ('sent', 'delivered', 'read')
    AND r.sent_at > now() - interval '24 hours';
$$;

REVOKE ALL ON FUNCTION public.official_bulk_claim_campaign(uuid, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.official_bulk_claim_recipients(uuid, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.official_bulk_save_results(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.official_bulk_apply_statuses(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.official_bulk_day_usage(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.official_bulk_claim_campaign(uuid, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.official_bulk_claim_recipients(uuid, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.official_bulk_save_results(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.official_bulk_apply_statuses(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.official_bulk_day_usage(uuid) TO service_role;

-- 9. Every minute: add up new ticks, and wake the sender only when a campaign is due.
CREATE OR REPLACE FUNCTION public.dispatch_official_bulk()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_token text;
  v_request_id bigint;
  v_url text;
  v_anon text;
  v_campaign uuid;
BEGIN
  IF auth.role() = 'anon' OR auth.role() = 'authenticated' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  FOR v_campaign IN
    UPDATE whatsapp_official_campaigns SET counts_dirty = false WHERE counts_dirty RETURNING campaign_id
  LOOP
    PERFORM refresh_bulk_whatsapp_counts(v_campaign);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM whatsapp_official_campaigns o
    JOIN bulk_whatsapp_campaigns c ON c.id = o.campaign_id
    WHERE o.next_run_at <= now()
      AND (o.lease_until IS NULL OR o.lease_until < now())
      AND c.status = 'running'
  ) THEN
    RETURN NULL;
  END IF;

  v_url := NULLIF(current_setting('app.supabase_url', true), '');
  v_anon := NULLIF(current_setting('app.supabase_anon_key', true), '');
  IF v_url IS NULL THEN
    v_url := 'https://lkbbrqcsbhqjvsxiorvp.supabase.co';
  END IF;
  IF v_anon IS NULL THEN
    v_anon := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxrYmJycWNzYmhxanZzeGlvcnZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI0NTAyMzIsImV4cCI6MjA3ODAyNjIzMn0.DkxBeR40bFS06Ea9TZcQ9KTuSgik5akoiQFv5mye4ts';
  END IF;

  DELETE FROM public.backup_dispatch_tickets
  WHERE expires_at < now() - interval '1 hour';

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.backup_dispatch_tickets (token, expires_at)
  VALUES (v_token, now() + interval '10 minutes')
  RETURNING id INTO v_id;

  SELECT net.http_post(
    url := v_url || '/functions/v1/whatsapp-official',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_anon,
      'apikey', v_anon,
      'x-backup-dispatch-ticket', v_id::text || ':' || v_token
    ),
    body := jsonb_build_object('action', 'tick', 'ticket', v_id::text || ':' || v_token),
    timeout_milliseconds := 90000
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.dispatch_official_bulk() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_official_bulk() TO postgres;

-- 10. Ezzy's Meta app, filled in at Platform Admin > WhatsApp API. "live": false keeps it hidden from shops.
INSERT INTO public.platform_settings (setting_key, setting_value)
VALUES ('official_whatsapp', '{"live": false}'::jsonb)
ON CONFLICT (setting_key) DO NOTHING;

DO $$
BEGIN
  PERFORM cron.unschedule('official-bulk-every-minute');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule('official-bulk-every-minute', '* * * * *', $$ SELECT public.dispatch_official_bulk(); $$);
