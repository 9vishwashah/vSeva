-- Wedding anniversary editing (profiles.anniversary_date, scripts/profile_anniversary_date.sql).
--   * set_sevak_anniversary_by_admin(): a Captain sets or clears a Sevak's anniversary (own group only).
--     A Sevak edits their own anniversary from Profile directly, the same way as their date of birth.
-- No greeting notification (decided 8 Dec 2026): the daily anniversary job that was briefly added the same day
-- was removed before it ever ran (migration "remove_anniversary_notifications").
-- Applied to the live database on 8 Dec 2026 (migration "anniversary_notifications"; file renamed to anniversary_edit.sql).

create or replace function public.set_sevak_anniversary_by_admin(p_target_user_id uuid, p_anniversary date)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.profiles where id = auth.uid() and role = 'admin';
  if v_org is null then raise exception 'Only a Captain can change this.'; end if;
  update public.profiles set anniversary_date = p_anniversary
   where id = p_target_user_id and organization_id = v_org;
  if not found then raise exception 'This Sevak is not in your group.'; end if;
end;
$$;
revoke execute on function public.set_sevak_anniversary_by_admin(uuid, date) from public, anon;
grant execute on function public.set_sevak_anniversary_by_admin(uuid, date) to authenticated, service_role;
