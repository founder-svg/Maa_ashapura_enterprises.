-- ============================================================================
-- Maa Ashapura Enterprises — Boss Email OTP + Login Directory Fix
-- Idempotent & additive: restores server-backed 6-digit Boss OTP challenges,
-- atomic OTP verification + crm_users provisioning, single-user login lookup,
-- and multi-device mail relay config sync. Zero client data modified/deleted.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Add Boss OTP columns to staff_requests ----------------------------------
ALTER TABLE public.staff_requests ADD COLUMN IF NOT EXISTS otp_code TEXT;
ALTER TABLE public.staff_requests ADD COLUMN IF NOT EXISTS otp_attempts INTEGER NOT NULL DEFAULT 0;

-- Ensure ONLY authenticated Boss users can SELECT pending requests/OTPs
DROP POLICY IF EXISTS "staff_requests boss select" ON public.staff_requests;
CREATE POLICY "staff_requests boss select" ON public.staff_requests
  FOR SELECT TO authenticated
  USING (public.auth_account_type() = 'boss');

-- Allow Boss to approve/reject directly in Settings if needed
DROP POLICY IF EXISTS "staff_requests boss update" ON public.staff_requests;
CREATE POLICY "staff_requests boss update" ON public.staff_requests
  FOR UPDATE TO authenticated
  USING (public.auth_account_type() = 'boss')
  WITH CHECK (public.auth_account_type() = 'boss');

-- Ensure Realtime carries new OTP requests to Boss CRM immediately
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_requests;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2) Create / replace Boss OTP request RPC -----------------------------------
CREATE OR REPLACE FUNCTION public.create_otp_request(
  p_kind TEXT,
  p_first_name TEXT,
  p_last_name TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_role_label TEXT,
  p_account_type TEXT,
  p_role_type TEXT,
  p_allowed_platform TEXT,
  p_sales_agent_id TEXT,
  p_token_hash TEXT,
  p_otp_code TEXT,
  p_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  v_email TEXT := lower(trim(coalesce(p_email, '')));
  v_id UUID;
  v_code TEXT;
  v_hash TEXT;
  v_recent INTEGER;
BEGIN
  IF p_kind NOT IN ('signup', 'reset') THEN
    RAISE EXCEPTION 'Invalid request kind';
  END IF;
  IF v_email = '' OR position('@' in v_email) = 0 THEN
    RAISE EXCEPTION 'Valid email required';
  END IF;

  -- Per-email throttle: requesting a fresh challenge must not reset the
  -- 5-attempt lockout or allow an email-bombing / victim-lockout attack.
  SELECT count(*) INTO v_recent
  FROM public.staff_requests
  WHERE lower(email) = v_email AND created_at > now() - interval '15 minutes';
  IF v_recent >= 8 THEN
    RAISE EXCEPTION 'Too many OTP requests for this email. Please wait a few minutes.';
  END IF;

  -- SECURITY: the OTP and its hash are generated here, never accepted from
  -- the caller. p_otp_code / p_token_hash are kept only for signature
  -- compatibility with older clients and are deliberately ignored.
  v_code := lpad((floor(random() * 900000)::integer + 100000)::text, 6, '0');
  v_hash := encode(digest(convert_to(v_email || ':' || v_code, 'UTF8'), 'sha256'), 'hex');

  UPDATE public.staff_requests
  SET status = 'expired'
  WHERE lower(email) = v_email AND kind = p_kind AND status = 'pending';

  INSERT INTO public.staff_requests (
    kind, first_name, last_name, email, phone, role_label, account_type,
    role_type, allowed_platform, sales_agent_id, status, token_hash,
    otp_code, otp_attempts, expires_at
  ) VALUES (
    p_kind,
    coalesce(p_first_name, ''),
    coalesce(p_last_name, ''),
    v_email,
    coalesce(p_phone, ''),
    coalesce(p_role_label, ''),
    coalesce(p_account_type, 'salesman'),
    p_role_type,
    p_allowed_platform,
    NULLIF(p_sales_agent_id, ''),
    'pending',
    v_hash,
    v_code,
    0,
    coalesce(p_expires_at, now() + interval '15 minutes')
  )
  RETURNING id INTO v_id;

  -- The applicant must receive the code the server actually accepts.
  RETURN jsonb_build_object('id', v_id, 'code', v_code);
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_otp_request(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO anon, authenticated;

-- 3) Non-consuming OTP check (used cleanly before consuming on save) ----------
CREATE OR REPLACE FUNCTION public.check_staff_otp(
  p_email TEXT,
  p_otp TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  v_email TEXT := lower(trim(coalesce(p_email, '')));
  v_clean_otp TEXT := regexp_replace(coalesce(p_otp, ''), '\D', '', 'g');
  v_hash TEXT;
  v_row public.staff_requests%ROWTYPE;
BEGIN
  IF v_email = '' OR length(v_clean_otp) <> 6 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Enter a valid 6-digit OTP.');
  END IF;

  SELECT * INTO v_row
  FROM public.staff_requests
  WHERE lower(email) = v_email AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'No pending OTP request found. Tap Resend OTP.');
  END IF;

  IF v_row.expires_at <= now() THEN
    UPDATE public.staff_requests SET status = 'expired' WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'message', 'OTP expired (15-minute limit). Please request a new OTP.');
  END IF;

  IF coalesce(v_row.otp_attempts, 0) >= 5 THEN
    UPDATE public.staff_requests SET status = 'expired' WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'message', 'Too many wrong OTP attempts. Please request a fresh OTP.');
  END IF;

  v_hash := encode(digest(convert_to(v_email || ':' || v_clean_otp, 'UTF8'), 'sha256'), 'hex');
  -- Verify the stored hash only: otp_code exists solely so the boss can
  -- display/share the code, never as an alternative credential.
  IF v_row.token_hash <> v_hash THEN
    UPDATE public.staff_requests
    SET otp_attempts = coalesce(otp_attempts, 0) + 1,
        status = CASE WHEN coalesce(otp_attempts, 0) + 1 >= 5 THEN 'expired' ELSE status END
    WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'message', 'Invalid 6-digit Boss Approval OTP.');
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_row.id, 'kind', v_row.kind);
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_staff_otp(TEXT, TEXT) TO anon, authenticated;

-- 4) Atomic OTP verification + crm_users directory activation/reset ----------
CREATE OR REPLACE FUNCTION public.complete_otp_request(
  p_email TEXT,
  p_otp TEXT,
  p_kind TEXT,
  p_password_hash TEXT,
  p_first_name TEXT DEFAULT '',
  p_last_name TEXT DEFAULT '',
  p_phone TEXT DEFAULT '',
  p_role_label TEXT DEFAULT 'Field Salesman (Android APK)',
  p_account_type TEXT DEFAULT 'salesman',
  p_sales_agent_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  v_email TEXT := lower(trim(coalesce(p_email, '')));
  v_clean_otp TEXT := regexp_replace(coalesce(p_otp, ''), '\D', '', 'g');
  v_hash TEXT;
  v_row public.staff_requests%ROWTYPE;
  v_existing public.crm_users%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_safe_type TEXT;
  v_safe_role TEXT;
  v_uid TEXT;
  v_full_name TEXT;
BEGIN
  IF v_email = '' OR length(v_clean_otp) <> 6 OR coalesce(p_password_hash, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Email, 6-digit OTP, and password hash are required.');
  END IF;

  SELECT * INTO v_row
  FROM public.staff_requests
  WHERE lower(email) = v_email
    AND status = 'pending'
    AND (p_kind IS NULL OR kind = p_kind)
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'No active OTP challenge found. Request a new OTP.');
  END IF;

  IF v_row.expires_at <= now() THEN
    UPDATE public.staff_requests SET status = 'expired' WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'message', 'OTP expired. Request a new OTP.');
  END IF;

  IF coalesce(v_row.otp_attempts, 0) >= 5 THEN
    UPDATE public.staff_requests SET status = 'expired' WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'message', 'Too many wrong OTP attempts. Request a fresh OTP.');
  END IF;

  v_hash := encode(digest(convert_to(v_email || ':' || v_clean_otp, 'UTF8'), 'sha256'), 'hex');
  -- Verify the stored hash only: otp_code exists solely so the boss can
  -- display/share the code, never as an alternative credential.
  IF v_row.token_hash <> v_hash THEN
    UPDATE public.staff_requests
    SET otp_attempts = coalesce(otp_attempts, 0) + 1,
        status = CASE WHEN coalesce(otp_attempts, 0) + 1 >= 5 THEN 'expired' ELSE status END
    WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'message', 'Invalid 6-digit Boss Approval OTP.');
  END IF;

  UPDATE public.staff_requests
  SET status = 'approved', decided_at = now()
  WHERE id = v_row.id;

  SELECT * INTO v_existing FROM public.crm_users WHERE lower(email) = v_email LIMIT 1;

  IF FOUND THEN
    v_uid := v_existing.id;
    UPDATE public.crm_users
    SET password = p_password_hash,
        is_active = true,
        updated_at = now()
    WHERE id = v_existing.id;

    RETURN jsonb_build_object(
      'ok', true,
      'id', v_existing.id,
      'email', v_email,
      'account_type', v_existing.account_type,
      'role', v_existing.role,
      'name', v_existing.name,
      'first_name', v_existing.first_name,
      'last_name', v_existing.last_name,
      'phone', v_existing.phone,
      'sales_agent_id', v_existing.sales_agent_id
    );
  END IF;

  -- Prevent self-escalation to boss unless email is one of the official boss emails;
  -- preserve existing role/agent_id from profiles if user resets password via OTP
  SELECT * INTO v_profile FROM public.profiles WHERE lower(email) = v_email LIMIT 1;

  IF v_email IN ('info@maaashapuraentrprises.online', 'maaashapura.gogas@gmail.com') THEN
    v_safe_type := 'boss';
    v_safe_role := 'Boss / Proprietor (Full Access)';
  ELSIF v_profile.id IS NOT NULL AND v_profile.account_type IN ('boss', 'billing', 'godown', 'salesman', 'accountant') THEN
    v_safe_type := v_profile.account_type;
    v_safe_role := coalesce(NULLIF(v_profile.role, ''), NULLIF(v_row.role_label, ''), p_role_label, 'Field Salesman (Android APK)');
  ELSIF coalesce(NULLIF(v_row.account_type, ''), p_account_type) IN ('billing', 'godown', 'salesman', 'accountant') THEN
    v_safe_type := coalesce(NULLIF(v_row.account_type, ''), p_account_type);
    v_safe_role := coalesce(NULLIF(v_row.role_label, ''), p_role_label, 'Field Salesman (Android APK)');
  ELSE
    v_safe_type := 'salesman';
    v_safe_role := coalesce(NULLIF(v_row.role_label, ''), p_role_label, 'Field Salesman (Android APK)');
  END IF;

  v_uid := coalesce(v_profile.id::text, 'usr-' || extract(epoch from now())::bigint::text);
  v_full_name := NULLIF(trim(both ' ' from (coalesce(NULLIF(p_first_name, ''), NULLIF(v_profile.first_name, ''), v_row.first_name, '') || ' ' || coalesce(NULLIF(p_last_name, ''), NULLIF(v_profile.last_name, ''), v_row.last_name, ''))), '');

  INSERT INTO public.crm_users (
    id, email, password, first_name, last_name, name, phone,
    role, account_type, sales_agent_id, approved_by_email, is_active, created_at, updated_at
  ) VALUES (
    v_uid,
    v_email,
    p_password_hash,
    coalesce(NULLIF(p_first_name, ''), NULLIF(v_profile.first_name, ''), v_row.first_name, ''),
    coalesce(NULLIF(p_last_name, ''), NULLIF(v_profile.last_name, ''), v_row.last_name, ''),
    coalesce(NULLIF(v_profile.name, ''), v_full_name, v_email),
    coalesce(NULLIF(p_phone, ''), NULLIF(v_profile.phone, ''), v_row.phone, ''),
    v_safe_role,
    v_safe_type,
    coalesce(NULLIF(p_sales_agent_id, ''), NULLIF(v_profile.sales_agent_id, ''), v_row.sales_agent_id),
    'info@maaashapuraentrprises.online',
    true,
    now(),
    now()
  )
  ON CONFLICT (email) DO UPDATE SET
    password = EXCLUDED.password,
    is_active = true,
    updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_uid,
    'email', v_email,
    'account_type', v_safe_type,
    'role', v_safe_role,
    'name', coalesce(NULLIF(v_profile.name, ''), v_full_name, v_email),
    'first_name', coalesce(NULLIF(p_first_name, ''), NULLIF(v_profile.first_name, ''), v_row.first_name, ''),
    'last_name', coalesce(NULLIF(p_last_name, ''), NULLIF(v_profile.last_name, ''), v_row.last_name, ''),
    'phone', coalesce(NULLIF(p_phone, ''), NULLIF(v_profile.phone, ''), v_row.phone, ''),
    'sales_agent_id', coalesce(NULLIF(p_sales_agent_id, ''), NULLIF(v_profile.sales_agent_id, ''), v_row.sales_agent_id)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_otp_request(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 5) Single-email targeted login lookup (no enumeration, fixes anon login) ---
CREATE OR REPLACE FUNCTION public.lookup_crm_user_for_login(p_email TEXT)
RETURNS TABLE (
  id TEXT,
  email TEXT,
  password TEXT,
  first_name TEXT,
  last_name TEXT,
  name TEXT,
  phone TEXT,
  role TEXT,
  account_type TEXT,
  sales_agent_id TEXT,
  approved_by_email TEXT,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  SELECT u.id, u.email, u.password, u.first_name, u.last_name, u.name, u.phone,
         u.role, u.account_type, u.sales_agent_id, u.approved_by_email, u.is_active,
         u.created_at, u.updated_at
  FROM public.crm_users u
  WHERE lower(u.email) = lower(trim(coalesce(p_email, '')))
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.lookup_crm_user_for_login(TEXT) TO anon, authenticated;

-- 6) Multi-device Mail Relay Config RPCs (fixes anon login-screen pull + secret loss)
CREATE OR REPLACE FUNCTION public.get_mail_relay_public()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(payload, '{}'::jsonb)
  FROM public.lpg_crm_sync
  WHERE id = 'mae_email_gateway_config'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.set_mail_relay_config(
  p_gas_url TEXT,
  p_relay_secret TEXT DEFAULT ''
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in as Boss before saving shared cloud mail relay settings.';
  END IF;
  INSERT INTO public.lpg_crm_sync (id, collection_name, payload, updated_at)
  VALUES (
    'mae_email_gateway_config',
    'email_gateway_config',
    jsonb_build_object(
      'gasUrl', coalesce(trim(p_gas_url), ''),
      'relaySecret', coalesce(trim(p_relay_secret), ''),
      'updatedAt', now()
    ),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    payload = EXCLUDED.payload,
    updated_at = now();
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_mail_relay_public() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_mail_relay_config(TEXT, TEXT) TO authenticated;

-- 7) Backfill is_verified for already confirmed Supabase Auth accounts --------
UPDATE public.profiles p
SET is_verified = true
FROM auth.users u
WHERE u.id = p.id
  AND u.email_confirmed_at IS NOT NULL
  AND p.is_verified IS DISTINCT FROM true;

NOTIFY pgrst, 'reload schema';


-- Confirm auth.users after Boss OTP has been verified & approved in staff_requests
CREATE OR REPLACE FUNCTION public.confirm_otp_auth_user(
  p_email text,
  p_otp text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, auth
AS $$
DECLARE
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_otp text := regexp_replace(coalesce(p_otp, ''), '[^0-9]', '', 'g');
  v_hash text;
  v_req public.staff_requests%ROWTYPE;
  v_uid uuid;
BEGIN
  IF v_clean_email = '' OR length(v_clean_otp) <> 6 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Valid email and 6-digit OTP required.');
  END IF;

  SELECT * INTO v_req
  FROM public.staff_requests
  WHERE lower(email) = v_clean_email
    AND status IN ('pending', 'approved')
    AND coalesce(otp_attempts, 0) < 5
    AND expires_at > now() - interval '30 minutes'
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'No active Boss OTP found for this email. Request a fresh OTP.');
  END IF;

  v_hash := encode(digest(convert_to(v_clean_email || ':' || v_clean_otp, 'UTF8'), 'sha256'), 'hex');
  IF v_req.token_hash <> v_hash THEN
    -- Same 5-attempt lockout as the other OTP verifiers: this RPC must not
    -- be an unlimited oracle for the 6-digit code.
    UPDATE public.staff_requests
    SET otp_attempts = coalesce(otp_attempts, 0) + 1,
        status = CASE WHEN coalesce(otp_attempts, 0) + 1 >= 5 THEN 'expired' ELSE status END
    WHERE id = v_req.id;
    RETURN jsonb_build_object('ok', false, 'message', 'Invalid 6-digit Boss Approval OTP.');
  END IF;

  -- Consume this challenge for confirmation purposes (one confirmation only).
  UPDATE public.staff_requests SET otp_attempts = 5 WHERE id = v_req.id;

  UPDATE auth.users
  SET email_confirmed_at = COALESCE(email_confirmed_at, now())
  WHERE lower(email) = v_clean_email
  RETURNING id INTO v_uid;

  IF v_uid IS NOT NULL THEN
    UPDATE public.profiles
    SET is_verified = true,
        updated_at = now()
    WHERE id = v_uid;
  END IF;

  RETURN jsonb_build_object('ok', v_uid IS NOT NULL, 'userId', v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_otp_auth_user(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_otp_auth_user(text, text) TO anon, authenticated;

-- Backfill any existing OTP-created staff accounts left unconfirmed by mailer_autoconfirm=false
UPDATE auth.users
SET email_confirmed_at = COALESCE(email_confirmed_at, now())
WHERE email_confirmed_at IS NULL
  AND lower(email) IN (SELECT lower(email) FROM public.crm_users);

-- Do not flip is_active here: a revoked staff member must stay revoked.
UPDATE public.profiles
SET is_verified = true
WHERE is_verified = false
  AND lower(email) IN (SELECT lower(email) FROM public.crm_users);
