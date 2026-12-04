-- ==============================================================================
-- MAA ASHAPURA ENTERPRISE LPG SAAS CRM - 1-CLICK SUPABASE SETUP SCRIPT (PHASE 2)
-- Copy and paste this entire script into your Supabase SQL Editor and click "RUN"
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Insert Default Organization for Maa Ashapura Enterprise
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL DEFAULT 'Maa Ashapura Enterprise',
    slug VARCHAR(120) UNIQUE NOT NULL DEFAULT 'maa-ashapura-enterprise',
    tagline VARCHAR(255) DEFAULT 'Authorized Dealer For Go Gas LPG Cylinders',
    gstin VARCHAR(30) DEFAULT '24AAECM4582K1Z9',
    phone VARCHAR(30) DEFAULT '7801921514',
    address TEXT DEFAULT 'Shop No. 33, Karmdhara, Bhuj-Bhachau Highway, Anjar - Kutch',
    plan VARCHAR(50) DEFAULT 'pro',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO organizations (id, name, slug)
VALUES ('a0000000-0000-0000-0000-000000000001', 'Maa Ashapura Enterprise', 'maa-ashapura-enterprise')
ON CONFLICT (slug) DO NOTHING;

-- Unified JSONB Cloud Sync Snapshot Table (Instant Multi-Device Sync + Backup)
CREATE TABLE IF NOT EXISTS lpg_crm_sync (
    id VARCHAR(120) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    collection_name VARCHAR(80) NOT NULL, -- 'customers', 'products', 'invoices', 'bookings', 'deliveries', 'movements', 'receipts', 'expenses', 'drive_files', 'agency'
    payload JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_by VARCHAR(150) DEFAULT 'CRM System',
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Individual Relational Tables (for SQL Analytics & PowerBI / Tally queries)
CREATE TABLE IF NOT EXISTS customers (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    code VARCHAR(60) NOT NULL,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    category VARCHAR(50) DEFAULT 'Commercial',
    address TEXT,
    city VARCHAR(100) DEFAULT 'Anjar',
    gstin VARCHAR(30),
    outstanding_balance NUMERIC(14, 2) DEFAULT 0.00,
    cylinder_holding JSONB DEFAULT '{}'::jsonb,
    status VARCHAR(30) DEFAULT 'Active',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    name VARCHAR(255) NOT NULL,
    sku VARCHAR(100) NOT NULL,
    category VARCHAR(60) DEFAULT 'LPG Cylinder',
    hsn_code VARCHAR(30) DEFAULT '27111900',
    gst_rate NUMERIC(5, 2) DEFAULT 18.00,
    selling_price NUMERIC(12, 2) DEFAULT 0.00,
    stock_filled INT DEFAULT 0,
    stock_empty INT DEFAULT 0,
    stock_damaged INT DEFAULT 0,
    stock_in_transit INT DEFAULT 0,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoices (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    invoice_number VARCHAR(100) NOT NULL,
    date DATE DEFAULT CURRENT_DATE,
    customer_id VARCHAR(80),
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(30),
    taxable_total NUMERIC(14, 2) DEFAULT 0.00,
    total_gst NUMERIC(14, 2) DEFAULT 0.00,
    grand_total NUMERIC(14, 2) DEFAULT 0.00,
    amount_paid NUMERIC(14, 2) DEFAULT 0.00,
    amount_due NUMERIC(14, 2) DEFAULT 0.00,
    status VARCHAR(30) DEFAULT 'Paid',
    items JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS drive_files (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    file_name VARCHAR(255) NOT NULL,
    folder_category VARCHAR(80) DEFAULT 'Invoices',
    drive_id VARCHAR(40) DEFAULT 'drive_a',
    drive_provider VARCHAR(50) DEFAULT 'github_drive',
    web_view_link TEXT,
    file_size_kb NUMERIC(10, 2) DEFAULT 6.50,
    is_deleted BOOLEAN DEFAULT FALSE,
    uploaded_at VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sales_team (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    name VARCHAR(150) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    role VARCHAR(80) DEFAULT 'Field Salesman',
    vehicle_no VARCHAR(50),
    status VARCHAR(40) DEFAULT 'Live Tracking',
    latitude DOUBLE PRECISION NOT NULL DEFAULT 23.1128,
    longitude DOUBLE PRECISION NOT NULL DEFAULT 70.0264,
    accuracy_meters INT DEFAULT 15,
    area_name TEXT,
    battery_percent INT DEFAULT 100,
    last_updated_at VARCHAR(50),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sales_visits (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    visit_number VARCHAR(60) NOT NULL,
    salesman_id VARCHAR(80),
    salesman_name VARCHAR(150),
    hotel_name VARCHAR(255) NOT NULL,
    address TEXT,
    mobile_number VARCHAR(30),
    location_text TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    order_details TEXT,
    visit_outcome VARCHAR(60) DEFAULT 'Order Confirmed',
    visit_time VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Cross-Device Staff Login & Role-Based Protected Routes Table (Boss OTP Approved)
CREATE TABLE IF NOT EXISTS crm_users (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
    email VARCHAR(190) UNIQUE NOT NULL,
    password TEXT NOT NULL,
    first_name VARCHAR(120) NOT NULL,
    last_name VARCHAR(120) DEFAULT '',
    name VARCHAR(200) NOT NULL,
    phone VARCHAR(40),
    role VARCHAR(120) NOT NULL,
    account_type VARCHAR(40) NOT NULL DEFAULT 'salesman', -- 'boss' | 'billing' | 'godown' | 'salesman' | 'accountant'
    sales_agent_id VARCHAR(80), -- Links field salesmen to their GPS profile (e.g. 'sa-01')
    approved_by_email VARCHAR(190) DEFAULT 'maaashapura.gogas@gmail.com',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for fast login & field-visit lookups
CREATE INDEX IF NOT EXISTS idx_crm_users_email_lower ON crm_users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_sales_visits_salesman ON sales_visits (salesman_id);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices (customer_id);

-- Pre-seed Default Authorized Agency Accounts (Proprietor + Office + Godown + Field Sales APK)
INSERT INTO crm_users (id, email, password, first_name, last_name, name, phone, role, account_type, sales_agent_id, approved_by_email)
VALUES
    ('usr-boss-001', 'maaashapura.gogas@gmail.com', 'ashapura@123', 'Bharatbhai', 'Patel', 'Bharatbhai K. Patel (Proprietor)', '7801921514', 'Boss / Proprietor (Full Access)', 'boss', NULL, 'maaashapura.gogas@gmail.com'),
    ('usr-billing-002', 'billing@maaashapura.com', 'ashapura@123', 'Office', 'Billing Desk', 'Office Billing Operator', '7801921515', 'Office Billing Operator', 'billing', NULL, 'maaashapura.gogas@gmail.com'),
    ('usr-godown-003', 'godown@maaashapura.com', 'ashapura@123', 'Godown', 'Incharge', 'Godown & Stock Manager', '7801921516', 'Godown & Inventory Manager', 'godown', NULL, 'maaashapura.gogas@gmail.com'),
    ('usr-sales-004', 'ramesh@maaashapura.com', 'ashapura@123', 'Ramesh', 'Patel', 'Ramesh Patel (Sales APK)', '+91 98251 11223', 'Field Salesman (Android APK)', 'salesman', 'sa-01', 'maaashapura.gogas@gmail.com'),
    ('usr-sales-005', 'mukesh@maaashapura.com', 'ashapura@123', 'Mukesh', 'Ahir', 'Mukesh Ahir (Delivery & Sales)', '+91 98790 44556', 'Delivery & Sales Rider', 'salesman', 'sa-02', 'maaashapura.gogas@gmail.com')
ON CONFLICT (email) DO NOTHING;

-- Expose public tables to Supabase Data API (anon + authenticated roles)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;

-- Enable Row Level Security (RLS) on every public table
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE lpg_crm_sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE drive_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all operations on organizations" ON organizations;
DROP POLICY IF EXISTS "Allow all operations on lpg_crm_sync" ON lpg_crm_sync;
DROP POLICY IF EXISTS "Allow all operations on customers" ON customers;
DROP POLICY IF EXISTS "Allow all operations on products" ON products;
DROP POLICY IF EXISTS "Allow all operations on invoices" ON invoices;
DROP POLICY IF EXISTS "Allow all operations on drive_files" ON drive_files;
DROP POLICY IF EXISTS "Allow all operations on sales_team" ON sales_team;
DROP POLICY IF EXISTS "Allow all operations on sales_visits" ON sales_visits;
DROP POLICY IF EXISTS "Allow all operations on crm_users" ON crm_users;

CREATE POLICY "Allow all operations on organizations" ON organizations FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on lpg_crm_sync" ON lpg_crm_sync FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on customers" ON customers FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on products" ON products FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on invoices" ON invoices FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on drive_files" ON drive_files FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on sales_team" ON sales_team FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on sales_visits" ON sales_visits FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations on crm_users" ON crm_users FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Enable Realtime Live Broadcast safely (idempotent across re-runs)
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE lpg_crm_sync;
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
    ALTER PUBLICATION supabase_realtime ADD TABLE crm_users;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
