// Savdo daftari: the one API the Telegram mini app talks to.
// Every request carries Telegram's signed initData; we check the signature with the bot token
// and let only the owner's Telegram account read or write. The database is reached with the
// service role key, so the tables stay closed to everyone else (RLS on, no policies).
import { createClient } from "jsr:@supabase/supabase-js@2";

const MAX_AGE = 7 * 24 * 3600; // seconds an initData stays valid (the app re-opens with a fresh one)
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

// Settings come from Edge Function secrets if set, otherwise from the locked app_config table.
let cfg: { at: number; token: string; owners: string[] } | null = null;
async function config() {
  if (cfg && Date.now() - cfg.at < 60_000) return cfg;
  const { data } = await sb.from("app_config").select("key,value");
  const row = (k: string) => Deno.env.get(k) || (data ?? []).find((r) => r.key === k)?.value || "";
  cfg = { at: Date.now(), token: row("TELEGRAM_BOT_TOKEN"), owners: row("OWNER_TG_ID").split(",").map((s) => s.trim()).filter(Boolean) };
  return cfg;
}

const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

/* ---------- Telegram initData check (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app) ---------- */
const enc = new TextEncoder();
async function hmac(key: Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function checkInitData(initData: string, token: string, now = Date.now() / 1000) {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash || !token) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), token);
  if (!sameText(hex(await hmac(secret, check)), hash)) return null;
  const age = now - Number(p.get("auth_date") ?? 0);
  if (!(age >= -60 && age <= MAX_AGE)) return null;
  try {
    const user = JSON.parse(p.get("user") ?? "{}");
    return user && user.id ? { id: String(user.id), name: [user.first_name, user.last_name].filter(Boolean).join(" ") } : null;
  } catch {
    return null;
  }
}

/* ---------- documents <-> table rows ---------- */
type Doc = Record<string, unknown>;
const num = (v: unknown, d: number | null = 0) => (v === null || v === undefined || v === "" || !isFinite(Number(v)) ? d : Number(v));
const str = (v: unknown, d: string | null = "") => (v === null || v === undefined ? d : String(v));
const TABLES: Record<string, { toRow: (d: Doc) => Doc; fromRow: (r: Doc) => Doc }> = {
  products: {
    toRow: (d) => ({ name: str(d.name, "Nomsiz mahsulot"), archived: !!d.archived, min: num(d.min), sell: num(d.sell, null) }),
    fromRow: (r) => ({ name: r.name, archived: r.archived, min: r.min, ...(r.sell === null ? {} : { sell: r.sell }) }),
  },
  costs: {
    toRow: (d) => ({ pid: str(d.pid), price: num(d.price), from_date: str(d.from), at: num(d.at, null) }),
    fromRow: (r) => ({ pid: r.pid, price: r.price, from: r.from_date, at: r.at }),
  },
  stock: {
    toRow: (d) => ({ pid: str(d.pid), kind: ["in", "count", "out"].includes(String(d.kind)) ? d.kind : "count", qty: num(d.qty), date: str(d.date), note: str(d.note), at: num(d.at, null) }),
    fromRow: (r) => ({ pid: r.pid, kind: r.kind, qty: r.qty, date: r.date, note: r.note, at: r.at }),
  },
  shipments: {
    toRow: (d) => ({ date: str(d.date), location: str(d.location), source: str(d.source, "manual"), lines: Array.isArray(d.lines) ? d.lines : [] }),
    fromRow: (r) => ({ date: r.date, location: r.location, source: r.source, lines: r.lines }),
  },
  debts: {
    toRow: (d) => ({ name: str(d.name, "Nomsiz"), loc: str(d.loc, "Boshqa"), pre: num(d.pre), post: num(d.post), note: str(d.note), as_of: str(d.as_of, null), at: num(d.at, null) }),
    fromRow: (r) => ({ name: r.name, loc: r.loc, pre: Number(r.pre), post: Number(r.post), note: r.note, as_of: r.as_of, at: r.at }),
  },
  payments: {
    toRow: (d) => ({ debt: str(d.debt), name: str(d.name), amount: num(d.amount), date: str(d.date), at: num(d.at, null) }),
    fromRow: (r) => ({ debt: r.debt, name: r.name, amount: Number(r.amount), date: r.date, at: r.at }),
  },
};

async function loadAll() {
  const out: Record<string, Doc[]> = {};
  for (const t of Object.keys(TABLES)) {
    const rows: Doc[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(t).select("*").order("id").range(from, from + 999);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    out[t] = rows.map((r) => ({ id: r.id, ...TABLES[t].fromRow(r) }));
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only", code: "bad_request" }, 405);
  let body: { initData?: string; op?: string; col?: string; id?: string; data?: Doc };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Bad JSON", code: "bad_request" }, 400);
  }
  const { token, owners: OWNER_IDS } = await config();
  const user = await checkInitData(String(body.initData ?? ""), token);
  if (!user) return json({ error: "Telegram tekshiruvidan oʻtmadi", code: "bad_init" }, 401);
  if (!OWNER_IDS.length) return json({ error: "OWNER_TG_ID oʻrnatilmagan", code: "owner_unset", tg_id: user.id }, 403);
  if (!OWNER_IDS.includes(user.id)) return json({ error: "Ruxsat yoʻq", code: "not_owner", tg_id: user.id }, 403);

  try {
    if (body.op === "load") return json(await loadAll());
    const t = TABLES[String(body.col)];
    const id = String(body.id ?? "");
    if (!t || !/^[\w.\-:]{1,80}$/.test(id)) return json({ error: "Bad request", code: "bad_request" }, 400);
    if (body.op === "set") {
      const { error } = await sb.from(String(body.col)).upsert({ id, ...t.toRow(body.data ?? {}) });
      if (error) throw error;
      return json({ ok: true });
    }
    if (body.op === "del") {
      const { error } = await sb.from(String(body.col)).delete().eq("id", id);
      if (error) throw error;
      return json({ ok: true });
    }
    return json({ error: "Unknown op", code: "bad_request" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Maʼlumotlar bazasi xatosi", code: "db" }, 500);
  }
});
