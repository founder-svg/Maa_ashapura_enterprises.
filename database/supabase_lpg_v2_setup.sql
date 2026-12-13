-- ==============================================================================
-- MAA ASHAPURA ENTERPRISE LPG CRM — SUPABASE CANONICAL SETUP v2 (STEP 1)
-- Run AFTER database/supabase_ready_setup.sql in the Supabase SQL Editor.
-- Idempotent: safe to re-run. Adds the missing relational tables, auth-linked
-- profiles, live sales pings, storage bucket, RLS policies and Realtime.
--
-- ARCHITECTURE (modelled on Shashwat Group SAAS, hardened):
--   * Login = Supabase Auth (email + password). `profiles` (linked to
--     auth.users) carries role/account_type. `crm_users` remains only as the
--     legacy client directory during migration.
--   * Client REST sync uses lpg_crm_sync (JSONB) + crm_users/sales_team/
--     sales_visits; the relational tables below are the canonical store for
--     analytics/SQL and the Step-2+ direct-table sync.
--   * Salesman live tracking = `sales_pings` rows + Realtime (Step 2).
--   * Storage bucket `lpg-crm-documents` is PRIVATE (signed URLs only).
-- NOTE: PostgREST calls must send the signed-in user's JWT as the bearer
-- token (the client does this automatically when a Supabase session exists);
-- the anon key alone is only accepted where a policy says TO anon (none here).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- Missing relational tables (shapes mirror the client's TypeScript types)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bookings (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    booking_number VARCHAR(60) NOT NULL,
    customer_id VARCHAR(80),
    customer_name VARCHAR(255),
    hotel_name VARCHAR(255),
    customer_phone VARCHAR(30),
    customer_address TEXT,
    location_label TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    product_id VARCHAR(80),
    product_name VARCHAR(255),
    quantity INT DEFAULT 1,
    order_details TEXT,
    booking_date TEXT,
    requested_date TEXT,
    status VARCHAR(40) DEFAULT 'New',
    source VARCHAR(40) DEFAULT 'Phone',
    assigned_delivery_staff VARCHAR(150),
    converted_to_invoice_id VARCHAR(80),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS deliveries (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    delivery_number VARCHAR(60) NOT NULL,
    booking_id VARCHAR(80),
    invoice_id VARCHAR(80),
    customer_id VARCHAR(80),
    customer_name VARCHAR(255) NOT NULL,
    address TEXT,
    quantity INT DEFAULT 0,
    product_name VARCHAR(255),
    assigned_staff VARCHAR(150),
    driver_phone VARCHAR(30),
    vehicle_no VARCHAR(50),
    delivery_date TEXT,
    status VARCHAR(40) DEFAULT 'Pending',
    filled_delivered INT DEFAULT 0,
    empty_collected INT DEFAULT 0,
    payment_collected NUMERIC(14, 2) DEFAULT 0,
    payment_method VARCHAR(40) DEFAULT 'Cash',
    delivered_at TEXT,
    remarks TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    movement_date TEXT,
    product_id VARCHAR(80) NOT NULL,
    product_name VARCHAR(255),
    movement_type VARCHAR(60) NOT NULL, -- Sales Dispatch | Empty Return | Purchase Receipt | Adjustment | ...
    quantity NUMERIC(12, 2) DEFAULT 0,
    status_type VARCHAR(40) DEFAULT 'Filled',
    from_location TEXT,
    to_location TEXT,
    reference_no VARCHAR(100),
    performed_by VARCHAR(150),
    remarks TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payment_receipts (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    receipt_number VARCHAR(60) NOT NULL,
    receipt_date TEXT,
    customer_id VARCHAR(80),
    customer_name VARCHAR(255),
    amount NUMERIC(14, 2) DEFAULT 0,
    payment_mode VARCHAR(40) DEFAULT 'Cash',
    reference_no VARCHAR(150),
    invoice_id VARCHAR(80),
    invoice_number VARCHAR(100),
    empty_cylinders_returned INT DEFAULT 0,
    cylinder_product_id VARCHAR(80),
    cylinder_product_name VARCHAR(255),
    notes TEXT,
    received_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expenses (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    expense_date TEXT,
    category VARCHAR(80) NOT NULL,
    description TEXT,
    amount NUMERIC(14, 2) DEFAULT 0,
    paid_to VARCHAR(255),
    payment_mode VARCHAR(40) DEFAULT 'Cash',
    voucher_no VARCHAR(60) NOT NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id VARCHAR(100) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    actor_name VARCHAR(200),
    actor_role VARCHAR(120),
    module VARCHAR(120),
    action VARCHAR(120),
    item_title VARCHAR(255),
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tally_mapping (
    id VARCHAR(80) PRIMARY KEY DEFAULT 'default',
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Live salesman GPS pings (admin subscribes via Realtime; Step 2)
CREATE TABLE IF NOT EXISTS sales_pings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    sales_agent_id VARCHAR(80) NOT NULL,
    salesman_name VARCHAR(200),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    accuracy_meters DOUBLE PRECISION,
    area_name TEXT,
    battery_percent INT,
    pinged_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sales_pings_agent_time ON sales_pings (sales_agent_id, pinged_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings (customer_id);
CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs (actor_name, created_at DESC);

-- ------------------------------------------------------------------------------
-- Auth-linked profiles (role source of truth for Supabase Auth sessions)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    email TEXT UNIQUE NOT NULL,
    first_name VARCHAR(120) DEFAULT '',
    last_name VARCHAR(120) DEFAULT '',
    name VARCHAR(200),
    phone VARCHAR(40),
    role VARCHAR(120) DEFAULT 'Field Salesman (Android APK)',
    account_type TEXT NOT NULL DEFAULT 'salesman'
        CHECK (account_type IN ('boss', 'billing', 'godown', 'salesman', 'accountant')),
    sales_agent_id VARCHAR(80),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Auto-create a pending salesman profile for every new Supabase Auth user.
-- Promote the proprietor afterwards:
--   UPDATE profiles SET account_type='boss', role='Boss / Proprietor (Full Access)'
--   WHERE email='maaashapura.gogas@gmail.com';
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, first_name, last_name, name, phone, role, account_type, sales_agent_id)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data ->> 'firstName', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'lastName', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'fullName', NEW.email),
        COALESCE(NEW.raw_user_meta_data ->> 'phone', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'role', 'Field Salesman (Android APK)'),
        CASE
          WHEN lower(NEW.email) = 'maaashapura.gogas@gmail.com' THEN 'boss'
          WHEN NEW.raw_user_meta_data ->> 'accountType' IN ('billing','godown','salesman','accountant')
            THEN NEW.raw_user_meta_data ->> 'accountType'
          ELSE 'salesman'
        END,
        NEW.raw_user_meta_data ->> 'salesAgentId'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Role helpers (SECURITY DEFINER so policies can read profiles without recursion)
CREATE OR REPLACE FUNCTION public.auth_account_type()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT account_type FROM public.profiles WHERE id = auth.uid() AND is_active IS TRUE;
$$;

CREATE OR REPLACE FUNCTION public.auth_own_agent_id()
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT sales_agent_id FROM public.profiles WHERE id = auth.uid() AND is_active IS TRUE;
$$;

-- ------------------------------------------------------------------------------
-- Row Level Security
-- ------------------------------------------------------------------------------
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tally_mapping ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_pings ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
-- Existing Phase-2 tables (from supabase_ready_setup.sql):
ALTER TABLE lpg_crm_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE drive_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_users ENABLE ROW LEVEL SECURITY;

-- Shared business tables: any signed-in staff member (client still syncs via
-- lpg_crm_sync JSONB today; per-role tightening happens at cutover, Step 6).
DROP POLICY IF EXISTS "staff all bookings" ON bookings;
CREATE POLICY "staff all bookings" ON bookings FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all deliveries" ON deliveries;
CREATE POLICY "staff all deliveries" ON deliveries FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all movements" ON inventory_movements;
CREATE POLICY "staff all movements" ON inventory_movements FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all receipts" ON payment_receipts;
CREATE POLICY "staff all receipts" ON payment_receipts FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all expenses" ON expenses;
CREATE POLICY "staff all expenses" ON expenses FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all audit" ON audit_logs;
CREATE POLICY "staff all audit" ON audit_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all tally" ON tally_mapping;
CREATE POLICY "staff all tally" ON tally_mapping FOR ALL TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "staff all sync" ON lpg_crm_sync;
CREATE POLICY "staff all sync" ON lpg_crm_sync FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Profiles: own row read/update (never self-promote to boss), boss sees all.
DROP POLICY IF EXISTS "profiles select own or boss" ON profiles;
CREATE POLICY "profiles select own or boss" ON profiles FOR SELECT TO authenticated
    USING (id = auth.uid() OR public.auth_account_type() = 'boss');
DROP POLICY IF EXISTS "profiles insert own" ON profiles;
CREATE POLICY "profiles insert own" ON profiles FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS "profiles update own or boss" ON profiles;
CREATE POLICY "profiles update own or boss" ON profiles FOR UPDATE TO authenticated
    USING (id = auth.uid() OR public.auth_account_type() = 'boss')
    WITH CHECK ((id = auth.uid() AND account_type <> 'boss') OR public.auth_account_type() = 'boss');
DROP POLICY IF EXISTS "profiles delete boss" ON profiles;
CREATE POLICY "profiles delete boss" ON profiles FOR DELETE TO authenticated
    USING (public.auth_account_type() = 'boss');

-- Sales pings: salesman inserts/selects only his own agent id; boss all.
DROP POLICY IF EXISTS "pings insert own or boss" ON sales_pings;
CREATE POLICY "pings insert own or boss" ON sales_pings FOR INSERT TO authenticated
    WITH CHECK (public.auth_account_type() = 'boss' OR sales_agent_id = public.auth_own_agent_id());
DROP POLICY IF EXISTS "pings select own or boss" ON sales_pings;
CREATE POLICY "pings select own or boss" ON sales_pings FOR SELECT TO authenticated
    USING (public.auth_account_type() = 'boss' OR sales_agent_id = public.auth_own_agent_id());
DROP POLICY IF EXISTS "pings delete boss" ON sales_pings;
CREATE POLICY "pings delete boss" ON sales_pings FOR DELETE TO authenticated
    USING (public.auth_account_type() = 'boss');

-- Sales visits/team: staff write; salesman limited to own agent id on writes.
DROP POLICY IF EXISTS "visits select staff" ON sales_visits;
CREATE POLICY "visits select staff" ON sales_visits FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "visits insert own or boss" ON sales_visits;
CREATE POLICY "visits insert own or boss" ON sales_visits FOR INSERT TO authenticated
    WITH CHECK (public.auth_account_type() = 'boss' OR public.auth_account_type() <> 'salesman' OR salesman_id = public.auth_own_agent_id());
DROP POLICY IF EXISTS "visits update own or boss" ON sales_visits;
CREATE POLICY "visits update own or boss" ON sales_visits FOR UPDATE TO authenticated
    USING (public.auth_account_type() = 'boss' OR public.auth_account_type() <> 'salesman' OR salesman_id = public.auth_own_agent_id())
    WITH CHECK (public.auth_account_type() = 'boss' OR public.auth_account_type() <> 'salesman' OR salesman_id = public.auth_own_agent_id());

DROP POLICY IF EXISTS "sales_team select staff" ON sales_team;
CREATE POLICY "sales_team select staff" ON sales_team FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "sales_team upsert own or boss" ON sales_team;
CREATE POLICY "sales_team upsert own or boss" ON sales_team FOR INSERT TO authenticated
    WITH CHECK (public.auth_account_type() = 'boss' OR public.auth_account_type() <> 'salesman' OR id = public.auth_own_agent_id());
DROP POLICY IF EXISTS "sales_team update own or boss" ON sales_team;
CREATE POLICY "sales_team update own or boss" ON sales_team FOR UPDATE TO authenticated
    USING (public.auth_account_type() = 'boss' OR public.auth_account_type() <> 'salesman' OR id = public.auth_own_agent_id())
    WITH CHECK (public.auth_account_type() = 'boss' OR public.auth_account_type() <> 'salesman' OR id = public.auth_own_agent_id());

-- ------------------------------------------------------------------------------
-- Storage bucket (private) + authenticated-only object policies
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('lpg-crm-documents', 'lpg-crm-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "lpg docs select authenticated" ON storage.objects;
CREATE POLICY "lpg docs select authenticated" ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'lpg-crm-documents');
DROP POLICY IF EXISTS "lpg docs insert authenticated" ON storage.objects;
CREATE POLICY "lpg docs insert authenticated" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'lpg-crm-documents');
DROP POLICY IF EXISTS "lpg docs update authenticated" ON storage.objects;
CREATE POLICY "lpg docs update authenticated" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'lpg-crm-documents') WITH CHECK (bucket_id = 'lpg-crm-documents');
DROP POLICY IF EXISTS "lpg docs delete authenticated" ON storage.objects;
CREATE POLICY "lpg docs delete authenticated" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'lpg-crm-documents');

-- ------------------------------------------------------------------------------
-- Realtime: live GPS + visits + sync snapshots
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE sales_pings;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE sales_team;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE sales_visits;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE lpg_crm_sync;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
