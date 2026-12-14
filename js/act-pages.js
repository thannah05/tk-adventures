/* Page configs for the activity pages. Each page lists its result groups; TT_ACT does the search, loading, and rendering. */
window.TT_ACT_PAGES = (function () {
  "use strict";
  var A = window.TT_ACT, esc = A.esc, cap = A.cap;

  /* ----- curated trail guide entries (Ouray, Moab, Palo Duro, Hot Springs) ----- */
  var TYPE_LABEL = { rock: "Rock crawling", trail: "Trail riding (ATV / UTV / OHV)", overland: "Overland" };
  function guideLine(g) {
    var geo = g.geo && window.TT_TRAIL_GEO && TT_TRAIL_GEO[g.geo];
    return geo ? geo.pts.map(function (p) { return { lat: p[0], lon: p[1] }; }) : null;
  }
  function guideItems(c, radius, typeTest) {
    var G = window.TT_TRAIL_GUIDE; if (!G) return [];
    var out = [];
    G.list.forEach(function (g) {
      if (typeTest && !typeTest(g)) return;
      var line = guideLine(g), best = null, bestMi = 1e9;
      (line || (g.pt ? [g.pt] : [])).forEach(function (p) { var mi = A.distMi(c, p); if (mi < bestMi) { bestMi = mi; best = p; } });
      if (!best || bestMi > radius) return;
      out.push({ id: "g-" + g.id, guide: g, name: g.name, kind: g.types.map(function (t) { return TYPE_LABEL[t]; }).join(" · "), lat: best.lat, lon: best.lon, mi: bestMi, curated: true, line: line,
        src: g.src, more: g.more || [] });
    });
    return out.sort(function (a, b) { return a.mi - b.mi; });
  }
  function guideInfo(it) {
    var g = it.guide;
    return [g.diff && g.diff.text, g.len && g.len.text, g.status, g.season, g.geoNote].filter(Boolean);
  }
  function srcLinks(it) {
    var l = [];
    if (it.src) l.push(it.src);
    (it.more || []).slice(0, 2).forEach(function (m) { l.push(m); });
    return l;
  }
  function osmInfo(it, keys) {
    var t = it.tags || {}, out = [];
    keys.forEach(function (k) {
      if (t[k[0]] == null) return;
      out.push(k[1] + ": " + String(t[k[0]]).replace(/_/g, " "));
    });
    return out;
  }
  function commonLinks(it, opts) {
    opts = opts || {};
    var l = [{ label: "Directions", url: A.dirUrl(it) }];
    if (it.osm) l.push({ label: "OpenStreetMap", url: it.osm });
    if (opts.onx) l.push({ label: "Open in onX Offroad", url: A.onxUrl(it) });
    if (opts.to && !it.unnamed) l.push({ label: "Search on Trails Offroad", url: A.toUrl(it.name) });
    if (it.tags && (it.tags.website || it.tags["contact:website"])) l.push({ label: "Website", url: it.tags.website || it.tags["contact:website"] });
    return l;
  }
  /* stepped radius: try smaller circles first so dense areas stay fast */
  function stepped(c, radius, steps, min, run) {
    var list = steps.filter(function (s) { return s < radius; }).concat([radius]);
    function go(i) {
      return run(list[i]).then(function (items) {
        if (items.length >= min || i === list.length - 1) return { items: items, within: list[i] };
        return go(i + 1);
      });
    }
    return go(0);
  }
  function osmQuery(ctx, filters, c, mi, limit, timeout) {
    return ctx.overpass("[out:json][timeout:" + (timeout || 40) + "]" + ctx.bbox(mi, c) + ";(" + filters.map(function (f) { return f + ";"; }).join("") + ");" + (limit ? "out center tags " + limit : "out center tags") + ";", { fresh: ctx.fresh, ms: 40000 });
  }

  /* Run filter sets as separate parallel queries; keep whatever answers.
     Fails only if every part fails; otherwise marks the result partial. */
  function splitQuery(ctx, parts, c, mi, limit) {
    var bad = 0, firstErr = null;
    return Promise.all(parts.map(function (p) {
      return osmQuery(ctx, p, c, mi, limit).then(function (j) { return j.elements || []; }, function (e) { bad++; firstErr = firstErr || e; return []; });
    })).then(function (lists) {
      if (bad === parts.length) throw firstErr;
      var out = [].concat.apply([], lists);
      out.partialFail = bad;
      return out;
    });
  }
  function partialMsg(n, total) { return n ? n + " of " + total + " OpenStreetMap lookups for this section did not answer, so some places may be missing." : ""; }


  /* ----- government trail data + saved OpenStreetMap trail snapshot (js/trail-sources.js) ----- */
  function srcItems(list) {
    return (list || []).map(function (x) {
      var it = { id: x.id, name: x.name, kind: x.kind, lat: x.lat, lon: x.lon, mi: x.mi, parts: x.parts || 1, tags: {},
        srcLabel: x.srcLabel, also: x.also || [], line: x.line || null, trailSrc: x };
      if (x.src === "osm") it.osm = "https://www.openstreetmap.org/" + (x.id.indexOf("osmr") === 0 ? "relation/" : "way/") + x.id.replace(/^osm[wr]/, "");
      return it;
    });
  }
  function srcInfo(it) {
    var x = it.trailSrc; if (!x) return [];
    var out = [];
    if (x.uses && x.uses.length && x.src !== "blm") out.push("Open to: " + x.uses.join(", "));
    if (x.level != null && x.src === "mvum") out.push("Maintenance level " + x.level);
    if (x.surface) out.push("Surface: " + x.surface);
    if (x.seasonal && /seasonal/i.test(x.seasonal)) out.push("Seasonal" + (x.open ? ", open " + x.open : ""));
    else if (x.open && x.src === "nfs") out.push("Managed season " + x.open);
    if (x.forest) out.push(x.forest);
    if (x.tt) out.push("Track grade " + x.tt);
    if (it.also && it.also.length) out.push("Also in " + it.also.join(", "));
    return out;
  }
  /* New sources first; live OpenStreetMap only if the saved snapshot could not be loaded and nothing else came back. */
  function withTrailSources(category, c, r, osmFallback) {
    if (!window.TT_TRAIL_SRC) return osmFallback();
    return TT_TRAIL_SRC.load(category, c, r).then(function (res) {
      var items = srcItems(res.items);
      if (res.snapshotMissing && !items.length) {
        return osmFallback().then(function (o) { o.partial = "Saved trail data did not load, so these results come from live OpenStreetMap."; return o; }, function () { throw new Error("Trail sources did not load"); });
      }
      var out = { items: items, within: r };
      var failedGov = (res.failed || []).filter(function (f) { return f !== "OpenStreetMap snapshot"; });
      if (failedGov.length) out.partial = failedGov.join(", ") + " did not answer, so some trails may be missing.";
      return out;
    }, function () { return osmFallback(); });
  }

  /* ============ OFF-ROAD ============ */
  var OFF_RE = "ATV|OHV|ORV|Off[- ]?Road|Offroad|Off-Highway|Motocross|(^| )MX( |$)|4x4|UTV|Dirt Bike|Riding Area|SVRA";
  /* Parks: ask Overpass only for the area types (fast, indexed tags) and pick the off-road ones here by
     sport or name. Name regexes on the server made these lookups time out (parts 2 and 3 of the old split query). */
  var OFF_PARK_TAGS = [
    'nwr["sport"~"^(motocross|atv|4x4|offroad|off_road)$"]["name"]',
    'nwr["leisure"="track"]["sport"]["name"]',
    'nwr["motor_vehicle"="designated"]["leisure"]["name"]'
  ];
  var OFF_PARK_FILT = [
    'nwr["leisure"~"^(park|sports_centre|nature_reserve)$"]["name"]',
    'nwr["landuse"="recreation_ground"]["name"]',
    'nwr["boundary"="protected_area"]["name"]'
  ];
  var OFF_NAME_RE = /ATV|OHV|ORV|Off[- ]?Road|Offroad|Off-Highway|Motocross|\bMX\b|4x4|UTV|Dirt Bike|Riding Area|SVRA/i;
  var OFF_AREA_RE = /OHV|ORV|Off-Highway|Riding Area|SVRA/i;
  function offParkMatch(t) {
    var s = (t.sport || "").toLowerCase(), n = t.name || "";
    if (t.highway && !t.leisure && !/motocross|atv|4x4|offroad|off_road/.test(s)) return false;
    if (/bmx|karting|motor$/.test(s) && !/motocross|atv|4x4|offroad/.test(s)) return false;
    if (/motocross|atv|4x4|offroad|off_road/.test(s)) return true;
    if (t.leisure === "track" && /dirt/.test(s)) return true;
    if (t.leisure === "nature_reserve" || t.boundary === "protected_area") return OFF_AREA_RE.test(n);
    if (t.leisure === "park" || t.leisure === "sports_centre" || t.landuse === "recreation_ground") return OFF_NAME_RE.test(n);
    return OFF_NAME_RE.test(n) && !t.highway;
  }
  function offParkKind(t) {
    var s = (t.sport || "").toLowerCase(), n = (t.name || "");
    if (/motocross/.test(s) || /motocross|\bMX\b/i.test(n)) return "Motocross track";
    if (/atv|utv/.test(s) || /ATV|UTV/i.test(n)) return "ATV / UTV park";
    if (/4x4|offroad|off_road/.test(s) || /4x4|jeep|off[- ]?road/i.test(n)) return "Off-road park";
    if (/OHV|ORV|Off-Highway|SVRA|Riding Area/i.test(n)) return "OHV area";
    if (t.leisure === "track") return "Motorsport track";
    return "Off-road area";
  }
  /* USDA Forest Service recreation sites with an OHV activity (public domain, apps.fs.usda.gov EDW
     RecreationOpportunities). Used alongside OpenStreetMap, which does not map many OHV areas (for example
     Mill Creek near Oark, AR). Queried by bounding box around the searched place, so it works anywhere. */
  var USFS_OHV_URL = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0/query";
  function usfsOhv(c, r) {
    var dLat = r / 69.0, dLon = r / (69.0 * Math.max(0.2, Math.cos(c.lat * Math.PI / 180)));
    var q = "where=" + encodeURIComponent("markeractivity LIKE 'OHV%'") +
      "&geometry=" + encodeURIComponent([c.lon - dLon, c.lat - dLat, c.lon + dLon, c.lat + dLat].map(function (v) { return v.toFixed(4); }).join(",")) +
      "&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects" +
      "&outFields=" + encodeURIComponent("recareaname,latitude,longitude,forestname,markeractivity,recareaurl,recareaid") +
      "&returnGeometry=false&f=json";
    return parksFetchJson("usfs", c, r, USFS_OHV_URL + "?" + q, 20000, "USFS").then(function (j) {
      var seen = {}, out = [];
      ((j && j.features) || []).forEach(function (f) {
        var a = f.attributes || {}, lat = parseFloat(a.latitude), lon = parseFloat(a.longitude);
        if (!a.recareaname || !isFinite(lat) || !isFinite(lon)) return;
        var k = a.recareaid || a.recareaname;
        if (seen[k]) return;
        seen[k] = 1;
        var mi = A.distMi(c, { lat: lat, lon: lon });
        if (mi > r + 0.05) return;
        var url = a.recareaurl || "";
        out.push({ id: "usfs-" + k, name: a.recareaname, kind: "USFS OHV area", lat: lat, lon: lon, mi: mi, parts: 1,
          tags: { operator: a.forestname || "USDA Forest Service", website: url }, usfs: url, activity: a.markeractivity || "" });
      });
      return out.sort(function (x, y) { return x.mi - y.mi; });
    });
  }
  /* Researched OHV areas near Moab, shown even when OpenStreetMap does not answer.
     Coordinates: Sand Flats from the site's Moab data; White Wash from the center of its OpenStreetMap area (way 306818846). */
  var KNOWN_OHV = [
    { id: "known-sand-flats", name: "Sand Flats Recreation Area", kind: "OHV area (researched)", lat: 38.5750, lon: -109.5230, curated: true, parts: 1,
      src: { label: "BLM Sand Flats Recreation Area", url: "https://www.blm.gov/visit/sand-flats-recreation-area" }, more: [],
      knownNote: "BLM and Grand County recreation area east of Moab, with jeep trails including Hell's Revenge and Fins & Things. Entry fee." },
    { id: "known-white-wash", name: "White Wash Sand Dunes OHV Area", kind: "OHV area (researched)", lat: 38.7976, lon: -110.0340, curated: true, parts: 1,
      src: { label: "BLM Whitewash Sand Dunes Open OHV Area", url: "https://www.blm.gov/visit/whitewash-sand-dunes-open-ohv-area-and-trail-system" }, more: [],
      knownNote: "BLM open OHV riding area of about 1,400 acres, with designated trails outside the fenced dunes." }
  ];
  function knownOhv(c, r) {
    return KNOWN_OHV.map(function (k) { var it = {}; for (var f in k) it[f] = k[f]; it.mi = A.distMi(c, k); return it; })
      .filter(function (it) { return it.mi <= r + 0.05; });
  }
  /* Source order for off-road parks (no live Overpass, so the section never waits on public Overpass servers):
     1. BLM OHV Designated Areas + USDA Forest Service OHV sites, queried live in parallel;
     2. a saved OpenStreetMap parks snapshot (data/ohv-parks.json, refreshed monthly by a GitHub Action);
     3. hand-checked parks (trail guide park entries, researched Moab areas, verified private parks). */
  var BLM_OHV_URL = "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recreation_Sites_Facilities/MapServer/6/query";
  /* Browser cache for the government parks services: one entry per source, rounded location, and radius; 24 h expiry.
     Any storage or parse problem is ignored and the live service is queried instead. */
  var PARKS_CACHE_TTL = 24 * 60 * 60 * 1000, PARKS_CACHE_PREFIX = "tk.ohvcache.";
  function parksCacheKey(src, c, r) { return PARKS_CACHE_PREFIX + src + "." + c.lat.toFixed(2) + "," + c.lon.toFixed(2) + "." + Math.round(r); }
  function parksCacheGet(key) {
    try {
      var raw = localStorage.getItem(key); if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || typeof o.t !== "number" || !o.j || Date.now() - o.t > PARKS_CACHE_TTL || Date.now() < o.t) { try { localStorage.removeItem(key); } catch (e) {} return null; }
      return o.j;
    } catch (e) { return null; }
  }
  function parksCacheSet(key, j) {
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), j: j })); } catch (e) {
      /* Quota exceeded: drop old parks cache entries and try once more. */
      try {
        for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf(PARKS_CACHE_PREFIX) === 0) localStorage.removeItem(k); }
        localStorage.setItem(key, JSON.stringify({ t: Date.now(), j: j }));
      } catch (e2) { /* give up caching */ }
    }
  }
  function parksFetchJson(src, c, r, url, ms, label) {
    var key = parksCacheKey(src, c, r), hit = parksCacheGet(key);
    if (hit) return Promise.resolve(hit);
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined }).then(function (res) {
      if (!res.ok) throw new Error(label + " HTTP " + res.status);
      return res.json();
    }).then(function (j) {
      clearTimeout(timer);
      if (j && j.error) throw new Error(label + " error");
      if (j && Array.isArray(j.features)) parksCacheSet(key, j);
      return j;
    }, function (e) { clearTimeout(timer); throw e; });
  }
  function blmOhv(c, r) {
    var dLat = r / 69.0, dLon = r / (69.0 * Math.max(0.2, Math.cos(c.lat * Math.PI / 180)));
    var q = "where=1%3D1&geometry=" + encodeURIComponent([c.lon - dLon, c.lat - dLat, c.lon + dLon, c.lat + dLat].map(function (v) { return v.toFixed(4); }).join(",")) +
      "&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects" +
      "&outFields=" + encodeURIComponent("RecAreaName,RecAreaLatitude,RecAreaLongitude,ActivityNames,BLMRecURL,RecAreaID,State") +
      "&returnGeometry=false&f=json";
    return parksFetchJson("blm", c, r, BLM_OHV_URL + "?" + q, 15000, "BLM").then(function (j) {
      if (j && j.error) throw new Error("BLM error");
      var seen = {}, out = [];
      ((j && j.features) || []).forEach(function (f) {
        var a = f.attributes || {}, name = String(a.RecAreaName || "").replace(/\s+/g, " ").trim();
        var lat = parseFloat(a.RecAreaLatitude), lon = parseFloat(a.RecAreaLongitude);
        if (!name || !isFinite(lat) || !isFinite(lon)) return;
        /* Drop non-park entries: BLM offices, and units that do not list off-highway vehicle use (e.g. Wilderness areas). */
        if (/field office|district office|\boffice\b/i.test(name)) return;
        if (!/OFF HIGHWAY VEHICLE/i.test(a.ActivityNames || "")) return;
        var k = a.RecAreaID || name;
        if (seen[k]) return;
        seen[k] = 1;
        var mi = A.distMi(c, { lat: lat, lon: lon });
        if (mi > r + 0.05) return;
        var big = /wilderness|national conservation area|national monument/i.test(name);
        out.push({ id: "blm-" + k, name: name, kind: big ? "BLM area with OHV use" : "BLM OHV area", lat: lat, lon: lon, mi: mi, parts: 1,
          tags: { operator: "Bureau of Land Management" }, blm: a.BLMRecURL || "", srcLabel: "Bureau of Land Management" });
      });
      return out;
    });
  }
  var osmSnap = null;
  function osmSnapshot() {
    if (!osmSnap) {
      osmSnap = fetch("data/ohv-parks.json").then(function (res) { if (!res.ok) throw new Error("snapshot HTTP " + res.status); return res.json(); })
        .then(function (j) { return (j && j.parks) || []; }, function () { osmSnap = null; return []; });
    }
    return osmSnap;
  }
  function snapshotOhv(c, r) {
    return osmSnapshot().then(function (list) {
      return list.map(function (p) {
        return { id: "osmsnap-" + p.id, name: p.name, kind: p.kind || "Off-road area", lat: p.lat, lon: p.lon, mi: A.distMi(c, p), parts: 1,
          osm: "https://www.openstreetmap.org/" + ({ n: "node", w: "way", r: "relation" }[String(p.id)[0]] || "node") + "/" + String(p.id).slice(1), tags: {} };
      }).filter(function (it) { return it.mi <= r + 0.05; });
    });
  }
  /* Hand-checked private parks, each confirmed on its official site. */
  var PRIVATE_PARKS = [
    { id: "private-carter-orp", name: "Carter Off-Road Park", kind: "Off-road park (private, researched)", lat: 34.6713, lon: -92.4778, curated: true, parts: 1,
      src: { label: "Carter Off-Road Park official site", url: "https://www.carteroffroadpark.com/" }, more: [],
      knownNote: "Private off-road park at 7498 Anderson St, Alexander, AR, with woods trails, hills, mud pits, and camping." }
  ];
  function privateParks(c, r) {
    return PRIVATE_PARKS.map(function (k) { var it = {}; for (var f in k) it[f] = k[f]; it.mi = A.distMi(c, k); return it; })
      .filter(function (it) { return it.mi <= r + 0.05; });
  }
  function parkKey(n) {
    return String(n || "").toLowerCase().replace(/whitewash/g, "white wash").replace(/back[\s-]*country/g, "backcountry").replace(/\bnational\b/g, " ").replace(/&/g, " and ")
      .replace(/\b(ohv|orv|atv|off[- ]?road|offroad|off[- ]highway|area|open|trail|trails|system|recreation|sand dunes|dunes|park|and|the)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }
  /* Combine sources in priority order; a later source is skipped if an earlier one has the same park
     (same normalized name, or within 1.5 mi with a matching name stem). */
  function mergeParks() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      (arguments[i] || []).forEach(function (u) {
        var ku = parkKey(u.name), nu = String(u.name).toLowerCase().trim();
        var dup = out.some(function (x) {
          if (String(x.name).toLowerCase().trim() === nu) return true;
          var kx = parkKey(x.name), d = A.distMi(x, u);
          if (ku && kx && ku === kx && d < 25) return true;
          if (d < 1.5 && ku && kx && (ku.indexOf(kx) >= 0 || kx.indexOf(ku) >= 0)) return true;
          return d < 0.5 && /ohv|off-road/i.test(x.name || "") && /ohv|off-road/i.test(u.name || "");
        });
        if (!dup) out.push(u);
      });
    }
    return out.sort(function (a, b) { return a.mi - b.mi; });
  }
  function mergeUsfs(items, extra) {
    var out = items.slice();
    extra.forEach(function (u) {
      var dup = out.some(function (x) { return String(x.name).toLowerCase() === String(u.name).toLowerCase() || A.distMi(x, u) < 0.5 && /ohv|off-road/i.test(x.name || ""); });
      if (!dup) out.push(u);
    });
    return out.sort(function (a, b) { return a.mi - b.mi; });
  }
  var OFF_TRAIL_FILT = [
    'way["highway"="track"]["4wd_only"="yes"]["name"]',
    'way["highway"~"^(track|path)$"]["atv"~"^(yes|designated)$"]["name"]',
    'way["highway"~"^(track|path)$"]["ohv"~"^(yes|designated)$"]["name"]',
    'way["highway"="track"]["tracktype"~"^(grade4|grade5)$"]["name"]["motor_vehicle"!~"^(no|private)$"]'
  ];
  function offTrailKind(t) {
    if (t["4wd_only"] === "yes") return "4x4 trail (4WD only)";
    if (/yes|designated/.test(t.atv || "") || /yes|designated/.test(t.ohv || "")) return t.highway === "path" ? "ATV / OHV trail" : "ATV / OHV track";
    return "Rough track (grade 4-5)";
  }
  var offroad = {
    id: "offroad",
    essParkLabel: "Parks and trails",
    curatedNote: "the TK Adventure Co. researched trail guide",
    combined: { title: "Activities", note: "Every category in one place, closest first. The two closest in each are shown; use Show all for the rest." },
    groups: [
      { key: "curated", label: "Researched trails and parks", limit: 20,
        note: "From the TK Adventure Co. trail guide and destination packs (Ouray, Moab, Palo Duro, Hot Springs). Each one links to its source.",
        empty: "No researched off-road trails or parks", loadingText: "Checking the researched trail guide…",
        load: function (c, r) {
          var items = guideItems(c, r, function (g) { return g.types.indexOf("rock") >= 0 || g.types.indexOf("trail") >= 0 || g.types.indexOf("overland") >= 0; });
          var names = {}; items.forEach(function (i) { names[i.name.toLowerCase()] = 1; });
          A.packItems("OFFROAD", c, r).forEach(function (p) { if (!names[p.name.toLowerCase()]) { p.kind = p.rec.kind || "Off-road area"; items.push(p); } });
          return { items: items.sort(function (a, b) { return a.mi - b.mi; }), within: r };
        },
        info: function (it) { return it.guide ? guideInfo(it) : [it.rec && it.rec.note]; },
        links: function (it) { return srcLinks(it).concat([{ label: "Directions", url: A.dirUrl(it) }, { label: "Open in onX Offroad", url: A.onxUrl(it) }, { label: "Search on Trails Offroad", url: A.toUrl(it.name) }]); }
      },
      { key: "parks", label: "ATV, OHV, and off-road parks", limit: 15,
        note: "BLM OHV designated areas and USDA Forest Service OHV sites, plus off-road parks saved from OpenStreetMap and hand-checked parks. Fees, hours, and rules are not checked.",
        empty: "No off-road, ATV, or OHV parks found in BLM, USDA Forest Service, OpenStreetMap, or researched data", loadingText: "Looking up off-road and ATV parks…",
        load: function (c, r, ctx) {
          function ok(p) { return p.then(function (x) { return x || []; }, function () { return []; }); }
          var guide = guideItems(c, r, function (g) {
            return /park|OHV area/i.test(g.name || "") && (g.types || []).some(function (t) { return t === "rock" || t === "trail" || t === "overland"; });
          }).map(function (g) { g.kind = "Off-road park (researched)"; return g; }).concat(knownOhv(c, r)).concat(privateParks(c, r));
          return Promise.all([ok(blmOhv(c, r)), ok(usfsOhv(c, r)), ok(snapshotOhv(c, r))]).then(function (p) {
            var live = mergeParks(p[0], p[1]);
            return { items: mergeParks(live, p[2], guide), within: r };
          });
        },
        info: function (it) { return (it.knownNote ? [it.knownNote] : it.guide ? guideInfo(it) : []).concat(osmInfo(it, [["operator", "Operator"], ["opening_hours", "Hours (OSM)"], ["fee", "Fee"], ["access", "Access"], ["sport", "Sport"]])); },
        links: function (it) { var l = it.guide || it.src ? srcLinks(it) : []; return l.concat(commonLinks(it, { onx: true, to: true })).concat(it.usfs ? [{ label: "Forest Service page", url: it.usfs }] : []).concat(it.blm ? [{ label: "BLM page", url: it.blm }] : []); }
      },
      { key: "trails", label: "4x4 and ATV trails", limit: 15,
        note: "Forest Service motor-vehicle roads and trails (MVUM), Forest Service and BLM motorized trails, and OpenStreetMap tracks tagged 4WD, ATV or OHV or graded very rough. Distance is to the closest mapped part. Check the land manager for open seasons and vehicle rules.",
        empty: "No 4x4, ATV or motorized trails found", loadingText: "Looking up 4x4 and ATV trails…",
        load: function (c, r, ctx) {
          return withTrailSources("offroad", c, r, function () {
            return stepped(c, r, [25], 6, function (mi) {
              return osmQuery(ctx, OFF_TRAIL_FILT, c, mi, 500).then(function (j) { return ctx.toItems(j.elements, c, offTrailKind, { maxMi: mi }); });
            });
          });
        },
        info: function (it) { return it.trailSrc ? srcInfo(it) : osmInfo(it, [["surface", "Surface"], ["tracktype", "Track grade"], ["smoothness", "Smoothness"], ["4wd_only", "4WD only"], ["atv", "ATV"], ["ohv", "OHV"], ["access", "Access"], ["seasonal", "Seasonal"]]); },
        links: function (it) { return commonLinks(it, { onx: true, to: true }); }
      }
    ]
  };

  /* ============ HIKING (shown on the Overland page; the standalone Hiking page was folded into Overland) ============ */
  var hiking = {
    id: "hiking",
    essParkLabel: "Parks and trailheads",
    curatedNote: "researched destination packs",
    groups: [
      { key: "routes", label: "Closest hiking trails", limit: 15,
        note: "Forest Service and BLM hiking trails, plus named hiking routes and trails in OpenStreetMap, closest first. Distance is to the closest mapped part.",
        empty: "No hiking trails found", loadingText: "Looking up hiking trails…",
        load: function (c, r, ctx) {
          return withTrailSources("hike", c, r, function () {
          return stepped(c, r, [5, 15, 30], 8, function (mi) {
            return osmQuery(ctx, ['relation["route"~"^(hiking|foot)$"]["name"]', 'way["highway"="path"]["name"]["motor_vehicle"!="yes"]', 'way["highway"="footway"]["name"]["sac_scale"]'], c, mi, 600).then(function (j) {
              var items = ctx.toItems(j.elements, c, function (t, e) {
                if (e.type === "relation") return "Hiking route";
                if (/sidewalk|crossing/.test(t.footway || "")) return null;
                return t.sac_scale ? "Hiking trail (" + cap(t.sac_scale.replace(/_/g, " ")) + ")" : "Trail";
              }, { maxMi: mi });
              return items;
            });
          });
          });
        },
        info: function (it) {
          if (it.trailSrc) return srcInfo(it);
          var t = it.tags, out = [];
          if (t.distance) out.push("Length (OSM): " + t.distance + (/[a-z]/i.test(t.distance) ? "" : " km"));
          if (t.surface) out.push("Surface: " + t.surface.replace(/_/g, " "));
          if (t.operator) out.push(t.operator);
          if (t.network) out.push("Network: " + t.network.toUpperCase());
          if (t.bicycle === "designated" || t.bicycle === "yes") out.push("Bikes allowed (OSM)");
          if (t.dog) out.push("Dogs: " + t.dog);
          return out;
        },
        links: function (it) { return commonLinks(it); }
      },
      { key: "trailheads", label: "Trailheads", limit: 10,
        note: "Trailhead points mapped in OpenStreetMap.",
        empty: "No trailheads are mapped in OpenStreetMap", loadingText: "Looking up trailheads…",
        load: function (c, r, ctx) {
          return stepped(c, r, [10, 25], 4, function (mi) {
            return osmQuery(ctx, ['node["highway"="trailhead"]'], c, mi, 300).then(function (j) { return ctx.toItems(j.elements, c, function () { return "Trailhead"; }, { keepUnnamed: true, unnamed: "Trailhead (no name in OSM)", maxMi: mi }); });
          });
        },
        info: function (it) { return osmInfo(it, [["operator", "Operator"], ["fee", "Fee"], ["parking", "Parking"], ["toilets", "Toilets"]]); },
        links: function (it) { return commonLinks(it); }
      },
      { key: "curated", label: "Researched hikes", limit: 12,
        note: "From the TK Adventure Co. destination packs, each with its source.",
        empty: "No researched hikes for this area yet (researched areas: Ouray, Moab, Palo Duro, Hot Springs)",
        load: function (c, r) {
          var items = A.packItems("TRAILS", c, r, function (x) { return x.act === "hiking" ? "Hiking trail" : null; }).concat(A.packItems("HIKING_AREAS", c, r, function (x) { return x.kind || "Hiking area"; }));
          var seen = {}; items = items.filter(function (i) { var k = i.name.toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; });
          return { items: items.sort(function (a, b) { return a.mi - b.mi; }), within: r };
        },
        info: function (it) { var x = it.rec; return [x.diff, x.note, x.elev, x.season].filter(Boolean); },
        links: function (it) { return (it.src ? [it.src] : []).concat([{ label: "Directions", url: A.dirUrl(it) }]); }
      }
    ]
  };

  return { offroad: offroad, hiking: hiking, withTrailSources: withTrailSources, srcInfo: srcInfo, guideItems: guideItems, guideInfo: guideInfo, srcLinks: srcLinks, commonLinks: commonLinks, osmQuery: osmQuery, stepped: stepped, osmInfo: osmInfo, TYPE_LABEL: TYPE_LABEL };
})();
