-- Migration 202612190003: Production Security, RLS, Verification & Performance Hardening

-- 1. Lock down profiles_select (fixes l.sender_id = l.id bug and blocks cross-user PII exposure)
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (id = (SELECT auth.uid()))
    OR (SELECT private.is_admin())
  );

-- Safe cross-user profile summary RPC for matched or incoming-request peers (never exposes admission_number, DOB, or full_name)
CREATE OR REPLACE FUNCTION public.get_peer_profiles_summary(p_peer_ids uuid[])
RETURNS TABLE (
  id uuid,
  display_name text,
  year_of_study text,
  department text,
  student_school text,
  verification_status text,
  opening_move jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_peer_ids IS NULL OR array_length(p_peer_ids, 1) IS NULL THEN RETURN; END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.display_name,
    p.year_of_study,
    p.department,
    p.student_school,
    p.verification_status,
    p.opening_move
  FROM public.profiles p
  WHERE p.id = ANY(p_peer_ids)
    AND p.account_status NOT IN ('suspended', 'deleted', 'pending_deletion')
    AND NOT private.is_blocked(v_uid, p.id)
    AND (
      p.id = v_uid
      OR private.is_admin()
      OR private.is_matched(v_uid, p.id)
      OR EXISTS (
        SELECT 1 FROM public.likes l
        WHERE l.sender_id = p.id AND l.receiver_id = v_uid AND l.status = 'pending'
      )
    );
END;
$$;

-- 2. Harden protect_profile_verification_fields() so users cannot self-unsuspend or tamper with verification/spotlight fields
CREATE OR REPLACE FUNCTION public.protect_profile_verification_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_allow text := current_setting('app.allow_verification_write', true);
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR v_allow = 'true' OR private.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.identity_verification_state := 'not_started';
    NEW.student_verified := false;
    NEW.verification_status := 'unverified';
    NEW.admission_number_normalized := NULL;
    NEW.admission_number_display := '';
    NEW.account_status := 'active';
    NEW.spotlight_expires_at := NULL;
    RETURN NEW;
  END IF;

  NEW.identity_verification_state := OLD.identity_verification_state;
  NEW.student_verified := OLD.student_verified;
  NEW.verification_status := OLD.verification_status;
  NEW.admission_number_normalized := OLD.admission_number_normalized;
  NEW.admission_number_display := OLD.admission_number_display;
  NEW.spotlight_expires_at := OLD.spotlight_expires_at;

  -- Non-admins may only toggle between active and snoozed; never escape suspended/pending_deletion/deleted
  IF OLD.account_status IN ('active', 'snoozed') AND NEW.account_status IN ('active', 'snoozed') THEN
    NULL;
  ELSE
    NEW.account_status := OLD.account_status;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Harden student_verifications against client-side self-approval bypasses
ALTER TABLE public.student_verifications
  ADD COLUMN IF NOT EXISTS server_face_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS server_face_provider text NOT NULL DEFAULT 'client_precheck';

CREATE OR REPLACE FUNCTION public.record_student_verification_step(
  p_state text,
  p_id_front_path text DEFAULT NULL,
  p_id_back_path text DEFAULT NULL,
  p_selfie_path text DEFAULT NULL,
  p_template_id uuid DEFAULT NULL,
  p_template_matched boolean DEFAULT NULL,
  p_extracted_fields jsonb DEFAULT NULL,
  p_ocr_confidence numeric DEFAULT NULL,
  p_ocr_warnings text[] DEFAULT NULL,
  p_face_result text DEFAULT NULL,
  p_face_confidence numeric DEFAULT NULL,
  p_liveness_passed boolean DEFAULT NULL,
  p_liveness_challenges jsonb DEFAULT NULL,
  p_failure_reason text DEFAULT NULL,
  p_consent_accepted boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_existing public.student_verifications%rowtype;
  v_next_state text;
  v_retries integer;
  v_now timestamptz := now();
  v_eff_front text;
  v_eff_selfie text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_state NOT IN (
    'not_started', 'id_uploaded', 'processing', 'face_verification_pending',
    'automatic_verification_passed', 'manual_review', 'retry_required'
  ) THEN
    RAISE EXCEPTION 'Invalid student verification transition: %', p_state;
  END IF;

  SELECT * INTO v_existing FROM public.student_verifications WHERE user_id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.student_verifications (user_id, state)
    VALUES (v_uid, 'not_started')
    RETURNING * INTO v_existing;
  END IF;

  IF v_existing.state IN ('approved', 'rejected') THEN
    RETURN to_jsonb(v_existing);
  END IF;

  v_eff_front := COALESCE(NULLIF(trim(COALESCE(p_id_front_path, '')), ''), v_existing.id_front_path);
  v_eff_selfie := COALESCE(NULLIF(trim(COALESCE(p_selfie_path, '')), ''), v_existing.selfie_path);

  -- Server-side proof: verify referenced ID front / selfie files genuinely exist in private verification-selfies bucket owned by caller
  IF p_state IN ('id_uploaded', 'processing', 'face_verification_pending', 'automatic_verification_passed', 'manual_review') THEN
    IF COALESCE(v_eff_front, '') = '' OR NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'verification-selfies'
        AND o.name = v_eff_front
        AND o.name LIKE (v_uid::text || '/%')
    ) THEN
      RAISE EXCEPTION 'Uploaded college ID evidence not found in secure storage.';
    END IF;
  END IF;

  IF p_state IN ('automatic_verification_passed', 'manual_review') THEN
    IF COALESCE(v_eff_selfie, '') = '' OR NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'verification-selfies'
        AND o.name = v_eff_selfie
        AND o.name LIKE (v_uid::text || '/%')
    ) THEN
      RAISE EXCEPTION 'Captured live selfie evidence not found in secure storage.';
    END IF;
  END IF;

  v_retries := COALESCE(v_existing.retry_count, 0);
  v_next_state := p_state;

  IF p_face_result IN ('failed', 'uncertain') THEN
    v_retries := v_retries + 1;
    IF v_retries >= 3 OR p_face_result = 'uncertain' THEN
      v_next_state := 'manual_review';
    ELSE
      v_next_state := 'retry_required';
    END IF;
  END IF;

  PERFORM set_config('app.allow_verification_write', 'true', true);

  UPDATE public.student_verifications
  SET
    state = v_next_state,
    id_front_path = v_eff_front,
    id_back_path = COALESCE(p_id_back_path, id_back_path),
    selfie_path = v_eff_selfie,
    template_id = COALESCE(p_template_id, template_id),
    template_matched = COALESCE(p_template_matched, template_matched),
    extracted_fields = COALESCE(p_extracted_fields, extracted_fields),
    ocr_confidence = COALESCE(p_ocr_confidence, ocr_confidence),
    ocr_warnings = COALESCE(p_ocr_warnings, ocr_warnings),
    face_result = COALESCE(p_face_result, face_result),
    face_confidence = COALESCE(p_face_confidence, face_confidence),
    liveness_passed = COALESCE(p_liveness_passed, liveness_passed),
    liveness_challenges = COALESCE(p_liveness_challenges, liveness_challenges),
    retry_count = v_retries,
    failure_reason = COALESCE(p_failure_reason, failure_reason),
    consent_accepted_at = CASE WHEN p_consent_accepted AND consent_accepted_at IS NULL THEN v_now ELSE consent_accepted_at END,
    evidence_expires_at = CASE
      WHEN v_next_state = 'manual_review' THEN v_now + interval '14 days'
      ELSE COALESCE(evidence_expires_at, v_now + interval '2 days')
    END,
    updated_at = v_now
  WHERE user_id = v_uid
  RETURNING * INTO v_existing;

  UPDATE public.profiles
  SET
    identity_verification_state = v_next_state,
    biometric_consent_at = COALESCE(biometric_consent_at, v_existing.consent_accepted_at),
    updated_at = v_now
  WHERE id = v_uid;

  INSERT INTO public.verification_audit_logs (
    actor_id, student_user_id, verification_id, event_type, previous_state, next_state, details
  )
  VALUES (
    v_uid,
    v_uid,
    v_existing.id,
    'student_step_recorded',
    COALESCE(p_state, ''),
    v_next_state,
    jsonb_build_object(
      'ocr_confidence', v_existing.ocr_confidence,
      'face_result', v_existing.face_result,
      'face_confidence', v_existing.face_confidence,
      'liveness_passed', v_existing.liveness_passed,
      'retry_count', v_existing.retry_count,
      'failure_reason', v_existing.failure_reason
    )
  );

  RETURN to_jsonb(v_existing);
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_student_profile(
  p_full_name text,
  p_university_name text,
  p_admission_number text,
  p_department text,
  p_date_of_birth date,
  p_id_validity_period text DEFAULT '',
  p_year_of_study text DEFAULT '1st Year',
  p_bio text DEFAULT '',
  p_looking_for text[] DEFAULT ARRAY['Projects', 'Study Buddy']
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ver public.student_verifications%rowtype;
  v_norm_adm text;
  v_dup_exists boolean;
  v_final_state text;
  v_first_name text;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  IF COALESCE(trim(p_full_name), '') = '' THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;
  IF p_date_of_birth IS NULL OR p_date_of_birth > (current_date - interval '18 years')::date THEN
    RAISE EXCEPTION 'Students must be at least 18 years old to join duora';
  END IF;

  v_norm_adm := upper(regexp_replace(trim(COALESCE(p_admission_number, '')), '[^A-Za-z0-9]', '', 'g'));
  IF length(v_norm_adm) < 4 THEN
    RAISE EXCEPTION 'Please enter a valid MGU admission number';
  END IF;

  IF lower(COALESCE(p_university_name, '')) NOT SIMILAR TO '%(mahatma gandhi|mgu|m\.g\.? university)%' THEN
    RAISE EXCEPTION 'Initial onboarding is restricted to Mahatma Gandhi University, Kerala students';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.admission_number_normalized = v_norm_adm
      AND p.id <> v_uid
      AND p.account_status <> 'deleted'
  ) INTO v_dup_exists;

  SELECT * INTO v_ver FROM public.student_verifications WHERE user_id = v_uid;

  IF v_dup_exists THEN
    INSERT INTO public.verification_audit_logs (
      actor_id, student_user_id, verification_id, event_type, previous_state, next_state, details
    ) VALUES (
      v_uid, v_uid, v_ver.id, 'duplicate_admission_blocked',
      COALESCE(v_ver.state, 'not_started'), COALESCE(v_ver.state, 'not_started'),
      jsonb_build_object('admission_number_normalized', v_norm_adm)
    );
    RAISE EXCEPTION 'This MGU admission number is already registered with another active duora account. Please use your original Google sign-in or contact support for account recovery.';
  END IF;

  IF v_ver.id IS NULL
     OR COALESCE(v_ver.id_front_path, '') = ''
     OR COALESCE(v_ver.selfie_path, '') = '' THEN
    RAISE EXCEPTION 'Please upload your College ID and complete face verification first';
  END IF;

  -- Preserve already-approved status if updating details; otherwise require server_face_verified = true for auto-approval (prevents client score spoofing)
  IF v_ver.state = 'approved' THEN
    v_final_state := 'approved';
  ELSIF v_ver.server_face_verified = true
     AND v_ver.state = 'automatic_verification_passed'
     AND v_ver.liveness_passed = true
     AND v_ver.face_result = 'passed'
     AND COALESCE(v_ver.face_confidence, 0) >= 0.55
     AND COALESCE(v_ver.ocr_confidence, 0) >= 0.45
     AND COALESCE(v_ver.template_matched, false) = true THEN
    v_final_state := 'approved';
  ELSE
    v_final_state := 'manual_review';
  END IF;

  v_first_name := split_part(trim(p_full_name), ' ', 1);

  PERFORM set_config('app.allow_verification_write', 'true', true);

  INSERT INTO public.profiles (
    id, display_name, full_name, date_of_birth,
    student_school, department, year_of_study,
    admission_number_display, admission_number_normalized,
    id_validity_end, bio, looking_for,
    active_mode, student_verified, verification_status,
    identity_verification_state, onboarding_completed, updated_at
  )
  VALUES (
    v_uid, v_first_name, trim(p_full_name), p_date_of_birth,
    'Mahatma Gandhi University', trim(p_department), trim(COALESCE(NULLIF(p_year_of_study, ''), '1st Year')),
    trim(p_admission_number), v_norm_adm,
    trim(COALESCE(p_id_validity_period, '')), trim(COALESCE(p_bio, '')), COALESCE(p_looking_for, ARRAY['Projects', 'Study Buddy']),
    'bff', (v_final_state = 'approved'),
    CASE WHEN v_final_state = 'approved' THEN 'id_verified' ELSE 'pending' END,
    v_final_state, true, v_now
  )
  ON CONFLICT (id) DO UPDATE SET
    display_name = excluded.display_name,
    full_name = excluded.full_name,
    date_of_birth = excluded.date_of_birth,
    student_school = excluded.student_school,
    department = excluded.department,
    year_of_study = excluded.year_of_study,
    admission_number_display = excluded.admission_number_display,
    admission_number_normalized = excluded.admission_number_normalized,
    id_validity_end = excluded.id_validity_end,
    bio = CASE WHEN excluded.bio <> '' THEN excluded.bio ELSE public.profiles.bio END,
    looking_for = excluded.looking_for,
    student_verified = excluded.student_verified,
    verification_status = excluded.verification_status,
    identity_verification_state = excluded.identity_verification_state,
    onboarding_completed = true,
    updated_at = v_now;

  INSERT INTO public.user_settings (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.preferences (user_id, relationship_intentions)
  VALUES (v_uid, COALESCE(p_looking_for, ARRAY['Projects', 'Study Buddy']))
  ON CONFLICT (user_id) DO UPDATE SET relationship_intentions = excluded.relationship_intentions;

  UPDATE public.student_verifications
  SET
    state = v_final_state,
    confirmed_fields = jsonb_build_object(
      'full_name', trim(p_full_name),
      'university_name', 'Mahatma Gandhi University',
      'admission_number', trim(p_admission_number),
      'admission_number_normalized', v_norm_adm,
      'department', trim(p_department),
      'date_of_birth', p_date_of_birth::text,
      'id_validity_period', trim(COALESCE(p_id_validity_period, ''))
    ),
    evidence_expires_at = CASE
      WHEN v_final_state = 'approved' THEN v_now
      ELSE v_now + interval '14 days'
    END,
    updated_at = v_now
  WHERE id = v_ver.id;

  INSERT INTO public.verification_audit_logs (
    actor_id, student_user_id, verification_id, event_type, previous_state, next_state, details
  ) VALUES (
    v_uid, v_uid, v_ver.id, 'profile_confirmed', COALESCE(v_ver.state, 'not_started'), v_final_state,
    jsonb_build_object('department', trim(p_department), 'auto_approved', v_final_state = 'approved')
  );

  RETURN jsonb_build_object(
    'state', v_final_state,
    'approved', (v_final_state = 'approved'),
    'id_front_path', v_ver.id_front_path,
    'id_back_path', v_ver.id_back_path,
    'selfie_path', v_ver.selfie_path
  );
END;
$$;

-- 4. Also require active status on caller in respond_to_connection_request & extend admin_update_config
CREATE OR REPLACE FUNCTION public.respond_to_connection_request(p_like_id uuid, p_decision text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_req public.likes%rowtype;
  v_me public.profiles%rowtype;
  v_sender public.profiles%rowtype;
  v_u1 uuid;
  v_u2 uuid;
  v_match_id uuid;
  v_conv_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_decision NOT IN ('accept', 'decline') THEN
    RAISE EXCEPTION 'Invalid decision: %', p_decision;
  END IF;

  SELECT * INTO v_req
  FROM public.likes
  WHERE id = p_like_id AND receiver_id = v_uid AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Connection request not found';
  END IF;

  IF p_decision = 'decline' THEN
    UPDATE public.likes SET status = 'declined' WHERE id = p_like_id;
    RETURN jsonb_build_object('decision', 'declined', 'matched', false);
  END IF;

  IF private.is_blocked(v_uid, v_req.sender_id) THEN
    RAISE EXCEPTION 'User is blocked';
  END IF;

  SELECT * INTO v_me FROM public.profiles WHERE id = v_uid AND account_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Your account is currently restricted';
  END IF;

  SELECT * INTO v_sender FROM public.profiles WHERE id = v_req.sender_id AND account_status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not available';
  END IF;

  IF COALESCE(v_me.student_verified, false) = false
     OR COALESCE(v_me.identity_verification_state, 'not_started') <> 'approved'
     OR COALESCE(v_sender.student_verified, false) = false
     OR COALESCE(v_sender.identity_verification_state, 'not_started') <> 'approved'
     OR lower(trim(v_me.student_school)) <> lower(trim(v_sender.student_school)) THEN
    RAISE EXCEPTION 'Only approved verified students from the same university can connect';
  END IF;

  UPDATE public.likes SET status = 'accepted' WHERE id = p_like_id;
  UPDATE public.likes SET status = 'accepted' WHERE sender_id = v_uid AND receiver_id = v_req.sender_id;

  v_u1 := LEAST(v_uid, v_req.sender_id);
  v_u2 := GREATEST(v_uid, v_req.sender_id);

  INSERT INTO public.matches (user1_id, user2_id, status, first_mover_id, matched_via, expires_at)
  VALUES (v_u1, v_u2, 'active', NULL, 'request', NULL)
  ON CONFLICT (user1_id, user2_id) DO UPDATE
    SET status = 'active', expires_at = NULL
  RETURNING id INTO v_match_id;

  INSERT INTO public.conversations (match_id, status)
  VALUES (v_match_id, 'open')
  ON CONFLICT (match_id) DO UPDATE SET status = 'open'
  RETURNING id INTO v_conv_id;

  INSERT INTO public.notifications (user_id, type, payload)
  VALUES (
    v_req.sender_id,
    'new_connection',
    jsonb_build_object('match_id', v_match_id, 'conversation_id', v_conv_id, 'peer_id', v_uid, 'peer_name', v_me.display_name)
  );

  RETURN jsonb_build_object(
    'decision', 'accepted',
    'matched', true,
    'match_id', v_match_id,
    'conversation_id', v_conv_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_config(p_key text, p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN RAISE EXCEPTION 'Admin privileges required'; END IF;
  IF p_key NOT IN ('conversation_rules', 'ranking_weights', 'global_chat_rate_limits') THEN
    RAISE EXCEPTION 'Unsupported config key';
  END IF;

  INSERT INTO public.platform_config (key, value, updated_at)
  VALUES (p_key, p_value, now())
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now();

  INSERT INTO public.audit_logs (actor_id, action, target_table, target_id, metadata)
  VALUES (v_uid, 'update_platform_config', 'platform_config', p_key, jsonb_build_object('value', p_value));

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5. Add covering indexes for all 16 unindexed foreign keys
CREATE INDEX IF NOT EXISTS global_pinned_items_admin_id_idx ON public.global_pinned_items (admin_id);
CREATE INDEX IF NOT EXISTS global_reactions_user_id_idx ON public.global_reactions (user_id);
CREATE INDEX IF NOT EXISTS global_reports_reporter_id_idx ON public.global_reports (reporter_id);
CREATE INDEX IF NOT EXISTS global_reports_resolved_by_idx ON public.global_reports (resolved_by);
CREATE INDEX IF NOT EXISTS global_user_bans_admin_id_idx ON public.global_user_bans (admin_id);
CREATE INDEX IF NOT EXISTS global_user_bans_revoked_by_idx ON public.global_user_bans (revoked_by);
CREATE INDEX IF NOT EXISTS global_user_mutes_admin_id_idx ON public.global_user_mutes (admin_id);
CREATE INDEX IF NOT EXISTS id_card_templates_approved_by_idx ON public.id_card_templates (approved_by);
CREATE INDEX IF NOT EXISTS id_card_templates_created_by_idx ON public.id_card_templates (created_by);
CREATE INDEX IF NOT EXISTS id_card_templates_department_id_idx ON public.id_card_templates (department_id);
CREATE INDEX IF NOT EXISTS saved_profiles_saved_user_id_idx ON public.saved_profiles (saved_user_id);
CREATE INDEX IF NOT EXISTS student_verifications_reviewed_by_idx ON public.student_verifications (reviewed_by);
CREATE INDEX IF NOT EXISTS student_verifications_template_id_idx ON public.student_verifications (template_id);
CREATE INDEX IF NOT EXISTS verification_audit_logs_actor_id_idx ON public.verification_audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS verification_audit_logs_student_user_id_idx ON public.verification_audit_logs (student_user_id);
CREATE INDEX IF NOT EXISTS verification_audit_logs_verification_id_idx ON public.verification_audit_logs (verification_id);

-- 6. Split FOR ALL policies into INSERT/UPDATE/DELETE to resolve multiple_permissive_policies warnings
DROP POLICY IF EXISTS bff_rsvps_manage_own ON public.bff_plan_rsvps;
CREATE POLICY bff_rsvps_insert_own ON public.bff_plan_rsvps FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY bff_rsvps_update_own ON public.bff_plan_rsvps FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY bff_rsvps_delete_own ON public.bff_plan_rsvps FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS global_bans_modify ON public.global_user_bans;
CREATE POLICY global_bans_insert ON public.global_user_bans FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY global_bans_update ON public.global_user_bans FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY global_bans_delete ON public.global_user_bans FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS global_mutes_modify ON public.global_user_mutes;
CREATE POLICY global_mutes_insert ON public.global_user_mutes FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY global_mutes_update ON public.global_user_mutes FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY global_mutes_delete ON public.global_user_mutes FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS id_card_templates_admin_all ON public.id_card_templates;
CREATE POLICY id_card_templates_admin_insert ON public.id_card_templates FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY id_card_templates_admin_update ON public.id_card_templates FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY id_card_templates_admin_delete ON public.id_card_templates FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS university_departments_admin_all ON public.university_departments;
CREATE POLICY university_departments_admin_insert ON public.university_departments FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY university_departments_admin_update ON public.university_departments FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY university_departments_admin_delete ON public.university_departments FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS interests_admin_write ON public.interests;
DROP POLICY IF EXISTS interests_admin_insert ON public.interests;
DROP POLICY IF EXISTS interests_admin_update ON public.interests;
DROP POLICY IF EXISTS interests_admin_delete ON public.interests;
CREATE POLICY interests_admin_insert ON public.interests FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY interests_admin_update ON public.interests FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY interests_admin_delete ON public.interests FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS platform_config_admin_write ON public.platform_config;
DROP POLICY IF EXISTS platform_config_admin_insert ON public.platform_config;
DROP POLICY IF EXISTS platform_config_admin_update ON public.platform_config;
DROP POLICY IF EXISTS platform_config_admin_delete ON public.platform_config;
CREATE POLICY platform_config_admin_insert ON public.platform_config FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY platform_config_admin_update ON public.platform_config FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY platform_config_admin_delete ON public.platform_config FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS subscription_plans_admin_write ON public.subscription_plans;
DROP POLICY IF EXISTS subscription_plans_admin_insert ON public.subscription_plans;
DROP POLICY IF EXISTS subscription_plans_admin_update ON public.subscription_plans;
DROP POLICY IF EXISTS subscription_plans_admin_delete ON public.subscription_plans;
CREATE POLICY subscription_plans_admin_insert ON public.subscription_plans FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY subscription_plans_admin_update ON public.subscription_plans FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY subscription_plans_admin_delete ON public.subscription_plans FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS user_interests_write ON public.user_interests;
DROP POLICY IF EXISTS user_interests_insert ON public.user_interests;
DROP POLICY IF EXISTS user_interests_update ON public.user_interests;
DROP POLICY IF EXISTS user_interests_delete ON public.user_interests;
CREATE POLICY user_interests_insert ON public.user_interests FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY user_interests_update ON public.user_interests FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY user_interests_delete ON public.user_interests FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- 7. Revoke EXECUTE from PUBLIC & anon across all public/private functions; restrict internal triggers/cron/legacy billing from authenticated
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon', r.nspname, r.proname, r.args);
  END LOOP;

  -- Trigger, cron, and deprecated billing functions must NOT be callable directly by authenticated users
  REVOKE EXECUTE ON FUNCTION
    public.cleanup_expired_global_messages(),
    public.expire_overdue_matches(),
    public.enforce_global_message_rules(),
    public.notify_global_chat_insert(),
    public.notify_global_pinned_insert(),
    public.protect_profile_verification_fields(),
    public.verify_purchase(text, text, text),
    private.on_profile_created(),
    private.touch_updated_at()
  FROM authenticated;

  -- Grant authenticated EXECUTE only on legitimate user/admin RPCs and RLS predicates
  GRANT EXECUTE ON FUNCTION
    private.can_access_global_chat(),
    private.has_premium(uuid),
    private.is_admin(),
    private.is_blocked(uuid, uuid),
    private.is_global_chat_muted(),
    private.is_matched(uuid, uuid),
    public.activate_spotlight(integer),
    public.admin_ban_global_user(uuid, text, integer, text),
    public.admin_get_global_chat_moderation(),
    public.admin_manage_ocr_template(uuid, text, jsonb, boolean),
    public.admin_moderate_photo(uuid, text),
    public.admin_mute_global_user(uuid, integer, text),
    public.admin_pin_global_message(uuid),
    public.admin_publish_global_announcement(text, text, boolean),
    public.admin_resolve_global_report(uuid, text, boolean),
    public.admin_resolve_report(uuid, text, text, boolean),
    public.admin_review_student_verification(uuid, text, text),
    public.admin_review_verification(uuid, boolean, text),
    public.admin_set_account_status(uuid, text, uuid, text),
    public.admin_unban_global_user(uuid),
    public.admin_unpin_global_message(uuid),
    public.admin_update_config(text, jsonb),
    public.admin_update_plan_price(text, integer),
    public.answer_question_game(uuid, text),
    public.backtrack_last_pass(uuid),
    public.clear_travel_mode(),
    public.confirm_student_profile(text, text, text, text, date, text, text, text, text[]),
    public.delete_own_global_message(uuid),
    public.edit_chat_message(uuid, text),
    public.extend_match(uuid),
    public.get_admin_overview(),
    public.get_discovery_feed(integer, integer, text),
    public.get_global_chat_feed(timestamptz, integer),
    public.get_incoming_likes(integer),
    public.get_likes_sent(integer),
    public.get_peer_profiles_summary(uuid[]),
    public.get_profile_insights(),
    public.get_saved_profiles(),
    public.get_student_by_qr(uuid),
    public.mark_conversation_read(uuid),
    public.mark_verification_evidence_deleted(uuid),
    public.react_to_message(uuid, text),
    public.record_security_event(text, text, text),
    public.record_student_verification_step(text, text, text, text, uuid, boolean, jsonb, numeric, text[], text, numeric, boolean, jsonb, text, boolean),
    public.record_swipe(uuid, text, text, text),
    public.rematch_expired_match(uuid),
    public.report_global_message(uuid, text, text),
    public.request_account_deletion(text),
    public.request_phone_number_recovery(text, text, text),
    public.respond_to_connection_request(uuid, text),
    public.restore_purchases(),
    public.send_chat_message(uuid, text, text, jsonb),
    public.send_global_message(text, uuid),
    public.set_security_pin_hash(text, boolean, boolean),
    public.submit_student_verification(text, text),
    public.toggle_global_reaction(uuid, text),
    public.toggle_saved_profile(uuid),
    public.unmatch_user(uuid, boolean),
    public.unsend_chat_message(uuid),
    public.update_my_location(double precision, double precision, text, boolean, integer),
    public.verify_campus_email(text, text),
    public.vote_chat_poll(uuid, integer)
  TO authenticated;
END;
$$;
