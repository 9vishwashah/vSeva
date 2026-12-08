-- The public ID-card page (/verify/<username>, pages/PublicSevakProfile.tsx) shows the Sevak's profile photo, and
-- finds the Sevak even when the QR's username differs in letter case or has stray spaces.
-- Anyone may call this function (the QR is scanned by people who are not signed in). It returns only what the
-- verification page shows. Run once in the Supabase SQL editor; safe to run again.
DROP FUNCTION IF EXISTS public.get_public_sevak_profile(text);
CREATE OR REPLACE FUNCTION public.get_public_sevak_profile(p_username text)
RETURNS TABLE(full_name text, organization_id uuid, is_active boolean, blood_group text, mobile text, emergency_number text,
              address text, gender text, role text, org_name text, org_city text, emergency_contact_name text, avatar_url text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    RETURN QUERY
    SELECT
        p.full_name, p.organization_id, p.is_active, p.blood_group, p.mobile, p.emergency_number,
        p.address, p.gender::TEXT, p.role::TEXT, o.name, COALESCE(NULLIF(o.city, ''), o.town), p.emergency_contact_name, p.avatar_url
    FROM profiles p
    LEFT JOIN organizations o ON o.id = p.organization_id
    WHERE lower(p.username) = lower(btrim(p_username))
    ORDER BY (p.username = btrim(p_username)) DESC
    LIMIT 1;
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_public_sevak_profile(text) TO anon, authenticated, service_role;
