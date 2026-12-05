-- Vihar Sevak picker (Add Vihar, as a Sevak): include each Sevak's alias (e.g. "VP 47") so they can be
-- searched by it. Same function as before plus one field; the alias is the Captain's reference name, not private.
create or replace function public.get_org_roster(p_org uuid, p_include_inactive boolean default false)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_my_org(p_org);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'username', p.username, 'full_name', p.full_name, 'gender', p.gender,
      'avatar_url', p.avatar_url, 'role', p.role, 'alias', p.alias))
    from public.profiles p
    where p.organization_id = p_org and (p_include_inactive or p.is_active = true)
  ), '[]'::jsonb);
end;
$function$;
