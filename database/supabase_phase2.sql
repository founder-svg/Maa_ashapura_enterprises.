-- ============================================================================
-- Maa Ashapura Enterprises — Phase 2 SQL (tombstones, numbering claims, GPS RLS)
-- Run once in Supabase SQL Editor (idempotent — safe to re-run). No data touched.
-- ============================================================================

-- 1) Server-side deletion tombstones ------------------------------------------
-- A record deleted on one device must stay deleted on every other device,
-- even if that device was offline past the client-side 120s tombstone TTL.
CREATE TABLE IF NOT EXISTS public.deleted_records (
  collection TEXT NOT NULL,
  record_id TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (collection, record_id)
);
CREATE INDEX IF NOT EXISTS idx_deleted_records_collection_time
  ON public.deleted_records (collection, deleted_at DESC);

ALTER TABLE public.deleted_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff all deleted_records" ON public.deleted_records;
CREATE POLICY "staff all deleted_records" ON public.deleted_records
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 2) Invoice-number claims (gapless numbering race fix) ------------------------
-- The client atomically INSERTs the candidate number here at save time;
-- ON CONFLICT = another device claimed it first -> client picks the next
-- gapless number. Deleting an invoice releases its claim so the number can
-- be reused (gapless). Claims are keyed by the full formatted number.
CREATE TABLE IF NOT EXISTS public.invoice_numbers (
  invoice_number TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'invoice',
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.invoice_numbers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff all invoice_numbers" ON public.invoice_numbers;
CREATE POLICY "staff all invoice_numbers" ON public.invoice_numbers
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Backfill claims for numbers already in use (from the JSONB sync store) so
-- the table starts consistent with existing bills/purchases.
INSERT INTO public.invoice_numbers (invoice_number, kind)
SELECT DISTINCT
  elem->>'invoiceNumber',
  'invoice'
FROM public.lpg_crm_sync s,
     LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.payload) = 'array' THEN s.payload ELSE '[]'::jsonb END) elem
WHERE s.id = 'mae_invoices'
  AND elem->>'invoiceNumber' IS NOT NULL
  AND COALESCE(elem->>'status', '') <> 'Cancelled'
ON CONFLICT (invoice_number) DO NOTHING;

INSERT INTO public.invoice_numbers (invoice_number, kind)
SELECT DISTINCT
  elem->>'purchaseNumber',
  'purchase'
FROM public.lpg_crm_sync s,
     LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.payload) = 'array' THEN s.payload ELSE '[]'::jsonb END) elem
WHERE s.id = 'mae_purchases'
  AND elem->>'purchaseNumber' IS NOT NULL
  AND COALESCE(elem->>'status', '') <> 'Cancelled'
ON CONFLICT (invoice_number) DO NOTHING;

-- 3) GPS RLS fix (from supabase_gps_rls_fix.sql) --------------------------------
DROP POLICY IF EXISTS "pings insert own or boss" ON public.sales_pings;
DROP POLICY IF EXISTS "pings insert staff" ON public.sales_pings;
CREATE POLICY "pings insert staff" ON public.sales_pings
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "pings select own or boss" ON public.sales_pings;
DROP POLICY IF EXISTS "pings select staff" ON public.sales_pings;
CREATE POLICY "pings select staff" ON public.sales_pings
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow all operations on sales_team" ON public.sales_team;
DROP POLICY IF EXISTS "staff all sales_team" ON public.sales_team;
CREATE POLICY "staff all sales_team" ON public.sales_team
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4) Realtime publications --------------------------------------------------------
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

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.deleted_records;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
