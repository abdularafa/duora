-- Patch admin_get_global_chat_moderation pinned query alias (gm.expires_at instead of gp.expires_at)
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
