-- Migration 202612190004: Configurable Server-Side Global Chat Rate Limiting & Input Sanitization

-- 1. Seed configurable rate limits in platform_config
INSERT INTO public.platform_config (key, value)
VALUES (
  'global_chat_rate_limits',
  '{
    "messages_per_minute": 5,
    "messages_per_hour": 30,
    "replies_per_minute": 10,
    "reactions_per_minute": 30,
    "reports_per_hour": 5,
    "admin_images_per_hour": 10
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- 2. Dedicated atomic rate-limit event table (RLS enabled, no direct client access)
CREATE TABLE IF NOT EXISTS public.global_chat_rate_events (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('message', 'reply', 'reaction', 'report', 'admin_image')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gc_rate_events_lookup
  ON public.global_chat_rate_events (user_id, action, created_at DESC);

ALTER TABLE public.global_chat_rate_events ENABLE ROW LEVEL SECURITY;

-- 3. Input sanitization & atomic rate-limit helper functions
CREATE OR REPLACE FUNCTION private.sanitize_chat_text(p_input text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $$
DECLARE
  v_clean text := COALESCE(p_input, '');
BEGIN
  -- Strip HTML/script tags, control chars (except newline/tab), and zero-width abuse chars while preserving Unicode/Malayalam/Hindi/emojis
  v_clean := regexp_replace(v_clean, '<[^>]*>', '', 'g');
  v_clean := regexp_replace(v_clean, E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g');
  v_clean := regexp_replace(v_clean, E'[\\u200B-\\u200D\\uFEFF]', '', 'g');
  RETURN trim(v_clean);
END;
$$;

CREATE OR REPLACE FUNCTION private.get_global_rate_limit(p_key text, p_default integer)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT GREATEST(
    1,
    COALESCE(
      (SELECT (value ->> p_key)::integer FROM public.platform_config WHERE key = 'global_chat_rate_limits'),
      p_default
    )
  );
$$;

CREATE OR REPLACE FUNCTION private.consume_global_rate_limit(
  p_user_id uuid,
  p_action text,
  p_limit_key text,
  p_default_limit integer,
  p_window interval,
  p_error_msg text,
  p_record boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_limit integer;
  v_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text || ':' || p_action));
  v_limit := private.get_global_rate_limit(p_limit_key, p_default_limit);

  SELECT count(*)::integer INTO v_count
  FROM public.global_chat_rate_events
  WHERE user_id = p_user_id
    AND action = p_action
    AND created_at > now() - p_window;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION '%', p_error_msg;
  END IF;

  IF p_record THEN
    INSERT INTO public.global_chat_rate_events (user_id, action)
    VALUES (p_user_id, p_action);
  END IF;
END;
$$;

-- 4. Harden enforce_global_message_rules() trigger with configurable rate limits, sanitization, parent validation, and immutable fields
CREATE OR REPLACE FUNCTION public.enforce_global_message_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_is_admin boolean := private.is_admin();
  v_clean text;
  v_parent_ok boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.expires_at := NEW.created_at + interval '24 hours';
    NEW.is_deleted := false;
    NEW.deleted_at := NULL;

    v_clean := private.sanitize_chat_text(NEW.message_text);
    IF NOT v_is_admin THEN
      NEW.is_admin_announcement := false;
      NEW.image_path := NULL;
      NEW.image_url := NULL;

      IF v_clean = '' THEN
        RAISE EXCEPTION 'Message cannot be empty.';
      END IF;
      IF char_length(v_clean) > 1000 THEN
        RAISE EXCEPTION 'Message cannot exceed 1000 characters.';
      END IF;
      NEW.message_text := v_clean;

      IF NEW.parent_message_id IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1 FROM public.global_messages pm
          WHERE pm.id = NEW.parent_message_id
            AND pm.is_deleted = false
            AND (
              pm.expires_at > now()
              OR EXISTS (SELECT 1 FROM public.global_pinned_items gp WHERE gp.message_id = pm.id)
            )
        ) INTO v_parent_ok;

        IF NOT v_parent_ok THEN
          RAISE EXCEPTION 'Cannot reply to an expired or deleted message.';
        END IF;

        PERFORM private.consume_global_rate_limit(
          NEW.user_id, 'reply', 'replies_per_minute', 10, interval '1 minute',
          'Rate limit reached: max 10 replies per minute. Please wait a moment.', true
        );
      END IF;

      -- Check hourly first without recording yet, then minute + record atomically
      PERFORM private.consume_global_rate_limit(
        NEW.user_id, 'message', 'messages_per_hour', 30, interval '1 hour',
        'Hourly Global Chat limit reached (30 messages/hour). Try again soon.', false
      );
      PERFORM private.consume_global_rate_limit(
        NEW.user_id, 'message', 'messages_per_minute', 5, interval '1 minute',
        'Rate limit reached: max 5 messages per minute. Please slow down.', true
      );
    ELSE
      -- Admin announcements may carry an image without long text, but still enforce 1000 char cap & rate limit on images
      IF char_length(v_clean) > 1000 THEN
        RAISE EXCEPTION 'Announcement text cannot exceed 1000 characters.';
      END IF;
      NEW.message_text := v_clean;
      IF NEW.image_path IS NOT NULL AND trim(NEW.image_path) <> '' THEN
        PERFORM private.consume_global_rate_limit(
          NEW.user_id, 'admin_image', 'admin_images_per_hour', 10, interval '1 hour',
          'Rate limit reached: max 10 announcement images per hour.', true
        );
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id;
    NEW.user_id := OLD.user_id;
    NEW.message_text := OLD.message_text;
    NEW.parent_message_id := OLD.parent_message_id;
    NEW.image_path := OLD.image_path;
    NEW.image_url := OLD.image_url;
    NEW.created_at := OLD.created_at;
    NEW.expires_at := OLD.expires_at;
    NEW.is_admin_announcement := OLD.is_admin_announcement;
    IF NEW.is_deleted = true AND OLD.is_deleted = false THEN
      NEW.deleted_at := COALESCE(NEW.deleted_at, now());
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Harden global_reactions_insert RLS + toggle_global_reaction (target active/unexpired check + 30/min limit)
DROP POLICY IF EXISTS global_reactions_insert ON public.global_reactions;
CREATE POLICY global_reactions_insert ON public.global_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (SELECT private.can_access_global_chat())
    AND NOT (SELECT private.is_global_chat_muted())
    AND EXISTS (
      SELECT 1 FROM public.global_messages gm
      WHERE gm.id = global_reactions.message_id
        AND gm.is_deleted = false
        AND (
          gm.expires_at > now()
          OR EXISTS (SELECT 1 FROM public.global_pinned_items gp WHERE gp.message_id = gm.id)
        )
    )
  );

CREATE OR REPLACE FUNCTION public.toggle_global_reaction(
  p_message_id uuid,
  p_emoji text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_emoji text := trim(COALESCE(p_emoji, ''));
  v_deleted uuid;
  v_msg_ok boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT (private.can_access_global_chat() OR private.is_admin()) THEN
    RAISE EXCEPTION 'Not authorized to react in Global Chat';
  END IF;
  IF private.is_global_chat_muted() THEN
    RAISE EXCEPTION 'Muted users cannot react to messages';
  END IF;
  IF v_emoji = '' OR char_length(v_emoji) > 16 THEN
    RAISE EXCEPTION 'Invalid reaction emoji';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.global_messages gm
    WHERE gm.id = p_message_id
      AND gm.is_deleted = false
      AND (
        gm.expires_at > now()
        OR EXISTS (SELECT 1 FROM public.global_pinned_items gp WHERE gp.message_id = gm.id)
      )
  ) INTO v_msg_ok;

  IF NOT v_msg_ok THEN
    RAISE EXCEPTION 'Cannot react to an expired or deleted message.';
  END IF;

  DELETE FROM public.global_reactions
  WHERE message_id = p_message_id AND user_id = v_uid AND emoji = v_emoji
  RETURNING id INTO v_deleted;

  IF v_deleted IS NOT NULL THEN
    RETURN jsonb_build_object('active', false, 'emoji', v_emoji);
  END IF;

  PERFORM private.consume_global_rate_limit(
    v_uid, 'reaction', 'reactions_per_minute', 30, interval '1 minute',
    'Rate limit reached: max 30 reactions per minute.', true
  );

  INSERT INTO public.global_reactions (message_id, user_id, emoji)
  VALUES (p_message_id, v_uid, v_emoji)
  ON CONFLICT (message_id, user_id, emoji) DO NOTHING;

  RETURN jsonb_build_object('active', true, 'emoji', v_emoji);
END;
$$;

-- 6. Harden report_global_message (target exists check + 5/hour rate limit + detail sanitization)
CREATE OR REPLACE FUNCTION public.report_global_message(
  p_message_id uuid,
  p_reason text,
  p_details text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_report_id uuid;
  v_msg_exists boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT (private.can_access_global_chat() OR private.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.global_messages WHERE id = p_message_id AND is_deleted = false
  ) INTO v_msg_exists;
  IF NOT v_msg_exists THEN
    RAISE EXCEPTION 'Message not found or already deleted.';
  END IF;

  PERFORM private.consume_global_rate_limit(
    v_uid, 'report', 'reports_per_hour', 5, interval '1 hour',
    'Rate limit reached: max 5 reports per hour.', true
  );

  INSERT INTO public.global_reports (message_id, reporter_id, reason, details)
  VALUES (p_message_id, v_uid, p_reason, private.sanitize_chat_text(p_details))
  RETURNING id INTO v_report_id;

  RETURN jsonb_build_object('reported', true, 'report_id', v_report_id);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'You have already reported this message.';
END;
$$;

-- 7. Prune old rate-limit rows inside cleanup_expired_global_messages()
CREATE OR REPLACE FUNCTION public.cleanup_expired_global_messages()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_deleted_msgs integer := 0;
  v_expired_mutes integer := 0;
  v_expired_bans integer := 0;
BEGIN
  WITH deleted AS (
    DELETE FROM public.global_messages gm
    WHERE (
      gm.expires_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM public.global_pinned_items gp WHERE gp.message_id = gm.id
      )
    )
    OR (gm.is_deleted = true AND gm.deleted_at <= now() - interval '1 hour')
    RETURNING gm.id
  )
  SELECT count(*)::integer INTO v_deleted_msgs FROM deleted;

  UPDATE public.global_user_mutes
  SET is_active = false
  WHERE is_active = true AND expires_at <= now();
  GET DIAGNOSTICS v_expired_mutes = ROW_COUNT;

  UPDATE public.global_user_bans
  SET is_active = false
  WHERE is_active = true AND expires_at IS NOT NULL AND expires_at <= now();
  GET DIAGNOSTICS v_expired_bans = ROW_COUNT;

  DELETE FROM public.global_chat_rate_events
  WHERE created_at < now() - interval '2 hours';

  RETURN jsonb_build_object(
    'deleted_messages', v_deleted_msgs,
    'expired_mutes', v_expired_mutes,
    'expired_bans', v_expired_bans,
    'cleaned_at', now()
  );
END;
$$;

-- Lock down internal helper/trigger functions created above
REVOKE ALL ON FUNCTION
  private.sanitize_chat_text(text),
  private.get_global_rate_limit(text, integer),
  private.consume_global_rate_limit(uuid, text, text, integer, interval, text, boolean),
  public.enforce_global_message_rules(),
  public.cleanup_expired_global_messages()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.toggle_global_reaction(uuid, text),
  public.report_global_message(uuid, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.toggle_global_reaction(uuid, text),
  public.report_global_message(uuid, text, text)
TO authenticated;
