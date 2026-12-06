-- Savdo daftari tables (already applied to the Supabase project).

create table if not exists products (
  id text primary key,
  name text not null,
  archived boolean not null default false,
  min numeric not null default 0,           -- low-stock alert level
  sell numeric,                             -- current selling price (optional)
  updated_at timestamptz not null default now()
);
create table if not exists costs (           -- cost price history; each price applies from from_date
  id text primary key,
  pid text not null,
  price numeric not null,
  from_date date not null,
  at bigint
);
create table if not exists stock (           -- stock events: 'count' = counted on that day
  id text primary key,
  pid text not null,
  kind text not null default 'count' check (kind in ('in','count','out')),
  qty numeric not null,
  date date not null,
  note text not null default '',
  at bigint
);
create table if not exists shipments (       -- one delivery day per location; lines = [{store, ord, pid, price, qty}]
  id text primary key,
  date date not null,
  location text not null,
  source text,
  lines jsonb not null default '[]'
);
create index if not exists costs_pid on costs(pid);
create index if not exists stock_pid on stock(pid);
create index if not exists shipments_date on shipments(date);

-- Closed to the public: only the Edge Function (service role) reads and writes.
alter table products enable row level security;
alter table costs enable row level security;
alter table stock enable row level security;
alter table shipments enable row level security;

