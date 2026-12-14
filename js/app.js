/* TK Adventure Co. beta app. Static, no backend. Destination-driven catalogs. */
(function () {
  "use strict";
  var D = window.TT_DATA, G = window.TT_GPX, GEO = window.TT_TRAILS || {};
  var DEST_KEY = "trailtrip.dest.v1";
  var $ = function (id) { return document.getElementById(id); };
  function setSum(id, text) { var n = $(id); if (n) n.textContent = text; }
  function nameList(arr, n) {
    var names = arr.slice(0, n).map(function (x) { return x.name.split("&")[0].trim(); });
    return names.join(", ") + (arr.length > n ? "…" : "");
  }
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  var MODES = {
    jeep: { label: "Trails and Crawling", fileSlug: "trails-and-crawling", note: "Builds a route from your hotel or camp to the trailheads, for areas with no cell service such as Engineer Pass and Cinnamon Pass." },
    overland: { label: "Overland", fileSlug: "overland", note: "Replaces hotels with camps (RV hookup, tent, dispersed, National Forest and BLM land), with an amenity filter. Adds quick stops (fuel, water, food, air-up, trash) along the route, on the map and in your GPX." }
  };
  var LENGTHS = {
    weekend: { label: "Weekend", unit: "Day", count: 2, text: "2 days" },
    week: { label: "Week", unit: "Day", count: 7, text: "7 days" },
    year: { label: "Year", unit: "Month", count: 12, text: "12 months" }
  };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var ACT_LABEL = {};
  D.ACTIVITIES.forEach(function (a) { ACT_LABEL[a.id] = a.label; });
  var TRAIL_COLOR = {
    poughkeepsie: "#c45c26",
    blackbear: "#8b1e3f",
    engineer: "#2f6a9a",
    cinnamon: "#c47f17",
    imogene: "#2f6a3a"
  };

  var PICKS_KEY = "trailtrip.picks.v1";
  var TRIP_KEY = "trailtrip.trip.v1";
  function loadArr(key) {
    try {
      var raw = window.localStorage.getItem(key);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (err) { return []; }
  }
  function saveArr(key, arr) {
    try { window.localStorage.setItem(key, JSON.stringify(arr)); return true; }
    catch (err) { return false; }
  }

  var state = {
    dest: null,
    acts: { offroad: true, hiking: true, fishing: false, scenic: true, photo: false },
    length: "weekend",
    mode: "jeep",
    fileMode: "single",
    start: "auto",
    picks: loadArr(PICKS_KEY),
    tripStops: loadArr(TRIP_KEY),
    pinMode: false,
    shownRests: [],
    loadingPlaces: false,
    sectionError: {},
    googleAttr: false,
    trailSel: [],
    campKinds: [],
    campReq: [],
    nightCamp: {}
  };
  var INTEREST_KEY = "trailtrip.interests.v1";
  var INTERESTS = [
    { id: "offroad", label: "Off-road", cards: ["trails-card", "guide-card", "offroad-card", "plan-card"], osm: ["trails", "offroad"], act: "offroad" },
    { id: "overland", label: "Overland & hiking", cards: ["overland-card", "hiking-card", "guide-card", "plan-card", "safety-card"], osm: ["hiking"], act: null },
    { id: "camping", label: "Camping", cards: ["stay-card", "plan-card"], osm: ["lodging"], act: null },
    { id: "fishing", label: "Fishing", cards: ["lakes-card", "plan-card"], osm: ["lakes"], act: "fishing" },
    { id: "parks", label: "Parks", cards: ["stateparks-card", "natparks-card", "plan-card"], osm: ["stateParks", "nationalParks"], act: null },
    { id: "food", label: "Food & breweries", cards: ["eat-card", "brew-card"], osm: ["restaurants", "breweries"], act: null },
    { id: "lodging", label: "Lodging", cards: ["stay-card"], osm: ["lodging"], act: null },
    { id: "clubs", label: "Club events", cards: ["clubs-card"], osm: [], act: null },
    { id: "scenic", label: "Scenic drives", cards: ["plan-card"], osm: [], act: "scenic" },
    { id: "photo", label: "Photography", cards: ["plan-card"], osm: [], act: "photo" }
  ];
  var DEFAULT_INTERESTS = ["offroad", "camping", "parks", "food", "lodging", "clubs", "scenic"];
  var interestsTouched = false;
  function loadInterests() {
    try {
      var raw = localStorage.getItem(INTEREST_KEY);
      if (!raw) return null;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return null;
      interestsTouched = true;
      var mapped = migrateInterests(arr);
      if (arr.indexOf("hiking") >= 0) { try { localStorage.setItem(INTEREST_KEY, JSON.stringify(mapped)); } catch (e2) { /* ignore */ } }
      return mapped;
    } catch (e) { return null; }
  }
  /* Hiking was folded into Overland: an old "hiking" pick becomes "overland". Same storage key. */
  function migrateInterests(arr) {
    var out = [];
    (arr || []).forEach(function (id) {
      if (id === "hiking") id = "overland";
      if (out.indexOf(id) < 0 && INTERESTS.some(function (x) { return x.id === id; })) out.push(id);
    });
    return out;
  }
  function saveInterests() {
    try { localStorage.setItem(INTEREST_KEY, JSON.stringify(state.interests)); } catch (e) { /* ignore */ }
    interestsTouched = true;
  }
  function hasInterest(id) { return (state.interests || []).indexOf(id) >= 0; }
  function isOverlandTrip() { return state.mode === "overland" || hasInterest("overland"); }
  function osmWanted() {
    var set = {};
    INTERESTS.forEach(function (it) {
      if (!hasInterest(it.id)) return;
      (it.osm || []).forEach(function (n) { set[n] = 1; });
    });
    /* Off-road parks come from BLM, Forest Service, the saved OpenStreetMap snapshot, and hand-checked lists,
       so the planner does not send the off-road parks Overpass query. */
    delete set.offroad;
    return Object.keys(set);
  }
  function syncActsFromInterests() {
    INTERESTS.forEach(function (it) {
      if (it.act) state.acts[it.act] = hasInterest(it.id);
    });
  }
  function applyInterestVisibility() {
    var show = { "plan-card": false };
    INTERESTS.forEach(function (it) {
      if (!hasInterest(it.id)) return;
      (it.cards || []).forEach(function (id) { show[id] = true; });
    });
    /* Weather and the map stay visible. Overland quick stops (fuel) stay on in Overland mode. */
    if (state.mode === "overland") { show["overland-card"] = true; show["hiking-card"] = true; show["safety-card"] = true; }
    /* Overland trips swap the Activities step for the Safety step (safety.html). */
    var overTrip = isOverlandTrip();
    var cats = ["eat-card","brew-card","offroad-card","stateparks-card","natparks-card","lakes-card"];
    show["activities-card"] = !overTrip && cats.some(function (id) { return show[id]; });
    ["eat-card","brew-card","stay-card","plan-card","trails-card","guide-card","offroad-card","stateparks-card","natparks-card","lakes-card","hiking-card","clubs-card","overland-card","activities-card","safety-card"].forEach(function (id) {
      var el = $(id); if (!el) return;
      var on = !!show[id];
      var was = !el.hidden;
      el.hidden = !on;
      if (el.tagName === "DETAILS") { if (!on) el.open = false; else if (!was && (id === "activities-card" || id === "safety-card")) el.open = true; }
    });
  }
  function renderInterestChips() {
    var box = $("int-chips"); if (!box) return;
    box.innerHTML = INTERESTS.map(function (it) {
      var on = hasInterest(it.id);
      return '<button type="button" class="int-chip" data-interest="' + it.id + '" aria-pressed="' + (on ? "true" : "false") + '">' + escapeHtml(it.label) + "</button>";
    }).join("");
  }
  function toggleInterest(id) {
    var i = state.interests.indexOf(id);
    if (i >= 0) state.interests.splice(i, 1);
    else state.interests.push(id);
    saveInterests();
    syncActsFromInterests();
    applyInterestVisibility();
    renderInterestChips();
    renderAll();
    /* If they just turned an OSM section on for a live (non-pack) destination, fetch it. */
    var dest = state.dest, pack = dest && window.TT_PACKS ? TT_PACKS.matchDest(dest) : null;
    if (dest && !pack && window.TT_OVERPASS) {
      var it = INTERESTS.filter(function (x) { return x.id === id; })[0];
      if (it && i < 0) {
        (it.osm || []).forEach(function (section) {
          var field = TT_OVERPASS.FIELD && TT_OVERPASS.FIELD[section];
          var have = field && D[field] && D[field].length;
          if (!have) retrySection(section);
        });
      }
    }
  }
  function applyAccountPrefs(prefs) {
    if (interestsTouched || !prefs || !prefs.length) return;
    var mapped = migrateInterests(prefs);
    if (!mapped.length) return;
    state.interests = mapped;
    syncActsFromInterests();
    applyInterestVisibility();
    renderInterestChips();
    renderAll();
  }
  var storedInterests = loadInterests();
  state.interests = storedInterests && storedInterests.length ? storedInterests : DEFAULT_INTERESTS.slice();
  syncActsFromInterests();

  var curBase = null;
  function persistPicks() {
    saveArr(PICKS_KEY, state.picks);
    saveArr(TRIP_KEY, state.tripStops);
  }

  /* ---------- catalog of selectable stops ---------- */
  var CATALOG = {};
  function addStop(key, rec) { rec.key = key; CATALOG[key] = rec; }
  function rebuildStops() {
    CATALOG = {};
    (D.RESTAURANTS || []).forEach(function (r) {
      addStop("eat:" + r.id, { id: r.id, act: "dining", title: r.name, desc: (r.kind ? r.kind + ". " : "") + (r.note || "") + ".", lat: r.lat, lon: r.lon, kind: "restaurant" });
    });
    (D.BREWERIES || []).forEach(function (b) {
      addStop("brew:" + b.id, { id: b.id, act: "dining", title: b.name, desc: (b.town ? b.town + ". " : "") + (b.note || "") + ".", lat: b.lat, lon: b.lon, kind: "brewery" });
    });
    (D.LODGING || []).forEach(function (l) {
      addStop("stay:" + l.id, { id: l.id, act: "stay", title: l.name, desc: (l.area || "") + (l.url ? "" : "") + ". Listed lodging, not a recommendation.", lat: l.lat, lon: l.lon, kind: "stay" });
    });
    (D.CAMPS || []).forEach(function (c) {
      addStop("camp:" + c.id, { id: c.id, act: "stay", title: c.name, desc: (c.note || "") + ". Listed site, not a recommendation.", gpxDesc: (c.kinds && window.TT_EXT && TT_EXT.camps) ? (c.note || "") + ". " + TT_EXT.camps.summary(c) : "", lat: c.lat, lon: c.lon, kind: "camp", source: c.src && c.src.label, url: c.src && c.src.url });
    });
    (D.ITEMS || []).forEach(function (it) {
      addStop("item:" + it.id, { id: it.id, act: it.act, title: it.title, desc: it.desc, lat: it.lat, lon: it.lon, trail: it.trail, kind: "activity", source: it.source, url: it.url });
    });
    (D.TRAILS || []).forEach(function (t) {
      addStop("trail:" + t.id, { id: t.id, act: t.act || "offroad", title: t.name, desc: (t.note || "") + ". " + (t.diff || "") + (t.elev ? " · " + t.elev : "") + ".", lat: t.lat, lon: t.lon, trail: t.id, kind: "trail" });
    });
    (D.QUICKSTOPS || []).forEach(function (q) {
      addStop("poi:" + q.id, { id: q.id, act: "overland", title: q.name, desc: (D.TYPE_LABEL[q.type] || q.type) + ". " + (q.note || "") + ".", lat: q.lat, lon: q.lon, kind: "poi", poiType: q.type });
    });
    function addPlaces(list, prefix, act, kind) {
      (list || []).forEach(function (pl) {
        addStop(prefix + pl.id, { id: pl.id, act: act, title: pl.name, desc: (pl.kind ? pl.kind + ". " : "") + (pl.note || ""), lat: pl.lat, lon: pl.lon, kind: kind, source: pl.source, url: pl.url || pl.sourceUrl });
      });
    }
    addPlaces(D.OFFROAD, "ohv:", "offroad", "offroadpark");
    addPlaces(D.STATE_PARKS, "sp:", "scenic", "statepark");
    addPlaces(D.NATIONAL_PARKS, "np:", "scenic", "natpark");
    addPlaces(D.LAKES, "lk:", "fishing", "lake");
    addPlaces(D.HIKING_AREAS, "hk:", "hiking", "hikearea");
    /* Drop selections that no longer exist in this catalog. */
    state.picks = state.picks.filter(function (k) { return !!CATALOG[k]; });
    state.tripStops = state.tripStops.filter(function (k) { return !!CATALOG[k]; });
    persistPicks();
  }

  function destLabel(d) {
    if (!d) return "this destination";
    return d.display || (d.name && d.state ? d.name + ", " + d.state : (d.name || "this destination"));
  }
  function destShort(d) { return (d && d.name) ? d.name : "this destination"; }
  function centerPt() { return { lat: (state.dest && state.dest.lat) || D.OURAY.lat, lon: (state.dest && state.dest.lon) || D.OURAY.lon }; }

  function shuffleArray(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }
  function shuffleRestaurants() {
    var pool = (D.RESTAURANTS || []).slice();
    state.shownRests = shuffleArray(pool).slice(0, Math.min(5, pool.length));
  }

  function checkedLine(obj) {
    var d = (obj && (obj.ratingChecked || obj.checked)) || D.checked || "December 4, 2026";
    return "Data checked " + d;
  }
  function ratingHtml(obj) {
    if (obj.hideRating || obj.ratingSource === "") return "";
    if (obj.rating == null || obj.rating === "") {
      return '<span class="score unrated">' + escapeHtml(obj.ratingSource || "unrated (OpenStreetMap)") + "</span>";
    }
    return '<span class="score">&#9733; ' + Number(obj.rating).toFixed(1) + "</span>";
  }
  function sourceMeta(obj) {
    var bits = [];
    if (obj.rating != null && obj.rating !== "") {
      bits.push((obj.ratingSource || "Listed") + " rating " + Number(obj.rating).toFixed(1) + (obj.ratingCount != null ? " (" + obj.ratingCount + ")" : ""));
    } else if (obj.ratingSource) {
      bits.push(obj.ratingSource);
    } else if (obj.source) {
      bits.push(obj.source);
    }
    bits.push(checkedLine(obj));
    var link = "";
    var href = obj.url || obj.sourceUrl;
    if (href) link = ' · <a href="' + escapeHtml(href) + '" rel="noopener noreferrer" target="_blank">Website</a>';
    return bits.join(" · ") + link;
  }

  function emptyCatalog() {
    return {
      curated: false,
      sourceLabel: "OpenStreetMap",
      sourceNote: "No nearby listings were returned for this destination yet.",
      checked: "December 4, 2026",
      trailsTitle: "Trails nearby",
      badgeProgram: null,
      packId: null,
      TRAILS: [], HEADLINE: [], RESTAURANTS: [], BREWERIES: [], LODGING: [], ITEMS: [], QUICKSTOPS: [], CAMPS: [], COMMENTS: {}, trailsGeo: {},
      OFFROAD: [], STATE_PARKS: [], NATIONAL_PARKS: [], LAKES: [], HIKING_AREAS: []
    };
  }

  function radiusMi(d) { return (window.TT_RADIUS && TT_RADIUS.of(d)) || 50; }
  function withinRadius(rec, dest, r) {
    if (!rec || rec.lat == null || rec.lon == null) return false;
    if (window.TT_PACKS && TT_PACKS.distMi) return TT_PACKS.distMi(dest, rec) <= r + 0.05;
    return true;
  }
  function guideOffroadParks(dest, r) {
    var G = window.TT_TRAIL_GUIDE, out = [];
    if (!G || !G.list || !window.TT_PACKS || !TT_PACKS.distMi) return out;
    G.list.forEach(function (g) {
      if (!/park|OHV area/i.test(g.name || "")) return;
      if (!(g.types || []).some(function (t) { return t === "rock" || t === "trail" || t === "overland"; })) return;
      var geo = g.geo && window.TT_TRAIL_GEO && TT_TRAIL_GEO[g.geo];
      var pts = geo ? geo.pts.map(function (p) { return { lat: p[0], lon: p[1] }; }) : (g.pt ? [g.pt] : []);
      var best = null, bestMi = 1e9;
      pts.forEach(function (p) { var mi = TT_PACKS.distMi(dest, p); if (mi < bestMi) { bestMi = mi; best = p; } });
      if (!best || bestMi > r) return;
      out.push({ id: "guide-" + g.id, name: g.name, kind: "Off-road park", note: (g.len && g.len.text ? g.len.text + ". " : "") + "Researched trail guide entry.",
        lat: best.lat, lon: best.lon, source: g.src && g.src.label, sourceUrl: g.src && g.src.url, url: g.src && g.src.url, _mi: bestMi });
    });
    return out;
  }
  /* USDA Forest Service OHV recreation sites (public domain), added to the planner's off-road parks list
     because OpenStreetMap does not map many OHV areas. */
  var usfsOffroad = { key: "", items: [] };
  function usfsOhvAreas(dest, r) {
    var dLat = r / 69.0, dLon = r / (69.0 * Math.max(0.2, Math.cos(dest.lat * Math.PI / 180)));
    var q = "where=" + encodeURIComponent("markeractivity LIKE 'OHV%'") +
      "&geometry=" + encodeURIComponent([dest.lon - dLon, dest.lat - dLat, dest.lon + dLon, dest.lat + dLat].map(function (v) { return v.toFixed(4); }).join(",")) +
      "&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects" +
      "&outFields=" + encodeURIComponent("recareaname,latitude,longitude,forestname,markeractivity,recareaurl,recareaid") +
      "&returnGeometry=false&f=json";
    return parksFetchJson("usfs", dest, r, "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0/query?" + q, 20000, "USFS").then(function (j) {
      var seen = {}, out = [];
      ((j && j.features) || []).forEach(function (f) {
        var a = f.attributes || {}, lat = parseFloat(a.latitude), lon = parseFloat(a.longitude);
        if (!a.recareaname || !isFinite(lat) || !isFinite(lon)) return;
        var k = a.recareaid || a.recareaname;
        if (seen[k]) return;
        seen[k] = 1;
        if (!window.TT_PACKS || TT_PACKS.distMi(dest, { lat: lat, lon: lon }) > r + 0.05) return;
        out.push({ id: "usfs-" + k, name: a.recareaname, kind: "USFS OHV area", note: (a.markeractivity || "OHV") + (a.forestname ? ", " + a.forestname : "") + ". USDA Forest Service recreation site.",
          lat: lat, lon: lon, source: "USDA Forest Service", sourceUrl: a.recareaurl || "", url: a.recareaurl || "" });
      });
      return out;
    });
  }
  /* BLM OHV Designated Areas (gis.blm.gov, no key), the saved OpenStreetMap parks snapshot, and hand-checked private parks.
     Together with the Forest Service sites these fill the planner's off-road parks list without waiting on live Overpass. */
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
  function blmOhvAreas(dest, r) {
    var dLat = r / 69.0, dLon = r / (69.0 * Math.max(0.2, Math.cos(dest.lat * Math.PI / 180)));
    var q = "where=1%3D1&geometry=" + encodeURIComponent([dest.lon - dLon, dest.lat - dLat, dest.lon + dLon, dest.lat + dLat].map(function (v) { return v.toFixed(4); }).join(",")) +
      "&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects" +
      "&outFields=" + encodeURIComponent("RecAreaName,RecAreaLatitude,RecAreaLongitude,ActivityNames,BLMRecURL,RecAreaID,State") +
      "&returnGeometry=false&f=json";
    return parksFetchJson("blm", dest, r, "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recreation_Sites_Facilities/MapServer/6/query?" + q, 15000, "BLM").then(function (j) {
      if (j && j.error) throw new Error("BLM error");
      var seen = {}, out = [];
      ((j && j.features) || []).forEach(function (f) {
        var a = f.attributes || {}, name = String(a.RecAreaName || "").replace(/\s+/g, " ").trim();
        var lat = parseFloat(a.RecAreaLatitude), lon = parseFloat(a.RecAreaLongitude);
        if (!name || !isFinite(lat) || !isFinite(lon)) return;
        if (/field office|district office|\boffice\b/i.test(name)) return;
        if (!/OFF HIGHWAY VEHICLE/i.test(a.ActivityNames || "")) return;
        var k = a.RecAreaID || name;
        if (seen[k]) return;
        seen[k] = 1;
        if (!window.TT_PACKS || TT_PACKS.distMi(dest, { lat: lat, lon: lon }) > r + 0.05) return;
        var big = /wilderness|national conservation area|national monument/i.test(name);
        out.push({ id: "blm-" + k, name: name, kind: big ? "BLM area with OHV use" : "BLM OHV area", note: "BLM OHV designated area.",
          lat: lat, lon: lon, source: "Bureau of Land Management", sourceUrl: a.BLMRecURL || "", url: a.BLMRecURL || "", _src: "blm" });
      });
      return out;
    });
  }
  var osmSnapPromise = null;
  function snapshotOhvAreas(dest, r) {
    if (!osmSnapPromise) {
      osmSnapPromise = fetch("data/ohv-parks.json").then(function (res) { if (!res.ok) throw new Error("snapshot"); return res.json(); })
        .then(function (j) { return (j && j.parks) || []; }, function () { osmSnapPromise = null; return []; });
    }
    return osmSnapPromise.then(function (list) {
      if (!window.TT_PACKS) return [];
      return list.filter(function (p) { return TT_PACKS.distMi(dest, p) <= r + 0.05; }).map(function (p) {
        var osm = "https://www.openstreetmap.org/" + ({ n: "node", w: "way", r: "relation" }[String(p.id)[0]] || "node") + "/" + String(p.id).slice(1);
        return { id: "osmsnap-" + p.id, name: p.name, kind: p.kind || "Off-road area", note: "Off-road or ATV area listed in OpenStreetMap (saved copy).",
          lat: p.lat, lon: p.lon, source: "OpenStreetMap", sourceUrl: osm, url: osm, _src: "osm" };
      });
    });
  }
  var PRIVATE_OFFROAD_PARKS = [
    { id: "private-carter-orp", name: "Carter Off-Road Park", kind: "Off-road park (private)", note: "Private off-road park at 7498 Anderson St, Alexander, AR, with woods trails, hills, mud pits, and camping.",
      lat: 34.6713, lon: -92.4778, source: "Carter Off-Road Park official site", sourceUrl: "https://www.carteroffroadpark.com/", url: "https://www.carteroffroadpark.com/" }
  ];
  function privateOffroadParks(dest, r) {
    if (!window.TT_PACKS) return [];
    return PRIVATE_OFFROAD_PARKS.filter(function (p) { return TT_PACKS.distMi(dest, p) <= r + 0.05; });
  }
  function parkKeyName(n) {
    return String(n || "").toLowerCase().replace(/whitewash/g, "white wash").replace(/back[\s-]*country/g, "backcountry").replace(/\bnational\b/g, " ").replace(/&/g, " and ")
      .replace(/\b(ohv|orv|atv|off[- ]?road|offroad|off[- ]highway|area|open|trail|trails|system|recreation|sand dunes|dunes|park|and|the)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }
  function sameOffroadPark(x, u, dest) {
    if (String(x.name).toLowerCase().trim() === String(u.name).toLowerCase().trim()) return true;
    var kx = parkKeyName(x.name), ku = parkKeyName(u.name);
    var d = window.TT_PACKS && TT_PACKS.distMi ? TT_PACKS.distMi(x, u) : 99;
    if (kx && ku && kx === ku && d < 25) return true;
    if (d < 1.5 && kx && ku && (kx.indexOf(ku) >= 0 || ku.indexOf(kx) >= 0)) return true;
    return false;
  }
  function mergeUsfsOffroad() {
    var dest = state.dest;
    if (!dest) return;
    var key = dest.lat.toFixed(4) + "," + dest.lon.toFixed(4) + "," + radiusMi(dest);
    if (usfsOffroad.key !== key) return;
    var added = false;
    usfsOffroad.items.forEach(function (u) {
      var dup = (D.OFFROAD || []).some(function (x) { return sameOffroadPark(x, u, dest); });
      if (!dup) { D.OFFROAD = (D.OFFROAD || []).concat([u]); added = true; }
    });
    if (added && window.TT_PACKS && TT_PACKS.distMi) D.OFFROAD.sort(function (a, b) { return TT_PACKS.distMi(dest, a) - TT_PACKS.distMi(dest, b); });
  }
  function loadUsfsOffroad(dest) {
    if (!dest) return;
    var r = radiusMi(dest), key = dest.lat.toFixed(4) + "," + dest.lon.toFixed(4) + "," + r;
    function ok(p) { return p.then(function (x) { return x || []; }, function () { return []; }); }
    Promise.all([ok(blmOhvAreas(dest, r)), ok(usfsOhvAreas(dest, r)), ok(snapshotOhvAreas(dest, r))]).then(function (p) {
      if (state.dest !== dest) return;
      /* Priority: BLM, Forest Service, saved OpenStreetMap, hand-checked private parks. */
      var items = [];
      p[0].concat(p[1]).concat(p[2]).concat(privateOffroadParks(dest, r)).forEach(function (u) {
        if (!items.some(function (x) { return sameOffroadPark(x, u, dest); })) items.push(u);
      });
      usfsOffroad = { key: key, items: items };
      mergeUsfsOffroad();
      delete state.sectionError.offroad;
      if (items.length) {
        rebuildStops();
        try { if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
      }
      renderAll();
    }, function () { /* Forest Service lookup is optional; keep the existing list. */ });
  }
  function filterRadius(arr, dest, r) {
    return (arr || []).filter(function (x) { return withinRadius(x, dest, r); });
  }
  function milesAway(p) {
    var m = miFromDest(p);
    if (!isFinite(m)) return "";
    var rounded = m < 10 ? Math.round(m * 10) / 10 : Math.round(m);
    return rounded + " mi";
  }
  function radiusLabel(d) {
    return "Within " + radiusMi(d) + " mi of " + destShort(d);
  }

  /* Trails for destinations without a curated pack: Forest Service MVUM roads and trails, Forest Service
     National Forest System trails, BLM routes, and the saved OpenStreetMap trail snapshot (js/trail-sources.js).
     Live OpenStreetMap trails are only used if those sources return nothing. Curated packs are unchanged. */
  var govTrails = { key: "", off: null, hike: null, done: false };
  function govTrailRecord(x, act) {
    var bits = [];
    if (x.uses && x.uses.length && x.src !== "blm") bits.push("Open to " + x.uses.join(", "));
    if (x.seasonal && /seasonal/i.test(x.seasonal)) bits.push("Seasonal" + (x.open ? ", open " + x.open : ""));
    if (x.forest) bits.push(x.forest);
    if (x.also && x.also.length) bits.push("Also in " + x.also.join(", "));
    var note = x.kind + (bits.length ? " · " + bits.join(" · ") : "");
    var url = x.src === "osm" ? "https://www.openstreetmap.org/" + (x.id.indexOf("osmr") === 0 ? "relation/" : "way/") + x.id.replace(/^osm[wr]/, "") : "";
    return { id: x.id, headline: true, name: x.name, lat: x.lat, lon: x.lon, elev: "", diff: x.kind, season: x.open || "",
      earned: false, noCell: false, badge: null, note: note, blurb: note + ". Check the land manager for closures and vehicle rules.",
      months: [1, 12], act: act, source: x.srcLabel, sourceUrl: url, pts: x.line ? x.line.map(function (p) { return [p.lat, p.lon]; }) : null, mi: x.mi };
  }
  function govHikeRecord(x) {
    var t = govTrailRecord(x, "hiking");
    return { id: x.id, name: x.name, kind: x.kind || "Hiking trail", note: t.note, lat: x.lat, lon: x.lon, url: t.sourceUrl, source: x.srcLabel, sourceUrl: t.sourceUrl };
  }
  function mergeGovTrails() {
    var dest = state.dest;
    if (!dest || !govTrails.done) return;
    var key = dest.lat.toFixed(4) + "," + dest.lon.toFixed(4) + "," + radiusMi(dest);
    if (govTrails.key !== key) return;
    if (window.TT_PACKS && TT_PACKS.matchDest(dest)) return;
    function nm(n) { return window.TT_TRAIL_SRC ? TT_TRAIL_SRC.normName(n) : String(n || "").toLowerCase(); }
    if (govTrails.off && govTrails.off.length) {
      var have = {};
      govTrails.off.forEach(function (t) { have[nm(t.name)] = 1; });
      var extra = (D.TRAILS || []).filter(function (t) { return !have[nm(t.name)]; });
      D.TRAILS = govTrails.off.concat(extra);
      D.HEADLINE = D.TRAILS.slice();
      D.TRAILS.forEach(function (tr) { if (tr.pts && tr.pts.length > 1 && !GEO[tr.id]) GEO[tr.id] = { pts: tr.pts }; });
      delete state.sectionError.trails;
    }
    if (govTrails.hike && govTrails.hike.length) {
      var haveH = {};
      govTrails.hike.forEach(function (t) { haveH[nm(t.name)] = 1; });
      var extraH = (D.HIKING_AREAS || []).filter(function (t) { return !haveH[nm(t.name)]; });
      D.HIKING_AREAS = govTrails.hike.concat(extraH);
      delete state.sectionError.hiking;
    }
  }
  function loadGovTrails(dest) {
    if (!dest || !window.TT_TRAIL_SRC) return;
    if (window.TT_PACKS && TT_PACKS.matchDest(dest)) return;
    var r = radiusMi(dest), key = dest.lat.toFixed(4) + "," + dest.lon.toFixed(4) + "," + r;
    govTrails = { key: key, off: null, hike: null, done: false };
    Promise.all([
      TT_TRAIL_SRC.load("offroad", dest, r).catch(function () { return { items: [] }; }),
      TT_TRAIL_SRC.load("hike", dest, r).catch(function () { return { items: [] }; })
    ]).then(function (pair) {
      if (state.dest !== dest || govTrails.key !== key) return;
      govTrails.off = pair[0].items.map(function (x) { return govTrailRecord(x, "offroad"); });
      govTrails.hike = pair[1].items.map(govHikeRecord);
      govTrails.done = true;
      mergeGovTrails();
      rebuildStops();
      try { updateDestChrome(); if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
      renderAll();
    });
  }

  function applyPackToD(pack, dest) {
    var r = radiusMi(dest);
    D.OURAY = { lat: dest.lat, lon: dest.lon };
    D.packId = pack.packId || pack.id || null;
    D.curated = !!pack.curated;
    D.sourceLabel = pack.sourceLabel || (pack.curated ? "Curated public listings" : "OpenStreetMap");
    D.sourceNote = pack.sourceNote || "";
    D.checked = pack.checked || "December 4, 2026";
    D.trailsTitle = pack.trailsTitle || (pack.badgeProgram ? "Trails & Badges" : "Trails nearby");
    D.badgeProgram = pack.badgeProgram || null;
    D.region = pack.region || "";
    D.radiusMi = r;
    D.TRAILS = filterRadius(pack.TRAILS || [], dest, r);
    D.HEADLINE = filterRadius(pack.HEADLINE || D.TRAILS.filter(function (x) { return x.headline; }), dest, r);
    if (!D.HEADLINE.length) D.HEADLINE = D.TRAILS.slice();
    D.RESTAURANTS = filterRadius(pack.RESTAURANTS || [], dest, r);
    D.BREWERIES = filterRadius(pack.BREWERIES || [], dest, r);
    D.LODGING = filterRadius(pack.LODGING || [], dest, r);
    D.ITEMS = filterRadius(pack.ITEMS || [], dest, r);
    D.QUICKSTOPS = filterRadius(pack.QUICKSTOPS || [], dest, r);
    var extraCamps = filterRadius((window.TT_CAMPS && TT_CAMPS.list) || [], dest, r);
    var extraIds = {}; extraCamps.forEach(function (c) { extraIds[c.id] = 1; });
    D.CAMPS = filterRadius(pack.CAMPS || [], dest, r).filter(function (c) { return !extraIds[c.id]; }).concat(extraCamps);
    D.OFFROAD = filterRadius(pack.OFFROAD || [], dest, r);
    /* Also list researched off-road parks (trail guide entries that are a park or OHV area) within the radius,
       as the Off-road page does, so nearby towns that borrow this pack still see them. */
    guideOffroadParks(dest, r).forEach(function (g) {
      if (!D.OFFROAD.some(function (x) { return String(x.name).toLowerCase() === g.name.toLowerCase(); })) D.OFFROAD.push(g);
    });
    D.OFFROAD.sort(function (a, b) { return TT_PACKS.distMi(dest, a) - TT_PACKS.distMi(dest, b); });
    mergeUsfsOffroad();
    D.STATE_PARKS = filterRadius(pack.STATE_PARKS || [], dest, r);
    D.NATIONAL_PARKS = filterRadius(pack.NATIONAL_PARKS || [], dest, r);
    D.LAKES = filterRadius(pack.LAKES || [], dest, r);
    D.HIKING_AREAS = filterRadius(pack.HIKING_AREAS || [], dest, r);
    D.COMMENTS = {};
    D.googleAttr = !!pack.googleAttr;
    GEO = pack.trailsGeo || (pack.id === "ouray" && window.TT_TRAILS) || {};
    /* Attach per-trail pts from pack records when present (OSM ways). */
    D.TRAILS.forEach(function (tr) {
      if (tr.pts && tr.pts.length > 1) {
        if (!GEO[tr.id]) GEO[tr.id] = { pts: tr.pts };
      }
    });
    mergeGovTrails();
    rebuildStops();
    shuffleRestaurants();
    state.start = "auto";
  }

  function saveDest(d) {
    try {
      localStorage.setItem(DEST_KEY, JSON.stringify(d));
      localStorage.setItem("trailtrip.dest.savedAt", String(Date.now()));
      /* Share the last searched place with the activity pages (they read trailtrip.act.dest). */
      if (d && d.source !== "geo" && d.lat != null) localStorage.setItem("trailtrip.act.dest", JSON.stringify({ d: d, r: d.radiusMi || 50, at: Date.now() }));
    } catch (e) { /* ignore */ }
  }
  /* Homepage destination cards (and old deep links) use ?dest=ouray|moab|paloduro|hotsprings. */
  function destFromQuery() {
    try {
      var params = new URLSearchParams(location.search);
      if (!params.has("dest")) return null;
      var q = params.get("dest") || "";
      params.delete("dest");
      var search = params.toString();
      if (history.replaceState) {
        history.replaceState(null, "", location.pathname + (search ? "?" + search : "") + location.hash);
      }
      if (!q || !window.TT_PACKS || !TT_PACKS.fromQuery) return null;
      var pack = TT_PACKS.fromQuery(q);
      if (!pack || !TT_PACKS.destFromPack) return null;
      return TT_PACKS.destFromPack(pack, "search");
    } catch (e) { return null; }
  }
  function loadDest() {
    var fromQuery = destFromQuery();
    if (fromQuery) {
      saveDest(fromQuery);
      return fromQuery;
    }
    try {
      var raw = localStorage.getItem(DEST_KEY);
      var d = raw ? JSON.parse(raw) : null;
      if (d && window.TT_DEST && TT_DEST.validLatLon(d.lat, d.lon) && d.name) {
        if (d.radiusMi == null) d.radiusMi = (window.TT_RADIUS && TT_RADIUS.SEARCH_MI) || 50;
        return d;
      }
    } catch (e) { /* ignore */ }
    return window.TT_PACKS ? TT_PACKS.defaultDest() : { name: "Ouray", state: "CO", lat: 38.0228, lon: -107.6714, source: "pack", packId: "ouray", display: "Ouray, CO" };
  }

  function setDestNote(msg, kind) {
    var note = $("dest-note");
    if (!note) return;
    if (!msg) { note.hidden = true; note.textContent = ""; note.className = "dest-note"; return; }
    note.hidden = false;
    note.textContent = msg;
    note.className = "dest-note" + (kind ? " " + kind : "");
  }

  function updateDestChrome() {
    var d = state.dest;
    var label = destLabel(d);
    var short = destShort(d);
    var input = $("dest");
    if (input && document.activeElement !== input) input.value = label;
    var crumb = document.querySelector(".crumb");
    if (crumb) crumb.innerHTML = "Trip plan &middot; " + escapeHtml(D.region || label);
    var lead = $("hero-lead");
    if (lead) lead.textContent = D.curated
      ? "Plan a trip around trails, parks, lakes, and places near " + short + ". Built with off-road travel in mind. Pick the stops you want and export a GPX to refine later."
      : "Plan a trip around trails, parks, lakes, and places near " + short + ". Built with off-road travel in mind. Places come from OpenStreetMap when we do not have a curated pack. Coverage varies, and restaurant listings are unrated unless a Google key is configured.";
    var mapH = document.querySelector(".map-panel h2");
    if (mapH) mapH.textContent = short + " trails map";
    var mapSub = document.querySelector(".map-panel .sub");
    if (mapSub) {
      var rad = radiusLabel(d) + ". ";
      mapSub.textContent = D.curated && D.badgeProgram
        ? rad + "Includes " + D.badgeProgram + " routes where that program applies. Geometry is approximate and not for navigation."
        : rad + "Researched or OpenStreetMap trails with coordinates on the map. Geometry is approximate and not for navigation.";
    }
    var radEl = $("radius-label");
    if (radEl) radEl.textContent = radiusLabel(d);
    var mapPanel = $("map-panel");
    if (mapPanel) mapPanel.setAttribute("aria-label", short + " trails map");
    var mapEl = $("map");
    if (mapEl) mapEl.setAttribute("aria-label", "Interactive map of trails near " + short);
    var wxIntro = document.querySelector(".wx-intro");
    if (wxIntro) wxIntro.textContent = "National Weather Service forecast for " + short + ". Conditions in the surrounding area can be colder, windier, and quicker to change.";
    var trailsTitle = document.querySelector("#trails-card .acc-title");
    if (trailsTitle) trailsTitle.textContent = D.trailsTitle || "Trails nearby";
    var snapDest = $("snap-dest");
    if (snapDest) snapDest.textContent = label;
    var elev = $("snap-elev-wrap");
    if (elev) elev.hidden = !(d && d.packId === "ouray" || (d && /ouray/i.test(d.name || "")));
    document.title = "TK Adventure Co. (beta): outdoors trip planner, " + label;
  }

  function refreshWeather() {
    if (window.TT_WEATHER && state.dest) TT_WEATHER.start(state.dest.lat, state.dest.lon, destShort(state.dest));
    if (window.TT_WXH && state.dest) TT_WXH.start(state.dest.lat, state.dest.lon, destShort(state.dest));
  }

  var destApplySeq = 0;
  function applyDestination(dest, opts) {
    if (!dest || !dest.lat) return Promise.resolve(dest);
    opts = opts || {};
    if (dest.radiusMi == null) dest.radiusMi = (window.TT_RADIUS && TT_RADIUS.SEARCH_MI) || 50;
    state.dest = dest;
    saveDest(dest);
    refreshWeather();
    loadUsfsOffroad(dest);
    loadGovTrails(dest);
    var pack = window.TT_PACKS ? TT_PACKS.matchDest(dest) : null;
    function afterChrome() {
      updateDestChrome();
      try { if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
      if (!opts.silentRender) renderAll();
    }
    state.sectionError = {};
    state.googleAttr = false;
    if (pack) {
      dest.packId = pack.id;
      applyPackToD(pack, dest);
      state.loadingPlaces = false;
      setDestNote((pack.sourceNote ? pack.sourceNote + " " : "") + radiusLabel(dest) + ".", "info");
      afterChrome();
      return maybeRatings(dest, ++destApplySeq).then(function () { return dest; });
    }
    /* Live OpenStreetMap / Overpass for any other destination. */
    dest.packId = null;
    applyPackToD(emptyCatalog(), dest);
    state.loadingPlaces = true;
    setDestNote("Looking up places " + radiusLabel(dest).toLowerCase() + " in OpenStreetMap…", "info");
    afterChrome();
    var seq = ++destApplySeq;
    if (!window.TT_OVERPASS) {
      state.loadingPlaces = false;
      setDestNote("OpenStreetMap lookup is unavailable in this session. Weather is still shown for this point.", "err");
      return maybeRatings(dest, seq).then(function () { return dest; });
    }
    function onOsmDone(cat, failed) {
      if (seq !== destApplySeq || state.dest !== dest) return dest;
      if (cat) {
        cat.packId = null;
        applyPackToD(cat, dest);
        state.sectionError = Object.assign({}, cat.sectionError || {});
      }
      state.loadingPlaces = false;
      if (failed || (state.sectionError && Object.keys(state.sectionError).length)) {
        setDestNote("Some OpenStreetMap lists could not be reached. You can retry a section. Weather is still shown for this point. " + radiusLabel(dest) + ".", "err");
      } else {
        setDestNote((cat && cat.sourceNote ? cat.sourceNote : "Places near this destination come from OpenStreetMap.") + " " + radiusLabel(dest) + ".", "info");
      }
      try { updateDestChrome(); if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
      renderAll();
      return maybeRatings(dest, seq).then(function () { return dest; });
    }
    return TT_OVERPASS.load(dest.lat, dest.lon, radiusMi(dest), {
      fresh: !!opts.fresh,
      only: osmWanted(),
      want: function (name) { return osmWanted().indexOf(name) >= 0; },
      shouldAbort: function () { return seq !== destApplySeq || state.dest !== dest; },
      onSection: function (name, res, cat) {
        if (seq !== destApplySeq || state.dest !== dest) return;
        cat.packId = null;
        applyPackToD(cat, dest);
        state.sectionError = Object.assign({}, cat.sectionError || {});
        try { updateDestChrome(); if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
        renderAll();
      }
    }).then(function (cat) {
      return onOsmDone(cat, false);
    }).catch(function () {
      return onOsmDone(null, true);
    });
  }
  function maybeRatings(dest, seq) {
    if (!hasInterest("food")) return Promise.resolve(dest);
    if (!window.TT_RATINGS || !TT_RATINGS.enabled()) return Promise.resolve(dest);
    return TT_RATINGS.lookup(dest.lat, dest.lon, radiusMi(dest)).then(function (res) {
      if (seq !== destApplySeq || state.dest !== dest) return dest;
      if (!res || !res.restaurants || !res.restaurants.length) return dest;
      D.RESTAURANTS = filterRadius(res.restaurants, dest, radiusMi(dest));
      D.googleAttr = true;
      state.googleAttr = true;
      shuffleRestaurants();
      rebuildStops();
      renderAll();
      try { if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
      return dest;
    }).catch(function () { return dest; });
  }
  function retrySection(section) {
    var dest = state.dest;
    if (!dest || !section) return;
    if (section === "offroad") {
      delete state.sectionError.offroad;
      loadUsfsOffroad(dest);
      renderAll();
      return;
    }
    if (!window.TT_OVERPASS) return;
    setDestNote("Trying OpenStreetMap again…", "info");
    TT_OVERPASS.loadSection(section, dest.lat, dest.lon, radiusMi(dest), { fresh: true }).then(function (res) {
      if (state.dest !== dest) return;
      var field = TT_OVERPASS.FIELD && TT_OVERPASS.FIELD[section];
      if (field) D[field] = res.items || [];
      if (section === "offroad") {
        guideOffroadParks(dest, radiusMi(dest)).forEach(function (g) {
          if (!D.OFFROAD.some(function (x) { return String(x.name).toLowerCase() === g.name.toLowerCase(); })) D.OFFROAD.push(g);
        });
        mergeUsfsOffroad();
        if (D.OFFROAD.length) res = Object.assign({}, res, { error: false });
      }
      if (section === "trails") D.HEADLINE = (D.TRAILS || []).slice();
      if (section === "lodging") {
        D.CAMPS = (D.LODGING || []).filter(function (s) { return /camp/i.test((s.area || "") + " " + s.name); }).map(function (s) {
          return { id: String(s.id).replace("osm-s-", "osm-c-"), type: "camp", name: s.name, note: s.note || "Camp site listed in OpenStreetMap", lat: s.lat, lon: s.lon, source: s.source, sourceUrl: s.sourceUrl };
        });
      }
      if (res.error) state.sectionError[section] = true;
      else delete state.sectionError[section];
      if (section === "restaurants") shuffleRestaurants();
      rebuildStops();
      try { if (map) rebuildMapLayers(); } catch (e) { console.error(e); }
      renderAll();
      if (res.error) setDestNote("Still could not reach OpenStreetMap for that list. Weather is still shown. " + radiusLabel(dest) + ".", "err");
      else setDestNote(radiusLabel(dest) + ".", "info");
    });
  }
  function getStop(key) {
    var s = CATALOG[key];
    if (!s) return null;
    return { key: s.key, id: s.id, act: s.act, title: s.title, desc: s.desc, lat: s.lat, lon: s.lon, trail: s.trail, kind: s.kind, poiType: s.poiType, source: s.source, url: s.url, gpxDesc: s.gpxDesc };
  }
  function aliases(key) {
    var a = [key];
    if (key.indexOf("trail:") === 0) a.push("item:t-" + key.slice(6));
    if (key.indexOf("item:t-") === 0) a.push("trail:" + key.slice(7));
    return a;
  }
  function pickIndex(key) { return state.picks.indexOf(key); }
  function inTrip(key) {
    return aliases(key).some(function (k) { return state.tripStops.indexOf(k) >= 0; });
  }
  function isPicked(key) { return pickIndex(key) >= 0; }
  function pickBtn(key) {
    var i = pickIndex(key);
    var on = i >= 0;
    var trip = inTrip(key);
    var label = on ? ("Selected, stop " + (i + 1) + ". Remove from selection.") : (trip ? "Already on your trip. Select it again to restage." : "Select this stop");
    return '<button type="button" class="pick' + (on ? " on" : "") + (trip && !on ? " trip" : "") + '" data-pick="' + escapeHtml(key) + '" aria-pressed="' + on + '" aria-label="' + escapeHtml(label) + '">' +
      (on ? '<span class="pick-n">' + (i + 1) + "</span>" : '<span class="pick-plus" aria-hidden="true">+</span>') +
      "</button>";
  }
  function togglePick(key) {
    if (!CATALOG[key]) return;
    var i = state.picks.indexOf(key);
    if (i >= 0) state.picks.splice(i, 1);
    else state.picks.push(key);
    persistPicks();
    renderAll();
  }
  function addPicksToTrip() {
    state.picks.forEach(function (k) {
      if (state.tripStops.indexOf(k) < 0) state.tripStops.push(k);
    });
    state.picks = [];
    persistPicks();
    var card = $("plan-card");
    if (card) card.open = true;
    renderAll();
    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function clearPicks() {
    state.picks = [];
    persistPicks();
    renderAll();
  }
  function moveTrip(key, dir) {
    var i = state.tripStops.indexOf(key);
    var j = i + dir;
    if (i < 0 || j < 0 || j >= state.tripStops.length) return;
    var tmp = state.tripStops[j];
    state.tripStops[j] = state.tripStops[i];
    state.tripStops[i] = tmp;
    persistPicks();
    renderAll();
  }
  function removeTrip(key) {
    state.tripStops = state.tripStops.filter(function (k) { return k !== key; });
    persistPicks();
    renderAll();
  }

  /* ---------- derived data ---------- */
  function enabledActs() { return D.ACTIVITIES.filter(function (a) { return state.acts[a.id]; }).map(function (a) { return a.id; }); }

  function rankLodging() {
    var acts = enabledActs();
    var max = Math.max(1, acts.length * 4);
    if (!(D.LODGING || []).length) return [];
    var scored = D.LODGING.map(function (l, idx) {
      var s = 0, matches = [];
      var w = l.w || {};
      var tags = l.tags || [];
      acts.forEach(function (a) {
        s += w[a] || 0;
        if ((w[a] || 0) >= 3) matches.push(a);
      });
      var bonus = 0;
      if (state.length === "weekend" && tags.some(function (x) { return /hot springs/i.test(x); })) bonus = 1;
      if (state.length !== "weekend" && l.ext) bonus = 2;
      return { l: l, score: s + bonus, pct: Math.min(99, Math.round((s / max) * 100) + (bonus ? 4 : 0)), matches: matches, idx: idx };
    });
    /* Unresearched places use OpenStreetMap stays, which all carry the same placeholder
       weights, so there is no real "fit" to rank by. Sort those by distance instead. */
    if (lodgingUnscored()) {
      scored.forEach(function (r) { r.dist = miFromDest(r.l); if (!isFinite(r.dist)) r.dist = Infinity; });
      scored.sort(function (a, b) { return a.dist - b.dist || a.idx - b.idx; });
    } else {
      scored.sort(function (a, b) { return b.score - a.score || a.idx - b.idx; });
    }
    return scored;
  }

  /* True when the stays come from OpenStreetMap with no researched activity scores. */
  function lodgingUnscored() {
    var list = D.LODGING || [];
    if (D.curated || !list.length) return false;
    return list.every(function (l) { return !l.source || l.source === "OpenStreetMap"; });
  }

  function inSeason(item, month) { return month >= item.months[0] && month <= item.months[1]; }

  function fromItem(it) {
    return { key: "item:" + it.id, id: it.id, act: it.act, title: it.title, desc: it.desc, lat: it.lat, lon: it.lon, trail: it.trail, kind: "activity", source: it.source, url: it.url };
  }

  function buildPlan() {
    var acts = enabledActs();
    var len = LENGTHS[state.length];
    var pools = {}, ptr = {};
    acts.forEach(function (a) { pools[a] = D.ITEMS.filter(function (i) { return i.act === a; }); ptr[a] = 0; });
    var days = [];
    var rot = 0;
    function pick(month) {
      for (var tries = 0; tries < acts.length; tries++) {
        var a = acts[(rot + tries) % acts.length];
        var pool = pools[a];
        if (!pool || !pool.length) continue;
        for (var k = 0; k < pool.length; k++) {
          var it = pool[(ptr[a] + k) % pool.length];
          if (!month || inSeason(it, month)) {
            ptr[a] = (ptr[a] + k + 1) % pool.length;
            rot = (rot + tries + 1) % acts.length;
            return it;
          }
        }
      }
      return null;
    }
    for (var d = 0; d < len.count; d++) {
      var day = { slots: [] };
      if (state.length === "year") {
        day.label = MONTHS[d];
        var m = d + 1;
        for (var s = 0; s < 2; s++) {
          var it = pick(m);
          if (it) day.slots.push({ when: "Highlight " + (s + 1), item: fromItem(it) });
        }
        if (!day.slots.length) day.closed = acts.length ? "Nothing on your list is in season this month. Most high passes close from October to June." : "Add stops to your trip to fill this month.";
      } else {
        day.label = state.length === "weekend" ? (d === 0 ? "Day 1 · Sat" : "Day 2 · Sun") : "Day " + (d + 1);
        var m1 = pick(8), m2 = pick(8);
        if (m1) day.slots.push({ when: "Morning", item: fromItem(m1) });
        if (m2) day.slots.push({ when: "Afternoon", item: fromItem(m2) });
        var evenDay = d % 2 === 0;
        var idx = Math.floor(d / 2);
        if (evenDay && D.RESTAURANTS.length) {
          var r = D.RESTAURANTS[idx % D.RESTAURANTS.length];
          var stopR = getStop("eat:" + r.id);
          if (stopR) day.slots.push({ when: "Dinner", item: stopR });
        } else if (D.BREWERIES.length) {
          var b = D.BREWERIES[idx % D.BREWERIES.length];
          var stopB = getStop("brew:" + b.id);
          if (stopB) day.slots.push({ when: "Brewery stop", item: stopB });
        } else if (D.RESTAURANTS.length) {
          var r2 = D.RESTAURANTS[idx % D.RESTAURANTS.length];
          var stopR2 = getStop("eat:" + r2.id);
          if (stopR2) day.slots.push({ when: "Dinner", item: stopR2 });
        }
      }
      days.push(day);
    }
    if (state.mode === "overland" && state.length !== "year" && window.TT_EXT && TT_EXT.camps) {
      for (var n = 0; n < days.length - 1; n++) {
        var nc = TT_EXT.camps.nightCamp(n), ns = nc && getStop("camp:" + nc.id);
        if (ns) days[n].slots.push({ when: "Overnight camp", item: ns, night: n, camp: nc });
      }
    }
    return applyTripStops(days);
  }

  function maxUserPerDay() { return state.length === "year" ? 3 : 5; }

  function applyTripStops(days) {
    var used = {};
    function mark(key) { aliases(key).forEach(function (k) { used[k] = 1; }); }
    days.forEach(function (d) {
      d.slots.forEach(function (s) {
        if (s.item && s.item.key) {
          var onTrip = aliases(s.item.key).some(function (k) { return state.tripStops.indexOf(k) >= 0; });
          if (onTrip) s.fromTrip = true;
          mark(s.item.key);
        }
      });
    });
    var max = maxUserPerDay();
    state.tripStops.forEach(function (key) {
      if (used[key]) return;
      var stop = getStop(key);
      if (!stop) return;
      var placed = false;
      for (var i = 0; i < days.length; i++) {
        var userCount = days[i].slots.filter(function (s) { return s.user; }).length;
        if (days[i].slots.length < max) {
          days[i].slots.push({ when: "Your stop", item: stop, user: true });
          days[i].closed = "";
          mark(key);
          placed = true;
          break;
        }
        if (userCount >= max) continue;
      }
      if (!placed) {
        days[days.length - 1].slots.push({ when: "Your stop", item: stop, user: true });
        days[days.length - 1].closed = "";
        mark(key);
      }
    });
    return days;
  }

  function startPoint(ranked) {
    if (state.mode === "overland" && window.TT_EXT && TT_EXT.camps && (D.CAMPS || []).length) {
      if (state.start !== "auto") {
        for (var k = 0; k < D.CAMPS.length; k++) if (D.CAMPS[k].id === state.start) return D.CAMPS[k];
      }
      var ac = TT_EXT.camps.autoCamp();
      if (ac) return ac;
    }
    if (state.start !== "auto") {
      var all = (D.LODGING || []).concat(D.CAMPS || []);
      for (var i = 0; i < all.length; i++) if (all[i].id === state.start) return all[i];
    }
    if (ranked[0] && ranked[0].l) return ranked[0].l;
    var c = centerPt();
    return { id: "dest-center", name: destShort(state.dest), lat: c.lat, lon: c.lon };
  }

  function miFromDest(p) { return G.distKm(centerPt(), p) * 0.621371; }

  /* ---------- rendering ---------- */
  function renderSwitches() {
    var box = $("switches");
    box.innerHTML = D.ACTIVITIES.map(function (a) {
      return '<button type="button" role="switch" class="sw" data-act="' + a.id + '" aria-checked="' + !!state.acts[a.id] + '">' +
        '<span class="txt"><span class="name">' + a.label + '</span><span class="hint">' + a.hint + '</span></span><span class="track" aria-hidden="true"></span></button>';
    }).join("");
  }
  function syncSwitches() {
    document.querySelectorAll(".sw").forEach(function (b) { b.setAttribute("aria-checked", String(!!state.acts[b.getAttribute("data-act")])); });
  }

  function renderPills() {
    var acts = enabledActs();
    var h = acts.map(function (a) { return '<span class="pill">' + ACT_LABEL[a] + "</span>"; }).join("");
    h += '<span class="pill mode">' + MODES[state.mode].label + "</span>";
    $("hero-pills").innerHTML = h;
    var span = state.length === "weekend" ? "A weekend" : state.length === "week" ? "A week" : "A year";
    $("hero-title").textContent = span + " in " + destShort(state.dest);
  }

  function placeRow(rec, key, i, kindBits) {
    var dist = milesAway(rec);
    return '<div class="row' + (isPicked(key) ? " is-picked" : "") + '">' + pickBtn(key) + '<span class="num">' + (i + 1) + '</span><div><div class="place">' + escapeHtml(rec.name) + '</div><div class="meta">' + escapeHtml(kindBits) + (dist ? " · " + dist : "") + '</div><div class="src">' + sourceMeta(rec) + "</div></div>" + ratingHtml(rec) + "</div>";
  }
  function emptyWithRetry(section, loadingMsg, emptyMsg) {
    if (state.sectionError && state.sectionError[section]) {
      return '<div class="empty">Couldn\'t reach OpenStreetMap for this list just now. <button type="button" class="text-link" data-retry-section="' + section + '">Retry</button></div>';
    }
    if (section === "offroad") {
      /* Off-road parks do not use live OpenStreetMap; wait only for the BLM / Forest Service / snapshot lookup. */
      var dk = state.dest ? state.dest.lat.toFixed(4) + "," + state.dest.lon.toFixed(4) + "," + radiusMi(state.dest) : "";
      if (usfsOffroad.key !== dk) return '<div class="empty">Looking up off-road or ATV parks…</div>';
      return '<div class="empty">No off-road, ATV, or OHV parks found in BLM, USDA Forest Service, OpenStreetMap, or researched data for this destination.</div>';
    }
    if (state.loadingPlaces) return '<div class="empty">' + loadingMsg + "</div>";
    return '<div class="empty">' + emptyMsg + "</div>";
  }
  function renderDining() {
    var shown = state.shownRests && state.shownRests.length ? state.shownRests : (D.RESTAURANTS || []).slice(0, 5);
    var restBox = $("restaurants");
    if (!(D.RESTAURANTS || []).length) {
      restBox.innerHTML = emptyWithRetry("restaurants", "Looking up restaurants in OpenStreetMap…", "No restaurants in the researched or OpenStreetMap list for this destination yet.");
      setSum("eat-sum", "None listed");
    } else {
      var restNote = state.googleAttr
        ? "Ratings from Google, 3.5 stars or higher. Five are shown at random."
        : (D.curated ? "A researched pool of places rated 3.5 stars or higher. Five are shown at random." : "OpenStreetMap listings are unrated and are not recommendations.");
      restBox.innerHTML = '<div class="acc-tools"><p class="src-note">' + restNote + '</p><button type="button" class="btn alt sm" id="eat-shuffle"' + (D.RESTAURANTS.length <= 5 ? " disabled" : "") + '>Shuffle</button></div>' +
        shown.map(function (r, i) {
          var key = "eat:" + r.id;
          return placeRow(r, key, i, (r.kind || "Restaurant") + (r.note ? " · " + r.note : ""));
        }).join("") + (state.googleAttr ? '<p class="google-attr">Powered by Google</p>' : "");
      setSum("eat-sum", shown.length + " of " + D.RESTAURANTS.length + " · " + nameList(shown, 2));
    }
    var brews = D.BREWERIES || [];
    if (!brews.length) {
      $("breweries").innerHTML = emptyWithRetry("breweries", "Looking up breweries in OpenStreetMap…", "No breweries in the researched or OpenStreetMap list for this destination yet.");
      setSum("brew-sum", "None listed");
    } else {
      $("breweries").innerHTML = brews.map(function (b, i) {
        var key = "brew:" + b.id;
        return placeRow(b, key, i, (b.town || "Brewery") + (b.note ? " · " + b.note : ""));
      }).join("");
      setSum("brew-sum", brews.length + (D.curated ? " in the area" : " from OpenStreetMap") + " · " + nameList(brews, 2));
    }
  }

  function tagClass(t) {
    if (/hot springs/i.test(t)) return "tag hot";
    return "tag trail";
  }

  function renderStay(ranked) {
    if (state.mode === "overland" && window.TT_EXT && TT_EXT.renderCamping && TT_EXT.renderCamping(ranked)) return;
    var acts = enabledActs();
    var best = ranked[0] && ranked[0].l ? ranked[0].l.name.split("&")[0].trim() : "your stay";
    var unscored = lodgingUnscored();
    setSum("stay-sum", unscored ? "Nearest stay · " + best : acts.length ? "Best fit · " + best : "Pick activities to rank stays, or select a place for your trip");
    if (!ranked.length) {
      $("stay").innerHTML = emptyWithRetry("lodging", "Looking up lodging in OpenStreetMap…", "No lodging in the researched or OpenStreetMap list for this destination yet.");
      setSum("stay-sum", "None listed");
      return;
    }
    var show = ranked.slice(0, 4);
    $("stay").innerHTML = show.map(function (r, i) {
      var l = r.l;
      var key = "stay:" + l.id;
      var tags = (l.tags || []).map(function (t) { return '<span class="' + tagClass(t) + '">' + escapeHtml(t) + "</span>"; }).join("");
      var matches = r.matches.map(function (a) { return '<span class="tag match">Fits ' + ACT_LABEL[a] + "</span>"; }).join("");
      var why = unscored ? "Sorted by distance from " + destShort(state.dest) + "." : acts.length ? "" : "No activities selected, showing default order.";
      var src = '<div class="src">' + sourceMeta({ source: l.source, url: l.url || l.sourceUrl, checked: D.checked }) + "</div>";
      return '<div class="lodge' + (i === 0 ? " best" : "") + (isPicked(key) ? " is-picked" : "") + '" data-lodge="' + l.id + '">' + pickBtn(key) +
        '<div><div class="top-row"><div class="place">' + escapeHtml(l.name) + '</div><span class="rank">' + (unscored ? (i === 0 ? "Nearest" : "#" + (i + 1)) : (i === 0 ? "Best fit " : "#" + (i + 1) + " ") + (acts.length ? r.pct + "%" : "")) + "</span></div>" +
        '<div class="why">' + escapeHtml(l.area || "") + (l.price ? " &middot; " + escapeHtml(l.price) : "") + (milesAway(l) ? " &middot; " + milesAway(l) : "") + (why ? " &middot; " + why : "") + '</div><div class="tags">' + tags + matches + "</div>" + src + "</div></div>";
    }).join("");
  }

  function trailRow(tr, sec) {
    var n = getComments(tr.id).length;
    var key = "trail:" + tr.id;
    var badge = tr.badge ? escapeHtml(tr.badge) : escapeHtml(tr.diff || "Trail");
    var src = (tr.source ? tr.source : (D.curated ? "Researched listing" : "OpenStreetMap"));
    return '<div class="trail-row' + (sec ? " sec" : "") + (isPicked(key) ? " is-picked" : "") + '" tabindex="0" role="button" data-trail="' + tr.id + '" aria-label="' + escapeHtml(tr.name) + ", details and comments" + '">' + pickBtn(key) +
      "<div><div class=\"place\">" + escapeHtml(tr.name) + ' <span class="ccount">' + n + " comment" + (n === 1 ? "" : "s") + '</span></div><div class="meta">' + escapeHtml(tr.note || tr.diff || "") + (tr.elev ? " &middot; " + escapeHtml(tr.elev) : "") + " &middot; " + Math.round(miFromDest(tr)) + " mi from " + escapeHtml(destShort(state.dest)) + '</div><div class="src">' + escapeHtml(src) + " · " + checkedLine(tr) + (tr.sourceUrl ? ' · <a href="' + escapeHtml(tr.sourceUrl) + '" rel="noopener noreferrer" target="_blank">Source</a>' : "") + "</div></div><span class=\"diff\">" + escapeHtml(tr.diff || "") + '</span><span class="status ' + (tr.badge ? "badge" : "open") + '">' + badge + "</span></div>";
  }

  function renderTrails() {
    var box = $("trails");
    var list = D.TRAILS || [];
    var nBadge = list.filter(function (t) { return t.badge; }).length;
    var chip = $("chip-earned");
    var prog = $("snap-prog-text");
    var bar = $("snap-bar");
    if (D.badgeProgram && nBadge) {
      if (chip) chip.textContent = D.badgeProgram + " · " + nBadge + " trails";
      if (prog) prog.textContent = nBadge + " " + D.badgeProgram + " trails";
      if (bar) bar.style.width = "100%";
    } else {
      if (chip) chip.textContent = list.length ? list.length + " trails nearby" : "Trails nearby";
      if (prog) prog.textContent = list.length ? list.length + " trails listed" : "No trails listed";
      if (bar) bar.style.width = list.length ? "100%" : "0%";
    }
    if (!list.length) {
      box.innerHTML = emptyWithRetry("trails", "Looking up trails in OpenStreetMap…", "No trails in the researched or OpenStreetMap list for this destination yet.");
      setSum("trails-sum", "None listed");
      return;
    }
    setSum("trails-sum", list.length + " trails" + (D.badgeProgram && nBadge ? " · " + nBadge + " " + D.badgeProgram : ""));
    var head = (D.HEADLINE && D.HEADLINE.length) ? D.HEADLINE : list;
    var headIds = {};
    head.forEach(function (t) { headIds[t.id] = 1; });
    var sec = list.filter(function (t) { return !headIds[t.id]; });
    /* Long government + OpenStreetMap lists: show the closest 30 until the visitor asks for all. */
    var CAP = 30, capped = !state.trailsAll && head.length + sec.length > CAP;
    var headShown = capped ? head.slice(0, CAP) : head;
    var secShown = capped ? sec.slice(0, Math.max(0, CAP - headShown.length)) : sec;
    box.innerHTML = headShown.map(function (t) { return trailRow(t, false); }).join("") +
      (secShown.length ? '<div class="sec-h">Also nearby</div>' + secShown.map(function (t) { return trailRow(t, true); }).join("") : "") +
      (capped ? '<button type="button" class="btn sm alt" data-trails-all>Show all ' + (head.length + sec.length) + ' trails</button>'
        : (state.trailsAll && head.length + sec.length > CAP ? '<button type="button" class="btn sm alt" data-trails-less>Show fewer trails</button>' : ""));
  }

  function renderOutdoorList(boxId, sumId, list, section, noun, kindDefault) {
    var box = $(boxId);
    if (!box) return;
    if (!(list || []).length) {
      box.innerHTML = emptyWithRetry(section, "Looking up " + noun + " in OpenStreetMap…", "No " + noun + " in the researched or OpenStreetMap list for this destination yet.");
      setSum(sumId, "None listed");
      return;
    }
    var prefix = { offroad: "ohv:", stateParks: "sp:", nationalParks: "np:", lakes: "lk:", hiking: "hk:" }[section];
    var shown = list;
    if (section === "hiking" && list.length > 30 && !(state.outdoorAll && state.outdoorAll.hiking)) shown = list.slice(0, 30);
    box.innerHTML = shown.map(function (rec, i) {
      var row = { name: rec.name, note: rec.note, lat: rec.lat, lon: rec.lon, source: rec.source, url: rec.url || rec.sourceUrl, checked: rec.checked || D.checked, hideRating: true };
      return placeRow(row, prefix + rec.id, i, rec.kind || kindDefault);
    }).join("") + (shown.length < list.length ? '<button type="button" class="btn sm alt" data-outdoor-all="hiking">Show all ' + list.length + '</button>' : "");
    setSum(sumId, list.length + " · " + nameList(list, 2));
  }
  function renderOutdoors() {
    renderOutdoorList("offroad-parks", "offroad-sum", D.OFFROAD || [], "offroad", "off-road or ATV parks", "Off-road area");
    renderOutdoorList("state-parks", "stateparks-sum", D.STATE_PARKS || [], "stateParks", "state parks", "State park");
    renderOutdoorList("national-parks", "natparks-sum", D.NATIONAL_PARKS || [], "nationalParks", "national parks or forests", "National park or forest");
    renderOutdoorList("lakes", "lakes-sum", D.LAKES || [], "lakes", "lakes or fishing spots", "Lake or fishing spot");
    renderOutdoorList("hiking-areas", "hiking-sum", D.HIKING_AREAS || [], "hiking", "hiking trails or areas", "Hiking area");
  }

  function renderAlert() {
    var n = (D.TRAILS || []).length;
    var el = $("alert-text");
    if (!el) return;
    if (D.badgeProgram) el.textContent = D.badgeProgram + " trails near " + destShort(state.dest);
    else el.textContent = n ? n + " trail" + (n === 1 ? "" : "s") + " near " + destShort(state.dest) : "Search a place or drop a pin to load trails";
  }

  function itemTag(it) {
    if (it.act === "dining") return it.kind === "brewery" ? "Brewery" : "Dining";
    if (it.act === "stay") return it.kind === "camp" ? "Camp" : "Stay";
    if (it.act === "overland") return "Overland";
    return ACT_LABEL[it.act] || "Stop";
  }

  function renderPlan(days) {
    var len = LENGTHS[state.length];
    var stops = 0;
    days.forEach(function (d) { stops += d.slots.length; });
    setSum("plan-sum", len.label + " plan · " + len.text + " · " + stops + " stops");
    $("snap-trip").textContent = len.text;
    $("snap-stops").textContent = stops;
    if (!enabledActs().length && !state.tripStops.length) {
      $("plan").innerHTML = '<div class="empty">Turn on an activity in the sidebar to build a plan, or select stops from the lists and choose <b>Add to trip</b>.</div>';
      return;
    }
    $("plan").innerHTML = days.map(function (d) {
      var body = d.slots.length ? d.slots.map(function (s) {
        var tools = "";
        if (s.user) {
          tools = '<div class="slot-tools">' +
            '<button type="button" data-move="up" data-trip="' + escapeHtml(s.item.key) + '">Move up</button>' +
            '<button type="button" data-move="down" data-trip="' + escapeHtml(s.item.key) + '">Move down</button>' +
            '<button type="button" class="rm" data-remove-trip="' + escapeHtml(s.item.key) + '">Remove</button></div>';
        }
        var src = (s.item.source || s.item.url) ? '<div class="src">' + sourceMeta({ source: s.item.source, url: s.item.url, checked: D.checked }) + "</div>" : '<div class="src">' + checkedLine({}) + "</div>";
        return '<div class="slot' + (s.user ? " user" : "") + '"><div class="when">' + escapeHtml(s.when) + "<i>" + escapeHtml(itemTag(s.item)) + "</i></div><b>" + escapeHtml(s.item.title) + "</b><p>" + escapeHtml(s.item.desc) + "</p>" + src + tools + (s.night != null && window.TT_EXT ? TT_EXT.nightTools(s) : "") + "</div>";
      }).join("") : '<p class="closed">' + escapeHtml(d.closed || "No stops on this day yet.") + "</p>";
      return '<div class="day"><h3>' + escapeHtml(d.label) + "<small>" + d.slots.length + " stop" + (d.slots.length === 1 ? "" : "s") + "</small></h3>" + body + "</div>";
    }).join("");
  }

  function renderPickBar() {
    var n = state.picks.length;
    var bar = $("pick-bar");
    document.body.classList.toggle("has-picks", n > 0);
    if (!n) { bar.hidden = true; return; }
    bar.hidden = false;
    $("pick-count").textContent = n + " stop" + (n === 1 ? "" : "s") + " selected";
  }

  var QS_COLOR = { fuel: "#b5522a", water: "#2f7ea6", food: "#c47f17", air: "#6a5a8c", trash: "#6d6a62", camp: "#2f6a3a" };
  var QS_GLYPH = {
    fuel: '<path d="M4 13V4.5A1.5 1.5 0 0 1 5.5 3h3A1.5 1.5 0 0 1 10 4.5V13M3 13h8M10 6h1.5a1 1 0 0 1 1 1v3.5a.8.8 0 0 0 1.6 0V6.5L12.5 5" stroke="#fff" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    water: '<path d="M8 2.5S4 7 4 9.6a4 4 0 0 0 8 0C12 7 8 2.5 8 2.5Z" fill="#fff"/>',
    food: '<path d="M5 2.5v4M3.5 2.5v3a1.5 1.5 0 0 0 3 0v-3M5 8v5.5M11 2.5c-1.5 1-1.8 3-1.8 5H11v6" stroke="#fff" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    air: '<circle cx="8" cy="8" r="4.6" stroke="#fff" stroke-width="1.5" fill="none"/><circle cx="8" cy="8" r="1.4" fill="#fff"/>',
    trash: '<path d="M4 5h8l-.7 8H4.7L4 5ZM3 5h10M6.5 5V3.5h3V5" stroke="#fff" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    camp: '<path d="M2 13 8 3l6 10H2Zm6-10v10" stroke="#fff" stroke-width="1.4" fill="none" stroke-linejoin="round"/>'
  };
  function qsSvg(type, size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 16 16" aria-hidden="true">' + QS_GLYPH[type] + "</svg>";
  }

  function renderOverland() {
    var card = $("overland-card");
    var on = state.mode === "overland" || hasInterest("overland");
    card.hidden = !on;
    if (!on) return;
    var campsInStay = D.CAMPS.some(function (c) { return c.kinds; });
    var nStops = D.QUICKSTOPS.length + (campsInStay ? 0 : D.CAMPS.length);
    if (!nStops) {
      setSum("overland-sum", "None listed");
      $("overland").innerHTML = '<div class="empty">No overland quick stops are listed for this destination yet.</div>';
      return;
    }
    setSum("overland-sum", nStops + " stops · fuel, water, camps, and more");
    var groups = ["fuel", "water", "food", "air", "trash"];
    var h = groups.map(function (g) {
      var items = D.QUICKSTOPS.filter(function (q) { return q.type === g; });
      return '<div class="ov-group"><h3><span class="qs-sm" style="background:' + QS_COLOR[g] + '">' + qsSvg(g, 12) + "</span>" + D.TYPE_LABEL[g] + "</h3>" + items.map(function (q) {
        var key = "poi:" + q.id;
        return '<div class="ov-item' + (isPicked(key) ? " is-picked" : "") + '" tabindex="0" role="button" data-poi="' + q.id + '">' + pickBtn(key) + "<div><b>" + escapeHtml(q.name) + "</b><span>" + escapeHtml(q.note) + " &middot; " + Math.round(miFromDest(q)) + " mi from " + escapeHtml(destShort(state.dest)) + "</span></div></div>";
      }).join("") + "</div>";
    }).join("");
    if (campsInStay) h += '<p class="ov-camp-note">Camps are in the Camping section above, with type and amenity filters.</p>';
    else h += '<div class="ov-group"><h3><span class="qs-sm" style="background:' + QS_COLOR.camp + '">' + qsSvg("camp", 12) + "</span>" + D.TYPE_LABEL.camp + "</h3>" + D.CAMPS.map(function (q) {
      var key = "camp:" + q.id;
      return '<div class="ov-item' + (isPicked(key) ? " is-picked" : "") + '" tabindex="0" role="button" data-poi="' + q.id + '">' + pickBtn(key) + "<div><b>" + escapeHtml(q.name) + "</b><span>" + escapeHtml(q.note) + " &middot; " + Math.round(miFromDest(q)) + " mi from " + escapeHtml(destShort(state.dest)) + "</span></div></div>";
    }).join("") + "</div>";
    $("overland").innerHTML = h;
  }

  /* ---------- map ---------- */
  var map, layers = {}, markerById = {}, trailLines = {}, highlighted = null;
  function pinIcon(earned, secondary) {
    var fill = earned ? "#d4a017" : "#fffaf2";
    var stroke = earned ? "#7a5a0c" : "#b8860b";
    var inner = earned ? '<circle cx="16" cy="15" r="10" fill="#f0c44c"/><path d="M10.6 15.2l3.6 3.7 7.2-8" fill="none" stroke="#3a2c08" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
      : '<circle cx="16" cy="15" r="9" fill="none" stroke="#d4a017" stroke-width="2.2"/>';
    var w = secondary ? 22 : 28, h = secondary ? 29 : 36;
    var svg = '<svg class="pin" width="' + w + '" height="' + h + '" viewBox="0 0 32 42" style="' + (secondary ? "opacity:.78" : "") + '"><path d="M16 40C16 40 30 24 30 14.5A14 14 0 1 0 2 14.5C2 24 16 40 16 40Z" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (earned ? 1.5 : 2.6) + '"/>' + inner + "</svg>";
    return L.divIcon({ html: svg, className: "", iconSize: [w, h], iconAnchor: [w / 2, h - 2], popupAnchor: [0, -(h - 6)] });
  }
  function qsIcon(type, size) {
    var s = size || 26;
    return L.divIcon({ html: '<div class="qs" style="width:' + s + "px;height:" + s + "px;background:" + QS_COLOR[type] + '">' + qsSvg(type, Math.round(s * 0.62)) + "</div>", className: "", iconSize: [s, s], iconAnchor: [s / 2, s / 2], popupAnchor: [0, -s / 2] });
  }
  function baseIcon() {
    return L.divIcon({ html: '<div class="qs" style="width:30px;height:30px;background:#1e3228;border-radius:8px"><svg width="18" height="18" viewBox="0 0 16 16"><path d="M2.4 8.4 8 3.2l5.6 5.2M4.2 8v5.2h7.6V8" stroke="#f0c44c" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></div>', className: "", iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -16] });
  }
  function endIcon(color, start) {
    var s = start ? 14 : 11;
    return L.divIcon({ html: '<div class="end-dot" style="width:' + s + "px;height:" + s + "px;background:" + color + '"></div>', className: "", iconSize: [s, s], iconAnchor: [s / 2, s / 2], popupAnchor: [0, -8] });
  }

  function trailMiles(t) {
    var g = GEO[t.id];
    return g && g.miles ? g.miles + " mi (approx.)" : Math.round(miFromDest(t)) + " mi from " + destShort(state.dest);
  }
  function trailPopup(t) {
    var n = getComments(t.id).length;
    var label = t.badge ? t.badge : (t.diff || "Trail");
    var src = t.source ? t.source : (D.curated ? "Researched listing" : "OpenStreetMap");
    return '<div class="pop"><h3>' + escapeHtml(t.name) + '</h3><div class="sub">' + escapeHtml(t.elev || "") + (t.elev ? " &middot; " : "") + escapeHtml(t.diff || "") + " &middot; " + trailMiles(t) + '</div><span class="st ' + (t.badge ? "earned" : "open") + '">' + escapeHtml(label) + "</span><p>" + escapeHtml(t.note || t.blurb || "") + (t.noCell ? " No cell service on much of this route." : "") + '</p><p><i>Approximate location or route. ' + escapeHtml(src) + '. Not for navigation.</i></p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments (' + n + ")</button></div>";
  }
  function poiPopup(q) {
    return '<div class="pop"><h3>' + escapeHtml(q.name) + '</h3><div class="sub">' + escapeHtml(D.TYPE_LABEL[q.type] || q.type || "") + "</div><p>" + escapeHtml(q.note || "") + "</p><p><i>Listed location, not a recommendation.</i></p></div>";
  }

  function highlightTrail(id, on) {
    Object.keys(trailLines).forEach(function (tid) {
      var line = trailLines[tid];
      var hi = on && tid === id;
      line.setStyle({ weight: hi ? 8 : 5, opacity: hi ? 1 : 0.92 });
      if (hi) line.bringToFront();
    });
    document.querySelectorAll(".trail-leg").forEach(function (b) {
      b.classList.toggle("is-on", on && b.getAttribute("data-zoom-trail") === id);
    });
    highlighted = on ? id : null;
  }

  function zoomTrail(id) {
    $("map-panel").scrollIntoView({ behavior: "smooth", block: "center" });
    var line = trailLines[id];
    if (line) {
      map.fitBounds(line.getBounds(), { padding: [36, 36], maxZoom: 13 });
      highlightTrail(id, true);
      line.openPopup();
    } else {
      focusPoi("trail-" + id);
    }
  }

  var destMarker = null, pinTimer = null, pinMoved = false;

  function destIcon() {
    var svg = '<div class="dest-pin" title="Destination"><svg width="22" height="28" viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31s10-10.4 10-18A10 10 0 1 0 2 13c0 7.6 10 18 10 18z" fill="#b5522a" stroke="#3a1e12" stroke-width="1.4"/><circle cx="12" cy="13" r="4" fill="#fffaf2"/></svg></div>';
    return L.divIcon({ html: svg, className: "", iconSize: [22, 28], iconAnchor: [11, 28], popupAnchor: [0, -26] });
  }

  function setDestMarker(lat, lon, draggable) {
    if (!map) return;
    if (destMarker) {
      destMarker.setLatLng([lat, lon]);
      destMarker.dragging[draggable ? "enable" : "disable"]();
      return;
    }
    destMarker = L.marker([lat, lon], { icon: destIcon(), draggable: !!draggable, zIndexOffset: 800, title: "Destination" });
    destMarker.on("dragend", function () {
      var ll = destMarker.getLatLng();
      resolveCoords(ll.lat, ll.lng, "pin");
    });
    destMarker.addTo(map);
  }

  function fillMapLayers() {
    Object.keys(trailLines).forEach(function (k) { delete trailLines[k]; });
    Object.keys(markerById).forEach(function (k) { delete markerById[k]; });
    ["lines", "badges", "quick", "camps", "outdoors"].forEach(function (k) {
      if (layers[k]) layers[k].clearLayers();
    });
    (D.TRAILS || []).forEach(function (t, trailIdx) {
      var color = TRAIL_COLOR[t.id] || "#7a5a2a";
      var geo = GEO[t.id];
      /* Long lists: draw lines for the closest 40 only, so the map stays readable and quick. */
      if (geo && geo.pts && geo.pts.length > 1 && ((D.TRAILS || []).length <= 40 || trailIdx < 40)) {
        var line = L.polyline(geo.pts, { color: color, weight: 5, opacity: 0.92, lineJoin: "round", lineCap: "round" }).bindPopup(trailPopup(t));
        line.trailId = t.id;
        line.on("mouseover", function () { highlightTrail(t.id, true); });
        line.on("mouseout", function () { highlightTrail(t.id, false); });
        line.on("click", function () { highlightTrail(t.id, true); });
        layers.lines.addLayer(line);
        trailLines[t.id] = line;
        var start = geo.pts[0], end = geo.pts[geo.pts.length - 1];
        var sMark = L.marker(start, { icon: endIcon(color, true), title: "Start of " + t.name, zIndexOffset: 200 }).bindPopup('<div class="pop"><h3>Start · ' + escapeHtml(t.name) + '</h3><p>Approximate start of the mapped road, closer to the usual approach. Not for navigation.</p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments</button></div>');
        var eMark = L.marker(end, { icon: endIcon(color, false), title: "End of " + t.name, zIndexOffset: 200 }).bindPopup('<div class="pop"><h3>End · ' + escapeHtml(t.name) + '</h3><p>Approximate end of the mapped road. Not for navigation.</p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments</button></div>');
        layers.lines.addLayer(sMark);
        layers.lines.addLayer(eMark);
      }
      var m = L.marker([t.lat, t.lon], { icon: pinIcon(!!t.badge, !t.headline), title: t.name + (t.badge ? " (" + t.badge + ")" : ""), alt: t.name, zIndexOffset: t.headline ? 400 : 0 }).bindPopup(trailPopup(t));
      m.trailId = t.id;
      markerById["trail-" + t.id] = m;
      layers.badges.addLayer(m);
    });
    (D.QUICKSTOPS || []).forEach(function (q) {
      var m = L.marker([q.lat, q.lon], { icon: qsIcon(q.type), title: q.name }).bindPopup(poiPopup(q));
      markerById[q.id] = m; layers.quick.addLayer(m);
    });
    (D.CAMPS || []).forEach(function (q) {
      var m = L.marker([q.lat, q.lon], { icon: qsIcon("camp", 28), title: q.name }).bindPopup(poiPopup(q));
      markerById[q.id] = m; layers.camps.addLayer(m);
    });
    function addOutdoor(list, prefix, color, kind) {
      (list || []).forEach(function (pl) {
        if (pl.lat == null || pl.lon == null) return;
        var html = '<div class="dest-pin" title="' + escapeHtml(pl.name) + '"><svg width="18" height="24" viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31s10-10.4 10-18A10 10 0 1 0 2 13c0 7.6 10 18 10 18z" fill="' + color + '" stroke="#3a1e12" stroke-width="1.2"/><circle cx="12" cy="13" r="3.4" fill="#fffaf2"/></svg></div>';
        var icon = L.divIcon({ html: html, className: "", iconSize: [18, 24], iconAnchor: [9, 24], popupAnchor: [0, -22] });
        var rec = { name: pl.name, note: pl.note || kind, lat: pl.lat, lon: pl.lon, source: pl.source, url: pl.url || pl.sourceUrl, type: kind };
        var m = L.marker([pl.lat, pl.lon], { icon: icon, title: pl.name }).bindPopup(poiPopup(rec));
        markerById[prefix + pl.id] = m;
        if (layers.outdoors) layers.outdoors.addLayer(m);
      });
    }
    addOutdoor(D.OFFROAD, "ohv-", "#b5522a", "Off-road area");
    addOutdoor(D.STATE_PARKS, "sp-", "#2f6a3a", "State park");
    addOutdoor(D.NATIONAL_PARKS, "np-", "#1e3228", "National park or forest");
    addOutdoor(D.LAKES, "lk-", "#2f7ea6", "Lake or fishing spot");
    addOutdoor(D.HIKING_AREAS, "hk-", "#7a5a2a", "Hiking area");
  }

  function fitDestMap() {
    if (!map) return;
    var c = centerPt();
    var b = L.latLngBounds([[c.lat, c.lon]]);
    (D.HEADLINE.length ? D.HEADLINE : D.TRAILS).forEach(function (t) {
      if (trailLines[t.id]) b.extend(trailLines[t.id].getBounds());
      else if (t.lat != null) b.extend([t.lat, t.lon]);
    });
    [D.OFFROAD, D.STATE_PARKS, D.NATIONAL_PARKS, D.LAKES, D.HIKING_AREAS].forEach(function (list) {
      (list || []).forEach(function (pl) {
        if (pl.lat != null) b.extend([pl.lat, pl.lon]);
      });
    });
    map.fitBounds(b, { padding: [40, 40], maxZoom: 12 });
    setDestMarker(c.lat, c.lon, state.pinMode);
  }

  function rebuildMapLayers() {
    if (!map) return;
    fillMapLayers();
    fitDestMap();
    renderTrailLegs();
    renderLegend();
  }

  function showMapNote(msg, show) {
    var n = $("map-note");
    if (!n) return;
    if (!show) { n.hidden = true; n.textContent = ""; return; }
    n.hidden = false;
    n.textContent = msg;
  }

  function setPinMode(on) {
    state.pinMode = !!on;
    var btn = $("dest-pin");
    if (btn) {
      btn.setAttribute("aria-pressed", String(state.pinMode));
      btn.classList.toggle("on", state.pinMode);
    }
    if (map) {
      var el = map.getContainer();
      el.classList.toggle("pin-mode", state.pinMode);
      if (destMarker) destMarker.dragging[state.pinMode ? "enable" : "disable"]();
    }
    showMapNote(state.pinMode ? "Tap or click the map to drop a pin, or drag the destination marker. On a phone, you can also press and hold." : "", state.pinMode);
  }

  function resolveCoords(lat, lon, source) {
    if (!window.TT_DEST) return;
    setDestNote("Finding a name for that point…", "info");
    TT_DEST.reverse(lat, lon, source || "pin").then(function (d) {
      applyDestination(d);
    });
  }

  function initMap() {
    var c = centerPt();
    map = L.map("map", { scrollWheelZoom: false, zoomControl: true }).setView([c.lat, c.lon], 11);
    var osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
    var topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, subdomains: "abc", attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' });
    osm.addTo(map);
    L.control.layers({ "Street (OpenStreetMap)": osm, "Topo (OpenTopoMap)": topo }, null, { position: "topright" }).addTo(map);
    map.on("click", function (e) {
      if (state.pinMode) {
        L.DomEvent.stop(e);
        setDestMarker(e.latlng.lat, e.latlng.lng, true);
        resolveCoords(e.latlng.lat, e.latlng.lng, "pin");
        setPinMode(false);
        return;
      }
      map.scrollWheelZoom.enable();
    });
    map.on("mouseout", function () { map.scrollWheelZoom.disable(); });
    map.on("mousedown", function (e) {
      if (!state.pinMode) {
        pinTimer = setTimeout(function () {
          pinTimer = null;
          setDestMarker(e.latlng.lat, e.latlng.lng, true);
          resolveCoords(e.latlng.lat, e.latlng.lng, "pin");
          setPinMode(false);
        }, 600);
      }
    });
    function clearPinTimer() { if (pinTimer) { clearTimeout(pinTimer); pinTimer = null; } }
    map.on("mouseup mouseout movestart", clearPinTimer);
    map.on("contextmenu", function (e) { L.DomEvent.preventDefault(e); });

    layers.lines = L.layerGroup();
    layers.badges = L.layerGroup();
    layers.quick = L.layerGroup();
    layers.camps = L.layerGroup();
    layers.outdoors = L.layerGroup();
    layers.route = L.layerGroup().addTo(map);
    fillMapLayers();
    setDestMarker(c.lat, c.lon, false);
    fitDestMap();
    renderTrailLegs();
  }

  function renderTrailLegs() {
    var box = $("trail-legs");
    if (!box) return;
    var legs = D.HEADLINE.length > 40 && !state.trailsAll ? D.HEADLINE.slice(0, 30) : D.HEADLINE;
    box.innerHTML = legs.map(function (t) {
      var col = TRAIL_COLOR[t.id] || "#888";
      var badge = t.badge ? '<span class="earned-mini" title="' + escapeHtml(t.badge) + '" aria-label="' + escapeHtml(t.badge) + '">★</span>' : "";
      return '<button type="button" class="trail-leg" data-zoom-trail="' + t.id + '"><i style="background:' + col + '" aria-hidden="true"></i>' + escapeHtml(t.name) + badge + "</button>";
    }).join("") + (legs.length < D.HEADLINE.length ? '<span class="leg">' + (D.HEADLINE.length - legs.length) + ' more in the trails list below</span>' : "");
  }

  function setLayer(g, on) {
    if (on && !map.hasLayer(g)) g.addTo(map);
    if (!on && map.hasLayer(g)) map.removeLayer(g);
  }

  function renderLegend() {
    var h = '<span class="leg">Lines: mapped trail geometry, where available</span>';
    h += '<span class="leg">Pins: trailheads, parks, lakes, and off-road areas</span>';
    if (D.badgeProgram) h += '<span class="leg">Gold pin: ' + escapeHtml(D.badgeProgram) + '</span>';
    h += '<span class="leg"><svg width="22" height="6"><path d="M0 3h22" stroke="#e0793e" stroke-width="3" stroke-dasharray="5 4"/></svg>Planned route</span>';
    if (state.mode === "overland") {
      ["fuel", "water", "food", "air", "trash", "camp"].forEach(function (g) {
        h += '<span class="leg"><span class="qs-sm" style="background:' + QS_COLOR[g] + '">' + qsSvg(g, 11) + "</span>" + D.TYPE_LABEL[g] + "</span>";
      });
    }
    $("legend").innerHTML = h;
  }

  function dayPoints(day, base) {
    var pts = [{ lat: base.lat, lon: base.lon, name: "Start: " + base.name }];
    day.slots.forEach(function (s) { pts.push({ lat: s.item.lat, lon: s.item.lon, name: s.item.title, item: s.item }); });
    if (pts.length > 1) pts.push({ lat: base.lat, lon: base.lon, name: "Back to " + base.name });
    return pts;
  }

  function renderMapState(days, base) {
    setLayer(layers.lines, state.acts.offroad);
    setLayer(layers.badges, true);
    setLayer(layers.outdoors, true);
    setLayer(layers.quick, state.mode === "overland");
    setLayer(layers.camps, state.mode === "overland");
    var legs = $("trail-legs");
    if (legs) legs.hidden = !state.acts.offroad;
    var note = $("map-note");
    if (!state.acts.offroad) { note.hidden = false; note.textContent = "Off-road trails is off, so the headline routes are hidden. Secondary trail pins remain."; }
    else { note.hidden = true; }
    layers.route.clearLayers();
    days.forEach(function (d) {
      var pts = dayPoints(d, base);
      if (pts.length < 2) return;
      var tr = G.trackThrough(pts);
      L.polyline(tr.map(function (p) { return [p.lat, p.lon]; }), { color: "#e0793e", weight: 3, opacity: 0.85, dashArray: "7 6" }).addTo(layers.route);
    });
    L.marker([base.lat, base.lon], { icon: baseIcon(), title: "Start: " + base.name }).bindPopup('<div class="pop"><h3>' + escapeHtml(base.name) + '</h3><div class="sub">Route start</div></div>').addTo(layers.route);
  }

  /* ---------- GPX composition ---------- */
  var dayPaths = {};
  function poiNear(points, radiusKm) {
    var out = [];
    var all = D.QUICKSTOPS.concat(D.CAMPS);
    all.forEach(function (q) {
      var min = Infinity;
      points.forEach(function (p) { min = Math.min(min, G.distKm(p, q)); });
      q._d = min;
    });
    all.forEach(function (q) { if (q._d <= radiusKm) out.push(q); });
    ["camp", "fuel", "water"].forEach(function (t) {
      if (!out.some(function (q) { return q.type === t; })) {
        var best = null;
        all.filter(function (q) { return q.type === t; }).forEach(function (q) { if (!best || q._d < best._d) best = q; });
        if (best) out.push(best);
      }
    });
    return out;
  }
  var SYM = { fuel: "Gas Station", water: "Drinking Water", food: "Restaurant", air: "Flag, Blue", trash: "Flag, Red", camp: "Campground", stay: "Lodging", dining: "Restaurant" };

  function composeDayData(day, dayIdx, base, prefix) {
    var pts = dayPoints(day, base);
    var wpts = [], routes = [], tracks = [];
    var label = day.label;
    wpts.push({ lat: base.lat, lon: base.lon, name: prefix + "Start: " + base.name, desc: "Start point (sample). " + (base.kinds && window.TT_EXT && TT_EXT.camps ? TT_EXT.camps.summary(base) + " " : "") + (state.mode === "jeep" ? "Save offline maps before leaving cell service." : ""), sym: base.kinds ? "Campground" : "Lodging", type: base.kinds ? "Camp start" : "Start" });
    day.slots.forEach(function (s) {
      var it = s.item;
      var tr = it.trail ? D.TRAILS.filter(function (t) { return t.id === it.trail; })[0] : null;
      var desc = (it.gpxDesc || it.desc) + " (sample, approximate)";
      if (state.mode === "jeep" && tr && tr.noCell) desc = "NO CELL SERVICE likely. Carry offline maps. " + desc;
      var sym = it.act === "dining" ? "Restaurant" : it.act === "offroad" ? "Summit" : it.act === "stay" ? (it.kind === "camp" ? "Campground" : "Lodging") : it.act === "overland" ? (SYM[it.poiType] || "Flag, Blue") : "Scenic Area";
      var typ = it.act === "dining" ? "Dining" : it.act === "stay" ? "Stay" : it.act === "overland" ? "Quick stop" : "Trailhead";
      wpts.push({ lat: it.lat, lon: it.lon, name: prefix + s.when + ": " + it.title, desc: desc, sym: sym, type: typ });
    });
    /* Day path follows trail lines and road routes (filled in by preparePaths before download);
       until then it falls back to the stop-to-stop line. */
    var dp = dayPaths[dayIdx];
    var track = dp ? dp.pts : pts.map(function (p) { return { lat: p.lat, lon: p.lon }; });
    if (state.mode === "jeep" && pts.length > 1) {
      routes.push({ name: label + " offline route", desc: (dp ? "Follows trail lines and road routes between stops. " : "Hotel/camp to trailheads, approximate turn points. ") + G.SAFETY, pts: dp ? dp.pts : pts });
    }
    tracks.push({ name: label + " track", desc: (dp ? dp.desc : "Stop-to-stop line. ") + G.SAFETY, pts: track, segs: dp && dp.segs.length > 1 ? dp.segs : undefined });
    if (dp) dp.trailTracks.forEach(function (t) { tracks.push(t); });
    var extra = [];
    if (state.mode === "overland") extra = poiNear(pts.concat(track.filter(function (_, i) { return i % 5 === 0; })), 12);
    return { wpts: wpts, routes: routes, tracks: tracks, extra: extra, km: G.trackKm(track) };
  }

  function poiWpt(q, prefix) {
    if (q.kinds && window.TT_EXT && TT_EXT.camps) return { lat: q.lat, lon: q.lon, name: prefix + "Camp: " + q.name, desc: (q.note || "") + ". " + TT_EXT.camps.summary(q) + " Verify before relying on it.", sym: "Campground", type: "Camp" };
    return { lat: q.lat, lon: q.lon, name: prefix + D.TYPE_LABEL[q.type] + ": " + q.name, desc: (q.note || "") + ". Verify before relying on it.", sym: SYM[q.type], type: q.type === "camp" ? "Dispersed camping" : "Quick stop" };
  }

  function composeFiles(days, base) {
    var slug = "tk-adventures-ouray-" + state.length + "-" + (MODES[state.mode].fileSlug || state.mode);
    var modeDesc = MODES[state.mode].label + ". Start: " + base.name + ".";
    var parts = days.map(function (d, i) { return composeDayData(d, i, base, state.fileMode === "single" ? "D" + (i + 1) + " " : ""); });
    var files = [];
    var extraParts = (window.TT_EXT ? TT_EXT.gpx({ days: days, base: base }) : []) || [];
    if (state.fileMode === "single") {
      var wpts = [], routes = [], tracks = [], seen = {};
      var km = 0;
      parts.forEach(function (p) {
        wpts = wpts.concat(p.wpts); routes = routes.concat(p.routes); tracks = tracks.concat(p.tracks); km += p.km;
        p.extra.forEach(function (q) { if (!seen[q.id]) { seen[q.id] = 1; wpts.push(poiWpt(q, "")); } });
      });
      extraParts.forEach(function (x) { wpts = wpts.concat(x.wpts); routes = routes.concat(x.routes || []); tracks = tracks.concat(x.tracks || []); km += x.km || 0; });
      files.push({ filename: slug + ".gpx", label: "All " + days.length + " " + (state.length === "year" ? "months" : "days"), wpts: wpts.length, km: km, spec: { name: "TK Adventure Co. " + LENGTHS[state.length].label + ", " + destLabel(state.dest), desc: modeDesc + " Route follows trail lines and road routes.", wpts: wpts, routes: routes, tracks: tracks } });
    } else {
      parts.forEach(function (p, i) {
        var w = p.wpts.slice();
        p.extra.forEach(function (q) { w.push(poiWpt(q, "")); });
        var tag = state.length === "year" ? MONTHS[i].toLowerCase() : "day" + (i + 1);
        files.push({ filename: slug + "-" + tag + ".gpx", label: days[i].label, wpts: w.length, km: p.km, spec: { name: "TK Adventure Co. " + days[i].label + ", " + destLabel(state.dest), desc: modeDesc + " Route follows trail lines and road routes.", wpts: w, routes: p.routes, tracks: p.tracks } });
      });
      extraParts.forEach(function (x) {
        files.push({ filename: slug + "-" + x.slug + ".gpx", label: x.label, wpts: x.wpts.length, km: x.km || 0, spec: { name: "TK Adventure Co. " + x.label + ", " + destLabel(state.dest), desc: modeDesc + " " + (x.desc || "") + " Route follows trail lines and road routes.", wpts: x.wpts, routes: x.routes || [], tracks: x.tracks || [] } });
      });
    }
    return { files: files, slug: slug };
  }

  function download(blob, filename) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  var current = { files: [], slug: "" };
  var lastPlan = null;
  function status(msg) { $("gpx-status").textContent = msg; }

  function renderGpx(days, base) {
    lastPlan = { days: days, base: base };
    dayPaths = {};
    $("gpx-mode-label").textContent = MODES[state.mode].label;
    $("gpx-explain").textContent = MODES[state.mode].note + " Change mode in the sidebar. Waypoints follow your itinerary, including stops you added to the trip.";
    var sel = $("start-sel");
    var rankedStay = rankLodging();
    var autoLabel = rankedStay[0] && rankedStay[0].l ? "Auto: " + (lodgingUnscored() ? "nearest stay" : "best-fit stay") + " (" + rankedStay[0].l.name + ")" : "Auto: " + destShort(state.dest);
    if (state.mode === "overland" && (D.CAMPS || []).length && window.TT_EXT && TT_EXT.camps) {
      var ac2 = TT_EXT.camps.autoCamp();
      sel.innerHTML = '<option value="auto">' + escapeHtml("Auto: " + (ac2 ? ac2.name : "first matching camp")) + "</option>" + D.CAMPS.map(function (c) { return '<option value="' + c.id + '">' + escapeHtml(c.name) + "</option>"; }).join("");
      sel.value = state.start;
      if (sel.value !== state.start) sel.value = "auto";
    } else {
    var opts = '<option value="auto">' + escapeHtml(autoLabel) + "</option><optgroup label=\"Lodging\">" +
      (D.LODGING || []).map(function (l) { return '<option value="' + l.id + '">' + escapeHtml(l.name) + "</option>"; }).join("") + "</optgroup><optgroup label=\"Camp\">" +
      (D.CAMPS || []).map(function (c) { return '<option value="' + c.id + '">' + escapeHtml(c.name) + "</option>"; }).join("") + "</optgroup>";
    sel.innerHTML = opts;
    sel.value = state.start;
    }
    var c = composeFiles(days, base);
    current = c;
    var totalW = 0, totalKm = 0;
    c.files.forEach(function (f) { totalW += f.wpts; totalKm += f.km; });
    $("gpx-stats").innerHTML = '<span class="stat-chip">' + c.files.length + (c.files.length === 1 ? " file" : " files") + '</span><span class="stat-chip">' + totalW + ' waypoints</span><span class="stat-chip">~' + Math.round(totalKm * 0.621371) + ' mi route</span><span class="stat-chip">GPX 1.1</span>';
    var enabled = enabledActs().length > 0 || state.tripStops.length > 0 || state.trailSel.length > 0;
    var act = $("gpx-actions");
    if (!enabled) { act.innerHTML = '<div class="empty">Turn on an activity or add stops to your trip to build a sample route.</div>'; return; }
    if (state.fileMode === "single") {
      act.innerHTML = '<button type="button" class="btn gold" data-dl="single">Download GPX (' + escapeHtml(c.files[0].label.toLowerCase()) + ")</button>" +
        '<button type="button" class="btn alt" data-dl="kmz:single">Download KMZ (' + escapeHtml(c.files[0].label.toLowerCase()) + " for Google Earth)</button>";
    } else {
      act.innerHTML = '<button type="button" class="btn gold" data-dl="zip">Download all ' + c.files.length + " as ZIP</button>" +
        c.files.map(function (f, i) { return '<button type="button" class="btn alt" data-dl="' + i + '">' + escapeHtml(f.label) + " .gpx</button>" + '<button type="button" class="btn alt" data-dl="kmz:' + i + '">' + escapeHtml(f.label) + " .kmz</button>"; }).join("") +
        '<button type="button" class="btn alt" data-dl="kmz:zip">Download all ' + c.files.length + " as KMZ (ZIP)</button>";
    }
  }

  function onDownload(which) {
    var files = current.files;
    var lbl = which === "zip" ? current.slug + " zip" : which === "single" ? (files[0] && files[0].filename) : (files[Number(which)] && files[Number(which)].filename);
    if (window.TT_LIMITS) { TT_LIMITS.guard("download", lbl || "planner gpx").then(function (ok) { if (ok) doDownload(which); }); return; }
    doDownload(which);
  }
  /* Resolve trail lines and road routes for every day, then rebuild the files. */
  function lineForItem(it) {
    var P = window.TT_PATH;
    var stored = P.storedLine(it);
    if (stored) return Promise.resolve([stored]);
    if (P.isTrailStop(it) && it.title) return P.namedPaths(it.title, it.lat, it.lon);
    return Promise.resolve(null);
  }
  function buildDayPath(day, base) {
    var P = window.TT_PATH;
    var out = { pts: [], segs: [], trailTracks: [], straight: 0 };
    var cur = { lat: base.lat, lon: base.lon };
    function add(seg) {
      if (!seg || seg.length < 1) return;
      var last = out.pts[out.pts.length - 1];
      if (last && P.distKm(last, seg[0]) < 0.03) out.pts = out.pts.concat(seg.slice(out.pts.length && P.distKm(last, seg[0]) < 0.0005 ? 1 : 0));
      else { if (out.pts.length) out.segs.push(out.pts); out.pts = seg.slice(); }
    }
    function road(to) {
      if (P.distKm(cur, to) < 0.005 && out.pts.length) return Promise.resolve();
      return P.leg(cur, to).then(function (r) { if (!r.routed) out.straight++; add(r.pts); cur = { lat: to.lat, lon: to.lon }; });
    }
    var seq = Promise.resolve();
    day.slots.forEach(function (s) {
      var it = s.item;
      seq = seq.then(function () { return lineForItem(it); }).then(function (paths) {
        paths = (paths || []).filter(function (p) { return p && p.length > 1; });
        if (!paths.length) return road({ lat: it.lat, lon: it.lon });
        var pieces = P.chain(paths, cur), inner = Promise.resolve();
        pieces.forEach(function (pc) {
          inner = inner.then(function () { return road(pc[0]); }).then(function () {
            add(pc);
            out.trailTracks.push({ name: it.title + " (OpenStreetMap trail line)", desc: "Trail line from OpenStreetMap.", pts: pc });
            cur = { lat: pc[pc.length - 1].lat, lon: pc[pc.length - 1].lon };
          });
        });
        return inner;
      });
    });
    return seq.then(function () { return day.slots.length ? road({ lat: base.lat, lon: base.lon }) : null; }).then(function () {
      if (out.pts.length) out.segs.push(out.pts);
      out.pts = out.segs.length === 1 ? out.segs[0] : [].concat.apply([], out.segs);
      out.desc = "Follows trail lines from OpenStreetMap and road routes between stops. " + (out.straight ? out.straight + " leg(s) are straight lines because road routing was unavailable. " : "");
      return out;
    });
  }
  function preparePaths() {
    if (!lastPlan || !window.TT_PATH) return Promise.resolve({ straight: 0 });
    var days = lastPlan.days, base = lastPlan.base;
    dayPaths = {};
    var seq = Promise.resolve();
    days.forEach(function (d, i) { seq = seq.then(function () { return buildDayPath(d, base); }).then(function (dp) { dayPaths[i] = dp; }); });
    return seq.then(function () {
      var c = composeFiles(days, base);
      /* Trail-route connectors from the trail guide: route them along roads too. */
      var jobs = [], straight = 0;
      Object.keys(dayPaths).forEach(function (k) { straight += dayPaths[k].straight; });
      c.files.forEach(function (f) {
        (f.spec.tracks || []).forEach(function (t) {
          if (!t.conn) return;
          jobs.push(TT_PATH.leg(t.conn.from, t.conn.to).then(function (r) {
            t.pts = r.pts;
            if (r.routed) { t.name = "Road route: " + t.conn.label; t.desc = "Road route from " + r.src + " routing along OpenStreetMap roads."; }
            else { straight++; t.name = "Straight-line connector: " + t.conn.label + " (routing unavailable)"; t.desc = r.note; }
          }));
        });
        (f.spec.routes || []).forEach(function (rt) { if (rt.stopRoute) rt.desc = "Ordered stops: start, each selected trail, next itinerary stop. The tracks in this file follow the trails and roads."; });
      });
      return Promise.all(jobs).then(function () {
        c.files.forEach(function (f) { f.xml = G.build(f.spec); });
        c.straight = straight;
        current = c;
        return c;
      });
    });
  }
  function kmzName(fn) { return fn.replace(/\.gpx$/, "") + ".kmz"; }
  function doDownload(which) {
    var kmz = false;
    if (typeof which === "string" && which.indexOf("kmz:") === 0) { kmz = true; which = which.slice(4); }
    status("Preparing your " + (kmz ? "KMZ" : "GPX") + ": following roads and trails…");
    preparePaths().catch(function () { return current; }).then(function () {
      var files = current.files;
      var note = " " + (window.TT_PATH ? TT_PATH.summary({ straight: current.straight }) : "");
      function blobFor(f) { return kmz ? TT_PATH.kmzBlob(TT_PATH.kml(f.spec)) : new Blob([f.xml], { type: "application/gpx+xml" }); }
      function fnFor(f) { return kmz ? kmzName(f.filename) : f.filename; }
      if (which === "single") {
        download(blobFor(files[0]), fnFor(files[0]));
        status("Downloaded " + fnFor(files[0]) + "." + note);
      } else if (which === "zip") {
        if (typeof JSZip === "undefined") { status("ZIP library did not load. Use the individual day buttons."); return; }
        var zip = new JSZip();
        files.forEach(function (f) { zip.file(fnFor(f), blobFor(f)); });
        zip.generateAsync({ type: "blob" }).then(function (b) {
          download(b, current.slug + (kmz ? "-kmz" : "") + "-files.zip");
          status("Downloaded " + current.slug + (kmz ? "-kmz" : "") + "-files.zip (" + files.length + " files)." + note);
        });
      } else {
        var f = files[Number(which)];
        if (!f) return;
        download(blobFor(f), fnFor(f));
        status("Downloaded " + fnFor(f) + "." + note);
      }
    });
  }

  /* ---------- weather ---------- */
  function wxStat(k, v, s) {
    return '<div class="wx-stat"><div class="k">' + escapeHtml(k) + '</div><div class="v">' + escapeHtml(v) + "</div>" + (s ? '<div class="s">' + escapeHtml(s) + "</div>" : "") + "</div>";
  }
  function wxCompact(days) {
    return '<div class="wx-days-list"><h3>Seven-day detail</h3>' + days.map(function (d) {
      var temps = [d.high != null ? "High " + d.high + "°" : "", d.low != null ? "Low " + d.low + "°" : ""].filter(Boolean).join(" / ");
      var pop = d.pop != null ? " · " + d.pop + "% chance of precipitation" : "";
      var wind = d.wind ? " · Wind " + (d.windDir ? d.windDir + " " : "") + d.wind : "";
      return '<div class="wx-li"><b>' + escapeHtml(d.name) + "</b><span>" + escapeHtml(d.short) + pop + wind + '</span><span class="temps">' + escapeHtml(temps || "—") + "</span></div>";
    }).join("") + "</div>";
  }
  function renderWeather(data) {
    var week = $("wx-week"), updated = $("wx-updated"), foot = $("wx-foot"), now = $("wx-now"), sum = $("wx-now-sum");
    if (!week) return;
    var href = (window.TT_WEATHER && TT_WEATHER.page) || "https://forecast.weather.gov/MapClick.php?lat=38.0228&lon=-107.6714";
    var place = destShort(state.dest);
    var link = '<a href="' + href + '" rel="noopener noreferrer" target="_blank">National Weather Service forecast for ' + escapeHtml(place) + "</a>";
    if (!data || data.status === "loading") {
      week.innerHTML = '<div class="wx-fallback">Loading the forecast for ' + escapeHtml(place) + "&hellip;</div>";
      if (sum) sum.textContent = "Loading " + place + " conditions";
      return;
    }
    if (data.status === "error") {
      week.innerHTML = '<div class="wx-fallback">We couldn&rsquo;t load the National Weather Service forecast just now. Try ' + link + ", or check back in a bit.</div>";
      if (foot) foot.innerHTML = "";
      if (updated) updated.textContent = "";
      if (now) now.innerHTML = '<p class="wx-fallback">Current conditions are unavailable. ' + link + ".</p>";
      if (sum) sum.textContent = "Conditions unavailable";
      return;
    }
    week.innerHTML = data.days.map(function (d) {
      var hi = d.high != null ? d.high + "°" : "—";
      var lo = d.low != null ? d.low + "°" : "—";
      var pop = d.pop != null ? '<div class="d-pop">' + d.pop + "% precip</div>" : "";
      var img = d.icon ? '<img src="' + escapeHtml(d.icon) + '" alt="" width="42" height="42">' : "";
      return '<div class="wx-day"><div class="d-name">' + escapeHtml(d.name) + "</div>" + img +
        '<div class="d-short">' + escapeHtml(d.short) + '</div><div class="d-temp">' + hi + " <span>/ " + lo + "</span></div>" + pop + "</div>";
    }).join("");
    if (updated) updated.textContent = data.updated && window.TT_WEATHER ? "Updated " + TT_WEATHER.fmtTime(data.updated) : "";
    if (foot) foot.innerHTML = "Source: " + link + ".";
    var c = data.current;
    var today = (data.days && data.days[0]) || null;
    /* No usable observation: fall back to today's forecast instead of "Conditions unavailable". */
    if (c && (/conditions unavailable/i.test(c.text || "") || (c.tempF == null && !c.text)) && today) {
      c = { tempF: today.high != null ? today.high : null, text: today.short || "", windText: today.wind ? (today.windDir ? today.windDir + " " : "") + today.wind : "", humidity: null, time: null, source: "forecast", high: today.high, low: today.low };
    }
    if (!c && today) c = { tempF: today.high, text: today.short || "", windText: today.wind ? (today.windDir ? today.windDir + " " : "") + today.wind : "", humidity: null, time: null, source: "forecast" };
    if (!c) {
      if (now) now.innerHTML = '<p class="wx-fallback">Current conditions are not available right now. ' + link + ".</p>";
      if (sum) sum.textContent = "See the forecast";
      return;
    }
    var fromForecast = c.source === "forecast";
    var wind = c.windText ? c.windText : (c.windMph != null ? c.windMph + " mph" : "—");
    var srcNote = fromForecast ? "From today's forecast." : (c.source === "hourly" ? "From the hourly forecast." : "Latest NWS observation.");
    var tempLabel = fromForecast ? "High today" : "Temperature";
    if (now) {
      now.innerHTML = '<div class="wx-now-grid">' +
        wxStat(tempLabel, c.tempF != null ? c.tempF + "°F" : "—", fromForecast && today && today.low != null ? "Low " + today.low + "°F" : "") +
        wxStat("Conditions", c.text || "See forecast", srcNote) +
        wxStat("Wind", wind, "") +
        wxStat("Humidity", c.humidity != null ? c.humidity + "%" : "—", !fromForecast && c.time && window.TT_WEATHER ? "As of " + TT_WEATHER.fmtTime(c.time) : "") +
        "</div>";
    }
    if (sum) sum.textContent = (c.tempF != null ? c.tempF + "°F" : "—") + " · " + c.text;
  }

  /* ---------- trail detail modal + comments ---------- */
  var STORE_KEY = "trailtrip.comments.v1";
  var storeOk = true;
  function loadLocal() {
    try { var raw = window.localStorage.getItem(STORE_KEY); return raw ? JSON.parse(raw) : {}; }
    catch (err) { storeOk = false; return {}; }
  }
  var localComments = loadLocal();
  function saveLocal() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(localComments)); return true; }
    catch (err) { storeOk = false; return false; }
  }
  function getComments(trailId) {
    var mine = (localComments[trailId] || []).slice().reverse().map(function (c) { return { id: c.id, name: c.name, date: c.date, skill: c.skill, text: c.text, sample: false }; });
    return mine.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return MONTHS[Number(m[2]) - 1] + " " + Number(m[3]) + ", " + m[1];
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  var modalState = { trail: null, filter: "all", opener: null };

  function skillBadge(skill) {
    if (!skill) return "";
    return '<span class="skill s-' + skill.toLowerCase() + '">' + escapeHtml(skill) + "</span>";
  }

  function renderComments() {
    var t = modalState.trail; if (!t) return;
    var all = getComments(t.id);
    var f = modalState.filter;
    var shown = all.filter(function (c) { return f === "all" || (f === "none" ? !c.skill : c.skill === f); });
    var sel = $("c-filter");
    var counts = { all: all.length, none: all.filter(function (c) { return !c.skill; }).length };
    D.SKILLS.forEach(function (s) { counts[s] = all.filter(function (c) { return c.skill === s; }).length; });
    sel.innerHTML = '<option value="all">All skill levels (' + counts.all + ")</option>" + D.SKILLS.map(function (s) { return '<option value="' + s + '">' + s + " (" + counts[s] + ")</option>"; }).join("") + '<option value="none">No level given (' + counts.none + ")</option>";
    sel.value = f;
    $("c-title").textContent = "Trail comments (" + shown.length + (f === "all" ? "" : " of " + all.length) + ")";
    if (!shown.length) {
      $("c-list").innerHTML = '<div class="empty">' + (all.length ? "No comments at this skill level yet." : "No comments yet. Be the first to add one below.") + "</div>";
    } else {
      $("c-list").innerHTML = shown.map(function (c) {
        return '<div class="cm" data-cid="' + escapeHtml(c.id) + '"><div class="cm-top"><span class="cm-name">' + escapeHtml(c.name) + "</span>" + skillBadge(c.skill) + '<span class="cm-date">' + fmtDate(c.date) + "</span>" +
          (c.sample ? '<span class="tag-sample">Sample</span>' : '<span class="tag-local">Your comment, this device</span><button type="button" class="cm-del" data-del="' + escapeHtml(c.id) + '">Delete</button>') +
          '</div><div class="cm-text">' + escapeHtml(c.text) + "</div></div>";
      }).join("");
    }
  }

  function openTrail(id, opener) {
    var t = D.TRAILS.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    modalState.trail = t; modalState.filter = "all"; modalState.opener = opener || null;
    $("m-kicker").textContent = t.badge ? t.badge : (t.source ? t.source : (D.curated ? "Researched trail" : "OpenStreetMap trail"));
    $("m-title").textContent = t.name;
    $("m-blurb").textContent = (t.blurb || t.note || "") + " Approximate details; always verify conditions before you go.";
    $("m-chips").innerHTML = (t.badge ? '<span class="m-chip earned">' + escapeHtml(t.badge) + "</span>" : "") +
      (t.elev ? '<span class="m-chip">' + escapeHtml(t.elev) + "</span>" : "") +
      '<span class="m-chip">' + escapeHtml(t.diff || "Trail") + "</span>" +
      (t.season ? '<span class="m-chip">Season: ' + escapeHtml(t.season) + "</span>" : "") +
      (t.noCell ? '<span class="m-chip">No cell service</span>' : "") +
      '<span class="m-chip">' + trailMiles(t) + "</span>";
    var skillSel = $("c-skill");
    skillSel.innerHTML = '<option value="">Skill level (optional)</option>' + D.SKILLS.map(function (s) { return '<option value="' + s + '">' + s + "</option>"; }).join("");
    $("c-form").reset();
    setHint("Stored on this device only. Date is added automatically.", "");
    renderComments();
    $("modal").hidden = false;
    document.body.classList.add("modal-open");
    $("modal").querySelector(".modal-box").scrollTop = 0;
    $("m-close").focus();
    if (map) map.closePopup();
  }

  function closeTrail() {
    $("modal").hidden = true;
    document.body.classList.remove("modal-open");
    var o = modalState.opener;
    modalState.trail = null;
    if (o && document.body.contains(o)) { try { o.focus(); } catch (err) { /* ignore */ } }
  }

  function setHint(msg, cls) { var h = $("c-hint"); h.textContent = msg; h.className = "c-hint" + (cls ? " " + cls : ""); }

  function bindModal() {
    $("m-close").addEventListener("click", closeTrail);
    $("modal").addEventListener("click", function (e) { if (e.target.getAttribute("data-close")) closeTrail(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("modal").hidden) closeTrail();
      if (e.key === "Tab" && !$("modal").hidden) {
        var f = $("modal").querySelectorAll("button, select, input, textarea, [tabindex]:not([tabindex='-1'])");
        f = Array.prototype.filter.call(f, function (n) { return !n.disabled && n.offsetParent !== null; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === $("modal").querySelector(".modal-box"))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    $("m-show-map").addEventListener("click", function () {
      var id = modalState.trail && modalState.trail.id;
      closeTrail();
      if (id) zoomTrail(id);
    });
    $("c-filter").addEventListener("change", function (e) { modalState.filter = e.target.value; renderComments(); });
    $("c-list").addEventListener("click", function (e) {
      var b = e.target.closest("[data-del]"); if (!b) return;
      var tid = modalState.trail.id, cid = b.getAttribute("data-del");
      localComments[tid] = (localComments[tid] || []).filter(function (c) { return c.id !== cid; });
      saveLocal(); renderComments(); renderTrails();
    });
    $("c-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("c-name").value.replace(/\s+/g, " ").trim().slice(0, 40);
      var text = $("c-text").value.trim().slice(0, 600);
      var skill = $("c-skill").value;
      if (D.SKILLS.indexOf(skill) < 0) skill = "";
      if (!name || !text) { setHint("Please add your name and a comment.", "err"); return; }
      var tid = modalState.trail.id;
      var c = { id: "u-" + Date.now() + "-" + Math.floor(Math.random() * 1e6), name: name, text: text, skill: skill, date: todayIso() };
      (localComments[tid] = localComments[tid] || []).push(c);
      var saved = saveLocal();
      $("c-form").reset();
      renderComments(); renderTrails();
      setHint(saved ? "Posted. Saved on this device only." : "Posted for this session, but this browser blocked saving to localStorage.", saved ? "ok" : "err");
    });
  }

  /* ---------- main render ---------- */
  function safeRender(name, fn) {
    try { fn(); } catch (err) { console.error("TK Adventure Co.: " + name + " failed", err); }
  }
  function renderAll() {
    var ranked = [];
    var days = [];
    var base = centerPt();
    safeRender("rank", function () { ranked = rankLodging(); });
    safeRender("plan-data", function () { days = buildPlan(); base = startPoint(ranked); curBase = base; });
    safeRender("snap", function () {
      $("snap-stay").textContent = enabledActs().length && ranked[0] && ranked[0].l ? ranked[0].l.name.split(" & ")[0] : "-";
      var snapStayLabel = $("snap-stay").previousElementSibling;
      if (snapStayLabel) snapStayLabel.textContent = lodgingUnscored() ? "Nearest stay" : "Best-fit stay";
    });
    safeRender("chrome", updateDestChrome);
    safeRender("pills", renderPills);
    safeRender("dining", renderDining);
    safeRender("stay", function () { renderStay(ranked); });
    safeRender("trails", renderTrails);
    safeRender("outdoors", renderOutdoors);
    safeRender("alert", renderAlert);
    safeRender("plan", function () { renderPlan(days); });
    safeRender("overland", renderOverland);
    safeRender("picks", renderPickBar);
    safeRender("legend", renderLegend);
    safeRender("mode-note", function () { $("mode-note").textContent = MODES[state.mode].note; });
    safeRender("map-state", function () { renderMapState(days, base); });
    safeRender("ext", function () { if (window.TT_EXT) TT_EXT.render({ days: days, base: base }); });
    safeRender("gpx", function () { renderGpx(days, base); });
    safeRender("segs", function () {
      document.querySelectorAll("#seg-length button").forEach(function (b) { var on = b.getAttribute("data-len") === state.length; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      document.querySelectorAll("#seg-mode button").forEach(function (b) { var on = b.getAttribute("data-mode") === state.mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      document.querySelectorAll("#seg-file button").forEach(function (b) { var on = b.getAttribute("data-file") === state.fileMode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      syncSwitches();
    });
    safeRender("interests", function () { renderInterestChips(); applyInterestVisibility(); });
    safeRender("activities-sum", renderActivitiesSum);
    safeRender("safety", renderSafetyStep);
    safeRender("radio", renderRadio);
  }

  /* Activities card: show the top two of each category, with Show more / Show fewer. */
  var catOpen = {};
  function collapseCat(sec) {
    var body = sec.querySelector(".acc-body"), btn = sec.querySelector("[data-cat-more]");
    if (!body || !btn) return;
    var rows = Array.prototype.filter.call(body.children, function (el) { return el.classList.contains("row"); });
    var open = !!catOpen[sec.id];
    rows.forEach(function (el, i) { el.hidden = !open && i >= 2; });
    btn.hidden = rows.length <= 2;
    btn.textContent = open ? "Show fewer" : "Show " + (rows.length - 2) + " more";
    btn.setAttribute("aria-expanded", String(open));
  }
  function initCats() {
    document.querySelectorAll("[data-cat]").forEach(function (sec) {
      var body = sec.querySelector(".acc-body");
      if (body && window.MutationObserver) new MutationObserver(function () { collapseCat(sec); }).observe(body, { childList: true });
      var btn = sec.querySelector("[data-cat-more]");
      if (btn) btn.addEventListener("click", function () { catOpen[sec.id] = !catOpen[sec.id]; collapseCat(sec); if (!catOpen[sec.id]) sec.scrollIntoView({ block: "nearest" }); });
      collapseCat(sec);
    });
  }
  function renderActivitiesSum() {
    var parts = [];
    [["eat-card", "restaurants"], ["brew-card", "breweries"], ["offroad-card", "offroad-parks"], ["stateparks-card", "state-parks"], ["natparks-card", "national-parks"], ["lakes-card", "lakes"]].forEach(function (p) {
      var sec = $(p[0]), body = $(p[1]);
      if (!sec || sec.hidden || !body) return;
      var n = body.querySelectorAll(":scope > .row").length;
      if (n) parts.push(n);
    });
    var total = parts.reduce(function (a, b) { return a + b; }, 0);
    var card = $("activities-card");
    if (card) { if (total) card.setAttribute("data-fold-count", String(total)); else card.removeAttribute("data-fold-count"); }
    setSum("activities-sum", total ? total + " places in " + parts.length + " categor" + (parts.length === 1 ? "y" : "ies") : "Food, parks, off-road and lakes");
  }
  function renderSafetyStep() {
    var box = $("safety-step"); if (!box) return;
    var d = state.dest;
    if (!d || d.lat == null) { box.innerHTML = '<div class="empty">Search a destination to build the safety step for this overland trip.</div>'; return; }
    var url = window.TT_RADIO ? TT_RADIO.safetyUrl(d, 50) : "safety.html";
    var key = d.lat.toFixed(3) + "," + d.lon.toFixed(3);
    if (box.getAttribute("data-key") === key) return;
    box.setAttribute("data-key", key);
    setSum("safety-sum", "Hospitals, sheriff, fire, radio near " + destShort(d));
    box.innerHTML = '<p>For overland trips, the safety plan replaces the activities list. It lists the closest hospitals and ERs, police and sheriff, fire and ranger stations, nearest towns, NOAA Weather Radio and ham and GMRS repeaters for ' + escapeHtml(destShort(d)) + ".</p>" +
      '<p><a class="btn" href="' + escapeHtml(url) + '">Open the safety plan</a></p>' +
      (window.TT_RADIO ? TT_RADIO.emergencyNotes() : "");
  }
  function renderRadio() {
    var box = $("wx-radio"); if (!box) return;
    var d = state.dest;
    if (!isOverlandTrip() || !d || d.lat == null || !window.TT_RADIO) { box.hidden = true; return; }
    box.hidden = false;
    var url = TT_RADIO.safetyUrl(d, 50);
    TT_RADIO.mount(box, { lat: d.lat, lon: d.lon }, destShort(d), {
      head: '<div class="wx-head"><h2 class="wx-title">Weather radio, repeaters and emergency</h2><p class="wx-sub">Overland trip near ' + escapeHtml(destShort(d)) + ' &middot; <a href="' + escapeHtml(url) + '">Safety and emergency services</a></p></div>'
    });
  }

  function focusPoi(id) {
    var m = markerById[id];
    if (!m) return;
    $("map-panel").scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 12), { animate: true });
    m.openPopup();
  }

  var suggestTimer = null, suggestItems = [], suggestIndex = -1, suggestGen = 0;

  function hideSuggest() {
    suggestGen += 1;
    clearTimeout(suggestTimer);
    var box = $("dest-suggest");
    if (box) { box.hidden = true; box.innerHTML = ""; }
    var wrap = document.querySelector(".dest");
    if (wrap) wrap.setAttribute("aria-expanded", "false");
    suggestItems = [];
    suggestIndex = -1;
  }

  function renderSuggest(items) {
    var box = $("dest-suggest");
    if (!box) return;
    suggestItems = items || [];
    suggestIndex = -1;
    if (!suggestItems.length) { hideSuggest(); return; }
    box.hidden = false;
    box.innerHTML = suggestItems.map(function (d, i) {
      return '<li role="option" id="dest-opt-' + i + '" data-idx="' + i + '">' + (d.fuzzy ? "Did you mean " : "") + escapeHtml(d.display || destLabel(d)) + (d.fuzzy ? "?" : "") + "</li>";
    }).join("");
    var wrap = document.querySelector(".dest");
    if (wrap) wrap.setAttribute("aria-expanded", "true");
  }

  function highlightSuggest(i) {
    suggestIndex = i;
    var box = $("dest-suggest");
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll("li"), function (li, idx) {
      li.setAttribute("aria-selected", String(idx === i));
      li.classList.toggle("on", idx === i);
    });
    var input = $("dest");
    if (input) input.setAttribute("aria-activedescendant", i >= 0 ? "dest-opt-" + i : "");
  }

  var pendingDest = null;
  function setDestGo(on) {
    var btn = $("dest-go"); if (!btn) return;
    btn.hidden = !on;
    btn.disabled = !on;
    btn.setAttribute("aria-disabled", on ? "false" : "true");
  }
  function chooseSuggest(i, andGo) {
    var d = suggestItems[i];
    hideSuggest();
    if (!d) return;
    pendingDest = d;
    var input = $("dest");
    if (input) input.value = d.display || destLabel(d);
    setDestGo(true);
    if (andGo) goPendingDest();
  }
  function goPendingDest() {
    if (pendingDest && pendingDest.lat) {
      var d = pendingDest;
      pendingDest = null;
      setDestGo(false);
      applyDestination(d);
      return;
    }
    var input = $("dest");
    resolveAndApply(input ? input.value : "");
  }

  function runSuggest(q) {
    var packs = (window.TT_PACKS && q) ? TT_PACKS.suggest(q) : [];
    if (!q || q.length < 2) { renderSuggest(packs); return; }
    var parsed = window.TT_DEST && TT_DEST.parseCoords(q);
    if (parsed && parsed.lat) {
      renderSuggest([{ name: parsed.lat.toFixed(4) + ", " + parsed.lon.toFixed(4), state: "", lat: parsed.lat, lon: parsed.lon, source: "coords", display: parsed.lat.toFixed(4) + ", " + parsed.lon.toFixed(4) }].concat(packs));
      return;
    }
    if (!window.TT_DEST) { renderSuggest(packs); return; }
    var gen = suggestGen;
    TT_DEST.search(q, 6).then(function (hits) {
      if (gen !== suggestGen) return;
      if ($("dest").value.trim() !== q) return;
      var seen = {};
      var merged = packs.concat(hits).filter(function (d) {
        var k = (d.packId || "") + d.lat.toFixed(3) + "," + d.lon.toFixed(3);
        if (seen[k]) return false;
        seen[k] = 1;
        return true;
      }).slice(0, 7);
      renderSuggest(merged);
    }).catch(function () { renderSuggest(packs); });
  }

  function resolveAndApply(raw) {
    hideSuggest();
    var q = (raw || "").trim();
    if (!q) { setDestNote("Enter a place name or coordinates, or drop a pin on the map.", "err"); return; }
    if (!window.TT_DEST) return;
    var parsed = TT_DEST.parseCoords(q);
    if (parsed && parsed.error) { setDestNote(parsed.error, "err"); return; }
    setDestNote("Finding that destination…", "info");
    var p;
    if (parsed) p = TT_DEST.fromCoords(q, "coords");
    else {
      var pack = window.TT_PACKS && TT_PACKS.fromQuery(q);
      if (pack) p = Promise.resolve(TT_PACKS.destFromPack(pack, "search"));
      else p = TT_DEST.search(q, 5).then(function (hits) {
        if (hits && hits.ambiguous && hits.length > 1) return { ambiguous: hits, typed: q };
        if (hits && hits[0]) return hits[0];
        if (hits && hits.stateMiss) return { error: "No place named \u201c" + hits.stateMiss.city + "\u201d was found in " + hits.stateMiss.stateName + ". Check the spelling, or search without the state to see places with that name in other states." };
        return { error: "We couldn’t find “" + q + "”. Try a city and state, a landmark, or coordinates." };
      });
    }
    p.then(function (d) {
      if (!d) { setDestNote("We couldn’t find that place. Try a city and state, or coordinates.", "err"); return; }
      if (d.error) { setDestNote(d.error, "err"); return; }
      if (d.ambiguous) {
        renderSuggest(d.ambiguous.slice());
        setDestNote("Several places are named \u201c" + d.typed + "\u201d. Pick one from the list, or type the state, for example \u201c" + d.typed + ", Texas\u201d.", "info");
        return;
      }
      var input = $("dest");
      if (input) input.blur();
      applyDestination(d);
      if (d.fuzzy) setDestNote("Showing " + destLabel(d) + ", the closest match for \u201c" + d.typed + "\u201d.", "info");
    }).catch(function () {
      setDestNote("The place search failed just now. Check your connection and try again.", "err");
    });
  }

  function useCurrentLocation() {
    hideSuggest();
    setPinMode(false);
    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== "function") {
      setDestNote("This browser can't use your current location. Your current destination is unchanged. You can search a place or drop a pin instead.", "err");
      return;
    }
    setDestNote("Finding your current location…", "info");
    var btn = $("dest-geo");
    if (btn) btn.disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (btn) btn.disabled = false;
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      if (!window.TT_DEST || !TT_DEST.validLatLon(lat, lon)) {
        setDestNote("We couldn't read a valid current location. Your current destination is unchanged.", "err");
        return;
      }
      var radius = (window.TT_RADIUS && TT_RADIUS.GEO_MI) || 75;
      TT_DEST.reverse(lat, lon, "geolocation").then(function (d) {
        d.radiusMi = radius;
        d.source = "geolocation";
        applyDestination(d);
      });
    }, function (err) {
      if (btn) btn.disabled = false;
      var code = err && err.code;
      var msg;
      if (code === 1) msg = "Location permission was denied. Your current destination is unchanged. You can search a place or drop a pin instead.";
      else if (code === 3) msg = "We couldn't get your location in time. Your current destination is unchanged. Try again, or search a place or drop a pin.";
      else if (code === 2) msg = "Your location is unavailable right now. Your current destination is unchanged. You can search a place or drop a pin instead.";
      else msg = "We couldn't read your current location. Your current destination is unchanged. You can search a place or drop a pin instead.";
      setDestNote(msg, "err");
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  function bindDest() {
    var input = $("dest");
    if (!input) return;
    input.addEventListener("input", function () {
      pendingDest = null;
      setDestGo(false);
      var q = input.value.trim();
      clearTimeout(suggestTimer);
      suggestTimer = setTimeout(function () { runSuggest(q); }, 280);
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" && suggestItems.length) {
        e.preventDefault();
        highlightSuggest(Math.min(suggestItems.length - 1, suggestIndex + 1));
      } else if (e.key === "ArrowUp" && suggestItems.length) {
        e.preventDefault();
        highlightSuggest(Math.max(0, suggestIndex - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (suggestIndex >= 0 && suggestItems[suggestIndex]) chooseSuggest(suggestIndex, true);
        else { hideSuggest(); goPendingDest(); }
      } else if (e.key === "Escape") {
        hideSuggest();
        input.value = destLabel(state.dest);
        setDestNote("", "");
      }
    });
    input.addEventListener("blur", function () {
      setTimeout(function () {
        hideSuggest();
        if (document.activeElement !== input && state.dest) input.value = destLabel(state.dest);
      }, 180);
    });
    var box = $("dest-suggest");
    if (box) {
      box.addEventListener("mousedown", function (e) {
        var li = e.target.closest("[data-idx]");
        if (li) { e.preventDefault(); chooseSuggest(Number(li.getAttribute("data-idx"))); }
      });
    }
    var pin = $("dest-pin");
    if (pin) pin.addEventListener("click", function () { setPinMode(!state.pinMode); });
    var geoBtn = $("dest-geo");
    if (geoBtn) geoBtn.addEventListener("click", useCurrentLocation);
    var goBtn = $("dest-go");
    if (goBtn) goBtn.addEventListener("click", function () { goPendingDest(); });
    setDestGo(false);
    var ourayDemo = $("dest-ouray-demo");
    if (ourayDemo) ourayDemo.addEventListener("click", function () {
      hideSuggest();
      setPinMode(false);
      var d = TT_PACKS.defaultDest();
      d.radiusMi = (window.TT_RADIUS && TT_RADIUS.SEARCH_MI) || 50;
      applyDestination(d);
    });
    document.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("#eat-shuffle")) {
        shuffleRestaurants();
        renderDining();
        renderPickBar();
      }
      var outAll = e.target.closest && e.target.closest("[data-outdoor-all]");
      if (outAll) {
        e.preventDefault();
        state.outdoorAll = state.outdoorAll || {};
        state.outdoorAll[outAll.getAttribute("data-outdoor-all")] = true;
        renderOutdoors();
        return;
      }
      var more = e.target.closest && e.target.closest("[data-trails-all], [data-trails-less]");
      if (more) {
        e.preventDefault();
        state.trailsAll = more.hasAttribute("data-trails-all");
        renderTrails();
        renderTrailLegs();
        return;
      }
      var retry = e.target.closest && e.target.closest("[data-retry-section]");
      if (retry) {
        e.preventDefault();
        retrySection(retry.getAttribute("data-retry-section"));
      }
    });
  }

  function bind() {
    bindDest();
    var chips = $("int-chips");
    if (chips) chips.addEventListener("click", function (e) {
      var b = e.target.closest("[data-interest]");
      if (b) toggleInterest(b.getAttribute("data-interest"));
    });
    if ($("switches")) $("switches").addEventListener("click", function (e) {
      var b = e.target.closest(".sw");
      if (!b) return;
      var id = b.getAttribute("data-act");
      state.acts[id] = !state.acts[id];
      renderAll();
    });
    $("seg-length").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      state.length = b.getAttribute("data-len"); renderAll();
    });
    $("seg-mode").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      state.mode = b.getAttribute("data-mode"); renderAll();
    });
    $("seg-file").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      state.fileMode = b.getAttribute("data-file"); status(""); renderAll();
    });
    $("start-sel").addEventListener("change", function (e) { state.start = e.target.value; renderAll(); });
    $("gpx-actions").addEventListener("click", function (e) {
      var b = e.target.closest("[data-dl]"); if (!b) return;
      onDownload(b.getAttribute("data-dl"));
    });
    document.addEventListener("click", function (e) {
      var pb = e.target.closest("[data-pick]");
      if (pb) { e.preventDefault(); e.stopPropagation(); togglePick(pb.getAttribute("data-pick")); return; }
    }, true);
    $("trails").addEventListener("click", function (e) {
      if (e.target.closest("[data-pick]")) return;
      var r = e.target.closest("[data-trail]"); if (r) openTrail(r.getAttribute("data-trail"), r);
    });
    $("trails").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target.closest("[data-pick]")) return;
      var r = e.target.closest("[data-trail]"); if (r) { e.preventDefault(); openTrail(r.getAttribute("data-trail"), r); }
    });
    $("map").addEventListener("click", function (e) {
      var b = e.target.closest("[data-open-trail]"); if (b) openTrail(b.getAttribute("data-open-trail"), b);
    });
    $("trail-legs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-zoom-trail]"); if (b) zoomTrail(b.getAttribute("data-zoom-trail"));
    });
    $("plan").addEventListener("click", function (e) {
      var up = e.target.closest("[data-move]");
      if (up) { moveTrip(up.getAttribute("data-trip"), up.getAttribute("data-move") === "up" ? -1 : 1); return; }
      var rm = e.target.closest("[data-remove-trip]");
      if (rm) removeTrip(rm.getAttribute("data-remove-trip"));
    });
    $("pick-add").addEventListener("click", addPicksToTrip);
    $("pick-clear").addEventListener("click", clearPicks);
    bindModal();
    $("overland").addEventListener("click", function (e) {
      if (e.target.closest("[data-pick]")) return;
      var r = e.target.closest("[data-poi]"); if (r) focusPoi(r.getAttribute("data-poi"));
    });
    $("overland").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target.closest("[data-pick]")) return;
      var r = e.target.closest("[data-poi]"); if (r) { e.preventDefault(); focusPoi(r.getAttribute("data-poi")); }
    });
    document.querySelectorAll(".nav a").forEach(function (a) {
      a.addEventListener("click", function () {
        document.querySelectorAll(".nav a").forEach(function (x) { x.classList.remove("active"); });
        a.classList.add("active");
      });
    });
  }

  function init() {
    state.dest = loadDest();
    var pack = window.TT_PACKS && TT_PACKS.matchDest(state.dest);
    if (pack) applyPackToD(pack, state.dest);
    else applyPackToD(emptyCatalog(), state.dest);
    renderSwitches();
    initCats();
    initMap();
    if (window.TT_EXT) TT_EXT.init({
      state: state, D: D, G: G, map: function () { return map; }, rerender: function () { renderAll(); },
      center: centerPt, radiusMi: function () { return radiusMi(state.dest); }, destShort: function () { return destShort(state.dest); },
      base: function () { return curBase; }, isPicked: isPicked, pickBtn: pickBtn, setSum: setSum
    });
    bind();
    updateDestChrome();
    renderAll();
    if (window.TT_WEATHER) {
      TT_WEATHER.onChange(renderWeather);
      TT_WEATHER.start(state.dest.lat, state.dest.lon, destShort(state.dest));
    }
    if (window.TT_WXH) TT_WXH.start(state.dest.lat, state.dest.lon, destShort(state.dest));
    if (!pack) applyDestination(state.dest, { silentRender: true });
    window.TrailTrip = { state: state, openTrail: openTrail, applyDestination: applyDestination, renderAll: renderAll, persistPicks: persistPicks, syncSwitches: syncSwitches, applyAccountPrefs: applyAccountPrefs, getCatalog: function () { return CATALOG; } };
  }
  init();
})();
