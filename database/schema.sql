-- ==============================================================================
-- MAA ASHAPURA ENTERPRISE - LPG AGENCY SAAS & GST CRM DATABASE SCHEMA
-- Compatible with PostgreSQL 15+, Supabase, and Neon.tech Serverless Postgres
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Organizations (Multi-Tenant SaaS Agencies)
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL DEFAULT 'Maa Ashapura Enterprise',
    slug VARCHAR(120) UNIQUE NOT NULL DEFAULT 'maa-ashapura-enterprise',
    tagline VARCHAR(255) DEFAULT 'Authorized Dealer For Go Gas LPG Cylinders',
    dealer_for VARCHAR(255) DEFAULT 'Go Gas (Confidence Petroleum India Ltd.)',
    proprietor VARCHAR(150) DEFAULT 'Mr. Bharatbhai K. Patel',
    phone VARCHAR(30) DEFAULT '7801921514',
    email VARCHAR(150),
    address TEXT,
    city VARCHAR(100) DEFAULT 'Anjar',
    state VARCHAR(100) DEFAULT 'Gujarat',
    state_code VARCHAR(10) DEFAULT '24',
    pincode VARCHAR(15) DEFAULT '370110',
    gstin VARCHAR(30) DEFAULT '24AAECM4582K1Z9',
    pan VARCHAR(20) DEFAULT 'AAECM4582K',
    bank_name VARCHAR(200),
    bank_account_no VARCHAR(60),
    bank_ifsc VARCHAR(30),
    upi_id VARCHAR(100),
    plan VARCHAR(50) DEFAULT 'pro',
    status VARCHAR(30) DEFAULT 'active',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Users & Staff Roles
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    phone VARCHAR(30),
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'billing_operator', -- 'owner', 'manager', 'billing_operator', 'accountant', 'inventory_manager', 'delivery_staff'
    is_active BOOLEAN DEFAULT TRUE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Customers CRM & Credit Ledger
CREATE TABLE IF NOT EXISTS customers (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(60) NOT NULL,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    alt_phone VARCHAR(30),
    email VARCHAR(150),
    category VARCHAR(50) DEFAULT 'Commercial', -- 'Domestic', 'Commercial', 'Industrial', 'Bulk', 'Walk-in'
    address TEXT,
    city VARCHAR(100) DEFAULT 'Anjar',
    state VARCHAR(100) DEFAULT 'Gujarat',
    state_code VARCHAR(10) DEFAULT '24',
    pincode VARCHAR(15) DEFAULT '370110',
    gstin VARCHAR(30),
    pan VARCHAR(20),
    cyl_14kg_held INT DEFAULT 0,
    cyl_19kg_held INT DEFAULT 0,
    cyl_47kg_held INT DEFAULT 0,
    security_deposit NUMERIC(12, 2) DEFAULT 0.00,
    credit_limit NUMERIC(12, 2) DEFAULT 0.00,
    credit_days INT DEFAULT 15,
    outstanding_balance NUMERIC(14, 2) DEFAULT 0.00,
    status VARCHAR(30) DEFAULT 'Active',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. Products & LPG Cylinder Catalog
CREATE TABLE IF NOT EXISTS products (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    sku VARCHAR(100) NOT NULL,
    category VARCHAR(60) DEFAULT 'LPG Cylinder', -- 'LPG Cylinder', 'New Connection', 'Accessory', 'Service'
    cylinder_weight VARCHAR(30),
    hsn_code VARCHAR(30) NOT NULL DEFAULT '27111900',
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    is_tax_inclusive BOOLEAN DEFAULT FALSE,
    security_deposit NUMERIC(12, 2) DEFAULT 0.00,
    track_inventory BOOLEAN DEFAULT TRUE,
    stock_filled INT DEFAULT 0,
    stock_empty INT DEFAULT 0,
    stock_damaged INT DEFAULT 0,
    stock_in_transit INT DEFAULT 0,
    min_stock_alert INT DEFAULT 10,
    unit VARCHAR(30) DEFAULT 'Cyl',
    is_active BOOLEAN DEFAULT TRUE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. GST Tax Invoices
CREATE TABLE IF NOT EXISTS invoices (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    invoice_number VARCHAR(100) NOT NULL,
    invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date DATE,
    invoice_type VARCHAR(50) DEFAULT 'GST Tax Invoice',
    customer_id VARCHAR(80) REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(30),
    customer_address TEXT,
    customer_gstin VARCHAR(30),
    customer_state VARCHAR(80) DEFAULT 'Gujarat',
    customer_state_code VARCHAR(10) DEFAULT '24',
    place_of_supply VARCHAR(100) DEFAULT '24-Gujarat',
    is_inter_state BOOLEAN DEFAULT FALSE,
    taxable_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    cgst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    sgst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    igst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    total_gst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    round_off NUMERIC(8, 2) DEFAULT 0.00,
    grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    amount_in_words TEXT,
    amount_paid NUMERIC(14, 2) DEFAULT 0.00,
    amount_due NUMERIC(14, 2) DEFAULT 0.00,
    payment_mode VARCHAR(50) DEFAULT 'Cash',
    payment_reference VARCHAR(120),
    status VARCHAR(30) DEFAULT 'Paid', -- 'Draft', 'Paid', 'Partially Paid', 'Unpaid', 'Cancelled'
    empty_returned_total INT DEFAULT 0,
    notes TEXT,
    cloud_drive_id VARCHAR(60),
    cloud_file_url TEXT,
    created_by VARCHAR(120),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 6. Invoice Line Items
CREATE TABLE IF NOT EXISTS invoice_items (
    id VARCHAR(80) PRIMARY KEY,
    invoice_id VARCHAR(80) NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    product_id VARCHAR(80) REFERENCES products(id) ON DELETE SET NULL,
    product_name VARCHAR(255) NOT NULL,
    hsn_code VARCHAR(30),
    quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
    unit VARCHAR(30) DEFAULT 'Cyl',
    rate NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    discount NUMERIC(12, 2) DEFAULT 0.00,
    taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
    cgst_amount NUMERIC(12, 2) DEFAULT 0.00,
    sgst_amount NUMERIC(12, 2) DEFAULT 0.00,
    igst_amount NUMERIC(12, 2) DEFAULT 0.00,
    total_tax NUMERIC(12, 2) DEFAULT 0.00,
    line_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    empty_cylinders_returned INT DEFAULT 0
);

-- 7. Refill Bookings
CREATE TABLE IF NOT EXISTS bookings (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    booking_number VARCHAR(80) NOT NULL,
    customer_id VARCHAR(80) REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(30),
    customer_address TEXT,
    product_id VARCHAR(80),
    product_name VARCHAR(255),
    quantity INT DEFAULT 1,
    requested_date DATE DEFAULT CURRENT_DATE,
    status VARCHAR(40) DEFAULT 'Pending', -- 'Pending', 'Assigned', 'Out for Delivery', 'Delivered', 'Cancelled'
    source VARCHAR(40) DEFAULT 'WhatsApp', -- 'Phone', 'WhatsApp', 'Walk-in', 'Portal'
    assigned_delivery_staff VARCHAR(150),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 8. Delivery Runs & Empty Reconciliation
CREATE TABLE IF NOT EXISTS deliveries (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    delivery_number VARCHAR(80) NOT NULL,
    booking_id VARCHAR(80),
    invoice_id VARCHAR(80),
    customer_name VARCHAR(255) NOT NULL,
    customer_address TEXT,
    customer_phone VARCHAR(30),
    driver_name VARCHAR(150) NOT NULL,
    vehicle_number VARCHAR(60),
    product_name VARCHAR(255),
    quantity INT DEFAULT 1,
    filled_delivered INT DEFAULT 0,
    empty_collected INT DEFAULT 0,
    payment_collected NUMERIC(12, 2) DEFAULT 0.00,
    status VARCHAR(40) DEFAULT 'Assigned', -- 'Assigned', 'In Transit', 'Delivered', 'Failed'
    dispatched_at VARCHAR(40),
    delivered_at VARCHAR(40),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 9. Cylinder Stock Movement Audit Logs
CREATE TABLE IF NOT EXISTS inventory_movements (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    movement_date VARCHAR(50),
    product_id VARCHAR(80),
    product_name VARCHAR(255),
    movement_type VARCHAR(60) NOT NULL, -- 'Purchase Inward', 'Sales Dispatch', 'Empty Return', 'Plant Return', 'Damaged', 'Adjustment'
    quantity INT NOT NULL,
    status_type VARCHAR(30) DEFAULT 'Filled', -- 'Filled', 'Empty', 'Damaged', 'In-Transit'
    from_location VARCHAR(150),
    to_location VARCHAR(150),
    reference_no VARCHAR(100),
    performed_by VARCHAR(120),
    remarks TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 10. Payment Receipts
CREATE TABLE IF NOT EXISTS payment_receipts (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    receipt_number VARCHAR(80) NOT NULL,
    receipt_date DATE DEFAULT CURRENT_DATE,
    customer_id VARCHAR(80),
    customer_name VARCHAR(255) NOT NULL,
    amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    payment_mode VARCHAR(40) DEFAULT 'Cash',
    reference_no VARCHAR(120),
    invoice_number VARCHAR(100),
    received_by VARCHAR(120),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 11. Agency Expenses & Cashbook
CREATE TABLE IF NOT EXISTS expenses (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    expense_date DATE DEFAULT CURRENT_DATE,
    category VARCHAR(80) NOT NULL,
    description TEXT,
    amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    payment_mode VARCHAR(40) DEFAULT 'Cash',
    paid_to VARCHAR(150),
    receipt_ref VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 12. Multi-Drive Cloud Storage & GitHub Vault Registry
CREATE TABLE IF NOT EXISTS drive_files (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255),
    file_name VARCHAR(255) NOT NULL,
    folder_category VARCHAR(80) DEFAULT 'Invoices', -- 'Invoices', 'Tally XML', 'Stock Vouchers', 'Delivery Sheets', 'Backups'
    drive_id VARCHAR(40) DEFAULT 'drive_a', -- 'drive_a' | 'drive_b' | 'drive_c' | 'drive_d' | 'recycle_bin'
    original_drive VARCHAR(40),
    drive_provider VARCHAR(50) DEFAULT 'github_drive', -- 'github_drive' | 'google_drive' | 'supabase' | 'cloudinary' | 'local'
    drive_file_id VARCHAR(255),
    web_view_link TEXT,
    download_link TEXT,
    file_size_kb NUMERIC(10, 2) DEFAULT 6.50,
    entity_type VARCHAR(50),
    entity_id VARCHAR(80),
    is_deleted BOOLEAN DEFAULT FALSE,
    deleted_at VARCHAR(50),
    uploaded_by VARCHAR(120),
    uploaded_at VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 13. Activity & Worker Audit Log
CREATE TABLE IF NOT EXISTS audit_logs (
    id VARCHAR(80) PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    actor_name VARCHAR(150),
    actor_role VARCHAR(80),
    module VARCHAR(60),
    action VARCHAR(60),
    item_title VARCHAR(255),
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
