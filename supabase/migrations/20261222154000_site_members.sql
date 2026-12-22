-- Nation members list for the Members page.
-- Rows are citizenship-ranked Discord members, with office notes.

create table if not exists public.site_members (
  discord_user_id text primary key,
  display_name text not null,
  citizenship_rank text not null,
  rank_order smallint not null,
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists site_members_rank_name_idx
  on public.site_members (rank_order desc, display_name);

alter table public.site_members enable row level security;

drop policy if exists "site_members public read" on public.site_members;
create policy "site_members public read"
  on public.site_members
  for select
  to anon, authenticated
  using (true);

drop policy if exists "site_members admin write" on public.site_members;
create policy "site_members admin write"
  on public.site_members
  for all
  to anon, authenticated
  using ((select public.is_ai_admin()))
  with check ((select public.is_ai_admin()));

grant select on public.site_members to anon, authenticated;
