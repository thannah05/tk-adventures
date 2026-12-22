// Privileged importer for public.outdoor_places.
// Auth: header x-import-secret must match the hash stored in outdoor_places_import_auth.
// The live table is replaced only by outdoor_places_commit_import after a full load.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-import-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function dbHeaders(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { apikey: SERVICE_KEY, "Content-Type": "application/json", ...extra };
  if (SERVICE_KEY.split(".").length === 3) h.Authorization = "Bearer " + SERVICE_KEY;
  return h;
}

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function checkSecret(secret: string) {
  if (!secret) return false;
  const r = await fetch(
    SUPABASE_URL + "/rest/v1/outdoor_places_import_auth?id=eq.1&select=secret_hash,expires_at",
    { headers: dbHeaders() },
  );
  if (!r.ok) return false;
  const rows = await r.json();
  const row = rows && rows[0];
  if (!row || !row.secret_hash) return false;
  if (row.expires_at && Date.parse(row.expires_at) < Date.now()) return false;
  return (await sha256Hex(secret)) === row.secret_hash;
}

async function truncateStaging() {
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/outdoor_places_reset_staging", {
    method: "POST",
    headers: dbHeaders(),
    body: "{}",
  });
  if (!r.ok) throw new Error("truncate staging " + r.status + " " + (await r.text()).slice(0, 200));
}

async function insertBatch(rows: unknown[]) {
  if (!rows.length) return;
  const r = await fetch(SUPABASE_URL + "/rest/v1/outdoor_places_staging?on_conflict=osm_type,osm_id", {
    method: "POST",
    headers: dbHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error("insert batch " + r.status + " " + (await r.text()).slice(0, 300));
}

async function commitImport(source: string, notes: string | null) {
  const prep = await fetch(SUPABASE_URL + "/rest/v1/rpc/outdoor_places_prepare_staging", {
    method: "POST",
    headers: dbHeaders(),
    body: "{}",
  });
  if (!prep.ok) throw new Error("prepare " + prep.status + " " + (await prep.text()).slice(0, 300));
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/outdoor_places_commit_import", {
    method: "POST",
    headers: dbHeaders(),
    body: JSON.stringify({ p_source: source, p_notes: notes }),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error("commit " + r.status + " " + txt.slice(0, 300));
  return JSON.parse(txt);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = req.headers.get("x-import-secret") || "";
  if (!(await checkSecret(secret))) return json({ error: "unauthorized" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const action = body && body.action;
  try {
    if (action === "begin") {
      await truncateStaging();
      return json({ ok: true, action });
    }
    if (action === "batch") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (rows.length > 500) return json({ error: "batch_too_large" }, 413);
      await insertBatch(rows);
      return json({ ok: true, inserted: rows.length });
    }
    if (action === "commit") {
      const result = await commitImport(String(body.source || "import"), body.notes ? String(body.notes) : null);
      return json({ ok: true, result });
    }
    if (action === "abort") {
      await truncateStaging();
      return json({ ok: true, action });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    return json({ error: "import_failed", message: String((e as Error).message || e) }, 500);
  }
});
