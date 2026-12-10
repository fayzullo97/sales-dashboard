create table if not exists public.payments (
  id text primary key,
  debt text not null,
  name text not null default '',
  amount numeric not null default 0,
  date text not null default '',
  at bigint
);
alter table public.payments enable row level security;
