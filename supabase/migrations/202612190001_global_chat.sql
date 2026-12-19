-- ============================================================================
-- DUORA Global Chat Schema, Storage, Security Helpers, RLS, RPCs & Cleanup Cron
-- ============================================================================

-- 1. Extend notifications CHECK constraint for Global Chat notification types
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check CHECK (
    type = ANY (ARRAY[
      'new_like'::text,
      'new_request'::text,
      'new_match'::text,
      'new_connection'::text,
      'new_message'::text,
      'match_expiring'::text,
      'match_expired'::text,
      'verification_update'::text,
      'subscription_update'::text,
      'moderation_notice'::text,
      'global_reply'::text,
      'global_mention'::text,
      'global_pinned'::text,
      'global_announcement'::text
    ])
  );

-- 2. Global Chat tables
CREATE TABLE IF NOT EXISTS public.global_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_text text NOT NULL DEFAULT '',
  parent_message_id uuid NULL REFERENCES public.global_messages(id) ON DELETE SET NULL,
  image_path text NULL,
  image_url text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  is_admin_announcement boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_at timestamptz NULL,
  CONSTRAINT global_messages_text_or_admin_img_check CHECK (
    (is_admin_announcement = true AND image_path IS NOT NULL AND char_length(message_text) <= 1000)
    OR (char_length(trim(message_text)) BETWEEN 1 AND 1000)
  ),
  CONSTRAINT global_messages_regular_no_media_check CHECK (
    is_admin_announcement = true OR (image_path IS NULL AND image_url IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.global_pinned_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL UNIQUE REFERENCES public.global_messages(id) ON DELETE CASCADE,
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  display_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.global_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.global_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT global_reactions_unique_user_emoji UNIQUE (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS public.global_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.global_messages(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (
    reason IN ('Spam', 'Harassment', 'Hate speech', 'Inappropriate content', 'Bullying', 'Other')
  ),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed_dismissed', 'action_taken')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz NULL,
  resolved_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT global_reports_unique_user_msg UNIQUE (message_id, reporter_id)
);

CREATE TABLE IF NOT EXISTS public.global_user_mutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  muted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.global_user_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  ban_type text NOT NULL DEFAULT 'permanent' CHECK (ban_type IN ('temporary', 'permanent')),
  banned_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  is_active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz NULL,
  revoked_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.global_notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  replies_enabled boolean NOT NULL DEFAULT true,
  mentions_enabled boolean NOT NULL DEFAULT true,
  pinned_announcements_enabled boolean NOT NULL DEFAULT true,
  admin_announcements_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_global_messages_active_feed
  ON public.global_messages (created_at DESC)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_global_messages_expires_at
  ON public.global_messages (expires_at);

CREATE INDEX IF NOT EXISTS idx_global_messages_parent_id
  ON public.global_messages (parent_message_id)
  WHERE parent_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_global_messages_user_recent
  ON public.global_messages (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_global_reactions_message_id
  ON public.global_reactions (message_id);

CREATE INDEX IF NOT EXISTS idx_global_pinned_order
  ON public.global_pinned_items (display_order ASC, pinned_at DESC);

CREATE INDEX IF NOT EXISTS idx_global_reports_status
  ON public.global_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_global_mutes_user_active
  ON public.global_user_mutes (user_id, expires_at DESC)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_global_bans_user_active
  ON public.global_user_bans (user_id)
  WHERE is_active = true;

-- 4. Private Security Helper Functions (SECURITY DEFINER, empty search_path)
CREATE OR REPLACE FUNCTION private.can_access_global_chat()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.account_status = 'active'
      AND (
        p.identity_verification_state = 'approved'
        OR p.verification_status IN ('photo_verified', 'id_verified')
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.global_user_bans b
    WHERE b.user_id = (SELECT auth.uid())
      AND b.is_active = true
      AND (b.expires_at IS NULL OR b.expires_at > now())
  );
$$;

CREATE OR REPLACE FUNCTION private.is_global_chat_muted()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.global_user_mutes m
    WHERE m.user_id = (SELECT auth.uid())
      AND m.is_active = true
      AND m.expires_at > now()
  );
$$;

-- 5. Enable Row Level Security & Strict Policies
ALTER TABLE public.global_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_pinned_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_user_mutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_user_bans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS global_messages_select ON public.global_messages;
CREATE POLICY global_messages_select ON public.global_messages
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_admin())
    OR (
      (SELECT private.can_access_global_chat())
      AND is_deleted = false
      AND (
        expires_at > now()
        OR EXISTS (
          SELECT 1 FROM public.global_pinned_items gp
          WHERE gp.message_id = global_messages.id
        )
      )
    )
  );

DROP POLICY IF EXISTS global_messages_insert ON public.global_messages;
CREATE POLICY global_messages_insert ON public.global_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (SELECT private.can_access_global_chat())
    AND NOT (SELECT private.is_global_chat_muted())
    AND (
      (SELECT private.is_admin())
      OR (is_admin_announcement = false AND image_path IS NULL AND image_url IS NULL)
    )
  );

DROP POLICY IF EXISTS global_messages_update ON public.global_messages;
CREATE POLICY global_messages_update ON public.global_messages
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid()) OR (SELECT private.is_admin())
  )
  WITH CHECK (
    user_id = (SELECT auth.uid()) OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS global_messages_delete ON public.global_messages;
CREATE POLICY global_messages_delete ON public.global_messages
  FOR DELETE TO authenticated
  USING (
    user_id = (SELECT auth.uid()) OR (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS global_pinned_select ON public.global_pinned_items;
CREATE POLICY global_pinned_select ON public.global_pinned_items
  FOR SELECT TO authenticated
  USING ((SELECT private.can_access_global_chat()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_pinned_insert ON public.global_pinned_items;
CREATE POLICY global_pinned_insert ON public.global_pinned_items
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_pinned_update ON public.global_pinned_items;
CREATE POLICY global_pinned_update ON public.global_pinned_items
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_pinned_delete ON public.global_pinned_items;
CREATE POLICY global_pinned_delete ON public.global_pinned_items
  FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_reactions_select ON public.global_reactions;
CREATE POLICY global_reactions_select ON public.global_reactions
  FOR SELECT TO authenticated
  USING ((SELECT private.can_access_global_chat()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_reactions_insert ON public.global_reactions;
CREATE POLICY global_reactions_insert ON public.global_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (SELECT private.can_access_global_chat())
    AND NOT (SELECT private.is_global_chat_muted())
  );

DROP POLICY IF EXISTS global_reactions_delete ON public.global_reactions;
CREATE POLICY global_reactions_delete ON public.global_reactions
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_reports_select ON public.global_reports;
CREATE POLICY global_reports_select ON public.global_reports
  FOR SELECT TO authenticated
  USING (reporter_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_reports_insert ON public.global_reports;
CREATE POLICY global_reports_insert ON public.global_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = (SELECT auth.uid())
    AND (SELECT private.can_access_global_chat())
  );

DROP POLICY IF EXISTS global_reports_update ON public.global_reports;
CREATE POLICY global_reports_update ON public.global_reports
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_mutes_select ON public.global_user_mutes;
CREATE POLICY global_mutes_select ON public.global_user_mutes
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_mutes_modify ON public.global_user_mutes;
CREATE POLICY global_mutes_modify ON public.global_user_mutes
  FOR ALL TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_bans_select ON public.global_user_bans;
CREATE POLICY global_bans_select ON public.global_user_bans
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_bans_modify ON public.global_user_bans;
CREATE POLICY global_bans_modify ON public.global_user_bans
  FOR ALL TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_notif_prefs_own ON public.global_notification_preferences;
CREATE POLICY global_notif_prefs_own ON public.global_notification_preferences
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 6. Storage Bucket 'global-announcements' (Private: admin upload, approved users view)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'global-announcements',
  'global-announcements',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS global_announcements_bucket_select ON storage.objects;
CREATE POLICY global_announcements_bucket_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'global-announcements'
    AND ((SELECT private.can_access_global_chat()) OR (SELECT private.is_admin()))
  );

DROP POLICY IF EXISTS global_announcements_bucket_insert ON storage.objects;
CREATE POLICY global_announcements_bucket_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'global-announcements'
    AND (SELECT private.is_admin())
  );

DROP POLICY IF EXISTS global_announcements_bucket_update ON storage.objects;
CREATE POLICY global_announcements_bucket_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'global-announcements' AND (SELECT private.is_admin()))
  WITH CHECK (bucket_id = 'global-announcements' AND (SELECT private.is_admin()));

DROP POLICY IF EXISTS global_announcements_bucket_delete ON storage.objects;
CREATE POLICY global_announcements_bucket_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'global-announcements' AND (SELECT private.is_admin()));

-- 7. Rate-limit, timestamp integrity & immutable column triggers
CREATE OR REPLACE FUNCTION public.enforce_global_message_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_recent_count integer;
  v_is_admin boolean := private.is_admin();
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.expires_at := NEW.created_at + interval '24 hours';
    NEW.is_deleted := false;
    NEW.deleted_at := NULL;

    IF NOT v_is_admin THEN
      NEW.is_admin_announcement := false;
      NEW.image_path := NULL;
      NEW.image_url := NULL;

      SELECT count(*)::integer INTO v_recent_count
      FROM public.global_messages
      WHERE user_id = NEW.user_id
        AND created_at > now() - interval '15 seconds';

      IF v_recent_count >= 6 THEN
        RAISE EXCEPTION 'Please slow down before sending more Global Chat messages.';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id;
    NEW.user_id := OLD.user_id;
    NEW.message_text := OLD.message_text;
    NEW.parent_message_id := OLD.parent_message_id;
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

DROP TRIGGER IF EXISTS trg_enforce_global_message_rules ON public.global_messages;
CREATE TRIGGER trg_enforce_global_message_rules
  BEFORE INSERT OR UPDATE ON public.global_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_global_message_rules();

-- 8. Notifications Trigger (Replies, @mentions, Admin Announcements, Pinned Announcements)
CREATE OR REPLACE FUNCTION public.notify_global_chat_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_sender_name text;
  v_parent_user_id uuid;
  v_reply_enabled boolean;
  v_mention_user_id uuid;
BEGIN
  SELECT display_name INTO v_sender_name
  FROM public.profiles WHERE id = NEW.user_id;

  IF NEW.parent_message_id IS NOT NULL THEN
    SELECT gm.user_id INTO v_parent_user_id
    FROM public.global_messages gm
    WHERE gm.id = NEW.parent_message_id;

    IF v_parent_user_id IS NOT NULL AND v_parent_user_id <> NEW.user_id THEN
      SELECT COALESCE(np.replies_enabled, true) INTO v_reply_enabled
      FROM public.global_notification_preferences np
      WHERE np.user_id = v_parent_user_id;

      IF COALESCE(v_reply_enabled, true) THEN
        INSERT INTO public.notifications (user_id, type, payload)
        VALUES (
          v_parent_user_id,
          'global_reply',
          jsonb_build_object(
            'message_id', NEW.id,
            'parent_message_id', NEW.parent_message_id,
            'sender_name', COALESCE(v_sender_name, 'duora member'),
            'snippet', left(NEW.message_text, 120)
          )
        );
      END IF;
    END IF;
  END IF;

  FOR v_mention_user_id IN
    SELECT DISTINCT p.id
    FROM public.profiles p
    LEFT JOIN public.global_notification_preferences np ON np.user_id = p.id
    WHERE p.id <> NEW.user_id
      AND p.id IS DISTINCT FROM v_parent_user_id
      AND p.account_status = 'active'
      AND (p.identity_verification_state = 'approved' OR p.verification_status IN ('photo_verified', 'id_verified'))
      AND length(trim(p.display_name)) >= 2
      AND position('@' || lower(trim(p.display_name)) IN lower(NEW.message_text)) > 0
      AND COALESCE(np.mentions_enabled, true) = true
    LIMIT 10
  LOOP
    INSERT INTO public.notifications (user_id, type, payload)
    VALUES (
      v_mention_user_id,
      'global_mention',
      jsonb_build_object(
        'message_id', NEW.id,
        'sender_name', COALESCE(v_sender_name, 'duora member'),
        'snippet', left(NEW.message_text, 120)
      )
    );
  END LOOP;

  IF NEW.is_admin_announcement = true THEN
    INSERT INTO public.notifications (user_id, type, payload)
    SELECT
      p.id,
      'global_announcement',
      jsonb_build_object(
        'message_id', NEW.id,
        'sender_name', COALESCE(v_sender_name, 'duora admin'),
        'snippet', left(NEW.message_text, 120)
      )
    FROM public.profiles p
    LEFT JOIN public.global_notification_preferences np ON np.user_id = p.id
    WHERE p.id <> NEW.user_id
      AND p.account_status = 'active'
      AND (p.identity_verification_state = 'approved' OR p.verification_status IN ('photo_verified', 'id_verified'))
      AND COALESCE(np.admin_announcements_enabled, true) = true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_global_chat_insert ON public.global_messages;
CREATE TRIGGER trg_notify_global_chat_insert
  AFTER INSERT ON public.global_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_global_chat_insert();

CREATE OR REPLACE FUNCTION public.notify_global_pinned_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_msg public.global_messages%rowtype;
BEGIN
  SELECT * INTO v_msg FROM public.global_messages WHERE id = NEW.message_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  INSERT INTO public.notifications (user_id, type, payload)
  SELECT
    p.id,
    'global_pinned',
    jsonb_build_object(
      'message_id', v_msg.id,
      'pinned_id', NEW.id,
      'snippet', left(v_msg.message_text, 120)
    )
  FROM public.profiles p
  LEFT JOIN public.global_notification_preferences np ON np.user_id = p.id
  WHERE p.id <> NEW.admin_id
    AND p.account_status = 'active'
    AND (p.identity_verification_state = 'approved' OR p.verification_status IN ('photo_verified', 'id_verified'))
    AND COALESCE(np.pinned_announcements_enabled, true) = true;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_global_pinned_insert ON public.global_pinned_items;
CREATE TRIGGER trg_notify_global_pinned_insert
  AFTER INSERT ON public.global_pinned_items
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_global_pinned_insert();

-- 9. Safe Public Projection & Client RPCs
CREATE OR REPLACE FUNCTION public.get_global_chat_feed(
  p_before timestamptz DEFAULT NULL,
  p_limit integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_can_access boolean;
  v_messages jsonb;
  v_pinned jsonb;
  v_mute jsonb;
  v_ban jsonb;
  v_is_banned boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.global_user_bans b
    WHERE b.user_id = v_uid
      AND b.is_active = true
      AND (b.expires_at IS NULL OR b.expires_at > now())
  ) INTO v_is_banned;

  IF v_is_banned THEN
    SELECT jsonb_build_object(
      'banned', true,
      'ban_type', b.ban_type,
      'reason', b.reason,
      'expires_at', b.expires_at
    ) INTO v_ban
    FROM public.global_user_bans b
    WHERE b.user_id = v_uid AND b.is_active = true AND (b.expires_at IS NULL OR b.expires_at > now())
    ORDER BY b.banned_at DESC
    LIMIT 1;

    RETURN jsonb_build_object('allowed', false, 'ban', v_ban, 'messages', '[]'::jsonb, 'pinned', '[]'::jsonb);
  END IF;

  v_can_access := private.can_access_global_chat() OR private.is_admin();
  IF NOT v_can_access THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'Account verification approval required for Global Chat.', 'messages', '[]'::jsonb, 'pinned', '[]'::jsonb);
  END IF;

  SELECT jsonb_build_object(
    'id', m.id,
    'reason', m.reason,
    'expires_at', m.expires_at
  ) INTO v_mute
  FROM public.global_user_mutes m
  WHERE m.user_id = v_uid AND m.is_active = true AND m.expires_at > now()
  ORDER BY m.expires_at DESC
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb) INTO v_pinned
  FROM (
    SELECT jsonb_build_object(
      'pinned_id', gp.id,
      'message_id', gm.id,
      'admin_id', gp.admin_id,
      'pinned_at', gp.pinned_at,
      'display_order', gp.display_order,
      'message_text', gm.message_text,
      'image_path', gm.image_path,
      'created_at', gm.created_at,
      'expires_at', gm.expires_at,
      'author_name', COALESCE(pr.display_name, 'duora admin'),
      'author_avatar', (
        SELECT ph.public_url FROM public.profile_photos ph
        WHERE ph.user_id = gp.admin_id AND ph.moderation_status = 'approved'
        ORDER BY ph.is_primary DESC, ph.position ASC LIMIT 1
      )
    ) AS item
    FROM public.global_pinned_items gp
    JOIN public.global_messages gm ON gm.id = gp.message_id
    LEFT JOIN public.profiles pr ON pr.id = gp.admin_id
    WHERE gm.is_deleted = false
    ORDER BY gp.display_order ASC, gp.pinned_at DESC
  ) psub;

  SELECT COALESCE(jsonb_agg(item ORDER BY created_at ASC), '[]'::jsonb) INTO v_messages
  FROM (
    SELECT
      gm.created_at,
      jsonb_build_object(
        'id', gm.id,
        'user_id', gm.user_id,
        'message_text', gm.message_text,
        'parent_message_id', gm.parent_message_id,
        'image_path', gm.image_path,
        'created_at', gm.created_at,
        'expires_at', gm.expires_at,
        'is_admin_announcement', gm.is_admin_announcement,
        'is_pinned', EXISTS (SELECT 1 FROM public.global_pinned_items gp WHERE gp.message_id = gm.id),
        'author', jsonb_build_object(
          'id', pr.id,
          'display_name', COALESCE(pr.display_name, 'duora member'),
          'avatar_url', (
            SELECT ph.public_url FROM public.profile_photos ph
            WHERE ph.user_id = pr.id AND ph.moderation_status = 'approved'
            ORDER BY ph.is_primary DESC, ph.position ASC LIMIT 1
          ),
          'is_admin', EXISTS (
            SELECT 1 FROM public.user_roles ur
            WHERE ur.user_id = pr.id AND ur.role IN ('admin', 'moderator')
          )
        ),
        'parent_preview', CASE
          WHEN gm.parent_message_id IS NULL THEN NULL
          ELSE (
            SELECT jsonb_build_object(
              'id', pm.id,
              'author_name', COALESCE(pp.display_name, 'duora member'),
              'message_text', left(pm.message_text, 120),
              'available', (pm.is_deleted = false AND (pm.expires_at > now() OR EXISTS (SELECT 1 FROM public.global_pinned_items gp2 WHERE gp2.message_id = pm.id)))
            )
            FROM public.global_messages pm
            LEFT JOIN public.profiles pp ON pp.id = pm.user_id
            WHERE pm.id = gm.parent_message_id
          )
        END,
        'reactions', COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'emoji', rgrp.emoji,
                'count', rgrp.cnt,
                'reacted_by_me', rgrp.me
              )
            )
            FROM (
              SELECT
                gr.emoji,
                count(*)::integer AS cnt,
                bool_or(gr.user_id = v_uid) AS me
              FROM public.global_reactions gr
              WHERE gr.message_id = gm.id
              GROUP BY gr.emoji
              ORDER BY min(gr.created_at) ASC
            ) rgrp
          ),
          '[]'::jsonb
        )
      ) AS item
    FROM public.global_messages gm
    JOIN public.profiles pr ON pr.id = gm.user_id
    WHERE gm.is_deleted = false
      AND gm.expires_at > now()
      AND pr.account_status = 'active'
      AND (p_before IS NULL OR gm.created_at < p_before)
    ORDER BY gm.created_at DESC
    LIMIT greatest(1, least(p_limit, 80))
  ) msub;

  RETURN jsonb_build_object(
    'allowed', true,
    'mute', v_mute,
    'pinned', v_pinned,
    'messages', v_messages
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.send_global_message(
  p_message_text text,
  p_parent_message_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_row public.global_messages%rowtype;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT (private.can_access_global_chat() OR private.is_admin()) THEN
    RAISE EXCEPTION 'Your account cannot participate in Global Chat';
  END IF;
  IF private.is_global_chat_muted() THEN
    RAISE EXCEPTION 'You are temporarily muted in Global Chat';
  END IF;

  INSERT INTO public.global_messages (user_id, message_text, parent_message_id, is_admin_announcement)
  VALUES (v_uid, trim(COALESCE(p_message_text, '')), p_parent_message_id, false)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at);
END;
$$;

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
  v_deleted uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT (private.can_access_global_chat() OR private.is_admin()) THEN
    RAISE EXCEPTION 'Not authorized to react in Global Chat';
  END IF;
  IF private.is_global_chat_muted() THEN
    RAISE EXCEPTION 'Muted users cannot react to messages';
  END IF;

  DELETE FROM public.global_reactions
  WHERE message_id = p_message_id AND user_id = v_uid AND emoji = p_emoji
  RETURNING id INTO v_deleted;

  IF v_deleted IS NOT NULL THEN
    RETURN jsonb_build_object('active', false, 'emoji', p_emoji);
  END IF;

  INSERT INTO public.global_reactions (message_id, user_id, emoji)
  VALUES (p_message_id, v_uid, p_emoji)
  ON CONFLICT (message_id, user_id, emoji) DO NOTHING;

  RETURN jsonb_build_object('active', true, 'emoji', p_emoji);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_own_global_message(p_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_msg public.global_messages%rowtype;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT * INTO v_msg FROM public.global_messages WHERE id = p_message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found'; END IF;
  IF v_msg.user_id <> v_uid AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'You can only delete your own messages';
  END IF;

  DELETE FROM public.global_pinned_items WHERE message_id = p_message_id;
  UPDATE public.global_messages
  SET is_deleted = true, deleted_at = now()
  WHERE id = p_message_id;

  IF private.is_admin() AND v_msg.user_id <> v_uid THEN
    INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
    VALUES (v_uid, 'global_delete_message', 'global_messages', p_message_id::text, jsonb_build_object('author_id', v_msg.user_id));
  END IF;

  RETURN jsonb_build_object('deleted', true, 'image_path', v_msg.image_path);
END;
$$;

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
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF NOT (private.can_access_global_chat() OR private.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  INSERT INTO public.global_reports (message_id, reporter_id, reason, details)
  VALUES (p_message_id, v_uid, p_reason, COALESCE(trim(p_details), ''))
  RETURNING id INTO v_report_id;

  RETURN jsonb_build_object('reported', true, 'report_id', v_report_id);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'You have already reported this message.';
END;
$$;

-- 10. Super Admin Global Chat Announcement, Pin, Mute, Ban & Moderation Console RPCs
CREATE OR REPLACE FUNCTION public.admin_publish_global_announcement(
  p_message_text text,
  p_image_path text DEFAULT NULL,
  p_pin boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_msg public.global_messages%rowtype;
  v_pinned_id uuid;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;

  INSERT INTO public.global_messages (
    user_id, message_text, image_path, is_admin_announcement
  )
  VALUES (
    v_uid, COALESCE(trim(p_message_text), ''), NULLIF(trim(COALESCE(p_image_path, '')), ''), true
  )
  RETURNING * INTO v_msg;

  IF p_pin THEN
    INSERT INTO public.global_pinned_items (message_id, admin_id)
    VALUES (v_msg.id, v_uid)
    RETURNING id INTO v_pinned_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (
    v_uid, 'global_publish_announcement', 'global_messages', v_msg.id::text,
    jsonb_build_object('pinned', p_pin, 'has_image', v_msg.image_path IS NOT NULL)
  );

  RETURN jsonb_build_object('message_id', v_msg.id, 'pinned_id', v_pinned_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_pin_global_message(p_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pinned_id uuid;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;

  INSERT INTO public.global_pinned_items (message_id, admin_id)
  VALUES (p_message_id, v_uid)
  ON CONFLICT (message_id) DO UPDATE SET pinned_at = now()
  RETURNING id INTO v_pinned_id;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_uid, 'global_pin_message', 'global_pinned_items', v_pinned_id::text, jsonb_build_object('message_id', p_message_id));

  RETURN jsonb_build_object('pinned_id', v_pinned_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_unpin_global_message(p_pinned_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_msg_id uuid;
  v_msg public.global_messages%rowtype;
  v_expired_now boolean := false;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;

  DELETE FROM public.global_pinned_items WHERE id = p_pinned_id RETURNING message_id INTO v_msg_id;
  IF v_msg_id IS NULL THEN RAISE EXCEPTION 'Pinned item not found'; END IF;

  SELECT * INTO v_msg FROM public.global_messages WHERE id = v_msg_id;
  IF FOUND AND v_msg.expires_at <= now() THEN
    v_expired_now := true;
    UPDATE public.global_messages SET is_deleted = true, deleted_at = now() WHERE id = v_msg_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_uid, 'global_unpin_message', 'global_messages', v_msg_id::text, jsonb_build_object('expired_removed', v_expired_now));

  RETURN jsonb_build_object(
    'unpinned', true,
    'expired_removed', v_expired_now,
    'image_path', CASE WHEN v_expired_now THEN v_msg.image_path ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_global_report(
  p_report_id uuid,
  p_status text,
  p_delete_message boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_rep public.global_reports%rowtype;
  v_img text;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;
  IF p_status NOT IN ('reviewed_dismissed', 'action_taken') THEN
    RAISE EXCEPTION 'Invalid report status';
  END IF;

  UPDATE public.global_reports
  SET status = p_status, resolved_at = now(), resolved_by = v_uid
  WHERE id = p_report_id
  RETURNING * INTO v_rep;

  IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;

  IF p_delete_message THEN
    DELETE FROM public.global_pinned_items WHERE message_id = v_rep.message_id;
    UPDATE public.global_messages
    SET is_deleted = true, deleted_at = now()
    WHERE id = v_rep.message_id
    RETURNING image_path INTO v_img;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (
    v_uid, 'global_resolve_report', 'global_reports', p_report_id::text,
    jsonb_build_object('status', p_status, 'deleted_message', p_delete_message)
  );

  RETURN jsonb_build_object('resolved', true, 'image_path', v_img);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_mute_global_user(
  p_target_user_id uuid,
  p_duration_minutes integer,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_expires timestamptz;
  v_mute_id uuid;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;
  IF p_duration_minutes IS NULL OR p_duration_minutes < 1 THEN
    RAISE EXCEPTION 'Mute duration must be at least 1 minute';
  END IF;

  v_expires := now() + make_interval(mins => p_duration_minutes);

  UPDATE public.global_user_mutes
  SET is_active = false
  WHERE user_id = p_target_user_id AND is_active = true;

  INSERT INTO public.global_user_mutes (user_id, admin_id, reason, expires_at, is_active)
  VALUES (p_target_user_id, v_uid, COALESCE(trim(p_reason), ''), v_expires, true)
  RETURNING id INTO v_mute_id;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (
    v_uid, 'global_mute_user', 'global_user_mutes', v_mute_id::text,
    jsonb_build_object('target_user_id', p_target_user_id, 'duration_minutes', p_duration_minutes, 'reason', p_reason)
  );

  RETURN jsonb_build_object('mute_id', v_mute_id, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_ban_global_user(
  p_target_user_id uuid,
  p_ban_type text DEFAULT 'permanent',
  p_duration_hours integer DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_expires timestamptz := NULL;
  v_ban_id uuid;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;
  IF p_ban_type NOT IN ('temporary', 'permanent') THEN
    RAISE EXCEPTION 'Invalid ban type';
  END IF;

  IF p_ban_type = 'temporary' THEN
    v_expires := now() + make_interval(hours => GREATEST(1, COALESCE(p_duration_hours, 24)));
  END IF;

  UPDATE public.global_user_bans
  SET is_active = false, revoked_at = now(), revoked_by = v_uid
  WHERE user_id = p_target_user_id AND is_active = true;

  INSERT INTO public.global_user_bans (user_id, admin_id, reason, ban_type, expires_at, is_active)
  VALUES (p_target_user_id, v_uid, COALESCE(trim(p_reason), ''), p_ban_type, v_expires, true)
  RETURNING id INTO v_ban_id;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (
    v_uid, 'global_ban_user', 'global_user_bans', v_ban_id::text,
    jsonb_build_object('target_user_id', p_target_user_id, 'ban_type', p_ban_type, 'expires_at', v_expires, 'reason', p_reason)
  );

  RETURN jsonb_build_object('ban_id', v_ban_id, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_unban_global_user(p_target_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;

  UPDATE public.global_user_bans
  SET is_active = false, revoked_at = now(), revoked_by = v_uid
  WHERE user_id = p_target_user_id AND is_active = true;

  UPDATE public.global_user_mutes
  SET is_active = false
  WHERE user_id = p_target_user_id AND is_active = true;

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_uid, 'global_restore_user', 'global_user_bans', p_target_user_id::text, jsonb_build_object('restored', true));

  RETURN jsonb_build_object('restored', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_global_chat_moderation()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_reports jsonb;
  v_mutes jsonb;
  v_bans jsonb;
  v_pinned jsonb;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Central duora super admin privileges required'; END IF;

  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb) INTO v_reports
  FROM (
    SELECT jsonb_build_object(
      'id', gr.id,
      'message_id', gr.message_id,
      'reporter_id', gr.reporter_id,
      'reporter_name', COALESCE(rp.display_name, 'Member'),
      'author_id', gm.user_id,
      'author_name', COALESCE(ap.display_name, 'Member'),
      'message_text', gm.message_text,
      'image_path', gm.image_path,
      'message_deleted', gm.is_deleted,
      'reason', gr.reason,
      'details', gr.details,
      'status', gr.status,
      'created_at', gr.created_at
    ) AS item
    FROM public.global_reports gr
    JOIN public.global_messages gm ON gm.id = gr.message_id
    LEFT JOIN public.profiles rp ON rp.id = gr.reporter_id
    LEFT JOIN public.profiles ap ON ap.id = gm.user_id
    ORDER BY (gr.status = 'pending') DESC, gr.created_at DESC
    LIMIT 60
  ) rsub;

  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb) INTO v_mutes
  FROM (
    SELECT jsonb_build_object(
      'id', m.id,
      'user_id', m.user_id,
      'display_name', COALESCE(p.display_name, 'Member'),
      'reason', m.reason,
      'muted_at', m.muted_at,
      'expires_at', m.expires_at,
      'is_active', (m.is_active AND m.expires_at > now())
    ) AS item
    FROM public.global_user_mutes m
    LEFT JOIN public.profiles p ON p.id = m.user_id
    ORDER BY m.muted_at DESC
    LIMIT 40
  ) msub;

  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb) INTO v_bans
  FROM (
    SELECT jsonb_build_object(
      'id', b.id,
      'user_id', b.user_id,
      'display_name', COALESCE(p.display_name, 'Member'),
      'ban_type', b.ban_type,
      'reason', b.reason,
      'banned_at', b.banned_at,
      'expires_at', b.expires_at,
      'is_active', (b.is_active AND (b.expires_at IS NULL OR b.expires_at > now()))
    ) AS item
    FROM public.global_user_bans b
    LEFT JOIN public.profiles p ON p.id = b.user_id
    ORDER BY b.banned_at DESC
    LIMIT 40
  ) bsub;

  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb) INTO v_pinned
  FROM (
    SELECT jsonb_build_object(
      'pinned_id', gp.id,
      'message_id', gm.id,
      'message_text', gm.message_text,
      'image_path', gm.image_path,
      'pinned_at', gp.pinned_at,
      'expires_at', gm.expires_at
    ) AS item
    FROM public.global_pinned_items gp
    JOIN public.global_messages gm ON gm.id = gp.message_id
    WHERE gm.is_deleted = false
    ORDER BY gp.display_order ASC, gp.pinned_at DESC
  ) psub;

  RETURN jsonb_build_object(
    'reports', v_reports,
    'mutes', v_mutes,
    'bans', v_bans,
    'pinned', v_pinned
  );
END;
$$;

-- 11. Backend 24-Hour Expiration Cleanup (Deletes expired unpinned messages + mutes + bans)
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
  SET is_active = false, revoked_at = now()
  WHERE is_active = true AND expires_at IS NOT NULL AND expires_at <= now();
  GET DIAGNOSTICS v_expired_bans = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_messages', v_deleted_msgs,
    'expired_mutes', v_expired_mutes,
    'expired_bans', v_expired_bans
  );
END;
$$;

-- 12. Grants for RPCs
GRANT EXECUTE ON FUNCTION public.get_global_chat_feed(timestamptz, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_global_message(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_global_reaction(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_own_global_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.report_global_message(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_publish_global_announcement(text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_pin_global_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_unpin_global_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_resolve_global_report(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mute_global_user(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ban_global_user(uuid, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_unban_global_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_global_chat_moderation() TO authenticated;

-- 13. Add Global Chat tables to Supabase Realtime publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'global_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.global_messages;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'global_reactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.global_reactions;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'global_pinned_items'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.global_pinned_items;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'global_user_mutes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.global_user_mutes;
  END IF;
END $$;

-- 14. Schedule pg_cron 5-minute cleanup if pg_cron extension privileges permit
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  BEGIN
    PERFORM cron.unschedule('duora-global-chat-cleanup');
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  PERFORM cron.schedule(
    'duora-global-chat-cleanup',
    '*/5 * * * *',
    $cron$SELECT public.cleanup_expired_global_messages();$cron$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped or managed externally: %', SQLERRM;
END $$;
