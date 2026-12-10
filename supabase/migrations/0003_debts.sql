create table if not exists public.debts (
  id text primary key,
  name text not null,
  loc text not null default 'Boshqa',
  pre numeric not null default 0,
  post numeric not null default 0,
  note text not null default '',
  as_of date,
  at bigint
);
alter table public.debts enable row level security;
create table if not exists public.shipments_archive (like public.shipments including all);
alter table public.shipments_archive enable row level security;
