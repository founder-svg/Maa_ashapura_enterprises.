-- Fix: digest() text overload + create_staff_request RPC (insert via definer).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.get_staff_request(p_id UUID, p_token TEXT)
RETURNS TABLE (
  id UUID, kind TEXT, first_name TEXT, last_name TEXT, email TEXT, phone TEXT,
  role_label TEXT, account_type TEXT, sales_agent_id TEXT, status TEXT, expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, extensions
AS $$
BEGIN
  RETURN QUERY
  SELECT r.id, r.kind, r.first_name, r.last_name, r.email, r.phone,
         r.role_label, r.account_type, r.sales_agent_id, r.status, r.expires_at
  FROM public.staff_requests r
  WHERE r.id = p_id
    AND r.token_hash = encode(digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    AND r.expires_at > now();
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_staff_request(p_id UUID, p_token TEXT, p_decision TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  v_row public.staff_requests%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('approve', 'reject') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Invalid decision.');
  END IF;
  SELECT * INTO v_row FROM public.staff_requests r
  WHERE r.id = p_id AND r.token_hash = encode(digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'This approval link is invalid.');
  END IF;
  IF v_row.expires_at <= now() THEN
    UPDATE public.staff_requests SET status = 'expired' WHERE id = p_id AND status = 'pending';
    RETURN jsonb_build_object('ok', false, 'message', 'This approval link has expired. Please ask the applicant to submit a fresh request.');
  END IF;
  IF v_row.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'This request was already ' || v_row.status || '.', 'status', v_row.status);
  END IF;
  UPDATE public.staff_requests
  SET status = CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
      decided_at = now()
  WHERE id = p_id;
  RETURN jsonb_build_object('ok', true, 'status', CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
    'kind', v_row.kind, 'email', v_row.email, 'name', trim(both ' ' from (v_row.first_name || ' ' || v_row.last_name)));
END;
$$;

CREATE OR REPLACE FUNCTION public.create_staff_request(
  p_kind TEXT, p_first_name TEXT, p_last_name TEXT, p_email TEXT, p_phone TEXT,
  p_role_label TEXT, p_account_type TEXT, p_role_type TEXT, p_allowed_platform TEXT,
  p_sales_agent_id TEXT, p_token_hash TEXT, p_expires_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public, extensions
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_kind NOT IN ('signup', 'reset') THEN
    RAISE EXCEPTION 'invalid kind';
  END IF;
  INSERT INTO public.staff_requests (
    kind, first_name, last_name, email, phone, role_label, account_type,
    role_type, allowed_platform, sales_agent_id, status, token_hash, expires_at
  ) VALUES (
    p_kind, coalesce(p_first_name, ''), coalesce(p_last_name, ''), lower(trim(p_email)), coalesce(p_phone, ''),
    coalesce(p_role_label, ''), coalesce(p_account_type, 'salesman'),
    p_role_type, p_allowed_platform, NULLIF(p_sales_agent_id, ''), 'pending', p_token_hash, p_expires_at
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_staff_request(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO anon, authenticated;
-- The hosted email Approve/Reject page calls these as anon (the link token is
-- the credential), so the EXECUTE grants must be explicit in this source file.
GRANT EXECUTE ON FUNCTION public.get_staff_request(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decide_staff_request(UUID, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
