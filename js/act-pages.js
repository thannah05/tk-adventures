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
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 20000);
    return fetch(USFS_OHV_URL + "?" + q, { signal: ctrl ? ctrl.signal : undefined }).then(function (res) {
      if (!res.ok) throw new Error("USFS HTTP " + res.status);
      return res.json();
    }).then(function (j) {
      clearTimeout(timer);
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
    }, function (e) { clearTimeout(timer); throw e; });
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
        note: "Places tagged in OpenStreetMap as motocross, ATV, 4x4, or off-road tracks and parks, or named as OHV or off-road parks, plus USDA Forest Service OHV areas. Fees, hours, and rules are not checked.",
        empty: "No off-road, ATV, or OHV parks found in OpenStreetMap or USDA Forest Service data", loadingText: "Looking up off-road and ATV parks…",
        load: function (c, r, ctx) {
          /* Two parallel lookups: sport/track tags (small, quick) and named park-type areas (bigger).
             Keep whatever answers; if only one does, show its results with a Retry note. */
          var parts = [OFF_PARK_TAGS, OFF_PARK_FILT], miss = 0;
          var osm = stepped(c, r, [25], 3, function (mi) {
            return splitQuery(ctx, parts, c, mi, 0).then(function (els) {
              miss = els.partialFail;
              return ctx.toItems(els, c, function (t) { return offParkMatch(t) ? offParkKind(t) : null; }, { maxMi: mi });
            });
          }).then(function (res) { res.partial = partialMsg(miss, parts.length); return res; }, function (err) { return { failed: err }; });
          var guide = guideItems(c, r, function (g) {
            return /park|OHV area/i.test(g.name || "") && (g.types || []).some(function (t) { return t === "rock" || t === "trail" || t === "overland"; });
          }).map(function (g) { g.kind = "Off-road park (researched)"; return g; }).concat(knownOhv(c, r));
          var usfs = usfsOhv(c, r).then(function (x) { return (x && x.length ? x : []).concat(guide); }, function () { return guide; });
          /* Don't let a stalled OpenStreetMap lookup hold back Forest Service and researched park results: after 25 s,
             show those (if any) with a note; otherwise keep waiting for OpenStreetMap as before. */
          var deadline = new Promise(function (resolve) { setTimeout(function () { resolve({ slow: true }); }, 25000); });
          var osmOrSlow = Promise.race([osm.then(function (res) { return { res: res }; }), deadline]).then(function (x) {
            if (!x.slow) return x;
            return usfs.then(function (extra) { return extra && extra.length ? { slow: true } : osm.then(function (res) { return { res: res }; }); });
          });
          return Promise.all([osmOrSlow, usfs]).then(function (pair) {
            var extra = pair[1];
            if (pair[0].slow) return { items: extra, within: r, partial: "OpenStreetMap is taking longer than usual, so only USDA Forest Service and researched OHV areas are shown for now. OpenStreetMap parks are added automatically if it answers.",
              later: osm.then(function (res) {
                if (res.failed) return { partial: "OpenStreetMap did not answer, so only USDA Forest Service and researched OHV areas are shown. Use Retry to try OpenStreetMap again." };
                var items = extra && extra.length ? mergeUsfs(res.items, extra) : res.items;
                return { items: items, within: res.within, partial: res.partial };
              }) };
            var res = pair[0].res;
            if (res.failed) {
              if (extra && extra.length) return { items: extra, within: r, partial: "OpenStreetMap did not answer, so only USDA Forest Service and researched OHV areas are shown. Use Retry to try OpenStreetMap again." };
              throw res.failed;
            }
            if (extra && extra.length) res.items = mergeUsfs(res.items, extra);
            return res;
          });
        },
        info: function (it) { return (it.knownNote ? [it.knownNote] : it.guide ? guideInfo(it) : []).concat(osmInfo(it, [["operator", "Operator"], ["opening_hours", "Hours (OSM)"], ["fee", "Fee"], ["access", "Access"], ["sport", "Sport"]])); },
        links: function (it) { var l = it.guide || it.src ? srcLinks(it) : []; return l.concat(commonLinks(it, { onx: true, to: true })).concat(it.usfs ? [{ label: "Forest Service page", url: it.usfs }] : []); }
      },
      { key: "trails", label: "4x4 and ATV trails", limit: 15,
        note: "Named tracks in OpenStreetMap tagged 4WD only, open to ATVs or OHVs, or graded as very rough (grade 4 or 5). Distance is to the closest mapped part. Check the land manager for open seasons and vehicle rules.",
        empty: "No named 4x4 or ATV trails are mapped in OpenStreetMap", loadingText: "Looking up 4x4 and ATV trails in OpenStreetMap…",
        load: function (c, r, ctx) {
          return stepped(c, r, [25], 6, function (mi) {
            return osmQuery(ctx, OFF_TRAIL_FILT, c, mi, 500).then(function (j) { return ctx.toItems(j.elements, c, offTrailKind, { maxMi: mi }); });
          });
        },
        info: function (it) { return osmInfo(it, [["surface", "Surface"], ["tracktype", "Track grade"], ["smoothness", "Smoothness"], ["4wd_only", "4WD only"], ["atv", "ATV"], ["ohv", "OHV"], ["access", "Access"], ["seasonal", "Seasonal"]]); },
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
        note: "Named hiking routes and trails in OpenStreetMap, closest first. Distance is to the closest mapped part. Lengths show only when OpenStreetMap lists one.",
        empty: "No named hiking trails are mapped in OpenStreetMap", loadingText: "Looking up hiking trails in OpenStreetMap…",
        load: function (c, r, ctx) {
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
        },
        info: function (it) {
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

  return { offroad: offroad, hiking: hiking, guideItems: guideItems, guideInfo: guideInfo, srcLinks: srcLinks, commonLinks: commonLinks, osmQuery: osmQuery, stepped: stepped, osmInfo: osmInfo, TYPE_LABEL: TYPE_LABEL };
})();
