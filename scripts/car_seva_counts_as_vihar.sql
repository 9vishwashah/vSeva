-- Car Seva is part of the same Vihar: a Sevak picked for Car Seva is counted as a Sevak of that Vihar
-- (Vihar count, km, leaderboard, "No Vihar since" reminders, the Sevak's profile).
-- Every count reads vihar_entries.sevaks, so the Car Seva Sevaks are merged into it:
--   1. a trigger keeps it merged for every new or edited entry (also from older app versions);
--   2. the existing entries are fixed once, and their Sevak links (vihar_sevaks) added.
-- Wheelchair Sevaks are already always among the entry's Sevaks, so they need nothing.
-- Safe to run more than once.

create or replace function public.merge_car_seva_sevaks()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if coalesce(cardinality(new.car_seva_sevaks), 0) > 0 then
    new.sevaks := array(
      select distinct u from unnest(coalesce(new.sevaks, '{}') || new.car_seva_sevaks) as u
      where coalesce(u, '') <> ''
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_merge_car_seva_sevaks on public.vihar_entries;
create trigger trg_merge_car_seva_sevaks
  before insert or update of sevaks, car_seva_sevaks on public.vihar_entries
  for each row execute function public.merge_car_seva_sevaks();

-- Existing entries whose Car Seva Sevaks are missing from the Sevaks (the trigger above does the merge)
update public.vihar_entries e
   set car_seva_sevaks = e.car_seva_sevaks
 where exists (
   select 1 from unnest(coalesce(e.car_seva_sevaks, '{}')) c
   where not (c = any(coalesce(e.sevaks, '{}')))
 );

-- Their Sevak links, as trg_sync_vihar_sevaks makes them for new entries
insert into public.vihar_sevaks (vihar_id, sevak_id, organization_id)
select e.id, s.id, e.organization_id
  from public.vihar_entries e
  join public.profiles p on p.username = any(e.car_seva_sevaks) and p.organization_id = e.organization_id
  join public.sevaks s on s.id = p.id
 where coalesce(cardinality(e.car_seva_sevaks), 0) > 0
on conflict do nothing;
