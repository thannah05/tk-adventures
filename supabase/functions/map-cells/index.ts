// TK Adventure Co. — map-cells Edge Function
// Shared OSM grid-cell cache for the map (US only). Signed-out visitors can call it (verify_jwt = false).
// POST { cells: [{ x, y }, ...] }  ->  { cells: { "x:y": { places, fetched_at, cached, stale, error? } }, gridDeg: 0.25 }
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const GRID = 0.25;
const TTL_DAYS = 30;
const MAX_CELLS = 16;
const MAX_LIVE_CELLS = 4; // live Overpass cells per request
const MAX_LIVE_QUERIES = 2; // Overpass requests per request (cells are merged into 2x2 blocks)
const MIRROR_TIMEOUT_MS = 12_000;
const LIVE_BUDGET_MS = 32_000;
// US bounds (CONUS + Alaska + Hawaii): lon -180..-65, lat 18..72 (whole cells must fit)
const X_MIN = -720, X_MAX = -261, Y_MIN = 72, Y_MAX = 287;

const MIRRORS = [
  "https://overpass.openstreetmap.fr/api/interpreter", // fastest from Supabase edge in testing (overpass-rust, worldwide data)
  "https://overpass-api.de/api/interpreter", // main instance; needs a descriptive User-Agent with contact
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter", // reliable but ~8-9s per query
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
let preferredMirror: string | null = null; // remembered per warm instance

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}

type Cell = { x: number; y: number };
type Place = {
  type: string; id: number; lat: number; lon: number;
  cat: string; kind?: string; tags: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
};
type CellOut = {
  places: Place[]; fetched_at: string | null; cached: boolean; stale: boolean;
  error?: string; retry?: boolean;
};

const key = (c: Cell) => c.x + ":" + c.y;

// ---------- DB (service_role, server-side only) ----------
function dbHeaders(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { apikey: SERVICE_KEY, "Content-Type": "application/json", ...extra };
  if (SERVICE_KEY.split(".").length === 3) h.Authorization = "Bearer " + SERVICE_KEY; // legacy JWT key
  return h;
}

async function dbRead(cells: Cell[]) {
  const or = "(" + cells.map((c) => "and(cell_x.eq." + c.x + ",cell_y.eq." + c.y + ")").join(",") + ")";
  const url = SUPABASE_URL + "/rest/v1/map_cells?select=cell_x,cell_y,payload,fetched_at,expires_at&or=" + encodeURIComponent(or);
  const r = await fetch(url, { headers: dbHeaders() });
  if (!r.ok) throw new Error("db read " + r.status + " " + (await r.text()).slice(0, 200));
  return (await r.json()) as { cell_x: number; cell_y: number; payload: Place[]; fetched_at: string; expires_at: string }[];
}

async function dbUpsert(rows: { cell_x: number; cell_y: number; payload: Place[]; fetched_at: string; expires_at: string }[]) {
  if (!rows.length) return;
  const r = await fetch(SUPABASE_URL + "/rest/v1/map_cells?on_conflict=cell_x,cell_y", {
    method: "POST",
    headers: dbHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(rows),
  });
  if (!r.ok) console.error("db upsert failed", r.status, (await r.text()).slice(0, 300));
}

async function dbTouch(cells: Cell[]) {
  if (!cells.length) return;
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/map_cells_touch", {
    method: "POST",
    headers: dbHeaders(),
    body: JSON.stringify({ p_x: cells.map((c) => c.x), p_y: cells.map((c) => c.y) }),
  });
  if (!r.ok) console.error("touch failed", r.status);
}

// ---------- Overpass ----------
function buildQuery(s: number, w: number, n: number, e: number, nCells: number) {
  const b = "(" + [s, w, n, e].map((v) => v.toFixed(4)).join(",") + ")";
  const L = (per: number) => Math.round(per * nCells);
  // Each category has its own set + output limit so no category (e.g. peaks) can crowd out others.
  const sets: [string, string[], number][] = [
    ["camp", ['nw["tourism"~"^(camp_site|caravan_site|alpine_hut|wilderness_hut)$"]' + b], L(90)],
    ["th", ['nw["highway"="trailhead"]' + b, 'node["information"="trailhead"]' + b], L(90)],
    ["ohv", [
      'nw["leisure"="offroad_park"]' + b,
      'nw["sport"~"^(motocross|atv|4x4|offroad|off_road)$"]["name"]' + b,
      'nw["leisure"~"^(park|recreation_ground)$"]["name"~"OHV|ORV|Off.?Road|Offroad|SVRA|ATV Park",i]' + b,
      'nw["tourism"]["name"~"OHV|ORV|Off.?Road|Offroad|SVRA",i]' + b,
    ], L(50)],
    ["fuel", ['nw["amenity"="fuel"]' + b], L(60)],
    ["food", ['nw["amenity"~"^(restaurant|fast_food|cafe|pub|bar|diner|food_court)$"]["name"]' + b], L(110)],
    ["rep", [
      'nw["shop"~"^(car_repair|motorcycle_repair|bicycle_repair|tyres|car_parts|atv|car|motorcycle)$"]' + b,
      'nw["amenity"="car_repair"]' + b,
      'nw["craft"~"^(car_repair|mechanic)$"]' + b,
      'nw["service:vehicle:repair"="yes"]' + b,
    ], L(60)],
    ["emg", [
      'nw["amenity"~"^(hospital|clinic|police|fire_station|ranger_station)$"]' + b,
      'nw["healthcare"~"^(hospital|clinic|urgent_care)$"]' + b,
      'nw["emergency"~"^(mountain_rescue|ambulance_station)$"]' + b,
    ], L(60)],
    ["see", [
      'nw["tourism"~"^(viewpoint|attraction|museum)$"]' + b,
      'nw["waterway"="waterfall"]' + b,
      'nw["natural"~"^(hot_spring|arch|cave_entrance)$"]' + b,
      'nw["historic"~"^(monument|memorial|ruins|mine|ghost_town|castle)$"]["name"]' + b,
    ], L(90)],
    ["pk", ['node["natural"="peak"]["name"]["ele"]' + b], L(40)],
  ];
  const out: string[] = ["[out:json][timeout:25];"];
  for (const [name, clauses, lim] of sets) {
    out.push("(" + clauses.map((c) => c + ";").join("") + ")->." + name + ";");
    out.push("node." + name + ";out " + lim + ";");
    if (name !== "pk") out.push("way." + name + ";out tags center " + lim + ";");
  }
  out.push('way["highway"~"^(path|footway)$"]["name"]' + b + ";out tags geom " + L(40) + ";");
  return out.join("\n");
}

async function fetchMirror(url: string, query: string, ms: number) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json",
        "User-Agent": "TKAdventureCo-map-cache/1.0 (+https://github.com/thannah05/tk-adventures; https://thannah05.github.io/tk-adventures/)",
      },
      body: "data=" + encodeURIComponent(query),
      signal: ctrl.signal,
    });
    if (!r.ok) { r.body?.cancel(); throw new Error("HTTP " + r.status); }
    const txt = await r.text();
    if (!txt || /^\s*</.test(txt)) throw new Error("html error page");
    const j = JSON.parse(txt);
    if (!j || !Array.isArray(j.elements)) throw new Error("bad json");
    // A remark means a runtime error / timeout: data may be partial, never cache it.
    if (j.remark && /error|timed out|out of memory/i.test(j.remark)) throw new Error("remark: " + String(j.remark).slice(0, 120));
    return j.elements as any[];
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error("timeout");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function overpass(query: string, deadline: number) {
  const order = preferredMirror ? [preferredMirror, ...MIRRORS.filter((m) => m !== preferredMirror)] : MIRRORS;
  const attempts: string[] = [];
  for (const url of order) {
    const left = deadline - Date.now();
    if (left < 2500) break;
    const t0 = Date.now();
    try {
      const els = await fetchMirror(url, query, Math.min(MIRROR_TIMEOUT_MS, left));
      preferredMirror = url;
      attempts.push(new URL(url).host + " ok " + (Date.now() - t0) + "ms");
      return { elements: els, attempts };
    } catch (e) {
      attempts.push(new URL(url).host + " " + (e as Error).message + " " + (Date.now() - t0) + "ms");
      if (preferredMirror === url) preferredMirror = null;
    }
  }
  return { elements: null, attempts };
}

// ---------- Normalization (mirrors classifyElement in js/area-overlays.js) ----------
function classify(t: Record<string, string>): { cat: string; kind?: string } | null {
  const am = t.amenity || "";
  if (/^(hospital|clinic|police|fire_station|ranger_station)$/.test(am) ||
      /^(hospital|clinic|urgent_care)$/.test(t.healthcare || "") ||
      /^(mountain_rescue|ambulance_station)$/.test(t.emergency || "")) return { cat: "emergency" };
  if (/^(car_repair|motorcycle_repair|bicycle_repair|tyres|car_parts|atv|car|motorcycle)$/.test(t.shop || "") ||
      am === "car_repair" || /^(car_repair|mechanic)$/.test(t.craft || "") ||
      (t["service:vehicle:repair"] === "yes" && am !== "fuel")) return { cat: "poi", kind: "repair" };
  const sport = (t.sport || "").toLowerCase();
  const ohvTrailhead = (t.highway === "trailhead" || t.information === "trailhead") && !!t.name &&
      /\b(OHV|ORV|SVRA)\b|Off[- ]?Road|Offroad|\bATV\b|\b4x4\b/i.test(t.name) &&
      !/\b(repair|sales|rental|shop|store|dealer|school|hotel|motel)\b/i.test(t.name);
  if (t.leisure === "offroad_park" || ohvTrailhead ||
      (/^(motocross|atv|4x4|offroad|off_road)$/.test(sport) && t.name) ||
      ((t.leisure === "park" || t.leisure === "recreation_ground" || t.tourism) && t.name &&
        /\b(OHV|ORV|SVRA)\b|Off[- ]?Road|Offroad|ATV Park/i.test(t.name) &&
        !/\b(repair|sales|rental|shop|store|dealer|school|hotel|motel)\b/i.test(t.name))) return { cat: "ohv" };
  if (am === "fuel") return { cat: "fuel" };
  if (/^(camp_site|caravan_site|alpine_hut|wilderness_hut)$/.test(t.tourism || "")) return { cat: "camp" };
  if (t.highway === "trailhead" || t.information === "trailhead" || t.route === "hiking" ||
      ((t.highway === "path" || t.highway === "footway") && t.name)) {
    if (t.footway === "sidewalk" || t.footway === "crossing") return null;
    return { cat: "hiking" };
  }
  if (/^(restaurant|fast_food|cafe|pub|bar|diner|food_court)$/.test(am)) return { cat: "poi", kind: "restaurant" };
  if (/^(viewpoint|attraction|museum)$/.test(t.tourism || "") || t.waterway === "waterfall" ||
      /^(hot_spring|arch|cave_entrance|peak)$/.test(t.natural || "") ||
      /^(monument|memorial|ruins|mine|ghost_town|castle)$/.test(t.historic || "")) return { cat: "mustsee" };
  return null;
}

const DROP_TAG = /^(source|note|fixme|FIXME|created_by|tiger:|gnis:|nhd:|NHD:|import|attribution|check_date|survey|lacounty:|massgis:|osak:|is_in|old_name|alt_name:|official_name:|name:|ref:|not:|was:|building:|roof:|height$|start_date$|layer$)/;
function compactTags(t: Record<string, string>) {
  const o: Record<string, string> = {};
  for (const k in t) {
    if (k === "name") { o[k] = t[k]; continue; }
    if (DROP_TAG.test(k)) continue;
    const v = String(t[k]);
    o[k] = v.length > 400 ? v.slice(0, 400) : v;
  }
  return o;
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
function simplifyGeom(g: { lat: number; lon: number }[], max = 60) {
  const step = Math.max(1, Math.ceil(g.length / max));
  const out: { lat: number; lon: number }[] = [];
  for (let i = 0; i < g.length; i += step) out.push({ lat: r5(g[i].lat), lon: r5(g[i].lon) });
  const last = g[g.length - 1];
  if (out[out.length - 1].lat !== r5(last.lat) || out[out.length - 1].lon !== r5(last.lon)) out.push({ lat: r5(last.lat), lon: r5(last.lon) });
  return out;
}

// Per-cell caps (frontend re-caps across cells by distance)
const CAPS: Record<string, number> = { camp: 60, hiking: 80, ohv: 40, fuel: 45, restaurant: 55, repair: 40, emergency: 40, mustsee: 70 };
const PEAK_CAP = 12; // natural=peak can never take more than this many must-see slots per cell
const PATH_CAP = 25; // named path/footway lines per cell (trailheads take priority)

function normalizeIntoCells(elements: any[], wanted: Set<string>) {
  const seen = new Set<string>();
  const byCell = new Map<string, Place[]>();
  for (const el of elements) {
    if (!el || !el.tags || (el.type !== "node" && el.type !== "way")) continue;
    const k = el.type + "/" + el.id;
    if (seen.has(k)) continue;
    seen.add(k);
    const t = el.tags as Record<string, string>;
    const cls = classify(t);
    if (!cls) continue;
    const name = String(t.name || t.brand || t.operator || "").trim();
    if (!name && (cls.cat === "hiking" || cls.kind === "restaurant" || cls.cat === "ohv")) continue;
    let lat: number | null = null, lon: number | null = null;
    let geometry: { lat: number; lon: number }[] | undefined;
    if (typeof el.lat === "number") { lat = el.lat; lon = el.lon; }
    else if (el.center) { lat = el.center.lat; lon = el.center.lon; }
    if (Array.isArray(el.geometry) && el.geometry.length >= 2) {
      const g = el.geometry.filter((p: any) => p && typeof p.lat === "number");
      if (g.length >= 2) {
        geometry = simplifyGeom(g);
        if (lat === null) { const mid = g[Math.floor(g.length / 2)]; lat = mid.lat; lon = mid.lon; }
      }
    }
    if (lat === null || lon === null) continue;
    const ck = Math.floor(lon / GRID) + ":" + Math.floor(lat / GRID);
    if (!wanted.has(ck)) continue;
    const p: Place = { type: el.type, id: el.id, lat: r6(lat), lon: r6(lon), cat: cls.cat, tags: compactTags(t) };
    if (cls.kind) p.kind = cls.kind;
    if (geometry) p.geometry = geometry;
    if (!byCell.has(ck)) byCell.set(ck, []);
    byCell.get(ck)!.push(p);
  }
  const result = new Map<string, Place[]>();
  for (const ck of wanted) {
    const list = byCell.get(ck) ?? [];
    // Prefer richer records; peaks ordered by elevation
    const richness = (p: Place) => Object.keys(p.tags).length + (p.tags.name ? 5 : 0) + (p.tags.website ? 2 : 0);
    list.sort((a, b) => richness(b) - richness(a));
    const counts: Record<string, number> = {};
    let peaks = 0, paths = 0;
    const peakList = list.filter((p) => p.tags.natural === "peak").sort((a, b) => (parseFloat(b.tags.ele) || 0) - (parseFloat(a.tags.ele) || 0));
    const ordered = [...list.filter((p) => p.tags.natural !== "peak"), ...peakList]; // peaks only fill leftover must-see slots
    const kept: Place[] = [];
    for (const p of ordered) {
      const bucket = p.kind || p.cat;
      if (p.tags.natural === "peak") { if (peaks >= PEAK_CAP) continue; peaks++; }
      if (p.cat === "hiking" && p.geometry && !p.tags.highway?.includes("trailhead")) { if (paths >= PATH_CAP) continue; paths++; }
      counts[bucket] = (counts[bucket] || 0) + 1;
      if (counts[bucket] > (CAPS[bucket] ?? 60)) continue;
      kept.push(p);
    }
    result.set(ck, kept);
  }
  return result;
}

// ---------- Live fetch (merged 2x2 blocks) ----------
function groupCells(cells: Cell[]) {
  const groups = new Map<string, Cell[]>();
  for (const c of cells) {
    const g = Math.floor(c.x / 2) + ":" + Math.floor(c.y / 2);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(c);
  }
  return [...groups.values()];
}

async function liveFetch(cells: Cell[], deadline: number) {
  const out = new Map<string, Place[] | null>();
  const log: string[] = [];
  for (const group of groupCells(cells)) {
    const xs = group.map((c) => c.x), ys = group.map((c) => c.y);
    const w = Math.min(...xs) * GRID, e = (Math.max(...xs) + 1) * GRID;
    const s = Math.min(...ys) * GRID, n = (Math.max(...ys) + 1) * GRID;
    const span = (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
    const { elements, attempts } = await overpass(buildQuery(s, w, n, e, span), deadline);
    log.push(group.map(key).join(",") + " -> " + attempts.join("; "));
    if (!elements) { group.forEach((c) => out.set(key(c), null)); continue; }
    const norm = normalizeIntoCells(elements, new Set(group.map(key)));
    group.forEach((c) => out.set(key(c), norm.get(key(c)) ?? []));
  }
  return { out, log };
}

async function fetchAndStore(cells: Cell[], deadline: number) {
  const { out, log } = await liveFetch(cells, deadline);
  const now = new Date();
  const exp = new Date(now.getTime() + TTL_DAYS * 86400_000);
  const rows = [];
  for (const c of cells) {
    const places = out.get(key(c));
    if (places) rows.push({ cell_x: c.x, cell_y: c.y, payload: places, fetched_at: now.toISOString(), expires_at: exp.toISOString() });
  }
  await dbUpsert(rows);
  return { out, log, fetchedAt: now.toISOString() };
}

function pickLive(cells: Cell[]) {
  // Take whole 2x2 blocks in request order (client sends the most important cells first)
  const picked: Cell[] = [], deferred: Cell[] = [];
  let queries = 0;
  for (const g of groupCells(cells)) {
    if (queries < MAX_LIVE_QUERIES && picked.length + g.length <= MAX_LIVE_CELLS) { picked.push(...g); queries++; }
    else deferred.push(...g);
  }
  return { picked, deferred };
}

function parseCells(body: any): Cell[] | string {
  if (!body || !Array.isArray(body.cells)) return "body must be { cells: [{ x, y }, ...] }";
  if (body.cells.length < 1) return "cells must not be empty";
  if (body.cells.length > MAX_CELLS) return "too many cells (max " + MAX_CELLS + ")";
  const seen = new Set<string>();
  const out: Cell[] = [];
  for (const c of body.cells) {
    if (!c || !Number.isInteger(c.x) || !Number.isInteger(c.y)) return "each cell needs integer x and y";
    if (c.x < X_MIN || c.x > X_MAX || c.y < Y_MIN || c.y > Y_MAX) return "cell " + c.x + ":" + c.y + " is outside the supported US area";
    const k = c.x + ":" + c.y;
    if (!seen.has(k)) { seen.add(k); out.push({ x: c.x, y: c.y }); }
  }
  return out;
}

function background(p: Promise<unknown>) {
  const er = (globalThis as any).EdgeRuntime;
  if (er && typeof er.waitUntil === "function") er.waitUntil(p.catch((e) => console.error("bg", e)));
  else p.catch((e) => console.error("bg", e));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST, OPTIONS" });
  const t0 = Date.now();
  const raw = await req.text();
  if (raw.length > 4096) return json({ error: "body_too_large" }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
  const cells = parseCells(body);
  if (typeof cells === "string") return json({ error: "invalid_request", message: cells }, 400);

  let rows: Awaited<ReturnType<typeof dbRead>> = [];
  const tDb = Date.now();
  try { rows = await dbRead(cells); } catch (e) { console.error(e); }
  const dbMs = Date.now() - tDb;
  const byKey = new Map(rows.map((r) => [r.cell_x + ":" + r.cell_y, r]));
  const now = Date.now();
  const result: Record<string, CellOut> = {};
  const hits: Cell[] = [], staleCells: Cell[] = [], missing: Cell[] = [];
  for (const c of cells) {
    const r = byKey.get(key(c));
    if (!r) { missing.push(c); continue; }
    const stale = new Date(r.expires_at).getTime() <= now;
    result[key(c)] = { places: r.payload, fetched_at: r.fetched_at, cached: true, stale };
    hits.push(c);
    if (stale) staleCells.push(c);
  }

  let upstream: string[] = [];
  if (missing.length) {
    const { picked, deferred } = pickLive(missing);
    const { out, log, fetchedAt } = await fetchAndStore(picked, t0 + LIVE_BUDGET_MS);
    upstream = log;
    for (const c of picked) {
      const places = out.get(key(c));
      result[key(c)] = places
        ? { places, fetched_at: fetchedAt, cached: false, stale: false }
        : { places: [], fetched_at: null, cached: false, stale: false, error: "upstream_unavailable", retry: true };
    }
    for (const c of deferred) {
      result[key(c)] = { places: [], fetched_at: null, cached: false, stale: false, error: "deferred", retry: true };
    }
  }

  if (staleCells.length) {
    const { picked } = pickLive(staleCells);
    background(fetchAndStore(picked, Date.now() + LIVE_BUDGET_MS));
  }
  if (hits.length) background(dbTouch(hits));

  // Keep response key order matching the request
  const ordered: Record<string, CellOut> = {};
  for (const c of cells) ordered[key(c)] = result[key(c)];
  return json({
    cells: ordered,
    gridDeg: GRID,
    meta: { ms: Date.now() - t0, db_ms: dbMs, region: Deno.env.get("SB_REGION") ?? null, hits: hits.length, stale: staleCells.length, live: missing.length, upstream },
  }, 200, { "Cache-Control": "no-store" });
});
