-- Server-only settings read by the api function (TELEGRAM_BOT_TOKEN, OWNER_TG_ID). Locked: no public access.
create table if not exists app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table app_config enable row level security;
revoke all on app_config from anon, authenticated;
