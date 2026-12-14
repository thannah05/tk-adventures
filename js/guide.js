/* Trail Selection Guide and trail routing.
   Users pick trails; the GPX routes from the chosen stay, through each trail in order, then on to the next itinerary stop.
   Trail lines are OpenStreetMap geometry where mapped. Where only a point exists, the guide says so. Connectors are straight lines. */
(function () {
  var X = window.TT_EXT, esc = X.esc;
  var TG = window.TT_TRAIL_GUIDE, GEO = window.TT_TRAIL_GEO || {};
  var SEL_KEY = "trailtrip.trailsel.v1";
  var TCOLOR = { rock: "#b5522a", trail: "#2f6a3a", overland: "#2f6a9a" };
  var api = null, layer = null, focusLayer = null, filter = "all", lastCtx = null;
  var BY_ID = {}; TG.list.forEach(function (t) { BY_ID[t.id] = t; });

  function loadSel() {
    try { var a = JSON.parse(localStorage.getItem(SEL_KEY) || "[]"); return Array.isArray(a) ? a.filter(function (id) { return BY_ID[id]; }) : []; } catch (e) { return []; }
  }
  function saveSel() { try { localStorage.setItem(SEL_KEY, JSON.stringify(api.state.trailSel)); } catch (e) { /* ignore */ } }
  function ptsOf(t) {
    var g = t.geo && GEO[t.geo];
    return g ? g.pts.map(function (p) { return { lat: p[0], lon: p[1] }; }) : null;
  }
  function pathMi(pts) { var m = 0; for (var i = 1; i < pts.length; i++) m += X.distMi(pts[i - 1], pts[i]); return m; }
  function nearestMi(t, c) {
    var g = t.geo && GEO[t.geo], min = Infinity;
    if (g) { for (var i = 0; i < g.pts.length; i += 3) min = Math.min(min, X.distMi(c, { lat: g.pts[i][0], lon: g.pts[i][1] })); }
    else if (t.pt) min = X.distMi(c, t.pt);
    return min;
  }
  function geoKind(t) {
    if (t.geo && GEO[t.geo]) return t.partial ? "partial" : "line";
    return "point";
  }
  function geoBadge(t) {
    var k = geoKind(t), g = t.geo && GEO[t.geo];
    if (k === "point") return '<span class="gt-geo pt">Point only</span> ' + esc(t.geoNote || "No trail line mapped. The GPX goes to this point.");
    return '<span class="gt-geo ' + (k === "partial" ? "part" : "osm") + '">' + (k === "partial" ? "Partial OSM line" : "OSM line") + "</span> " + esc(t.geoNote || "") + (g ? " Drawn from OpenStreetMap, simplified." : "");
  }
  function dots(t) {
    if (!t.diff.lvl) return '<span class="dots none">Not rated on a numeric scale</span>';
    var s = "";
    for (var i = 1; i <= 5; i++) s += '<i class="' + (i <= t.diff.lvl ? "on" : "") + '"></i>';
    return '<span class="dots lvl' + t.diff.lvl + '" title="' + esc(TG.levelLabel[t.diff.lvl] + " on a 1 to 5 display scale, derived from the source rating") + '">' + s + "</span> " + esc(TG.levelLabel[t.diff.lvl]);
  }
  function typeTags(t) { return t.types.map(function (k) { return '<span class="gt-type t-' + k + '">' + esc(TG.types[k].short) + "</span>"; }).join(""); }

  function selected() { return api.state.trailSel.map(function (id) { return BY_ID[id]; }).filter(Boolean); }

  /* ----- next leg and routing ----- */
  function nextLeg(days) {
    var first = null;
    for (var i = 0; i < days.length; i++) {
      for (var j = 0; j < days[i].slots.length; j++) {
        var it = days[i].slots[j].item;
        if (!it || it.lat == null) continue;
        if (it.kind === "camp" || it.kind === "stay") continue;
        if (it.act === "dining") return { lat: it.lat, lon: it.lon, name: it.title };
        if (!first) first = { lat: it.lat, lon: it.lon, name: it.title };
      }
    }
    return first;
  }
  function buildRoute(base, next) {
    var sel = selected();
    if (!sel.length || !base) return null;
    var cur = { lat: base.lat, lon: base.lon }, segs = [], n = 0, conn = 0, trail = 0;
    sel.forEach(function (t) {
      var pts = ptsOf(t), a, b;
      if (pts) {
        if (X.distMi(cur, pts[pts.length - 1]) < X.distMi(cur, pts[0])) pts = pts.slice().reverse();
        a = pts[0]; b = pts[pts.length - 1];
      } else { a = b = { lat: t.pt.lat, lon: t.pt.lon }; }
      var cm = X.distMi(cur, a); conn += cm;
      segs.push({ kind: "conn", from: cur, to: a, mi: cm, label: n === 0 ? (base.name + " to start of trail 1") : ("trail " + n + " to trail " + (n + 1)) });
      var tm = pts ? pathMi(pts) : 0; trail += tm;
      segs.push({ kind: "trail", t: t, pts: pts, a: a, b: b, mi: tm, n: ++n });
      cur = b;
    });
    if (next) {
      var nm = X.distMi(cur, next); conn += nm;
      segs.push({ kind: "conn", from: cur, to: next, mi: nm, label: "last trail to " + next.name, toNext: true });
    }
    return { segs: segs, base: base, next: next, connMi: conn, trailMi: trail };
  }

  /* ----- GPX ----- */
  function trailDesc(t) {
    return TG.types[t.types[0]].label + ". " + t.diff.text + ". " + t.len.text + ". " + (t.geoNote || "") + " Source: " + t.src.url;
  }
  function gpxPart(a, ctx) {
    var r = buildRoute(ctx.base, nextLeg(ctx.days));
    if (!r) return null;
    var wpts = [], rtepts = [], tracks = [];
    wpts.push({ lat: r.base.lat, lon: r.base.lon, name: "Start: " + r.base.name, desc: "Start of the trail route." + (X.camps && X.camps.summary ? " " + X.camps.summary(r.base) : ""), sym: r.base.kinds ? "Campground" : "Lodging", type: "Start" });
    rtepts.push({ lat: r.base.lat, lon: r.base.lon, name: "Start: " + r.base.name });
    r.segs.forEach(function (s) {
      if (s.kind === "trail") {
        var t = s.t;
        if (s.pts) {
          wpts.push({ lat: s.a.lat, lon: s.a.lon, name: "Trail " + s.n + " start: " + t.name, desc: trailDesc(t), sym: "Trail Head", type: "Trail" });
          wpts.push({ lat: s.b.lat, lon: s.b.lon, name: "Trail " + s.n + " end: " + t.name, desc: "End of the mapped line for " + t.name + ". " + (t.geoNote || ""), sym: "Flag, Green", type: "Trail" });
          rtepts.push({ lat: s.a.lat, lon: s.a.lon, name: "Trail " + s.n + " start: " + t.name });
          rtepts.push({ lat: s.b.lat, lon: s.b.lon, name: "Trail " + s.n + " end: " + t.name });
          tracks.push({ name: "Trail " + s.n + ": " + t.name + " (OpenStreetMap line)", desc: "Line from OpenStreetMap data, simplified. " + (t.geoNote || ""), pts: s.pts });
        } else {
          wpts.push({ lat: s.a.lat, lon: s.a.lon, name: "Trail " + s.n + ": " + t.name + " (point only)", desc: trailDesc(t) + " No trail line is mapped, so the route goes only to this point.", sym: "Trail Head", type: "Trail" });
          rtepts.push({ lat: s.a.lat, lon: s.a.lon, name: "Trail " + s.n + ": " + t.name + " (point only)" });
        }
      } else if (s.mi > 0.05) {
        tracks.push({ name: "Straight-line connector: " + s.label, desc: "Straight line between two points, not a road or trail route. Pick the actual road yourself.", pts: [s.from, s.to], conn: { from: s.from, to: s.to, label: s.label } });
      }
    });
    if (r.next) {
      wpts.push({ lat: r.next.lat, lon: r.next.lon, name: "Next stop: " + r.next.name, desc: "Next leg of the itinerary after the selected trails.", sym: "Flag, Blue", type: "Itinerary" });
      rtepts.push({ lat: r.next.lat, lon: r.next.lon, name: "Next stop: " + r.next.name });
    }
    var km = (r.connMi + r.trailMi) / 0.621371;
    return [{ key: "trails", label: "Trail route", slug: "trail-route", wpts: wpts, routes: [{ name: "Trail route: stay to " + selected().length + " trail" + (selected().length === 1 ? "" : "s") + " to next stop", desc: "Ordered: start, each selected trail, next itinerary stop. Straight-line connectors between them.", pts: rtepts, stopRoute: true }], tracks: tracks, km: km,
      desc: "Trail route. Trail lines are from OpenStreetMap where mapped; connectors are straight lines." }];
  }

  /* ----- map ----- */
  function drawMap(r) {
    if (!layer) return;
    layer.clearLayers();
    if (!r) return;
    r.segs.forEach(function (s) {
      if (s.kind === "conn") {
        if (s.mi > 0.05) L.polyline([[s.from.lat, s.from.lon], [s.to.lat, s.to.lon]], { color: "#6d6a62", weight: 2.5, opacity: 0.9, dashArray: "2 7" }).bindTooltip("Straight-line connector, " + s.mi.toFixed(1) + " mi (not a road route)").addTo(layer);
      } else {
        var col = TCOLOR[s.t.types[0]];
        if (s.pts) L.polyline(s.pts.map(function (p) { return [p.lat, p.lon]; }), { color: col, weight: 5, opacity: 0.95 }).bindTooltip(s.n + ". " + s.t.name).addTo(layer);
        L.marker([s.a.lat, s.a.lon], { icon: L.divIcon({ className: "", html: '<span class="gt-num" style="background:' + col + '">' + s.n + "</span>", iconSize: [22, 22], iconAnchor: [11, 11] }), title: s.t.name }).bindPopup('<div class="pop"><h3>' + esc(s.t.name) + '</h3><div class="sub">Trail ' + s.n + (s.pts ? "" : " (point only)") + "</div></div>").addTo(layer);
      }
    });
  }
  function focusTrail(id) {
    var t = BY_ID[id]; if (!t || !focusLayer) return;
    focusLayer.clearLayers();
    var pts = ptsOf(t), map = api.map();
    if (pts) {
      var pl = L.polyline(pts.map(function (p) { return [p.lat, p.lon]; }), { color: "#f0c44c", weight: 8, opacity: 0.55 }).addTo(focusLayer);
      L.polyline(pts.map(function (p) { return [p.lat, p.lon]; }), { color: TCOLOR[t.types[0]], weight: 3.5, opacity: 1, dashArray: "8 5" }).addTo(focusLayer);
      map.fitBounds(pl.getBounds(), { padding: [30, 30] });
    } else if (t.pt) {
      L.circleMarker([t.pt.lat, t.pt.lon], { radius: 10, color: "#7a5a0c", fillColor: "#f0c44c", fillOpacity: 0.9, weight: 2 }).bindPopup("<b>" + esc(t.name) + "</b><br>" + esc(t.pt.label) + "<br>Point only, no trail line mapped.").addTo(focusLayer).openPopup();
      map.setView([t.pt.lat, t.pt.lon], 11);
    }
    var wrap = document.getElementById("map-panel");
    if (wrap && wrap.scrollIntoView) wrap.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ----- UI ----- */
  function rowHtml(t, api2) {
    var idx = api.state.trailSel.indexOf(t.id);
    var on = idx >= 0;
    var mi = nearestMi(t, api.center());
    var more = (t.more || []).map(function (m) { return X.link(m); }).filter(Boolean);
    var det = "";
    if (t.note) det += "<p>" + esc(t.note) + "</p>";
    if (t.season) det += "<p><b>Season:</b> " + esc(t.season) + "</p>";
    if (t.status) det += "<p><b>Status:</b> " + esc(t.status) + "</p>";
    if (t.diff.scale) det += '<p class="gt-scale">' + esc(t.diff.scale) + " The 1 to 5 dots are our display scale derived from this rating.</p>";
    return '<div class="gt-row' + (on ? " is-picked" : "") + '" data-gt="' + t.id + '">' +
      '<button type="button" class="gt-add' + (on ? " on" : "") + '" data-gt-toggle="' + t.id + '" aria-pressed="' + on + '" aria-label="' + (on ? "Remove " : "Add ") + esc(t.name) + (on ? " from" : " to") + ' trail route">' + (on ? "#" + (idx + 1) : "+") + "</button>" +
      '<div class="gt-main"><div class="gt-top"><b>' + esc(t.name) + "</b>" + typeTags(t) + "</div>" +
      '<div class="gt-meta">' + dots(t) + " &middot; " + esc(t.diff.text) + " &middot; " + esc(t.len.text) + (t.len.kind === "mapped" ? " (mapped)" : "") + " &middot; " + Math.round(mi) + " mi away</div>" +
      '<div class="gt-geoline">' + geoBadge(t) + "</div>" +
      '<div class="src">Source: ' + X.link(t.src) + (more.length ? " &middot; Also: " + more.join(" &middot; ") : "") + " &middot; Checked " + esc(TG.checked || "December 4, 2026") + "</div>" +
      '<div class="gt-actions"><button type="button" class="btn sm alt" data-gt-focus="' + t.id + '">Show on map</button></div>' +
      (det ? '<details class="gt-more"><summary>Details</summary>' + det + "</details>" : "") + "</div></div>";
  }
  function routePanel(r) {
    var sel = selected();
    if (!sel.length) return '<div class="gt-empty">No trails selected yet. Add trails with the + button. Your GPX will go from your stay, through each trail in order, to the next stop in your itinerary.</div>';
    var h = '<div class="gt-route"><h4>Your trail route</h4><ol>';
    sel.forEach(function (t, i) {
      h += '<li><span><b>' + esc(t.name) + "</b> " + typeTags(t) + "</span>" +
        '<span class="gt-ord"><button type="button" data-gt-move="up" data-gt-id="' + t.id + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move ' + esc(t.name) + ' up">Up</button>' +
        '<button type="button" data-gt-move="down" data-gt-id="' + t.id + '"' + (i === sel.length - 1 ? " disabled" : "") + ' aria-label="Move ' + esc(t.name) + ' down">Down</button>' +
        '<button type="button" class="rm" data-gt-remove="' + t.id + '" aria-label="Remove ' + esc(t.name) + '">Remove</button></span></li>';
    });
    h += "</ol>";
    if (r) {
      h += '<p class="gt-flow">' + esc(r.base.name) + " &rarr; " + sel.map(function (t) { return esc(t.name); }).join(" &rarr; ") + (r.next ? " &rarr; " + esc(r.next.name) + " (next itinerary stop)" : " (no later itinerary stop yet)") + "</p>";
      h += '<p class="gt-math">' + r.trailMi.toFixed(1) + " mi of mapped trail line + " + r.connMi.toFixed(1) + " mi of straight-line connectors. Connectors are not road routes; straight-line miles are shorter than the real drive.</p>";
      var pts = sel.filter(function (t) { return !ptsOf(t); });
      if (pts.length) h += '<p class="gt-math warn">Point-only: ' + pts.map(function (t) { return esc(t.name); }).join(", ") + ". These have no trail line, so the GPX goes to the point only.</p>";
    }
    return h + "</div>";
  }
  function render(a, ctx) {
    api = a; lastCtx = ctx;
    var box = document.getElementById("guide"); if (!box) return;
    var c = api.center(), rad = api.radiusMi();
    var all = TG.list.map(function (t) { return { t: t, mi: nearestMi(t, c) }; }).filter(function (x) { return x.mi <= rad; });
    var shown = all.filter(function (x) { return filter === "all" || x.t.types.indexOf(filter) >= 0; });
    shown.sort(function (a1, b1) { return a1.mi - b1.mi; });
    var sum = document.getElementById("guide-sum");
    var nSel = api.state.trailSel.length;
    if (sum) sum.textContent = all.length ? all.length + " trails within " + rad + " mi" + (nSel ? " · " + nSel + " selected" : "") : "None researched nearby";
    var route = buildRoute(ctx.base, nextLeg(ctx.days));
    drawMap(route);
    var chips = '<div class="gt-chips" role="group" aria-label="Filter by trail type">' + [["all", "All types"]].concat(Object.keys(TG.types).map(function (k) { return [k, TG.types[k].label]; })).map(function (p) {
      return '<button type="button" class="gt-chip' + (filter === p[0] ? " on" : "") + '" data-gt-filter="' + p[0] + '" aria-pressed="' + (filter === p[0]) + '">' + esc(p[1]) + "</button>";
    }).join("") + "</div>";
    var head = '<p class="gt-intro">Pick the trails you want, in the order you want to run them. The GPX starts at your stay, runs each trail, then continues to the next stop in your itinerary. Types are our grouping from each trail&rsquo;s rating and the land manager&rsquo;s vehicle rules. Confirm access for your vehicle before you go.</p>';
    var body;
    if (!all.length) {
      body = '<div class="empty">No researched trails within ' + rad + " mi of " + esc(api.destShort()) + ". Researched areas: Ouray and the Alpine Loop, Moab, Palo Duro and Amarillo, and Hot Springs. Picked trails elsewhere still appear in your route below.</div>";
    } else if (!shown.length) {
      body = '<div class="empty">No ' + esc(TG.types[filter].label.toLowerCase()) + " trails researched within " + rad + " mi. Try another type.</div>";
    } else {
      body = '<div class="gt-list">' + shown.map(function (x) { return rowHtml(x.t); }).join("") + "</div>";
    }
    box.innerHTML = head + routePanel(route) + (all.length ? chips : "") + body + '<p class="gt-foot">' + esc(TG.seasonNote) + " Trail lines: &copy; OpenStreetMap contributors (ODbL).</p>";
  }

  function toggle(id) {
    var s = api.state.trailSel, i = s.indexOf(id);
    if (i >= 0) s.splice(i, 1); else s.push(id);
    saveSel(); api.rerender();
  }
  function move(id, dir) {
    var s = api.state.trailSel, i = s.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= s.length) return;
    var tmp = s[i]; s[i] = s[j]; s[j] = tmp;
    saveSel(); api.rerender();
  }
  X.register({
    name: "guide",
    init: function (a) {
      api = a;
      a.state.trailSel = loadSel();
      var map = a.map();
      layer = L.layerGroup().addTo(map);
      focusLayer = L.layerGroup().addTo(map);
      document.getElementById("guide").addEventListener("click", function (e) {
        var t;
        if ((t = e.target.closest("[data-gt-toggle]"))) { toggle(t.getAttribute("data-gt-toggle")); return; }
        if ((t = e.target.closest("[data-gt-focus]"))) { focusTrail(t.getAttribute("data-gt-focus")); return; }
        if ((t = e.target.closest("[data-gt-filter]"))) { filter = t.getAttribute("data-gt-filter"); render(api, lastCtx); return; }
        if ((t = e.target.closest("[data-gt-move]"))) { move(t.getAttribute("data-gt-id"), t.getAttribute("data-gt-move") === "up" ? -1 : 1); return; }
        if ((t = e.target.closest("[data-gt-remove]"))) { toggle(t.getAttribute("data-gt-remove")); }
      });
    },
    render: render,
    gpx: gpxPart
  });
  X.guide = { route: function (base, days) { return buildRoute(base, nextLeg(days)); } };
})();
