/* Activity pages (off-road, overland, hiking, camping, clubs).
   Shared engine: destination search (TT_DEST, Nominatim), Use my location, live OpenStreetMap
   lookups through Overpass mirrors with a 12-hour cache, curated packs, a Leaflet map, and the
   "closest essentials" panel (fuel, food, parks or trails). Distances are straight-line miles.
   Nothing here invents data: every result comes from OpenStreetMap or a cited curated entry. */
window.TT_ACT = (function () {
  "use strict";
  var ENDPOINTS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter"
  ];
  var CACHE_KEY = "trailtrip.act.v1", TTL = 12 * 3600 * 1000;
  var cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") || {}; } catch (e) { cache = {}; }
  function saveCache() {
    try {
      var keys = Object.keys(cache);
      if (keys.length > 60) keys.sort(function (a, b) { return cache[a].t - cache[b].t; }).slice(0, keys.length - 60).forEach(function (k) { delete cache[k]; });
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (e) { cache = {}; try { localStorage.removeItem(CACHE_KEY); } catch (e2) { /* ignore */ } }
  }
  var preferred = null;
  function fetchOnce(url, body, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: "data=" + encodeURIComponent(body), signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (t) {
        clearTimeout(timer);
        if (!t || /^\s*</.test(t)) throw new Error("error page");
        var j = JSON.parse(t);
        if (!j || !Array.isArray(j.elements)) throw new Error("bad JSON");
        if (j.remark && /error|timed out|out of memory/i.test(j.remark)) throw new Error(j.remark);
        return j;
      }, function (err) { clearTimeout(timer); throw err; });
  }
  /* Hedged requests: start with the last good mirror, start the next one every few seconds while
     nothing has answered, take the first good answer. Mirrors that failed recently go last. */
  var bad = {};
  /* Up to three rounds over all mirrors, with a short pause between rounds; public Overpass servers are often busy. */
  function overpass(body, opts) {
    opts = opts || {};
    var rounds = opts.rounds || 3;
    function round(n) {
      return overpassRound(body, opts).catch(function (err) {
        if (n >= rounds) throw err;
        return new Promise(function (r) { setTimeout(r, 2500 * n); }).then(function () { return round(n + 1); });
      });
    }
    return round(1);
  }
  function overpassRound(body, opts) {
    var key = body;
    if (!opts.fresh && cache[key] && Date.now() - cache[key].t < TTL) return Promise.resolve(cache[key].j);
    var urls = ENDPOINTS.slice().sort(function (x, y) {
      var bx = bad[x] && Date.now() - bad[x] < 120000 ? 1 : 0, by = bad[y] && Date.now() - bad[y] < 120000 ? 1 : 0;
      if (x === preferred) return -1; if (y === preferred) return 1;
      return bx - by;
    });
    return new Promise(function (resolve, reject) {
      var done = false, pending = 0, idx = 0, timer = null;
      function launch() {
        if (done || idx >= urls.length) return;
        var u = urls[idx++]; pending++;
        fetchOnce(u, body, opts.ms || 40000).then(function (j) {
          if (done) return;
          done = true; clearInterval(timer); preferred = u; delete bad[u];
          var slim = { elements: j.elements.map(function (e) { return { type: e.type, id: e.id, lat: e.lat, lon: e.lon, center: e.center, tags: e.tags }; }) };
          cache[key] = { t: Date.now(), j: slim }; saveCache();
          resolve(slim);
        }, function () {
          pending--; bad[u] = Date.now();
          if (done) return;
          if (idx < urls.length) launch();
          else if (pending === 0) { clearInterval(timer); reject(new Error("OpenStreetMap servers did not answer")); }
        });
      }
      launch();
      timer = setInterval(function () { if (done || idx >= urls.length) { clearInterval(timer); return; } launch(); }, opts.hedge || 6000);
    });
  }

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function distMi(a, b) {
    var R = 3958.8, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function fmtMi(mi) { return mi < 0.95 ? (Math.max(0.1, Math.round(mi * 10) / 10)) + " mi" : (mi < 10 ? (Math.round(mi * 10) / 10) : Math.round(mi)) + " mi"; }
  function bbox(mi, c) {
    var dLat = mi / 69.0, dLon = mi / (69.0 * Math.max(0.2, Math.cos(c.lat * Math.PI / 180)));
    return "[bbox:" + [(c.lat - dLat).toFixed(4), (c.lon - dLon).toFixed(4), (c.lat + dLat).toFixed(4), (c.lon + dLon).toFixed(4)].join(",") + "]";
  }
  function around(mi, c) { return "(around:" + Math.round(mi * 1609.344) + "," + c.lat.toFixed(5) + "," + c.lon.toFixed(5) + ")"; }
  function ptOf(e) { return e.lat != null ? { lat: e.lat, lon: e.lon } : (e.center ? { lat: e.center.lat, lon: e.center.lon } : null); }
  function osmUrl(e) { return "https://www.openstreetmap.org/" + e.type + "/" + e.id; }
  function dirUrl(p) { return "https://www.google.com/maps/dir/?api=1&destination=" + p.lat.toFixed(5) + "," + p.lon.toFixed(5); }
  function onxUrl(p) { return "https://webmap.onxmaps.com/offroad/map#13/" + p.lat.toFixed(5) + "/" + p.lon.toFixed(5); }
  function toUrl(name) { return "https://www.trailsoffroad.com/search?q=" + encodeURIComponent(name); }
  function link(o) { return '<a href="' + esc(o.url) + '" target="_blank" rel="noopener">' + esc(o.label) + "</a>"; }
  function cap(s) { s = String(s || "").replace(/_/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); }
  function q(sel, root) { return (root || document).querySelector(sel); }

  /* Turn OSM elements into items; ways with the same name within 5 mi are merged (OSM splits trails into many ways). */
  function toItems(els, center, kindOf, opts) {
    opts = opts || {};
    var out = [], byName = {};
    (els || []).forEach(function (e) {
      var p = ptOf(e); if (!p) return;
      var t = e.tags || {};
      var kind = kindOf(t, e); if (!kind) return;
      var name = t.name || t.ref || (t.amenity === "fuel" && t.brand) || "";
      if (!name && !opts.keepUnnamed) return;
      var mi = distMi(center, p);
      if (opts.maxMi && mi > opts.maxMi + 0.05) return;
      var k = name ? kind + "|" + name.toLowerCase() : null;
      if (k && byName[k]) {
        var prev = byName[k].find(function (x) { return distMi(x, p) < 5; });
        if (prev) { prev.parts++; if (mi < prev.mi) { prev.mi = mi; prev.lat = p.lat; prev.lon = p.lon; } return; }
      }
      var it = { id: e.type[0] + e.id, name: name || opts.unnamed || "Unnamed in OpenStreetMap", unnamed: !name, kind: kind, lat: p.lat, lon: p.lon, mi: mi, tags: t, osm: osmUrl(e), parts: 1, etype: e.type };
      if (k) (byName[k] = byName[k] || []).push(it);
      out.push(it);
    });
    return out.sort(function (a, b) { return a.mi - b.mi; });
  }

  /* ---------- essentials: fuel, food, parks or trails ---------- */
  var ESS = {
    fuel: { label: "Gas stations", filt: ['nwr["amenity"="fuel"]'], kind: function (t) { return t.amenity === "fuel" ? "Gas station" : null; }, unnamed: "Gas station (no name in OSM)" },
    food: { label: "Food", filt: ['nwr["amenity"~"^(restaurant|fast_food|cafe)$"]["name"]'], kind: function (t) { return /^(restaurant|fast_food|cafe)$/.test(t.amenity || "") ? cap(t.amenity === "fast_food" ? "fast food" : t.amenity) : null; } },
    park: { label: "Parks and trails", filt: ['nwr["leisure"~"^(park|nature_reserve)$"]["name"]', 'nwr["boundary"~"^(national_park|protected_area)$"]["name"]', 'node["highway"="trailhead"]'],
      kind: function (t) { return t.highway === "trailhead" ? "Trailhead" : t.boundary === "national_park" ? "National park" : t.boundary === "protected_area" ? "Protected area" : t.leisure === "nature_reserve" ? "Nature reserve" : t.leisure === "park" ? "Park" : null; }, unnamed: "Trailhead (no name in OSM)" }
  };
  function essInfo(it) {
    var t = it.tags, bits = [];
    if (it.kind === "Gas station") { if (t.brand && t.brand !== it.name) bits.push(t.brand); if (t["fuel:diesel"] === "yes") bits.push("diesel"); if (t.opening_hours) bits.push("hours (OSM): " + t.opening_hours); }
    else if (t.cuisine) bits.push(cap(String(t.cuisine).split(";")[0]));
    if (it.kind !== "Gas station" && t.opening_hours && bits.length < 2) bits.push("hours (OSM): " + t.opening_hours);
    if (/park|reserve|protected/i.test(it.kind) && t.operator) bits.push(t.operator);
    return bits;
  }
  /* One request per radius step for all three essentials; later steps only ask for what is still short. */
  function loadEssentials(center, fresh) {
    var steps = [3, 10, 30], res = {};
    function step(i) {
      var need = ["fuel", "food", "park"].filter(function (k) { return !res[k]; });
      var body = "[out:json][timeout:30]" + bbox(steps[i], center) + ";" + need.map(function (k) {
        return "(" + ESS[k].filt.map(function (f) { return f + ";"; }).join("") + ")->." + k + ";." + k + " out center tags " + (k === "food" ? 250 : 120) + ";";
      }).join("");
      return overpass(body, { fresh: fresh, ms: 25000 }).then(function (j) {
        need.forEach(function (k) {
          var def = ESS[k];
          var items = toItems(j.elements, center, def.kind, { keepUnnamed: k !== "food", unnamed: def.unnamed, maxMi: steps[i] });
          if (k === "park") items = items.filter(function (x) { return !(x.unnamed && x.kind !== "Trailhead"); });
          items = dedupe(items);
          if (items.length >= 3 || i === steps.length - 1) res[k] = { items: items.slice(0, 4), within: steps[i] };
        });
        if (i < steps.length - 1 && ["fuel", "food", "park"].some(function (k) { return !res[k]; })) return step(i + 1);
        return res;
      });
    }
    return step(0);
  }

  /* Merge duplicates: nearly the same name within about 0.1 mi (for example "The Outlaw" and "The Outlaw Restaurant",
     "Amphitheater" and "Amphitheatre", "Four J" and "4J+1+1"). The researched or longer-named entry is kept. */
  var NUMWORD = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
  var GENERIC = /\b(the|restaurant|cafe|campground|campgrounds|camp|campsite|campsites|rv|park|and|site|sites)\b/g;
  function normName(n) {
    n = String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/theatre/g, "theater");
    n = n.replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ");
    n = n.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, function (w) { return NUMWORD[w]; });
    var core = n.replace(GENERIC, " ").replace(/\s+/g, "");
    return core || n.replace(/\s+/g, "");
  }
  function samePlace(a, b) {
    if (distMi(a, b) > 0.2) return false;
    var x = normName(a.name), y = normName(b.name);
    if (!x || !y) return false;
    if (x === y) return true;
    var short = x.length <= y.length ? x : y, long = x.length <= y.length ? y : x;
    return (short.length >= 4 || (short.length >= 2 && /\d/.test(short))) && long.indexOf(short) === 0;
  }
  function dedupe(items) {
    if (!items || items.length < 2) return items;
    var out = [];
    items.forEach(function (it) {
      if (it.unnamed) { out.push(it); return; }
      var dup = null;
      for (var i = 0; i < out.length; i++) { if (!out[i].unnamed && samePlace(out[i], it)) { dup = i; break; } }
      if (dup == null) { out.push(it); return; }
      var keep = out[dup];
      if ((!keep.curated && it.curated) || (!!keep.curated === !!it.curated && String(it.name).length > String(keep.name).length)) out[dup] = it;
    });
    return out;
  }
  /* Unnamed campsites: say "Unnamed campsite" instead of "Camp site (unnamed in OpenStreetMap)". */
  function tidyNames(items) {
    (items || []).forEach(function (it) {
      if (it.unnamed && /unnamed/i.test(it.name) && /camp/i.test(it.name)) it.name = "Unnamed campsite";
    });
    return items;
  }

  /* ---------- page state ---------- */
  var S = { page: null, dest: null, radius: 50, map: null, layer: null, results: {}, ess: {}, run: 0, filters: {} };

  function setStatus(msg, cls) {
    var el = q("#act-status"); if (!el) return;
    el.className = "act-status" + (cls ? " " + cls : "");
    el.innerHTML = msg || ""; el.hidden = !msg;
  }
  function initMap() {
    if (S.map || !window.L || !q("#act-map")) return;
    S.map = L.map("act-map", { scrollWheelZoom: false }).setView([38.02, -107.67], 9);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(S.map);
    S.layer = L.layerGroup().addTo(S.map);
  }
  var COLORS = { main: "#3a3a3a", curated: "#c8102e", ess: "#8a8a8a", center: "#0e0e0e", line: "#c8102e" };
  function dot(p, color, r, html) {
    var m = L.circleMarker([p.lat, p.lon], { radius: r || 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 0.95 });
    if (html) m.bindPopup(html);
    return m;
  }
  function drawMap() {
    if (!S.map || !S.dest) return;
    S.layer.clearLayers();
    var c = S.dest, pts = [[c.lat, c.lon]];
    dot(c, COLORS.center, 9, "<b>" + esc(c.display) + "</b><br>Search center").addTo(S.layer);
    L.circle([c.lat, c.lon], { radius: S.radius * 1609.344, color: "#0e0e0e", weight: 1.5, fill: false, dashArray: "4 6" }).addTo(S.layer);
    Object.keys(S.results).forEach(function (g) {
      var r = S.results[g]; if (!r || !r.items) return;
      visible(g, r.items).slice(0, 60).forEach(function (it) {
        if (it.line && it.line.length > 1) L.polyline(it.line.map(function (p) { return [p.lat, p.lon]; }), { color: COLORS.line, weight: 4, opacity: 0.85 }).addTo(S.layer);
        dot(it, it.curated ? COLORS.curated : COLORS.main, 6, "<b>" + esc(it.name) + "</b><br>" + esc(it.kind) + " &middot; " + fmtMi(it.mi)).addTo(S.layer);
        pts.push([it.lat, it.lon]);
      });
    });
    Object.keys(S.ess).forEach(function (k) {
      var r = S.ess[k]; if (!r || !r.items) return;
      r.items.slice(0, 3).forEach(function (it) { dot(it, COLORS.ess, 5, "<b>" + esc(it.name) + "</b><br>" + esc(it.kind) + " &middot; " + fmtMi(it.mi)).addTo(S.layer); });
    });
    if (pts.length > 1) S.map.fitBounds(L.latLngBounds(pts).pad(0.08), { maxZoom: 12 });
    else S.map.setView([c.lat, c.lon], 10);
  }

  /* ---------- rendering ---------- */
  function skeleton(n) { var h = ""; for (var i = 0; i < (n || 3); i++) h += '<div class="act-skel"></div>'; return h; }
  function renderEss() {
    var box = q("#act-ess"); if (!box) return;
    var cfg = S.page;
    box.setAttribute("data-fold", "essentials");
    box.setAttribute("data-fold-mobile", "closed");
    var h = '<div class="card-head"><h2>Closest essentials</h2><span class="act-mini">Straight-line distance from ' + esc(S.dest ? S.dest.display : "your search") + "</span></div>";
    if (!S.dest) { box.innerHTML = h + '<p class="empty">Search a place to see the closest gas, food, and ' + esc(cfg.essPark || "parks and trails") + ".</p>"; return; }
    h += '<div class="act-ess-grid">';
    ["fuel", "food", "park"].forEach(function (k) {
      var r = S.ess[k], label = k === "park" ? (cfg.essParkLabel || ESS.park.label) : ESS[k].label;
      h += '<div class="act-ess-col"><h3>' + esc(label) + "</h3>";
      if (!r || r.loading) h += (r && r.slow ? '<p class="act-err act-slow">Still loading. <button type="button" class="text-link" data-ess-retry="' + k + '">Retry</button></p>' : "") + skeleton(3);
      else if (r.error) h += '<p class="act-err">Could not reach OpenStreetMap for ' + esc(label.toLowerCase()) + '. <button type="button" class="text-link" data-ess-retry="' + k + '">Retry</button></p>';
      else if (!r.items.length) h += '<p class="empty">None found within ' + r.within + " mi in OpenStreetMap.</p>";
      else h += "<ul>" + r.items.slice(0, 3).map(function (it) {
        var info = essInfo(it);
        return '<li><div class="act-ess-top"><b>' + esc(it.name) + '</b><span class="act-dist">' + fmtMi(it.mi) + "</span></div>" +
          '<div class="act-mini">' + esc(it.kind) + (info.length ? " &middot; " + esc(info.join(" · ")) : "") + "</div>" +
          '<div class="act-links">' + link({ label: "Directions", url: dirUrl(it) }) + " &middot; " + link({ label: "OSM", url: it.osm }) + "</div></li>";
      }).join("") + "</ul>";
      h += "</div>";
    });
    box.innerHTML = h + '</div><p class="act-foot">From OpenStreetMap. Hours and status are not checked; call ahead in remote areas.</p>';
  }
  function visible(g, items) {
    var cfg = S.page, grp = cfg.groups.filter(function (x) { return x.key === g; })[0];
    return grp && grp.filter ? items.filter(grp.filter) : items;
  }
  function itemHtml(it, grp) {
    var info = (grp.info ? grp.info(it) : []).filter(Boolean);
    var links = (grp.links ? grp.links(it) : []).filter(Boolean);
    var extra = grp.extra ? grp.extra(it) : "";
    return '<article class="act-item' + (it.curated ? " curated" : "") + '" data-id="' + esc(it.id) + '">' +
      (grp.select ? grp.select(it) : "") +
      '<div class="act-item-body"><div class="act-item-top"><h3>' + esc(it.name) + '</h3><span class="act-dist">' + fmtMi(it.mi) + "</span></div>" +
      '<div class="act-tags"><span class="tag' + (it.curated ? " trail" : "") + '">' + esc(it.kind) + "</span>" + (it.curated ? '<span class="tag gold">Researched</span>' : '<span class="tag">' + (it.srcLabel ? it.srcLabel : it.usfs != null ? "USDA Forest Service" : it.blm != null ? "Bureau of Land Management" : "OpenStreetMap") + '</span>') + (it.parts > 1 ? '<span class="tag">' + it.parts + " mapped segments</span>" : "") + "</div>" +
      (info.length ? '<p class="act-info">' + info.map(esc).join(" &middot; ") + "</p>" : "") + extra +
      '<div class="act-links">' + links.map(link).join(" &middot; ") + "</div></div></article>";
  }
  var SLOW_MS = 20000;
  function loadingHtml(r, label, retryAttr, n) {
    if (r && r.slow) return '<p class="act-err act-slow">' + esc(label) + ' is taking longer than usual. <button type="button" class="btn sm alt" ' + retryAttr + '>Retry</button></p>' + skeleton(n);
    return null;
  }
  function renderGroups() {
    var box = q("#act-results"); if (!box) return;
    var cfg = S.page, h = "";
    if (!S.dest && cfg.noDest) { box.innerHTML = cfg.noDest(); return; }
    if (!S.dest) { box.innerHTML = '<div class="card"><p class="empty">' + esc(cfg.startHint || "Search a city, a city and state, or use your location to load nearby results.") + "</p></div>"; return; }
    if (cfg.combined) { box.innerHTML = combinedHtml(cfg); return; }
    cfg.groups.forEach(function (grp) {
      var r = S.results[grp.key];
      h += '<section class="card act-group" id="grp-' + grp.key + '" data-fold="grp-' + grp.key + '"' + (r && r.items ? ' data-fold-count="' + visible(grp.key, r.items).length + '"' : '') + '><div class="card-head"><h2>' + esc(grp.label) + "</h2>";
      if (r && r.items) {
        var vis = visible(grp.key, r.items);
        if (r.countLabel && !/^\s*\d/.test(r.countLabel)) h += '<span class="act-mini">' + esc(r.countLabel) + "</span>";
        else if (vis.length !== r.items.length) h += '<span class="act-mini">' + vis.length + " of " + r.items.length + " shown</span>";
      }
      h += "</div>";
      if (grp.note) h += '<p class="act-note">' + grp.note + "</p>";
      if (grp.tools) h += grp.tools();
      if (!r || r.loading) h += loadingHtml(r, grp.label, 'data-grp-retry="' + grp.key + '"', 3) || ('<p class="act-loading">' + esc(grp.loadingText || "Looking this up in OpenStreetMap…") + "</p>" + skeleton(3));
      else if (r.error) h += '<p class="act-err">' + esc(r.error) + ' <button type="button" class="btn sm alt" data-grp-retry="' + grp.key + '">Retry</button></p>';
      else {
        var list = visible(grp.key, r.items);
        if (!list.length) {
          h += '<p class="empty">' + esc(r.items.length ? (grp.filteredEmpty || "Nothing matches these filters.") : (grp.empty || "Nothing found") + " within " + (r.within || S.radius) + " mi.") +
            (r.items.length || (r.within || S.radius) >= 100 ? "" : ' <button type="button" class="text-link" data-widen="1">Search 100 mi</button>') + "</p>";
        } else {
          var limit = S.filters["more-" + grp.key] ? 200 : (grp.limit || 12);
          h += '<div class="act-list">' + list.slice(0, limit).map(function (it) { return itemHtml(it, grp); }).join("") + "</div>";
          if (list.length > limit) h += '<button type="button" class="btn sm alt act-more" data-more="' + grp.key + '">Show all ' + list.length + "</button>";
        }
        if (r.partial) h += '<p class="act-err">' + esc(r.partial) + ' <button type="button" class="btn sm alt" data-grp-retry="' + grp.key + '">Retry</button></p>';
        if (grp.after) h += grp.after(r);
      }
      h += "</section>";
    });
    box.innerHTML = h;
  }
  /* One "Activities" card: every category in its own block, the closest few highlighted, the rest behind Show all. */
  function combinedHtml(cfg) {
    var c = cfg.combined;
    var n = 0, cats = 0;
    cfg.groups.forEach(function (grp) { var r = S.results[grp.key]; if (r && r.items) { var v = visible(grp.key, r.items).length; n += v; if (v) cats++; } });
    var h = '<section class="card act-group act-combined" id="activities" data-fold="activities" data-fold-key' + (n ? ' data-fold-count="' + n + '"' : '') + '><div class="card-head"><h2>' + esc(c.title || "Activities") + "</h2>";
    h += '<span class="act-mini">' + (n ? "in " + cats + " categor" + (cats === 1 ? "y" : "ies") : "") + "</span></div>";
    if (c.note) h += '<p class="act-note">' + c.note + "</p>";
    h += '<div class="act-cats">';
    cfg.groups.forEach(function (grp) {
      var r = S.results[grp.key], more = !!S.filters["more-" + grp.key];
      h += '<div class="act-cat" id="grp-' + grp.key + '" data-fold="cat-' + grp.key + '"' + (r && r.items ? ' data-fold-count="' + visible(grp.key, r.items).length + '"' : '') + '><div class="act-cat-head"><h3>' + esc(grp.label) + "</h3>";
      if (r && r.items && visible(grp.key, r.items).length !== r.items.length) h += '<span class="act-mini">' + visible(grp.key, r.items).length + " of " + r.items.length + " shown</span>";
      h += "</div>";
      if (grp.tools) h += grp.tools();
      if (!r || r.loading) h += loadingHtml(r, grp.label, 'data-grp-retry="' + grp.key + '"', 2) || ('<p class="act-loading">' + esc(grp.loadingText || "Looking this up in OpenStreetMap…") + "</p>" + skeleton(2));
      else if (r.error) h += '<p class="act-err">' + esc(r.error) + ' <button type="button" class="btn sm alt" data-grp-retry="' + grp.key + '">Retry</button></p>';
      else {
        var list = visible(grp.key, r.items);
        if (!list.length) {
          h += '<p class="empty">' + esc(r.items.length ? (grp.filteredEmpty || "Nothing matches these filters.") : (grp.empty || "Nothing found") + " within " + (r.within || S.radius) + " mi.") +
            (r.items.length || (r.within || S.radius) >= 100 ? "" : ' <button type="button" class="text-link" data-widen="1">Search 100 mi</button>') + "</p>";
        } else {
          var lim = more ? 200 : (grp.highlight || c.highlight || 2);
          h += '<div class="act-list">' + list.slice(0, lim).map(function (it) { return itemHtml(it, grp); }).join("") + "</div>";
          if (grp.note && (more || grp.select)) h += '<p class="act-note">' + grp.note + "</p>";
          if (list.length > lim) h += '<button type="button" class="btn sm alt act-more" data-more="' + grp.key + '">Show all ' + list.length + " " + esc((grp.noun || grp.label).toLowerCase()) + "</button>";
          else if (more && list.length > (grp.highlight || c.highlight || 2)) h += '<button type="button" class="btn sm alt act-more" data-less="' + grp.key + '">Show fewer</button>';
        }
        if (r.partial) h += '<p class="act-err">' + esc(r.partial) + ' <button type="button" class="btn sm alt" data-grp-retry="' + grp.key + '">Retry</button></p>';
        if (grp.after) h += grp.after(r);
      }
      h += "</div>";
    });
    return h + "</div></section>";
  }
  function renderAll() { renderEss(); renderGroups(); if (S.page.render) S.page.render(S); drawMap(); }

  /* ---------- loading ---------- */
  function loadGroup(grp, run, fresh) {
    S.results[grp.key] = { loading: true }; renderGroups();
    return Promise.resolve().then(function () { return grp.load(S.dest, S.radius, { fresh: fresh, overpass: overpass, toItems: toItems, around: around, bbox: bbox }); }).then(function (res) {
      if (run !== S.run) return;
      if (res && res.items && !grp.noDedupe) res.items = tidyNames(dedupe(res.items));
      S.results[grp.key] = res;
      /* A group may show fallback results first and hand back a promise for the slower lookup; merge it in when it settles. */
      if (res && res.later && typeof res.later.then === "function") {
        res.later.then(function (late) {
          if (!late || run !== S.run || S.results[grp.key] !== res) return;
          var merged = {};
          for (var k in res) if (k !== "later") merged[k] = res[k];
          for (var k2 in late) merged[k2] = late[k2];
          if (late.items && !grp.noDedupe) merged.items = tidyNames(dedupe(late.items));
          S.results[grp.key] = merged;
          renderGroups(); if (S.page.render) S.page.render(S); drawMap(); refreshStatus(run);
        });
      }
    }, function (err) {
      if (run !== S.run) return;
      console.warn(grp.key, err);
      S.results[grp.key] = { error: (grp.errorText || "Could not load this from OpenStreetMap") + " (" + (err && err.message ? err.message : "network error") + ")." };
    }).then(function () { if (run === S.run) { renderGroups(); if (S.page.render) S.page.render(S); drawMap(); refreshStatus(run); } });
  }
  function loadEss(run, fresh) {
    S.ess = { fuel: { loading: true }, food: { loading: true }, park: { loading: true } }; renderEss();
    return loadEssentials(S.dest, fresh).then(function (r) { if (run === S.run) S.ess = r; }, function () { if (run === S.run) S.ess = { fuel: { error: true }, food: { error: true }, park: { error: true } }; })
      .then(function () { if (run === S.run) { renderEss(); drawMap(); refreshStatus(run); } });
  }
  /* Status line: say "Showing results" as soon as the main sections are in, even if a slower section is still loading. */
  function refreshStatus(run) {
    if (run !== S.run || !S.dest) return;
    var groups = S.page.groups;
    var pendingG = groups.filter(function (g) { var r = S.results[g.key]; return !r || r.loading; });
    var essPending = !!(q("#act-ess") && !essHidden()) && ["fuel", "food", "park"].some(function (k) { return !S.ess[k] || S.ess[k].loading; });
    var done = groups.length - pendingG.length;
    var where = "near <b>" + esc(S.dest.display) + "</b>";
    if (pendingG.length && done === 0 && !S.statusEarly) {
      setStatus('<span class="act-spin" aria-hidden="true"></span>Loading results ' + where + " (" + S.radius + " mi)…", "busy");
      return;
    }
    var failed = groups.filter(function (g) { var r = S.results[g.key]; return r && (r.error || r.partial); }).length + (S.ess.fuel && S.ess.fuel.error && !essHidden() ? 1 : 0);
    var still = pendingG.length + (essPending ? 1 : 0);
    var msg = "Showing results " + where + (failed || still ? "." : " within " + S.radius + " mi.");
    if (failed) msg += " " + failed + " lookup" + (failed > 1 ? "s" : "") + ' failed; use Retry on that section or <button type="button" class="text-link" data-retry-all="1">retry everything</button>.';
    if (still) msg += " " + still + (still > 1 ? " sections are" : " section is") + " still loading.";
    if (!failed && !still) msg += " Data from OpenStreetMap" + (S.page.curatedNote && S.page.curatedNote !== "OpenStreetMap" ? " and " + S.page.curatedNote : "") + ".";
    setStatus(msg, failed ? "warn" : still ? "busy" : "ok");
  }
  function essHidden() { var b = q("#act-ess"); return !b || b.hidden || getComputedStyle(b).display === "none"; }
  function armSlowTimer(run) {
    clearTimeout(S.slowTimer);
    S.slowTimer = setTimeout(function () {
      if (run !== S.run) return;
      var changed = false;
      S.page.groups.forEach(function (g) { var r = S.results[g.key]; if (r && r.loading && !r.slow) { r.slow = true; changed = true; } });
      ["fuel", "food", "park"].forEach(function (k) { var r = S.ess[k]; if (r && r.loading && !r.slow) { r.slow = true; changed = true; } });
      if (changed) { S.statusEarly = true; renderEss(); renderGroups(); if (S.page.render) S.page.render(S); refreshStatus(run); }
    }, SLOW_MS);
  }
  function loadAll(fresh) {
    var run = ++S.run;
    S.results = {}; S.ess = {};
    renderAll();
    S.statusEarly = false;
    setStatus('<span class="act-spin" aria-hidden="true"></span>Loading results near <b>' + esc(S.dest.display) + "</b> (" + S.radius + " mi)…", "busy");
    armSlowTimer(run);
    /* groups and essentials load in parallel; each Overpass call is hedged across mirrors */
    var p = Promise.all(S.page.groups.map(function (g) { return loadGroup(g, run, fresh); }));
    var e = loadEss(run, fresh);
    return Promise.all([p, e]).then(function () { refreshStatus(run); });
  }
  function setDest(d, radius) {
    S.dest = d; S.radius = radius || (d.source === "geo" ? 75 : 50);
    var sel = q("#act-radius"); if (sel) sel.value = String(S.radius);
    var inp = q("#act-q"); if (inp && d.source !== "geo") inp.value = d.display;
    try {
      var u = new URL(location.href);
      u.searchParams.set("q", d.source === "geo" ? d.lat.toFixed(4) + "," + d.lon.toFixed(4) : d.display);
      u.searchParams.set("r", String(S.radius));
      history.replaceState(null, "", u.toString());
    } catch (e) { /* ignore */ }
    try { localStorage.setItem("trailtrip.act.dest", JSON.stringify({ d: d, r: S.radius, at: Date.now() })); } catch (e) { /* ignore */ }
    /* Share the last searched place with the planner (it reads trailtrip.dest.v1). */
    if (d.source !== "geo") {
      try {
        var pd = { name: d.name || d.display, state: d.state || "", lat: d.lat, lon: d.lon, source: d.source || "search", display: d.display, radiusMi: S.radius, savedAt: Date.now() };
        if (d.packId) pd.packId = d.packId;
        localStorage.setItem("trailtrip.dest.v1", JSON.stringify(pd));
        localStorage.setItem("trailtrip.dest.savedAt", String(pd.savedAt));
      } catch (e) { /* ignore */ }
    }
    var t = q("#act-where"); if (t) t.textContent = d.display;
    loadAll(false);
  }
  function packFor(text) {
    if (!window.TT_PACKS || !TT_PACKS.fromQuery) return null;
    var p = TT_PACKS.fromQuery(text);
    return p && p.center ? { name: p.name, state: p.state, lat: p.center.lat, lon: p.center.lon, display: p.name + ", " + p.state, source: "pack" } : null;
  }
  function search(text, radius) {
    text = String(text || "").trim();
    if (!text) { setStatus("Type a city, a city and state (for example Roanoke, Texas), or coordinates.", "warn"); return; }
    setStatus('<span class="act-spin" aria-hidden="true"></span>Finding “' + esc(text) + "”…", "busy");
    var coords = TT_DEST.parseCoords(text);
    var job;
    if (coords && coords.error) { setStatus(esc(coords.error), "err"); return; }
    if (coords) job = TT_DEST.reverse(coords.lat, coords.lon, "coords").then(function (d) { return [d]; });
    else {
      var pk = packFor(text);
      job = pk ? Promise.resolve([pk]) : TT_DEST.search(text, 5);
    }
    job.then(function (hits) {
      /* A bare name shared by several states (for example "Bridgeport"): show the list and let the user pick. */
      if (hits && hits.ambiguous && hits.length > 1) {
        pending = null;
        renderActSuggest(hits.slice());
        setStatus("Several places are named \u201c" + esc(text) + "\u201d. Pick one from the list, or type the state, for example \u201c" + esc(text) + ", Texas\u201d.", "warn");
        return;
      }
      var clubs = matchClubs(text);
      /* An exact club acronym (for example COFA) should show the club, not an unrelated fuzzy place match. */
      if (hits && hits.length && exactAcronymClub(text) && normClub(hits[0].name || hits[0].display) !== normClub(text)) hits = [];
      if (!hits || !hits.length) {
        if (clubs.length) { showAlts([]); showClubHits(text, clubs, false); setStatus("", ""); return; }
        showClubHits(text, [], false);
        if (hits && hits.stateMiss) { setStatus("No place named \u201c" + esc(hits.stateMiss.city) + "\u201d was found in " + esc(hits.stateMiss.stateName) + ". Check the spelling, or search without the state to see places with that name in other states.", "err"); return; }
        setStatus("No US place matched “" + esc(text) + "”. Check the spelling or add the state, for example “Roanoke, Texas”.", "err"); return; }
      showAlts(hits);
      showClubHits(text, clubs, true);
      setDest(hits[0], radius);
      showFuzzyNote(hits[0], text);
    }, function (err) {
      setStatus("The place search did not answer (" + esc(err && err.message ? err.message : "network error") + '). <button type="button" class="text-link" data-search-retry="1">Try again</button>', "err");
    });
  }
  /* Near-miss spelling (for example "OARC" -> Oark, AR): say what the search was matched to. */
  function showFuzzyNote(hit, typed) {
    var box = q("#act-alts"); if (!box || !hit || !hit.fuzzy) return;
    box.hidden = false;
    box.innerHTML = "Showing results for <b>" + esc(hit.display) + "</b>, the closest match for \u201c" + esc(typed) + "\u201d." + (box.innerHTML ? " " + box.innerHTML : "");
  }
  function showAlts(hits) {
    var box = q("#act-alts"); if (!box) return;
    if (hits.length < 2) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = "Not the right place? " + hits.slice(1, 5).map(function (h, i) { return '<button type="button" class="text-link" data-alt="' + (i + 1) + '">' + esc(h.label || h.display) + "</button>"; }).join(" · ");
    box._hits = hits;
  }
  function useLocation() {
    if (!navigator.geolocation) { setStatus("This browser cannot share a location. Type a place instead.", "err"); return; }
    setStatus('<span class="act-spin" aria-hidden="true"></span>Asking your browser for your location…', "busy");
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      TT_DEST.reverse(lat, lon, "geo").then(function (d) {
        d.source = "geo"; d.lat = lat; d.lon = lon;
        d.display = "Your location" + (d.name && !/^-?\d/.test(d.name) ? " (near " + d.display + ")" : "");
        showAlts([]); setDest(d, 75);
      });
    }, function (err) {
      setStatus((err && err.code === 1 ? "Location permission was denied." : "Your location could not be found.") + " Type a city or a city and state instead.", "err");
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  }

  /* ---------- suggestions + Go ---------- */
  var pending = null, suggestItems = [], suggestIndex = -1, suggestTimer = 0, suggestGen = 0;
  /* Go is on as soon as something is typed (or a suggestion is picked); Go then searches the typed text, like Enter. */
  function syncGo() {
    var inp = q("#act-q");
    setGo(!!(pending && pending.lat) || !!(inp && inp.value.trim()));
  }
  function setGo(on) {
    var btn = q("#act-go"); if (!btn) return;
    btn.disabled = !on;
    btn.setAttribute("aria-disabled", on ? "false" : "true");
  }
  function hideActSuggest() {
    suggestGen += 1;
    clearTimeout(suggestTimer);
    var box = q("#act-suggest");
    if (box) { box.hidden = true; box.innerHTML = ""; }
    var wrap = q("#act-form .dest");
    if (wrap) wrap.setAttribute("aria-expanded", "false");
    suggestItems = [];
    suggestIndex = -1;
  }
  function clubSuggest(text) {
    return matchClubs(text).map(function (c) { return { club: c, display: c.name + (c.where ? " \u00b7 " + c.where : "") + " (club)", lat: c.lat, lon: c.lon }; });
  }
  function renderActSuggest(items) {
    var box = q("#act-suggest"); if (!box) return;
    suggestItems = items || [];
    if (q("#act-q")) suggestItems = clubSuggest(q("#act-q").value.trim()).concat(suggestItems).slice(0, 9);
    suggestIndex = -1;
    if (!suggestItems.length) { hideActSuggest(); return; }
    box.hidden = false;
    box.innerHTML = suggestItems.map(function (d, i) {
      return '<li role="option" id="act-opt-' + i + '" data-idx="' + i + '"' + (d.club ? ' class="act-opt-club"' : "") + '>' + (d.fuzzy ? "Did you mean " : "") + esc(d.display || d.label || d.name) + (d.fuzzy ? "?" : "") + "</li>";
    }).join("");
    var wrap = q("#act-form .dest");
    if (wrap) wrap.setAttribute("aria-expanded", "true");
  }
  function highlightActSuggest(i) {
    suggestIndex = i;
    var box = q("#act-suggest"); if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll("li"), function (li, idx) {
      li.classList.toggle("on", idx === i);
      li.setAttribute("aria-selected", String(idx === i));
    });
  }
  function pickActSuggest(i) {
    var d = suggestItems[i];
    hideActSuggest();
    if (!d) return;
    pending = d;
    var inp = q("#act-q");
    if (d.club) { if (inp) inp.value = d.club.name; pending = null; setGo(true); showClubHit(d.club); return; }
    if (inp) inp.value = d.display || d.label || d.name;
    setGo(true);
  }
  /* ---------- club search: match club names and acronyms (for example COFA) as well as places ---------- */
  var liveClubs = null;
  function normClub(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function acronyms(name) {
    var out = [], m, re = /\(([^)]+)\)/g;
    while ((m = re.exec(name))) out.push(normClub(m[1]).replace(/ /g, ""));
    var words = normClub(name.replace(/\([^)]*\)/g, "")).split(" ").filter(function (w) { return w && !/^(of|the|and|for|in|at)$/.test(w); });
    if (words.length > 1) out.push(words.map(function (w) { return w.charAt(0); }).join(""));
    return out;
  }
  function exactAcronymClub(text) {
    var tc = normClub(text).replace(/ /g, ""); if (tc.length < 3) return false;
    return clubPool().some(function (c) { return acronyms(c.name).indexOf(tc) >= 0; });
  }
  function clubPool() {
    var out = [];
    if (window.TT_CLUBS && TT_CLUBS.list) TT_CLUBS.list.forEach(function (c) {
      out.push({ name: c.name, where: c.where, kind: c.kind || "Club", lat: c.lat, lon: c.lon, href: "clubs.html?club=" + encodeURIComponent(c.id) + (c.lat != null ? "&q=" + encodeURIComponent(c.where || c.name) : ""), verified: true });
    });
    (liveClubs || []).forEach(function (c) { out.push(c); });
    return out;
  }
  function matchClubs(text) {
    var t = normClub(text); if (t.length < 2) return [];
    var tc = t.replace(/ /g, "");
    return clubPool().filter(function (c) {
      var n = normClub(c.name);
      if (n.indexOf(t) >= 0) return true;
      return acronyms(c.name).some(function (a) { return a === tc || (tc.length >= 3 && a.indexOf(tc) === 0); });
    }).slice(0, 4);
  }
  function loadLiveClubs() {
    var A = window.TT_AUTH;
    if (!A || !A.enabled()) return Promise.resolve();
    return A.init().then(function (c) { return c.from("clubs").select("id, name, home_base, is_sample").order("name", { ascending: true }); }).then(function (r) {
      if (r.error) return;
      liveClubs = (r.data || []).filter(function (c) { return !c.is_sample; }).map(function (c) {
        return { name: c.name, where: c.home_base || "", kind: "Club on TK Adventure Co.", href: "club.html?id=" + encodeURIComponent(c.id) };
      });
    }, function () { /* clubs are optional for search */ });
  }
  function clubHitHtml(c) {
    return '<a class="act-club-hit" href="' + esc(c.href) + '"><b>' + esc(c.name) + "</b>" + (c.where ? " <span>" + esc(c.where) + "</span>" : "") + ' <em>' + esc(c.kind) + "</em></a>";
  }
  function showClubHits(text, clubs, placeFound) {
    var box = q("#act-club-hits");
    if (!box) { box = document.createElement("div"); box.id = "act-club-hits"; box.className = "act-club-hits"; var st = q("#act-status"); if (st) st.parentNode.insertBefore(box, st.nextSibling); else return; }
    if (!clubs.length) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = '<p class="act-mini">' + (placeFound ? "Clubs matching" : "No US place matched, but these clubs match") + " \u201c" + esc(text) + "\u201d:</p>" + clubs.map(clubHitHtml).join("");
  }
  function showClubHit(c) { showClubHits(c.name, [c], true); }

  function goPendingOrSearch() {
    var r = Number(q("#act-radius") && q("#act-radius").value) || 50;
    if (pending && pending.lat) { showAlts([]); setDest(pending, r); pending = null; setGo(false); return; }
    search(q("#act-q").value, r);
  }
  function runActSuggest(text) {
    var packs = (window.TT_PACKS && text) ? TT_PACKS.suggest(text) : [];
    if (!text || text.length < 2) { renderActSuggest(packs); return; }
    var parsed = TT_DEST.parseCoords(text);
    if (parsed && parsed.lat) {
      renderActSuggest([{ name: parsed.lat.toFixed(4) + ", " + parsed.lon.toFixed(4), lat: parsed.lat, lon: parsed.lon, display: parsed.lat.toFixed(4) + ", " + parsed.lon.toFixed(4), source: "coords" }].concat(packs));
      return;
    }
    var gen = ++suggestGen;
    TT_DEST.search(text, 6).then(function (hits) {
      if (gen !== suggestGen) return;
      if (q("#act-q").value.trim() !== text) return;
      var seen = {}, merged = (packs || []).concat(hits || []).filter(function (d) {
        var k = d.lat.toFixed(3) + "," + d.lon.toFixed(3);
        if (seen[k]) return false; seen[k] = 1; return true;
      }).slice(0, 7);
      renderActSuggest(merged);
    }).catch(function () { renderActSuggest(packs); });
  }

  /* ---------- wiring ---------- */
  function start(page) {
    S.page = page;
    initMap();
    syncGo();
    loadLiveClubs();
    var form = q("#act-form");
    if (form) form.addEventListener("submit", function (e) { e.preventDefault(); hideActSuggest(); goPendingOrSearch(); });
    var inp = q("#act-q");
    if (inp) {
      inp.addEventListener("input", function () {
        pending = null; syncGo();
        var hb = q("#act-club-hits"); if (hb) { hb.hidden = true; }
        var t = inp.value.trim();
        clearTimeout(suggestTimer);
        suggestTimer = setTimeout(function () { runActSuggest(t); }, 280);
      });
      inp.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown" && suggestItems.length) { e.preventDefault(); highlightActSuggest(Math.min(suggestItems.length - 1, suggestIndex + 1)); }
        else if (e.key === "ArrowUp" && suggestItems.length) { e.preventDefault(); highlightActSuggest(Math.max(0, suggestIndex - 1)); }
        else if (e.key === "Enter") {
          e.preventDefault();
          if (suggestIndex >= 0 && suggestItems[suggestIndex]) { pickActSuggest(suggestIndex); goPendingOrSearch(); }
          else { hideActSuggest(); goPendingOrSearch(); }
        } else if (e.key === "Escape") { hideActSuggest(); }
      });
    }
    var box = q("#act-suggest");
    if (box) box.addEventListener("mousedown", function (e) {
      var li = e.target.closest("[data-idx]");
      if (li) { e.preventDefault(); pickActSuggest(Number(li.getAttribute("data-idx"))); }
    });
    var geo = q("#act-geo"); if (geo) geo.addEventListener("click", useLocation);
    var rs = q("#act-radius"); if (rs) rs.addEventListener("change", function () { if (S.dest) setDest(S.dest, Number(rs.value)); });
    document.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("button, [data-alt]"); if (!t) return;
      if (t.dataset.grpRetry) { var g = S.page.groups.filter(function (x) { return x.key === t.dataset.grpRetry; })[0]; if (g) loadGroup(g, S.run, true); }
      else if (t.dataset.essRetry) loadEss(S.run, true);
      else if (t.dataset.retryAll) loadAll(true);
      else if (t.dataset.searchRetry) search(q("#act-q").value, Number(q("#act-radius").value) || 50);
      else if (t.dataset.widen) setDest(S.dest, 100);
      else if (t.dataset.more) { S.filters["more-" + t.dataset.more] = 1; renderGroups(); }
      else if (t.dataset.less) { delete S.filters["more-" + t.dataset.less]; renderGroups(); var gEl = q("#grp-" + t.dataset.less); if (gEl && gEl.scrollIntoView) gEl.scrollIntoView({ block: "nearest" }); }
      else if (t.dataset.alt) { var b = q("#act-alts"); if (b && b._hits) { setDest(b._hits[Number(t.dataset.alt)], Number(q("#act-radius").value) || 50); } }
      else if (t.dataset.example) { q("#act-q").value = t.dataset.example; search(t.dataset.example, 50); }
    });
    if (page.init) page.init(S);
    var params = new URLSearchParams(location.search);
    var qs = params.get("q"), r = Number(params.get("r")) || 0;
    renderAll();
    if (qs) { q("#act-q").value = qs; search(qs, r || 50); }
    else {
      var saved = null; try { saved = JSON.parse(localStorage.getItem("trailtrip.act.dest") || "null"); } catch (e) { saved = null; }
      /* If the planner searched a place more recently, start from that place instead. */
      try {
        var plan = JSON.parse(localStorage.getItem("trailtrip.dest.v1") || "null");
        var planAt = Number(localStorage.getItem("trailtrip.dest.savedAt") || 0) || (plan && plan.savedAt) || 0;
        var actAt = (saved && saved.at) || 0;
        if (plan && plan.lat != null && plan.display && plan.source !== "geo" && (!saved || !saved.d || (planAt > actAt && plan.display !== saved.d.display))) saved = { d: plan, r: plan.radiusMi || 50 };
      } catch (e) { /* ignore */ }
      if (saved && saved.d && saved.d.source !== "geo") { q("#act-q").value = saved.d.display; setDest(saved.d, saved.r || 50); }
      else setStatus("Search a city, a city and state, or use your location to load nearby results.", "");
    }
  }

  /* curated packs within radius */
  function packItems(field, center, radius, kindOf) {
    var out = [];
    if (!window.TT_PACKS) return out;
    TT_PACKS.list().forEach(function (p) {
      (p[field] || []).forEach(function (x) {
        if (x.lat == null) return;
        var mi = distMi(center, x); if (mi > radius) return;
        var k = kindOf ? kindOf(x) : (x.kind || "Researched"); if (!k) return;
        out.push({ id: "pk-" + p.id + "-" + x.id, name: x.name, kind: k, lat: x.lat, lon: x.lon, mi: mi, curated: true, rec: x, pack: p.name,
          src: x.sourceUrl ? { label: x.source || "Source", url: x.sourceUrl } : null });
      });
    });
    return out.sort(function (a, b) { return a.mi - b.mi; });
  }

  return { start: start, overpass: overpass, toItems: toItems, around: around, bbox: bbox, distMi: distMi, fmtMi: fmtMi, esc: esc, cap: cap, link: link,
    dirUrl: dirUrl, onxUrl: onxUrl, toUrl: toUrl, packItems: packItems, state: S, rerender: renderAll, renderGroups: renderGroups, drawMap: drawMap, setStatus: setStatus };
})();
