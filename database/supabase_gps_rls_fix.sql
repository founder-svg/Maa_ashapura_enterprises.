-- ============================================================================
-- Maa Ashapura Enterprises — GPS RLS fix (run once in Supabase SQL Editor)
-- ----------------------------------------------------------------------------
-- WHY: database/supabase_lpg_v2_setup.sql enabled RLS on sales_pings with a
-- policy that only allows INSERT when the caller's profile is 'boss' OR
-- profiles.sales_agent_id matches the ping's agent id. Salesman/demo profiles
-- ship with sales_agent_id = NULL, so every salesman GPS ping insert fails
-- with 42501 (verified live 2026-12-09). The app now self-links the profile at
-- runtime (linkOwnSalesAgentId), but run this once so the final login system
-- is correct for every salesman account regardless of profile state.
--
-- This is idempotent — safe to run more than once. It does not touch data.
-- ============================================================================

-- 1) sales_pings: any signed-in staff member may insert a ping (the trail is
--    write-only telemetry; reads stay staff-wide as before via select policy).
DROP POLICY IF EXISTS "pings insert own or boss" ON public.sales_pings;
DROP POLICY IF EXISTS "pings insert staff" ON public.sales_pings;
CREATE POLICY "pings insert staff" ON public.sales_pings
  FOR INSERT TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "pings select own or boss" ON public.sales_pings;
DROP POLICY IF EXISTS "pings select staff" ON public.sales_pings;
CREATE POLICY "pings select staff" ON public.sales_pings
  FOR SELECT TO authenticated
  USING (true);

-- 2) sales_team: ensure the permissive staff policy exists (the Phase-1
--    ready setup created it; v2 enabled RLS without re-declaring it).
DROP POLICY IF EXISTS "Allow all operations on sales_team" ON public.sales_team;
DROP POLICY IF EXISTS "staff all sales_team" ON public.sales_team;
CREATE POLICY "staff all sales_team" ON public.sales_team
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- 3) Realtime publication for the admin live map (idempotent).
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sales_pings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sales_team;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sales_visits;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.lpg_crm_sync;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
