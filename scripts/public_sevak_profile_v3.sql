-- The public ID-card page (/verify/<username>, pages/PublicSevakProfile.tsx): what someone sees after scanning a
-- Sevak's QR code on the road. Replaces public_sevak_profile_v2.sql (never run) and adds, for that page:
--   * the Sevak's profile photo,
--   * the group's Captain (name + mobile) and Vice Captain (name + mobile), so the person who scanned can reach
--     the group as well as the Sevak's family,
--   * the group's town and pin code as well as its city (the page shows "Town, City 400001"),
--   * a username lookup that ignores letter case and stray spaces.
-- Anyone may call it (people scanning are not signed in), so it returns only what that page shows.
-- Safe to run again.

-- The group's pin code (Captain sets it in Profile & Settings; shown on the ID card and this page)
ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS pincode text;
DO $$ BEGIN
  ALTER TABLE public.organizations ADD CONSTRAINT organizations_pincode_6_digits CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DROP FUNCTION IF EXISTS public.get_public_sevak_profile(text);
CREATE OR REPLACE FUNCTION public.get_public_sevak_profile(p_username text)
RETURNS TABLE(full_name text, organization_id uuid, is_active boolean, blood_group text, mobile text, emergency_number text,
              address text, gender text, role text, org_name text, org_city text, emergency_contact_name text, avatar_url text,
              captain_name text, captain_mobile text, vice_captain_name text, vice_captain_mobile text, org_town text, org_pincode text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    RETURN QUERY
    SELECT
        p.full_name, p.organization_id, p.is_active, p.blood_group, p.mobile, p.emergency_number,
        p.address, p.gender::TEXT, p.role::TEXT, o.name, COALESCE(NULLIF(o.city, ''), o.town), p.emergency_contact_name,
        p.avatar_url,
        cap.full_name, cap.mobile,
        NULLIF(btrim(o.vice_captain_name), ''), NULLIF(btrim(o.vice_captain_mobile), ''),
        NULLIF(btrim(o.town), ''), o.pincode
    FROM profiles p
    LEFT JOIN organizations o ON o.id = p.organization_id
    -- the group's Captain: its active admin (the one who created the group first)
    LEFT JOIN LATERAL (
        SELECT c.full_name, c.mobile
          FROM profiles c
         WHERE c.organization_id = p.organization_id
           AND c.role::TEXT = 'admin'
           AND COALESCE(c.is_active, true)
         ORDER BY (c.id = o.created_by) DESC, c.created_at
         LIMIT 1
    ) cap ON true
    WHERE lower(p.username) = lower(btrim(p_username))
    ORDER BY (p.username = btrim(p_username)) DESC
    LIMIT 1;
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_sevak_profile(text) TO anon, authenticated, service_role;
