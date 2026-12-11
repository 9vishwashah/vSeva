-- WhatsApp message templates the platform owner edits in Super Admin ("Edit WhatsApp messages").
-- One set per app: brand 'vseva' and brand 'ssg' never mix. A row exists only for a message that was changed; every
-- other message uses the wording built into the app (services/messageTemplates.ts).
--   * Read: a signed-in Captain / Sevak reads their own app's rows only.
--   * Write: nobody from the browser. Saved by netlify/functions/super-admin.js ('save_template'), platform owner only,
--     and recorded in admin_audit_log.
-- The app works the same before this has run (it uses its built-in wording). Safe to run again.

create table if not exists public.message_templates (
  brand      text not null check (brand in ('vseva', 'ssg')),
  key        text not null check (key ~ '^[a-z_]{2,40}$'),
  body       text not null check (char_length(body) between 1 and 1500),
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (brand, key)
);

alter table public.message_templates enable row level security;
revoke all on public.message_templates from anon, authenticated;
grant select (brand, key, body) on public.message_templates to authenticated;

drop policy if exists "Message templates: own app read" on public.message_templates;
create policy "Message templates: own app read" on public.message_templates
  for select to authenticated
  using (brand = public.org_brand((select public.get_my_org_id())));
