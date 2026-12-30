-- SQL 240: "Every shop" in the Ezzy Messages phone app: customers' WhatsApp replies of all shops
-- in one list, for the software owner's login (platform_admin) only.
--
-- WhatsApp logs and day totals of all shops are open to that login already. This adds the Inbox:
--   platform_whatsapp_inbox: who wrote to which shop, the latest first
--   platform_whatsapp_chat:  one customer's chat with one shop
-- Both only read. No table rule changes: a shop's own logins still see only their own shops, and
-- any other login that calls these gets an error. Safe to run more than once.
-- To undo: DROP FUNCTION public.platform_whatsapp_inbox(uuid, integer);
--          DROP FUNCTION public.platform_whatsapp_chat(uuid, text, integer);

-- The latest replies of all shops without reading every message.
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_inbound_sent
  ON public.whatsapp_messages (sent_at DESC) WHERE direction = 'inbound';

CREATE OR REPLACE FUNCTION public.platform_whatsapp_inbox(
  p_organization_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 300
)
RETURNS TABLE (
  organization_id uuid,
  conversation_id uuid,
  customer_phone text,
  customer_name text,
  reply_at timestamptz,
  reply_type text,
  reply_text text,
  answer_at timestamptz,
  answer_type text,
  answer_text text,
  answer_status text,
  unread_count integer,
  -- Older replies than these are waiting to be shown.
  more boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kinds constant text[] := ARRAY['text', 'button', 'interactive', 'image', 'document', 'audio', 'video'];
  v_limit constant integer := least(greatest(coalesce(p_limit, 300), 1), 3000);
BEGIN
  IF NOT public.has_role(auth.uid(), 'platform_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only the software owner can see the replies of all shops' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH replies AS (
    SELECT m.conversation_id AS chat, m.sent_at, m.message_type, m.message_text
    FROM public.whatsapp_messages m
    WHERE m.direction = 'inbound'
      AND m.message_type::text = ANY (v_kinds)
      AND (p_organization_id IS NULL OR m.organization_id = p_organization_id)
    ORDER BY m.sent_at DESC
    LIMIT v_limit
  ), latest AS (
    SELECT DISTINCT ON (r.chat) r.chat, r.sent_at, r.message_type, r.message_text
    FROM replies r
    ORDER BY r.chat, r.sent_at DESC
  )
  SELECT
    c.organization_id,
    c.id,
    c.customer_phone::text,
    coalesce(nullif(btrim(cu.customer_name), ''), c.customer_name)::text,
    l.sent_at,
    l.message_type::text,
    left(l.message_text, 300),
    a.sent_at,
    a.message_type::text,
    left(a.message_text, 300),
    a.status::text,
    u.waiting::integer,
    (SELECT count(*) FROM replies) >= v_limit AND v_limit < 3000
  FROM latest l
  JOIN public.whatsapp_conversations c ON c.id = l.chat
  LEFT JOIN public.customers cu ON cu.id = c.customer_id AND cu.deleted_at IS NULL
  LEFT JOIN LATERAL (
    SELECT m.sent_at, m.message_type, m.message_text, m.status
    FROM public.whatsapp_messages m
    WHERE m.conversation_id = l.chat AND m.direction = 'outbound' AND m.sent_at > l.sent_at
    ORDER BY m.sent_at DESC
    LIMIT 1
  ) a ON true
  CROSS JOIN LATERAL (
    SELECT count(*) AS waiting
    FROM public.whatsapp_messages m
    WHERE m.conversation_id = l.chat AND m.direction = 'inbound' AND m.read_at IS NULL AND m.message_type::text = ANY (v_kinds)
  ) u
  ORDER BY l.sent_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.platform_whatsapp_inbox(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_whatsapp_inbox(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_whatsapp_chat(
  p_organization_id uuid,
  p_phone text,
  p_limit integer DEFAULT 60
)
RETURNS TABLE (
  id uuid,
  conversation_id uuid,
  customer_name text,
  wamid text,
  direction text,
  message_type text,
  message_text text,
  status text,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
BEGIN
  IF NOT public.has_role(auth.uid(), 'platform_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only the software owner can see the replies of all shops' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.conversation_id,
    coalesce(nullif(btrim(cu.customer_name), ''), c.customer_name)::text,
    m.wamid::text,
    m.direction::text,
    m.message_type::text,
    m.message_text,
    m.status::text,
    m.sent_at,
    m.delivered_at,
    m.read_at
  FROM public.whatsapp_conversations c
  JOIN public.whatsapp_messages m ON m.conversation_id = c.id
  LEFT JOIN public.customers cu ON cu.id = c.customer_id AND cu.deleted_at IS NULL
  WHERE c.organization_id = p_organization_id
    -- Saved as 919812345678, or as the ten digits in old rows.
    AND c.customer_phone::text IN (v_digits, right(v_digits, 10), '91' || right(v_digits, 10))
  ORDER BY m.sent_at DESC
  LIMIT least(greatest(coalesce(p_limit, 60), 1), 1000);
END;
$$;

REVOKE ALL ON FUNCTION public.platform_whatsapp_chat(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_whatsapp_chat(uuid, text, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
