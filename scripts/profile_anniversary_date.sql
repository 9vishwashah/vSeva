-- Sevak's wedding anniversary (optional). Added 8 Dec 2026 for the SSG Sevak import: the SSG Sevak form asks for
-- it, and 249 imported Sevaks have their anniversary filled from that form. Applied to the live database on
-- 8 Dec 2026 (migration "profile_anniversary_date"). The app does not show or edit it yet.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS anniversary_date date;
COMMENT ON COLUMN public.profiles.anniversary_date IS 'Wedding anniversary (optional). Imported from the SSG Sevak form, 8 Dec 2026.';
