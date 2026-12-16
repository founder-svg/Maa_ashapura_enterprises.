-- ============================================================================
-- Maa Ashapura Enterprises â€” Phase 1 (Master Execution Prompt): profile schema
-- Adds role_type / role_label / allowed_platform / is_verified to public.profiles
-- and backfills them from the existing account_type/role + auth confirmation.
-- Idempotent â€” safe to re-run. No data deleted.
-- ============================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role_type TEXT
  CHECK (role_type IN ('ADMIN_BILLING', 'SALESMAN', 'CUSTOM'));
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role_label TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS allowed_platform TEXT
  CHECK (allowed_platform IN ('WEB_CRM', 'SALESMAN_APK'));
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE;

-- Backfill role_label (fall back to role, then account_type)
UPDATE public.profiles
SET role_label = COALESCE(NULLIF(role_label, ''), NULLIF(role, ''), account_type)
WHERE role_label IS NULL OR role_label = '';

-- Backfill role_type: CUSTOM when the label is not one of the known presets,
-- SALESMAN for salesman accounts, ADMIN_BILLING for every staff/admin type.
UPDATE public.profiles
SET role_type = CASE
  WHEN role_label NOT IN (
    'Boss / Proprietor (Full Access)',
    'Office Billing Operator',
    'Godown & Inventory Manager',
    'Field Salesman (Android APK)',
    'Delivery & Sales Rider',
    'Accountant / CA Desk',
    'Owner',
    'Billing Operator',
    'Inventory Manager',
    'Delivery Staff'
  ) THEN 'CUSTOM'
  WHEN account_type = 'salesman' THEN 'SALESMAN'
  ELSE 'ADMIN_BILLING'
END
WHERE role_type IS NULL;

-- Backfill allowed_platform
UPDATE public.profiles
SET allowed_platform = CASE WHEN account_type = 'salesman' THEN 'SALESMAN_APK' ELSE 'WEB_CRM' END
WHERE allowed_platform IS NULL;

-- Backfill is_verified from actual Supabase Auth email confirmation
UPDATE public.profiles p
SET is_verified = (u.email_confirmed_at IS NOT NULL)
FROM auth.users u
WHERE u.id = p.id;

-- Trigger for NEW auth users: derive the Phase-1 fields at profile creation
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (
      id, email, first_name, last_name, name, phone, role, account_type, sales_agent_id,
      role_type, role_label, allowed_platform, is_verified
    )
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data ->> 'firstName', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'lastName', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'fullName', NEW.email),
        COALESCE(NEW.raw_user_meta_data ->> 'phone', ''),
        COALESCE(NEW.raw_user_meta_data ->> 'role', 'Field Salesman (Android APK)'),
        CASE
          WHEN lower(NEW.email) IN ('maaashapura.gogas@gmail.com', 'info@maaashapuraentrprises.online') THEN 'boss'
          -- Self-service signUp metadata must never grant boss: only the two
          -- official proprietor inboxes above may be boss.
          WHEN NEW.raw_user_meta_data ->> 'accountType' IN ('billing','godown','salesman','accountant')
            THEN NEW.raw_user_meta_data ->> 'accountType'
          ELSE 'salesman'
        END,
        NEW.raw_user_meta_data ->> 'salesAgentId',
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'roleType', ''),
          CASE
            WHEN NEW.raw_user_meta_data ->> 'accountType' = 'salesman' THEN 'SALESMAN'
            WHEN NEW.raw_user_meta_data ->> 'accountType' IN ('boss','billing','godown','accountant') THEN 'ADMIN_BILLING'
            ELSE 'SALESMAN'
          END),
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'roleLabel', ''), NEW.raw_user_meta_data ->> 'role', 'Field Salesman (Android APK)'),
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'allowedPlatform', ''),
          CASE WHEN NEW.raw_user_meta_data ->> 'accountType' = 'salesman' THEN 'SALESMAN_APK' ELSE 'WEB_CRM' END),
        (NEW.email_confirmed_at IS NOT NULL)
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;
