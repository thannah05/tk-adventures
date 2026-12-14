/* Trail sources for the Off-road, Overland and Planner pages (every destination, not only curated packs).
   Order: US government trail data queried live (CORS open, no key, public domain / BLM public data),
   then a saved OpenStreetMap trail snapshot (data/trails/, refreshed monthly by a GitHub Action),
   then live Overpass only as a last resort when the snapshot files cannot be loaded.
     - USDA Forest Service MVUM roads (EDW_MVUM_01 layer 1) and MVUM trails (layer 2): motor-vehicle routes,
       with allowed vehicles and open dates.
     - USDA Forest Service National Forest System trails (EDW_TrailNFSPublish_01 layer 0): all NFS trails,
       with motorized / hiking use.
     - BLM GTLF public routes (BLM_Natl_GTLF_Public_Display layers 0-4): BLM roads and trails.
   Government responses are cached in localStorage per source, rounded location and radius for 24 hours
   (same pattern as the parks cache). Nothing here invents data. */
window.TT_TRAIL_SRC = (function () {
  "use strict";
  var USFS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/";
  var BLM = "https://gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer/";
  var SNAP_DIR = "data/trails/";
  var TTL = 24 * 60 * 60 * 1000, PREFIX = "tk.trailcache.";
  var SRC_LABEL = { mvum: "USDA Forest Service", nfs: "USDA Forest Service", blm: "Bureau of Land Management", osm: "OpenStreetMap" };

  function distMi(a, b) {
    var R = 3958.8, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function envelope(c, r) {
    var dLat = r / 69.0, dLon = r / (69.0 * Math.max(0.2, Math.cos(c.lat * Math.PI / 180)));
    return { s: c.lat - dLat, n: c.lat + dLat, w: c.lon - dLon, e: c.lon + dLon };
  }

  /* ---------- 24 h per-destination cache ---------- */
  function cacheKey(src, c, r) { return PREFIX + src + "." + c.lat.toFixed(2) + "," + c.lon.toFixed(2) + "." + Math.round(r); }
  function cacheGet(key) {
    try {
      var raw = localStorage.getItem(key); if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || typeof o.t !== "number" || !o.j || Date.now() - o.t > TTL || Date.now() < o.t) { try { localStorage.removeItem(key); } catch (e) {} return null; }
      return o.j;
    } catch (e) { return null; }
  }
  function cacheSet(key, j) {
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), j: j })); } catch (e) {
      try {
        for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf(PREFIX) === 0) localStorage.removeItem(k); }
        localStorage.setItem(key, JSON.stringify({ t: Date.now(), j: j }));
      } catch (e2) { /* give up caching */ }
    }
  }

  /* ---------- ArcGIS queries (paged, simplified geometry) ---------- */
  function arcgis(src, c, r, layerUrl, fields, fresh) {
    var key = cacheKey(src, c, r), hit = fresh ? null : cacheGet(key);
    if (hit) return Promise.resolve(hit);
    var env = envelope(c, r);
    function page(offset, acc) {
      var p = new URLSearchParams({
        where: "1=1", geometry: [env.w, env.s, env.e, env.n].map(function (v) { return v.toFixed(4); }).join(","),
        geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
        outFields: fields, returnGeometry: "true", outSR: "4326", maxAllowableOffset: "0.0008", geometryPrecision: "5",
        resultOffset: String(offset), resultRecordCount: "2000", f: "json"
      });
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 25000);
      return fetch(layerUrl + "?" + p.toString(), { signal: ctrl ? ctrl.signal : undefined }).then(function (res) {
        clearTimeout(timer);
        if (!res.ok) throw new Error(src + " HTTP " + res.status);
        return res.json();
      }, function (e) { clearTimeout(timer); throw e; }).then(function (j) {
        if (!j || j.error || !Array.isArray(j.features)) throw new Error(src + " error");
        acc = acc.concat(j.features);
        if (j.exceededTransferLimit && j.features.length && offset < 8000) return page(offset + j.features.length, acc);
        return acc;
      });
    }
    return page(0, []).then(function (feats) {
      /* Keep only what the page needs, so cached entries stay small. */
      var slim = feats.map(function (f) {
        var paths = (f.geometry && f.geometry.paths) || [];
        return { a: f.attributes || {}, p: paths.map(function (ln) { return ln.map(function (xy) { return [Math.round(xy[1] * 1e5) / 1e5, Math.round(xy[0] * 1e5) / 1e5]; }); }) };
      }).filter(function (f) { return f.p.length; });
      cacheSet(key, slim);
      return slim;
    });
  }

  /* Nearest vertex of any line to the center; returns {mi, pt}. */
  function nearest(lines, c) {
    var best = { mi: Infinity, pt: null };
    lines.forEach(function (ln) {
      ln.forEach(function (p) {
        var d = distMi(c, { lat: p[0], lon: p[1] });
        if (d < best.mi) best = { mi: d, pt: p };
      });
    });
    return best;
  }

  function titleCase(s) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    if (!s) return s;
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s\-\/(])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); })
      .replace(/\bFs\b/g, "FS").replace(/\bFr\b/g, "FR").replace(/\bBlm\b/g, "BLM").replace(/\b(\d+)([a-z])\b/g, function (m, n, l) { return n + l.toUpperCase(); });
  }
  function normName(n) {
    return String(n || "").toLowerCase().replace(/#\s*\d+.*$/, "").replace(/\(\d+\)/g, "")
      .replace(/\b(road|rd|trail|trl|route|the|fs|fr|forest|service|national|recreation)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }
  function isOpen(v) { return v != null && /open/i.test(String(v)); }
  function dates(v) { v = v == null ? "" : String(v).trim(); return v && v !== "01/01-12/31" ? v.replace("-", " to ") : ""; }

  /* Group line pieces by source + normalized name; distance = closest piece. */
  function groupPieces(pieces) {
    var byKey = {}, out = [];
    pieces.forEach(function (pc) {
      var k = pc.src + "|" + (normName(pc.name) || pc.id);
      var g = byKey[k];
      if (!g) { byKey[k] = pc; pc.parts = 1; pc.lines = pc.lines.slice(); out.push(pc); return; }
      g.parts++;
      g.lines = g.lines.concat(pc.lines);
      if (pc.mi < g.mi) { g.mi = pc.mi; g.lat = pc.lat; g.lon = pc.lon; }
      (pc.uses || []).forEach(function (u) { if (g.uses.indexOf(u) < 0) g.uses.push(u); });
      /* OpenStreetMap pieces of one trail can carry different tags; keep the union. */
      if (typeof pc.flags === "number") {
        g.flags = (g.flags || 0) | pc.flags;
      }
      if (!g.tt && pc.tt) g.tt = pc.tt;
      if (!g.surface && pc.surface) g.surface = pc.surface;
      if (pc.motor) g.motor = true;
      if (pc.rough) g.rough = true;
    });
    return out;
  }

  /* ---------- USFS MVUM roads ---------- */
  var MVUM_ROAD_FIELDS = "objectid,id,name,operationalmaintlevel,surfacetype,seasonal,passengervehicle,highclearancevehicle,highclearancevehicle_datesopen,fourwd_gt50inches,atv,atv_datesopen,motorcycle,forestname,jurisdiction";
  function mvumRoads(c, r, fresh) {
    return arcgis("mvumroads", c, r, USFS + "EDW_MVUM_01/MapServer/1/query", MVUM_ROAD_FIELDS, fresh).then(function (fs) {
      var out = [];
      fs.forEach(function (f) {
        var a = f.a, nm = String(a.name || "").trim() || String(a.id || "").trim();
        if (!nm || /^(road|trail|unnamed|unknown)$/i.test(nm) || /admin|picnic|pavilion|campground loop|dump station/i.test(nm)) return;
        var near = nearest(f.p, c); if (!near.pt || near.mi > r + 0.05) return;
        var ml = String(a.operationalmaintlevel || "");
        var lvl = /^\s*(\d)/.exec(ml); lvl = lvl ? Number(lvl[1]) : null;
        var uses = [];
        if (isOpen(a.highclearancevehicle)) uses.push("high clearance");
        if (isOpen(a.fourwd_gt50inches)) uses.push("4WD");
        if (isOpen(a.atv)) uses.push("ATV");
        if (isOpen(a.motorcycle)) uses.push("motorcycle");
        var name = titleCase(nm);
        if (/^[\d.]+[A-Z]?$/i.test(name) || /^\d/.test(name)) name = "Forest Road " + name;
        else if (!/\b(road|rd|route|trail|hwy|highway)\b/i.test(name)) name = name + " Road";
        out.push({ id: "mvumr-" + a.objectid, name: name, src: "mvum", srcLabel: SRC_LABEL.mvum, lines: f.p, lat: near.pt[0], lon: near.pt[1], mi: near.mi,
          level: lvl, passenger: isOpen(a.passengervehicle), uses: uses, seasonal: a.seasonal || "", open: dates(a.highclearancevehicle_datesopen || a.atv_datesopen),
          surface: a.surfacetype ? String(a.surfacetype).replace(/^[A-Z]+ - /, "").toLowerCase() : "", forest: a.forestname || "",
          rough: lvl != null && lvl <= 2 });
      });
      return groupPieces(out);
    });
  }

  /* ---------- USFS MVUM trails (motorized) ---------- */
  var MVUM_TRAIL_FIELDS = "objectid,id,name,mvum_symbol_name,seasonal,atv,atv_datesopen,motorcycle,motorcycle_datesopen,fourwd_gt50inches,otherwheeled_ohv,trailclass,forestname";
  function mvumTrails(c, r, fresh) {
    return arcgis("mvumtrails", c, r, USFS + "EDW_MVUM_01/MapServer/2/query", MVUM_TRAIL_FIELDS, fresh).then(function (fs) {
      var out = [];
      fs.forEach(function (f) {
        var a = f.a, nm = a.name || a.id; if (!nm) return;
        var near = nearest(f.p, c); if (!near.pt || near.mi > r + 0.05) return;
        var uses = [];
        if (isOpen(a.fourwd_gt50inches)) uses.push("4WD");
        if (isOpen(a.atv)) uses.push("ATV");
        if (isOpen(a.motorcycle)) uses.push("motorcycle");
        if (isOpen(a.otherwheeled_ohv)) uses.push("OHV");
        var name = titleCase(nm); if (!/trail/i.test(name)) name += " Trail";
        out.push({ id: "mvumt-" + a.objectid, name: name, src: "mvum", srcLabel: SRC_LABEL.mvum, lines: f.p, lat: near.pt[0], lon: near.pt[1], mi: near.mi,
          uses: uses, seasonal: a.seasonal || "", open: dates(a.atv_datesopen || a.motorcycle_datesopen), forest: a.forestname || "", motor: true });
      });
      return groupPieces(out);
    });
  }

  /* ---------- USFS National Forest System trails ---------- */
  var NFS_FIELDS = "objectid,trail_name,trail_no,trail_type,terra_motorized,atv_managed,motorcycle_managed,fourwd_managed,hiker_pedestrian_managed,bicycle_managed,trail_class,trail_surface";
  function nfsTrails(c, r, fresh) {
    return arcgis("nfstrails", c, r, USFS + "EDW_TrailNFSPublish_01/MapServer/0/query", NFS_FIELDS, fresh).then(function (fs) {
      var out = [];
      fs.forEach(function (f) {
        var a = f.a, nm = a.trail_name || (a.trail_no ? "Trail " + a.trail_no : ""); if (!nm) return;
        if (a.trail_type && /snow|water/i.test(a.trail_type)) return;
        var near = nearest(f.p, c); if (!near.pt || near.mi > r + 0.05) return;
        var motor = a.terra_motorized === "Y" || !!(a.atv_managed || a.motorcycle_managed || a.fourwd_managed);
        var uses = [];
        if (a.fourwd_managed) uses.push("4WD");
        if (a.atv_managed) uses.push("ATV");
        if (a.motorcycle_managed) uses.push("motorcycle");
        var name = titleCase(nm); if (!/trail|road|path/i.test(name)) name += " Trail";
        out.push({ id: "nfs-" + a.objectid, name: name, src: "nfs", srcLabel: SRC_LABEL.nfs, lines: f.p, lat: near.pt[0], lon: near.pt[1], mi: near.mi,
          motor: motor, hike: !motor || !!a.hiker_pedestrian_managed, uses: uses, open: dates(a.hiker_pedestrian_managed || a.motorcycle_managed || a.atv_managed),
          trailClass: a.trail_class || "", surface: a.trail_surface ? String(a.trail_surface).toLowerCase() : "", no: a.trail_no || "" });
      });
      return groupPieces(out);
    });
  }

  /* ---------- BLM GTLF routes ---------- */
  var BLM_FIELDS = "OBJECTID,ROUTE_PRMRY_NM,PLAN_ASSET_CLASS,PLAN_OHV_ROUTE_DSGNTN,OBSRVE_SRFCE_TYPE,PLAN_MODE_TRNSPRT,PLAN_SEASON_RSTRCT_CODE,ADMIN_ST";
  var BLM_LAYERS = [
    { l: 0, kind: "road", motor: true }, { l: 1, kind: "road", motor: true, limited: true },
    { l: 2, kind: "trail", motor: true }, { l: 3, kind: "trail", motor: true, limited: true },
    { l: 4, kind: "trail", motor: false }
  ];
  function blmRoutes(c, r, fresh) {
    return Promise.all(BLM_LAYERS.map(function (def) {
      return arcgis("blm" + def.l, c, r, BLM + def.l + "/query", BLM_FIELDS, fresh).then(function (fs) { return { def: def, fs: fs }; }, function () { return { def: def, fs: null }; });
    })).then(function (parts) {
      var out = [], failed = 0;
      parts.forEach(function (p) {
        if (!p.fs) { failed++; return; }
        p.fs.forEach(function (f) {
          var a = f.a, nm = a.ROUTE_PRMRY_NM;
          if (!nm || /^(unknown|unnamed)$/i.test(String(nm).trim()) || /parking|interp/i.test(nm)) return;
          var near = nearest(f.p, c); if (!near.pt || near.mi > r + 0.05) return;
          var name = titleCase(nm);
          out.push({ id: "blm" + p.def.l + "-" + a.OBJECTID, name: name, src: "blm", srcLabel: SRC_LABEL.blm, lines: f.p, lat: near.pt[0], lon: near.pt[1], mi: near.mi,
            kind: p.def.kind, motor: p.def.motor, limited: !!p.def.limited, surface: a.OBSRVE_SRFCE_TYPE ? String(a.OBSRVE_SRFCE_TYPE).toLowerCase() : "",
            dsg: a.PLAN_OHV_ROUTE_DSGNTN || "", uses: p.def.motor ? ["motorized"] : [] });
        });
      });
      if (failed === BLM_LAYERS.length) throw new Error("BLM routes unavailable");
      return groupPieces(out);
    });
  }

  /* ---------- saved OpenStreetMap snapshot ---------- */
  var snapIndex = null, tileCache = {};
  function getJson(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function loadIndex() {
    if (!snapIndex) snapIndex = getJson(SNAP_DIR + "index.json").catch(function (e) { snapIndex = null; throw e; });
    return snapIndex;
  }
  /* Tiles are gzip files of delta-encoded coordinates (tools/pack-trail-snapshot.py).
     Falls back to the older plain .json tile if a .json.gz is not there. */
  function decodeTile(buf) {
    var bytes = new Uint8Array(buf);
    var gz = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    var textP;
    if (gz && typeof DecompressionStream !== "undefined") {
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      textP = new Response(stream).text();
    } else if (gz) {
      return Promise.reject(new Error("gzip not supported"));
    } else {
      textP = Promise.resolve(new TextDecoder().decode(bytes));
    }
    return textP.then(function (text) {
      var t = JSON.parse(text);
      if (t && t.v === 2 && Array.isArray(t.recs)) {
        var scale = Math.pow(10, t.e || 4);
        t.recs.forEach(function (rec) {
          var enc = rec[6] || [], pts = [], x = 0, y = 0;
          for (var i = 0; i + 1 < enc.length; i += 2) {
            x += enc[i]; y += enc[i + 1];
            pts.push([x / scale, y / scale]);
          }
          rec[6] = pts;
        });
      }
      return t;
    });
  }
  function loadTile(name) {
    if (!tileCache[name]) {
      tileCache[name] = fetch(SNAP_DIR + name + ".json.gz").then(function (r) {
        if (r.ok) return r.arrayBuffer().then(decodeTile);
        return getJson(SNAP_DIR + name + ".json");
      }).catch(function () { return { recs: [] }; });
    }
    return tileCache[name];
  }
  function tilesFor(c, r, idx) {
    var env = envelope(c, r + 5), step = idx.step || 2, want = {}, have = {};
    (idx.tiles || []).forEach(function (t) { have[t] = 1; });
    var out = [];
    for (var la = Math.floor(env.s / step) * step; la <= env.n; la += step)
      for (var lo = Math.floor(env.w / step) * step; lo <= env.e; lo += step)
        ["w", "r", "u"].forEach(function (k) { var n = k + "_" + la + "_" + lo; if (have[n] && !want[n]) { want[n] = 1; out.push(n); } });
    return out;
  }
  var STREET_RE = /\b(street|st|avenue|ave|alley|drive|dr|court|ct|lane|ln|boulevard|blvd|circle|cir|place|pl|terrace|way)\b\.?(,?\s+(north|south|east|west|n|s|e|w|ne|nw|se|sw))?$/i;
  var BAD_NAME_RE = /^(out of service|practice slope|trail|path|road|track|unnamed)$/i;
  function osmSnapshot(c, r) {
    return loadIndex().then(function (idx) {
      return Promise.all(tilesFor(c, r, idx).map(loadTile)).then(function (tiles) {
        var ways = [], rels = [];
        tiles.forEach(function (t, i) {
          var isRel = false;
          (t.recs || []).forEach(function (rec) {
            var lines = [rec[6]];
            var near = nearest(lines, c); if (!near.pt || near.mi > r + 0.05) return;
            var o = { id: "osm" + rec[0], name: rec[1], hw: rec[2], flags: rec[3] || 0, tt: rec[4] || "", surface: rec[5] || "",
              lines: lines, lat: near.pt[0], lon: near.pt[1], mi: near.mi, src: "osm", srcLabel: "OpenStreetMap" };
            if (String(rec[0]).charAt(0) === "r") rels.push(o); else ways.push(o);
          });
        });
        return { ways: groupPieces(ways), rels: groupPieces(rels), generated: idx.generated };
      });
    });
  }
  function osmOffroad(o) {
    var f = o.flags;
    if (f & 512) return false;
    if (PRIVATE_NAME_RE.test(o.name)) return false;
    if (/snowmobile/i.test(o.name) && !(f & (1 | 2 | 4 | 8))) return false;
    if ((f & 1024) && !(f & (1 | 2 | 4 | 8 | 16 | 32))) return false;
    if (BAD_NAME_RE.test(o.name)) return false;
    if (f & (1 | 2 | 4 | 8)) return true;
    if (f & 16) return !STREET_RE.test(o.name);
    if (f & 32) return true;
    return false;
  }
  function osmOffroadKind(o) {
    var f = o.flags;
    if (f & 1) return "4x4 trail (4WD only)";
    if (f & (4 | 8)) return o.hw === "path" ? "ATV / OHV trail" : "ATV / OHV track";
    if (f & 2) return "4x4 track";
    if (f & 32) return "Motorcycle track";
    return "Rough track (grade 4-5)";
  }
  var PRIVATE_NAME_RE = /\b(private|privte|driveway)\b/i;
  function osmBackroad(o) {
    if (["track", "unclassified", "tertiary"].indexOf(o.hw) < 0 || (o.flags & 512)) return false;
    if (PRIVATE_NAME_RE.test(o.name) || STREET_RE.test(o.name)) return false;
    if (o.hw !== "track") return !/^(unknown|unnamed)$/i.test(o.name);
    if (BAD_NAME_RE.test(o.name)) return false;
    if (o.flags & 64) return true;
    if (!(o.flags & (1 | 16)) && /^(gravel|dirt|unpaved|compacted|ground|fine_gravel)$/.test(o.surface)) return !STREET_RE.test(o.name);
    return false;
  }
  function osmHike(o) {
    if (o.flags & 512) return false;
    if (/snowmobile|^snow/i.test(o.name)) return false;
    if ((o.flags & 1024) && /snowmobile/i.test(o.name)) return false;
    if ((o.flags & 128) && !/^\d/.test(o.name)) return true;
    return false;
  }

  /* ---------- merge + dedupe across sources ---------- */
  function dedupeMerge(lists) {
    var out = [];
    lists.forEach(function (list) {
      (list || []).forEach(function (it) {
        var n = normName(it.name);
        var dup = null;
        for (var i = 0; i < out.length && n; i++) {
          var m = normName(out[i].name);
          if (!m) continue;
          if ((m === n || (n.length >= 5 && m.length >= 5 && (m.indexOf(n) === 0 || n.indexOf(m) === 0))) && distMi(out[i], it) < 4) { dup = out[i]; break; }
        }
        if (!dup) { it.also = []; out.push(it); return; }
        if (dup.srcLabel !== it.srcLabel && dup.also.indexOf(it.srcLabel) < 0) dup.also.push(it.srcLabel);
        if (it.mi < dup.mi) { dup.mi = it.mi; }
      });
    });
    return out.sort(function (a, b) { return a.mi - b.mi; });
  }

  function ok(p) { return p.then(function (v) { return { v: v }; }, function (e) { return { err: e }; }); }

  /* category: "offroad" | "backroad" | "hike" */
  function load(category, c, r, opts) {
    opts = opts || {};
    var fresh = !!opts.fresh;
    var jobs = {
      mvumR: ok(mvumRoads(c, r, fresh)), mvumT: ok(mvumTrails(c, r, fresh)), nfs: ok(nfsTrails(c, r, fresh)),
      blm: ok(blmRoutes(c, r, fresh)), osm: ok(osmSnapshot(c, r))
    };
    return Promise.all([jobs.mvumR, jobs.mvumT, jobs.nfs, jobs.blm, jobs.osm]).then(function (res) {
      var mvumR = res[0].v || [], mvumT = res[1].v || [], nfs = res[2].v || [], blm = res[3].v || [], osm = res[4].v;
      var lists = [], sources = [], failed = [];
      [["USFS MVUM roads", res[0]], ["USFS MVUM trails", res[1]], ["USFS trails", res[2]], ["BLM routes", res[3]], ["OpenStreetMap snapshot", res[4]]].forEach(function (x) { if (x[1].err) failed.push(x[0]); });
      if (category === "offroad") {
        lists.push(mvumT.map(function (x) { return tag(x, "Motorized trail" + (x.uses.length ? " (" + x.uses.join(", ") + ")" : "")); }));
        lists.push(nfs.filter(function (x) { return x.motor; }).map(function (x) { return tag(x, "Motorized trail" + (x.uses.length ? " (" + x.uses.join(", ") + ")" : "")); }));
        lists.push(mvumR.filter(function (x) { return x.rough; }).map(function (x) { return tag(x, "High-clearance / 4x4 forest road"); }));
        lists.push(blm.filter(function (x) { return x.motor && x.kind === "trail"; }).map(function (x) { return tag(x, "BLM motorized trail"); }));
        lists.push(blm.filter(function (x) { return x.motor && x.kind === "road" && (x.limited || /natural|dirt|native|primitive|sand|gravel/i.test(x.surface)); }).map(function (x) { return tag(x, "BLM 4x4 / primitive road"); }));
        if (osm) lists.push(osm.ways.filter(osmOffroad).map(function (x) { return tag(x, osmOffroadKind(x)); }));
      } else if (category === "backroad") {
        lists.push(mvumR.filter(function (x) { return !x.rough || x.passenger; }).map(function (x) { return tag(x, x.rough ? "Forest road" : "Forest road (passenger car)"); }));
        lists.push(mvumR.filter(function (x) { return x.rough && !x.passenger; }).map(function (x) { return tag(x, "High-clearance forest road"); }));
        lists.push(blm.filter(function (x) { return x.kind === "road"; }).map(function (x) { return tag(x, "BLM road"); }));
        if (osm) lists.push(osm.ways.filter(osmBackroad).map(function (x) { return tag(x, "Unpaved track"); }));
      } else {
        lists.push(nfs.filter(function (x) { return !x.motor; }).map(function (x) { return tag(x, "Hiking trail"); }));
        lists.push(blm.filter(function (x) { return !x.motor && x.kind === "trail"; }).map(function (x) { return tag(x, "BLM trail"); }));
        if (osm) {
          lists.push(osm.rels.filter(function (x) { return x.hw !== "mtb"; }).map(function (x) { return tag(x, "Hiking route"); }));
          lists.push(osm.ways.filter(osmHike).map(function (x) { return tag(x, x.flags & 256 ? "Hiking trail" : "Trail"); }));
        }
      }
      var items = dedupeMerge(lists);
      if (category === "offroad") {
        /* Real trails and rough tracks first, then high-clearance forest and BLM roads, each closest first. */
        items.forEach(function (it) { it.rank = /forest road|primitive road/i.test(it.kind || "") ? 1 : 0; });
        items.sort(function (a, b) { return a.rank - b.rank || a.mi - b.mi; });
      }
      items.forEach(function (it) {
        it.line = flatten(it.lines);
        it.tags = it.tags || {};
      });
      sources = uniq(items.map(function (x) { return x.srcLabel; }));
      return { items: items, sources: sources, failed: failed, snapshotOk: !!osm, snapshotMissing: !osm };
    });
  }
  function tag(x, kind) { var o = {}; for (var k in x) o[k] = x[k]; o.kind = kind; return o; }
  function uniq(a) { var s = {}, o = []; a.forEach(function (x) { if (!s[x]) { s[x] = 1; o.push(x); } }); return o; }
  /* Longest piece as the map line (pieces are simplified already). */
  function flatten(lines) {
    if (!lines || !lines.length) return null;
    var best = lines[0];
    lines.forEach(function (l) { if (l.length > best.length) best = l; });
    return best.length > 1 ? best.map(function (p) { return { lat: p[0], lon: p[1] }; }) : null;
  }

  return { load: load, normName: normName, distMi: distMi, SRC_LABEL: SRC_LABEL };
})();
