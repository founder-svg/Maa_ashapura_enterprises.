-- ============================================================================
-- Maa Ashapura Enterprises — Staff approval requests (email Approve/Reject flow)
-- Replaces the Boss-OTP relay: a signup/reset request is stored pending, the
-- proprietor receives an email with signed links, and the decision is made
-- on the hosted approval page (RPC validates the hashed token; the Express
-- server endpoint performs account provisioning with the service role).
-- Idempotent — safe to re-run. No existing data touched.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.staff_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('signup', 'reset')),
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role_label TEXT NOT NULL DEFAULT '',
  account_type TEXT NOT NULL DEFAULT 'salesman',
  role_type TEXT DEFAULT 'SALESMAN',
  allowed_platform TEXT DEFAULT 'SALESMAN_APK',
  sales_agent_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staff_requests_email ON public.staff_requests (email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_requests_status ON public.staff_requests (status, expires_at);

ALTER TABLE public.staff_requests ENABLE ROW LEVEL SECURITY;

-- Anon/staff may only CREATE pending requests (no direct reads/writes —
-- reads happen through the SECURITY DEFINER RPCs below or the service role).
DROP POLICY IF EXISTS "staff_requests insert pending" ON public.staff_requests;
CREATE POLICY "staff_requests insert pending" ON public.staff_requests
  FOR INSERT TO anon, authenticated
  WITH CHECK (status = 'pending');

GRANT INSERT ON public.staff_requests TO anon, authenticated;

-- Token-validated read for the approval page (returns summary ONLY on hash match).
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
    AND r.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    AND r.expires_at > now();
END;
$$;

-- Token-validated decision (used when the Express server is unreachable;
-- the server endpoint is authoritative when reachable and also provisions).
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
  WHERE r.id = p_id AND r.token_hash = encode(digest(p_token, 'sha256'), 'hex');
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

  -- Notification outbox row? Kept simple: the hosted approval page handles
  -- applicant notification (WhatsApp deep link / temp-password handover).
  RETURN jsonb_build_object('ok', true, 'status', CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
    'kind', v_row.kind, 'email', v_row.email, 'name', trim(both ' ' from (v_row.first_name || ' ' || v_row.last_name)));
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_staff_request(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decide_staff_request(UUID, TEXT, TEXT) TO anon, authenticated;

-- pgcrypto for digest()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Realtime not required (decision flow is link-driven); no publication change.
