-- Map positions for the website map (approved 3 Dec 2026): where each group is and where each route's places are.
-- Filled by "Refresh website data" (netlify/functions/route-directory.js, _shared/geoResolver.js); a Super Admin can
-- correct a pin by hand (manual = true, never overwritten by a lookup). Server only: RLS on, no policies, so only the
-- service role (Netlify functions) reads or writes it. Additive: no existing table is changed.
create table if not exists public.geo_places (
  id bigserial primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('group', 'route_place')),
  name_key text not null,                 -- normalised place name ('' for the group itself)
  name text not null default '',          -- the name as the Captain typed it (first seen)
  lat double precision,
  lng double precision,
  accuracy text not null default 'pending' check (accuracy in ('pending', 'exact', 'approx', 'area', 'none')),
  source text check (source in ('google', 'osm', 'manual', 'pin')),
  matched_name text,                      -- what the map service found, e.g. "Vashi Octroi Naka"
  matched_address text,
  city text,                              -- groups: the standard city from map data (Nerul -> Navi Mumbai)
  candidates jsonb not null default '[]', -- what the lookup returned: [{lat, lng, name, address, src}], so the best one
                                          -- can be re-chosen from the route distances without asking again
  manual boolean not null default false,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, kind, name_key)
);

create index if not exists geo_places_pending_idx on public.geo_places (accuracy) where accuracy = 'pending';

alter table public.geo_places enable row level security;
revoke all on public.geo_places from anon, authenticated;
grant select, insert, update, delete on public.geo_places to service_role;
grant usage, select on sequence public.geo_places_id_seq to service_role;
