-- In-flight web chat answers. The edge function keeps generating if the browser leaves.
-- Only the service role reads or writes this table.

create table if not exists public.ai_web_asks (
  id uuid primary key,
  discord_user_id text not null,
  status text not null check (status in ('running', 'done', 'error')),
  answer text not null default '',
  sources jsonb not null default '[]'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_web_asks_user_created_idx
  on public.ai_web_asks (discord_user_id, created_at desc);

alter table public.ai_web_asks enable row level security;

revoke all on public.ai_web_asks from anon, authenticated;
