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
    return ctx.overpass("[out:json][timeout:" + (timeout || 40) + "]" + ctx.bbox(mi, c) + ";(" + filters.map(function (f) { return f + ";"; }).join("") + ");out center tags " + (limit || 300) + ";", { fresh: ctx.fresh, ms: 40000 });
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
  var OFF_PARK_FILT = [
    'nwr["leisure"="track"]["sport"~"motocross|atv|4x4|offroad|off_road|dirt",i]',
    'nwr["sport"~"^(motocross|atv|4x4|offroad|off_road)$"]',
    'nwr["leisure"="park"]["name"~"' + OFF_RE + '",i]',
    'nwr["leisure"="sports_centre"]["name"~"' + OFF_RE + '",i]',
    'nwr["leisure"="nature_reserve"]["name"~"OHV|ORV|Off-Highway|Riding Area|SVRA",i]',
    'nwr["landuse"="recreation_ground"]["name"~"' + OFF_RE + '",i]',
    'nwr["boundary"="protected_area"]["name"~"OHV|ORV|Off-Highway|Riding Area|SVRA",i]'
  ];
  function offParkKind(t) {
    var s = (t.sport || "").toLowerCase(), n = (t.name || "");
    if (/motocross/.test(s) || /motocross|\bMX\b/i.test(n)) return "Motocross track";
    if (/atv|utv/.test(s) || /ATV|UTV/i.test(n)) return "ATV / UTV park";
    if (/4x4|offroad|off_road/.test(s) || /4x4|jeep|off[- ]?road/i.test(n)) return "Off-road park";
    if (/OHV|ORV|Off-Highway|SVRA|Riding Area/i.test(n)) return "OHV area";
    if (t.leisure === "track") return "Motorsport track";
    return "Off-road area";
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
        note: "Places tagged in OpenStreetMap as motocross, ATV, 4x4, or off-road tracks and parks, or named as OHV or off-road parks. Fees, hours, and rules are not checked.",
        empty: "No off-road or ATV parks are mapped in OpenStreetMap", loadingText: "Looking up off-road and ATV parks in OpenStreetMap…",
        load: function (c, r, ctx) {
          var parts = [OFF_PARK_FILT.slice(0, 2), OFF_PARK_FILT.slice(2, 4), OFF_PARK_FILT.slice(4)], miss = 0;
          return stepped(c, r, [25], 3, function (mi) {
            return splitQuery(ctx, parts, c, mi, 200).then(function (els) {
              miss = els.partialFail;
              return ctx.toItems(els, c, function (t) { return (t.highway && !t.leisure) || /bmx|karting|motor$/.test(t.sport || "") && !/motocross|atv|4x4|offroad/.test(t.sport || "") ? null : offParkKind(t); }, { maxMi: mi });
            });
          }).then(function (res) { res.partial = partialMsg(miss, parts.length); return res; });
        },
        info: function (it) { return osmInfo(it, [["operator", "Operator"], ["opening_hours", "Hours (OSM)"], ["fee", "Fee"], ["access", "Access"], ["sport", "Sport"]]); },
        links: function (it) { return commonLinks(it, { onx: true, to: true }); }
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
