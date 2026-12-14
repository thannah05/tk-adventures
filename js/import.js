/* Import from onX Offroad (GPX upload).
   onX Offroad has no public API, so this does not connect to onX. You export a GPX from onX Offroad and upload the file here.
   The file is parsed in the browser and is not uploaded anywhere. Fuel, trailheads, and campgrounds come from OpenStreetMap via Overpass. */
(function () {
  var X = window.TT_EXT, esc = X.esc;
  var ENDPOINTS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter"
  ];
  var CORRIDOR_M = 8047;     /* 5 miles each side of the sampled track */
  var GAP_FLAG_MI = 60;      /* flag stretches between fuel stops longer than this */
  var MAX_SAMPLE = 70;
  var api = null, layer = null;
  var imp = null; /* { name, source, tracks:[{name,pts}], routes:[{name,pts}], wpts:[...], mainPts, miles, found:{fuel,trail,camp}, analysis, include:{fuel,trail,camp}, status } */

  /* ---------- parse ---------- */
  function txt(el, tag) { var n = el.getElementsByTagName(tag)[0]; return n ? (n.textContent || "").trim() : ""; }
  function parseGpx(text) {
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("That file is not valid XML, so it cannot be a GPX file.");
    var gpx = doc.documentElement;
    if (!gpx || !/gpx$/i.test(gpx.nodeName)) throw new Error("That file is XML but not GPX (no <gpx> element).");
    function ptOf(e) {
      var lat = parseFloat(e.getAttribute("lat")), lon = parseFloat(e.getAttribute("lon"));
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      return { lat: lat, lon: lon };
    }
    var out = { name: txt(doc.getElementsByTagName("metadata")[0] || gpx, "name") || "", tracks: [], routes: [], wpts: [] };
    Array.prototype.forEach.call(gpx.getElementsByTagName("trk"), function (trk, i) {
      var pts = [];
      Array.prototype.forEach.call(trk.getElementsByTagName("trkpt"), function (p) { var q = ptOf(p); if (q) pts.push(q); });
      if (pts.length > 1) out.tracks.push({ name: txt(trk, "name") || "Track " + (i + 1), pts: pts });
    });
    Array.prototype.forEach.call(gpx.getElementsByTagName("rte"), function (rte, i) {
      var pts = [];
      Array.prototype.forEach.call(rte.getElementsByTagName("rtept"), function (p) { var q = ptOf(p); if (q) { q.name = txt(p, "name"); pts.push(q); } });
      if (pts.length > 1) out.routes.push({ name: txt(rte, "name") || "Route " + (i + 1), pts: pts });
    });
    Array.prototype.forEach.call(gpx.getElementsByTagName("wpt"), function (w) {
      var q = ptOf(w); if (!q) return;
      q.name = txt(w, "name") || "Waypoint"; q.desc = txt(w, "desc") || txt(w, "cmt"); q.sym = txt(w, "sym");
      out.wpts.push(q);
    });
    if (!out.name) out.name = (out.tracks[0] && out.tracks[0].name) || (out.routes[0] && out.routes[0].name) || "Imported route";
    if (!out.tracks.length && !out.routes.length && !out.wpts.length) throw new Error("This GPX has no tracks, routes, or waypoints.");
    return out;
  }
  function pathMi(pts) { var m = 0; for (var i = 1; i < pts.length; i++) m += X.distMi(pts[i - 1], pts[i]); return m; }
  function mainPath(g) {
    var best = null;
    g.tracks.concat(g.routes).forEach(function (t) { var m = pathMi(t.pts); if (!best || m > best.mi) best = { pts: t.pts, mi: m }; });
    return best;
  }

  /* ---------- Overpass ---------- */
  function sampleTrack(pts, stepMi) {
    var out = [pts[0]], acc = 0;
    for (var i = 1; i < pts.length; i++) {
      acc += X.distMi(pts[i - 1], pts[i]);
      if (acc >= stepMi) { out.push(pts[i]); acc = 0; }
    }
    if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
    return out;
  }
  function fetchOverpass(body) {
    var i = 0;
    function next() {
      if (i >= ENDPOINTS.length) return Promise.reject(new Error("All Overpass servers failed or timed out."));
      var url = ENDPOINTS[i++];
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 35000);
      return fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: "data=" + encodeURIComponent(body), signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
        .then(function (t) {
          clearTimeout(timer);
          if (/^\s*</.test(t)) throw new Error("error page");
          var j = JSON.parse(t);
          if (!j || !Array.isArray(j.elements)) throw new Error("bad JSON");
          if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
          return j;
        }).catch(function () { clearTimeout(timer); return next(); });
    }
    return next();
  }
  function around(pts) {
    var s = sampleTrack(pts, Math.max(3, pathMi(pts) / 45));
    return "(around:" + CORRIDOR_M + "," + s.map(function (p) { return p.lat.toFixed(5) + "," + p.lon.toFixed(5); }).join(",") + ")";
  }
  function queryFuel(pts) { return '[out:json][timeout:45];nwr["amenity"="fuel"]' + around(pts) + ";out center tags 300;"; }
  function queryTrail(pts) { return '[out:json][timeout:40];node["highway"="trailhead"]' + around(pts) + ";out body 300;"; }
  function queryCamp(pts) { return '[out:json][timeout:40];nwr["tourism"~"^(camp_site|caravan_site)$"]' + around(pts) + ";out center tags 300;"; }
  function queryStops(pts) { return queryTrail(pts); }
  function query(pts) { return queryFuel(pts); }
  function elPt(e) { return e.type === "node" ? { lat: e.lat, lon: e.lon } : (e.center ? { lat: e.center.lat, lon: e.center.lon } : null); }
  /* position along the track (miles from start) of the closest point, and the closest distance */
  function project(track, cum, p) {
    var best = Infinity, at = 0;
    for (var i = 0; i < track.length; i += 1) {
      var d = X.distMi(track[i], p);
      if (d < best) { best = d; at = cum[i]; }
    }
    return { off: best, at: at };
  }
  function classify(json, track) {
    var cum = [0]; for (var i = 1; i < track.length; i++) cum.push(cum[i - 1] + X.distMi(track[i - 1], track[i]));
    var thin = track.length > 3000 ? track.filter(function (_, k) { return k % Math.ceil(track.length / 3000) === 0; }) : track;
    var thinCum = track.length > 3000 ? cum.filter(function (_, k) { return k % Math.ceil(track.length / 3000) === 0; }) : cum;
    var res = { fuel: [], trail: [], camp: [] };
    var seen = {};
    json.elements.forEach(function (e) {
      var p = elPt(e); if (!p) return;
      var t = e.tags || {}, kind = t.amenity === "fuel" ? "fuel" : t.highway === "trailhead" ? "trail" : /camp_site|caravan_site/.test(t.tourism || "") ? "camp" : null;
      if (!kind) return;
      var name = t.name || t.brand || (kind === "fuel" ? "Fuel station" : kind === "trail" ? "Trailhead" : "Campground");
      var k = kind + name + p.lat.toFixed(3) + p.lon.toFixed(3);
      if (seen[k]) return; seen[k] = 1;
      var pr = project(thin, thinCum, p);
      if (pr.off > CORRIDOR_M / 1609.34 + 0.5) return;
      var bits = [];
      if (kind === "fuel") { if (t.brand) bits.push(t.brand); if (t.opening_hours) bits.push("Hours (OSM): " + t.opening_hours); if (t.fuel_diesel === "yes" || t["fuel:diesel"] === "yes") bits.push("diesel"); }
      if (kind === "camp") { if (t.tourism === "caravan_site") bits.push("RV site"); if (t.fee) bits.push("fee: " + t.fee); if (t.operator) bits.push(t.operator); }
      res[kind].push({ lat: p.lat, lon: p.lon, name: name, at: pr.at, off: pr.off, info: bits.join(", "), osm: "https://www.openstreetmap.org/" + e.type + "/" + e.id });
    });
    Object.keys(res).forEach(function (k) { res[k].sort(function (a, b) { return a.at - b.at; }); });
    return { found: res, total: cum[cum.length - 1] };
  }
  function gaps(fuel, total) {
    var marks = [{ at: 0, name: "Start" }].concat(fuel.map(function (f) { return { at: f.at, name: f.name }; })).concat([{ at: total, name: "End" }]);
    var out = [];
    for (var i = 1; i < marks.length; i++) {
      var g = marks[i].at - marks[i - 1].at;
      out.push({ from: marks[i - 1].name, to: marks[i].name, mi: g, long: g > GAP_FLAG_MI });
    }
    return out;
  }

  /* ---------- map ---------- */
  var ICON = { fuel: ["#b5522a", "F"], trail: ["#2f6a3a", "T"], camp: ["#2f6a9a", "C"] };
  function drawMap(fit) {
    if (!layer) return;
    layer.clearLayers();
    if (!imp) return;
    var all = [];
    imp.tracks.concat(imp.routes).forEach(function (t, i) {
      var ll = t.pts.map(function (p) { return [p.lat, p.lon]; });
      L.polyline(ll, { color: "#7b2d8e", weight: 5, opacity: 0.9 }).bindTooltip("Imported: " + t.name).addTo(layer);
      all = all.concat(ll);
    });
    imp.wpts.forEach(function (w) {
      L.circleMarker([w.lat, w.lon], { radius: 5, color: "#4a1858", fillColor: "#c58bd6", fillOpacity: 0.95, weight: 1.5 }).bindPopup("<b>" + esc(w.name) + "</b>" + (w.desc ? "<br>" + esc(w.desc) : "") + "<br><i>From your GPX</i>").addTo(layer);
      all.push([w.lat, w.lon]);
    });
    ["fuel", "trail", "camp"].forEach(function (k) {
      if (!imp.include[k]) return;
      (imp.found[k] || []).forEach(function (f) {
        L.marker([f.lat, f.lon], { icon: L.divIcon({ className: "", html: '<span class="imp-pin" style="background:' + ICON[k][0] + '">' + ICON[k][1] + "</span>", iconSize: [20, 20], iconAnchor: [10, 10] }) })
          .bindPopup("<b>" + esc(f.name) + "</b><br>" + (k === "fuel" ? "Fuel" : k === "trail" ? "Trailhead" : "Camp") + ", " + f.off.toFixed(1) + " mi off the route, mile " + f.at.toFixed(0) + (f.info ? "<br>" + esc(f.info) : "") + '<br><a href="' + esc(f.osm) + '" target="_blank" rel="noopener">OpenStreetMap</a>').addTo(layer);
      });
    });
    if (fit && all.length) api.map().fitBounds(L.latLngBounds(all), { padding: [30, 30] });
  }

  /* ---------- UI ---------- */
  function setStatus(msg, cls) { var n = document.getElementById("imp-status"); if (n) { n.textContent = msg; n.className = "imp-status" + (cls ? " " + cls : ""); } }
  function summaryHtml() {
    if (!imp) return "";
    var h = '<div class="imp-sum"><h3>' + esc(imp.name) + '</h3><div class="why">' + esc(imp.source) + " &middot; " + imp.tracks.length + " track" + (imp.tracks.length === 1 ? "" : "s") + ", " + imp.routes.length + " route" + (imp.routes.length === 1 ? "" : "s") + ", " + imp.wpts.length + " waypoint" + (imp.wpts.length === 1 ? "" : "s") + " &middot; about " + Math.round(imp.miles) + " mi</div>";
    if (imp.note) h += '<p class="imp-note">' + esc(imp.note) + (imp.stopsFailed ? ' <button type="button" class="text-link" data-imp-retry="1">Try again</button>' : "") + "</p>";
    var a = imp.analysis;
    if (imp.status === "loading") h += '<p class="imp-note">Looking up fuel, trailheads, and campgrounds within 5 miles of the route in OpenStreetMap&hellip;</p>';
    else if (imp.status === "error") h += '<p class="imp-note warn">' + esc(imp.error) + ' Your route is still drawn and can be exported without added stops. <button type="button" class="text-link" data-imp-retry="1">Try again</button></p>';
    else if (a) {
      var nf = imp.found.fuel.length;
      h += '<div class="imp-fuel"><h4>Fuel along the route</h4>';
      if (!nf) h += '<p class="imp-note warn">No fuel stations found within 5 mi of this route in OpenStreetMap. Plan to carry fuel for the whole ' + Math.round(a.total) + " mi. OpenStreetMap can be incomplete, so check before you rely on this.</p>";
      else {
        var longest = a.gaps.reduce(function (m, g) { return g.mi > m.mi ? g : m; }, a.gaps[0]);
        h += '<p class="imp-note' + (longest.mi > GAP_FLAG_MI ? " warn" : "") + '">' + nf + " fuel stop" + (nf === 1 ? "" : "s") + " within 5 mi of the route. Longest stretch without fuel: <b>" + Math.round(longest.mi) + " mi</b> (" + esc(longest.from) + " to " + esc(longest.to) + ")." + (longest.mi > GAP_FLAG_MI ? " That is a long gap; fill up and carry extra." : "") + "</p>";
        h += '<ul class="imp-gaps">' + a.gaps.map(function (g) { return '<li class="' + (g.long ? "long" : "") + '"><span>' + esc(g.from) + " &rarr; " + esc(g.to) + "</span><b>" + Math.round(g.mi) + " mi" + (g.long ? " &middot; long gap" : "") + "</b></li>"; }).join("") + "</ul>";
      }
      h += "</div>";
      h += '<div class="imp-add"><h4>Add to your export</h4>' + ["fuel", "trail", "camp"].map(function (k) {
        var lab = k === "fuel" ? "Fuel stations" : k === "trail" ? "Trailheads" : "Campgrounds";
        return '<label class="imp-chk"><input type="checkbox" data-imp-inc="' + k + '"' + (imp.include[k] ? " checked" : "") + ">" + lab + " (" + (k !== "fuel" && imp.stopsPending ? "looking up…" : imp.found[k].length) + ")</label>";
      }).join("") + "</div>";
      h += '<p class="imp-note">Fuel, trailhead, and campground points come from OpenStreetMap within 5 mi of the route, sampled along it. Hours and status are not checked.</p>';
    }
    h += '<div class="gpx-actions"><button type="button" class="btn gold" data-imp-dl="1">Download imported route + added stops (GPX)</button><button type="button" class="btn alt" data-imp-kmz="1">Download imported route + added stops (KMZ)</button><button type="button" class="btn alt" data-imp-clear="1">Remove imported route</button></div></div>';
    return h;
  }
  function renderPanel() {
    var box = document.getElementById("imp-result"); if (!box) return;
    box.innerHTML = summaryHtml();
  }
  function includedStops() {
    var out = [];
    if (!imp || !imp.analysis) return out;
    ["fuel", "trail", "camp"].forEach(function (k) {
      if (!imp.include[k]) return;
      imp.found[k].forEach(function (f) {
        out.push({ lat: f.lat, lon: f.lon, name: (k === "fuel" ? "Fuel: " : k === "trail" ? "Trailhead: " : "Camp: ") + f.name,
          desc: (k === "fuel" ? "Fuel" : k === "trail" ? "Trailhead" : "Campground") + " " + f.off.toFixed(1) + " mi off the imported route, about mile " + f.at.toFixed(0) + (f.info ? ". " + f.info : "") + ". From OpenStreetMap, verify before relying on it: " + f.osm,
          sym: k === "fuel" ? "Gas Station" : k === "trail" ? "Trail Head" : "Campground", type: k === "fuel" ? "Fuel" : k === "trail" ? "Trailhead" : "Campground" });
      });
    });
    return out;
  }
  function thinPts(pts) { var cap = 20000; if (pts.length <= cap) return pts; var k = Math.ceil(pts.length / cap); return pts.filter(function (_, i) { return i % k === 0 || i === pts.length - 1; }); }
  function gpxPart() {
    if (!imp) return null;
    var wpts = imp.wpts.map(function (w) { return { lat: w.lat, lon: w.lon, name: "Imported: " + w.name, desc: (w.desc ? w.desc + " " : "") + "(from your uploaded GPX)", sym: w.sym || "Flag, Blue", type: "Imported" }; }).concat(includedStops());
    return [{ key: "import", label: "Imported route + stops", slug: "imported-route", wpts: wpts,
      routes: imp.routes.map(function (r) { return { name: "Imported route: " + r.name, desc: "From your uploaded GPX.", pts: thinPts(r.pts) }; }),
      tracks: imp.tracks.map(function (t) { return { name: "Imported track: " + t.name, desc: "From your uploaded GPX.", pts: thinPts(t.pts) }; }),
      km: imp.miles / 0.621371, desc: "Imported route from an uploaded GPX, plus fuel, trailhead, and campground stops from OpenStreetMap." }];
  }
  function analyze() {
    var m = mainPath(imp);
    if (!m) { imp.status = "done"; imp.analysis = null; imp.note = "This file has waypoints only, so there is no route to check for fuel."; renderPanel(); return Promise.resolve(); }
    imp.status = "loading"; imp.error = ""; renderPanel();
    var fuelJson = null;
    return fetchOverpass(queryFuel(m.pts)).then(function (json) {
      fuelJson = json;
      var c = classify(json, m.pts);
      imp.found = c.found; imp.analysis = { total: c.total, gaps: gaps(c.found.fuel, c.total) };
      imp.include = { fuel: true, trail: true, camp: true };
      imp.status = "done";
      imp.stopsPending = true; imp.stopsFailed = false; imp.note = "";
      renderPanel(); drawMap(false); api.rerender();
      var failed = 0;
      function part(q, key) {
        return fetchOverpass(q(m.pts)).then(function (j2) {
          imp.found[key] = classify(j2, m.pts).found[key];
          if (key === "camp" && imp.found.camp.length > 15) { imp.include.camp = false; imp.note = "Campgrounds are off by default because OpenStreetMap lists " + imp.found.camp.length + " camp sites along this route (many are single dispersed sites). Turn them on if you want them as waypoints."; }
          renderPanel(); drawMap(false); api.rerender();
        }).catch(function () { failed++; });
      }
      return part(queryCamp, "camp").then(function () { return part(queryTrail, "trail"); }).then(function () {
        if (failed) {
          imp.note = "Fuel was checked, but " + (failed === 2 ? "trailheads and campgrounds" : "one of trailheads or campgrounds") + " could not be loaded this time (OpenStreetMap servers were busy). Press Try again to retry.";
          imp.stopsFailed = true;
        }
      });
    }).catch(function (err) {
      imp.status = "error"; imp.error = "Could not reach OpenStreetMap to look up fuel and stops (" + (err && err.message ? err.message : "network error") + ").";
    }).then(function () { imp.stopsPending = false; renderPanel(); drawMap(false); api.rerender(); });
  }
  function load(text, source, note) {
    var g;
    try { g = parseGpx(text); } catch (err) { setStatus(err.message, "err"); return; }
    var m = mainPath(g);
    imp = { name: g.name, source: source, note: note || "", tracks: g.tracks, routes: g.routes, wpts: g.wpts, miles: m ? m.mi : 0, found: { fuel: [], trail: [], camp: [] }, include: { fuel: true, trail: true, camp: true }, analysis: null, status: "loading" };
    setStatus("Loaded " + g.tracks.length + " track(s), " + g.routes.length + " route(s), and " + g.wpts.length + " waypoint(s) from " + source + ".", "ok");
    drawMap(true); renderPanel(); api.rerender();
    analyze();
  }
  function onFile(file) {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) { setStatus("That file is over 25 MB. Export a shorter route from onX Offroad.", "err"); return; }
    var go = function () {
      var fr = new FileReader();
      fr.onload = function () {
        var before = imp;
        load(String(fr.result), file.name);
        /* count the upload only when the file parsed and was loaded */
        if (window.TT_LIMITS && imp && imp !== before) {
          TT_LIMITS.guard("upload", file.name).then(function (ok) { if (!ok) clear(); });
        }
      };
      fr.onerror = function () { setStatus("Could not read that file.", "err"); };
      fr.readAsText(file);
    };
    if (window.TT_LIMITS) TT_LIMITS.canUpload().then(function (ok) { if (ok) go(); else { var f = document.getElementById("imp-file"); if (f) f.value = ""; } });
    else go();
  }
  function tryLoadSample() {
    setStatus("Loading the sample…", "");
    fetch("samples/alpine-loop-sample.gpx").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (t) { load(t, "the sample file", "Sample only: this track was built from OpenStreetMap Alpine Loop data (Silverton to Animas Forks to Cinnamon Pass to Lake City). It is not an onX Offroad export."); })
      .catch(function (e) { setStatus("Could not load the sample (" + e.message + ").", "err"); });
  }
  function clear() { imp = null; if (layer) layer.clearLayers(); renderPanel(); setStatus("Imported route removed.", ""); var f = document.getElementById("imp-file"); if (f) f.value = ""; api.rerender(); }
  var dlKind = "gpx";
  function downloadNow() {
    if (window.TT_LIMITS) { TT_LIMITS.guard("download", "imported route").then(function (ok) { if (ok) downloadNow2(); }); return; }
    downloadNow2();
  }
  function downloadNow2() {
    var p = gpxPart(); if (!p) return;
    var part = p[0];
    var spec = { name: "TK Adventure Co. imported route: " + imp.name, desc: part.desc, wpts: part.wpts, routes: part.routes, tracks: part.tracks };
    if (dlKind === "kmz" && window.TT_PATH) {
      var ak = document.createElement("a"); ak.href = URL.createObjectURL(TT_PATH.kmzBlob(TT_PATH.kml(spec))); ak.download = "tk-adventures-imported-route.kmz";
      document.body.appendChild(ak); ak.click(); setTimeout(function () { URL.revokeObjectURL(ak.href); ak.remove(); }, 1500);
      setStatus("Downloaded tk-adventures-imported-route.kmz with " + part.wpts.length + " waypoints.", "ok"); dlKind = "gpx"; return;
    }
    dlKind = "gpx";
    var xml = window.TT_GPX.build(spec);
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([xml], { type: "application/gpx+xml" })); a.download = "tk-adventures-imported-route.gpx";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    setStatus("Downloaded tk-adventures-imported-route.gpx with " + part.wpts.length + " waypoints.", "ok");
  }
  function planBlock() {
    if (!imp) return "";
    var stops = includedStops();
    var h = '<div class="day imp-day"><h3>Imported route<small>' + imp.wpts.length + " waypoints + " + stops.length + " added stops</small></h3>" +
      '<div class="slot"><div class="when">From your GPX<i>Route</i></div><b>' + esc(imp.name) + "</b><p>About " + Math.round(imp.miles) + " mi from " + esc(imp.source) + ". Drawn on the map in purple.</p></div>";
    imp.wpts.slice(0, 8).forEach(function (w) { h += '<div class="slot"><div class="when">Waypoint<i>Imported</i></div><b>' + esc(w.name) + "</b>" + (w.desc ? "<p>" + esc(w.desc) + "</p>" : "") + "</div>"; });
    if (imp.wpts.length > 8) h += '<p class="closed">+ ' + (imp.wpts.length - 8) + " more imported waypoints in the export.</p>";
    stops.slice(0, 12).forEach(function (s) { h += '<div class="slot"><div class="when">Added stop<i>' + esc(s.type) + "</i></div><b>" + esc(s.name) + "</b><p>" + esc(s.desc.split(". From OpenStreetMap")[0]) + ".</p></div>"; });
    if (stops.length > 12) h += '<p class="closed">+ ' + (stops.length - 12) + " more added stops in the export.</p>";
    return h + "</div>";
  }
  X.register({
    name: "import",
    init: function (a) {
      api = a;
      layer = L.layerGroup().addTo(a.map());
      var panel = document.getElementById("import-panel");
      panel.addEventListener("click", function (e) {
        var t;
        if (e.target.closest("[data-imp-sample]")) { tryLoadSample(); return; }
        if (e.target.closest("[data-imp-dl]")) { dlKind = "gpx"; downloadNow(); return; }
        if (e.target.closest("[data-imp-kmz]")) { dlKind = "kmz"; downloadNow(); return; }
        if (e.target.closest("[data-imp-clear]")) { clear(); return; }
        if (e.target.closest("[data-imp-retry]")) { if (imp) analyze(); return; }
        if ((t = e.target.closest("[data-imp-inc]"))) return;
      });
      panel.addEventListener("change", function (e) {
        var t = e.target;
        if (t.id === "imp-file") { onFile(t.files && t.files[0]); return; }
        if (t.matches && t.matches("[data-imp-inc]")) { imp.include[t.getAttribute("data-imp-inc")] = t.checked; drawMap(false); api.rerender(); renderPanel(); }
      });
    },
    render: function () {
      var plan = document.getElementById("plan");
      if (plan && imp) plan.insertAdjacentHTML("afterbegin", planBlock());
    },
    gpx: gpxPart
  });
  X.importer = { parse: parseGpx, classify: classify, gaps: gaps, query: query, queryTrail: queryTrail, queryCamp: queryCamp };
})();
