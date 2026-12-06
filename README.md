# Savdo daftari — Telegram mini app

Sales, profit and stock for dealership deliveries, as a Telegram mini app.

```
web/                       static app (Cloudflare Pages serves this folder)
  index.html
  config.js                Supabase function URL
supabase/
  functions/api/index.ts   API: checks Telegram's initData signature, owner-only access
  migrations/              table definitions (already applied)
```

- **Database:** Supabase project `szkdfnnvtxhipfssfsih`. Tables `products`, `costs`, `stock`, `shipments` with RLS on and no public policies; only the `api` function (service role) reads and writes.
- **Settings:** `TELEGRAM_BOT_TOKEN` and `OWNER_TG_ID` live in the locked `app_config` table (Edge Function secrets of the same name override them).
- **Deploy:** Cloudflare Pages, connected to this repo. Build command: none. Output directory: `web`. Every push to `main` redeploys.

## New bot token
After `/revoke` in @BotFather, in Supabase SQL Editor:
```sql
update app_config set value = 'NEW_TOKEN', updated_at = now() where key = 'TELEGRAM_BOT_TOKEN';
```

## Add a person
```sql
update app_config set value = '111111111,222222222' where key = 'OWNER_TG_ID';
```
