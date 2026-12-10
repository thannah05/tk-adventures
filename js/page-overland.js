/* Overland page: researched routes with OpenStreetMap lines, unpaved backroads, camps (shared camping group),
   and a GPX from your starting camp through each selected route, in order. */
(function () {
  "use strict";
  var A = window.TT_ACT, P = window.TT_ACT_PAGES, esc = A.esc;
  var SEL_KEY = "trailtrip.actover.v1";
  var sel = [], startId = "", endId = "";
  try { var sv = JSON.parse(localStorage.getItem(SEL_KEY) || "null"); if (sv) { sel = sv.sel || []; startId = sv.start || ""; endId = sv.end || ""; } } catch (e) { /* ignore */ }
  function save() { try { localStorage.setItem(SEL_KEY, JSON.stringify({ sel: sel, start: startId, end: endId })); } catch (e) { /* ignore */ } }
  function S() { return A.state; }
  function allRoutes() { var r = S().results; return [].concat((r.routes && r.routes.items) || [], (r.backroads && r.backroads.items) || []); }
  function byId(id) { return allRoutes().filter(function (x) { return x.id === id; })[0]; }
  function camps() { var r = S().results.camps; return ((r && r.items) || []).filter(function (x) { return !x.landOnly; }).slice(0, 40); }
  function campById(id) { return camps().filter(function (x) { return x.id === id; })[0]; }
  function selBtn(it) {
    var i = sel.indexOf(it.id);
    return '<button type="button" class="act-sel' + (i >= 0 ? " on" : "") + '" data-osel="' + esc(it.id) + '" aria-pressed="' + (i >= 0) + '" aria-label="' + (i >= 0 ? "Remove from route" : "Add to route") + '">' + (i >= 0 ? "#" + (i + 1) : "+") + "</button>";
  }
  var routes = {
    key: "routes", label: "Researched overland routes", limit: 20,
    note: "From the TK Adventure Co. trail guide. Lines come from OpenStreetMap; some routes are only partly mapped, and each says how much. Press + to add a route to your GPX, in the order you want to drive.",
    empty: "No researched overland routes yet (researched areas: Ouray and the San Juans, Moab, Palo Duro, Hot Springs)",
    load: function (c, r) { return { items: P.guideItems(c, r, function (g) { return g.types.indexOf("overland") >= 0 || g.types.indexOf("trail") >= 0; }), within: r }; },
    select: selBtn, info: function (it) { return P.guideInfo(it).concat([it.line ? "Mapped line in GPX" : "Point only in GPX (no mapped line)"]); },
    links: function (it) { return P.srcLinks(it).concat([{ label: "Directions to closest point", url: A.dirUrl(it) }, { label: "Open in onX Offroad", url: A.onxUrl(it) }]); }
  };
  var backroads = {
    key: "backroads", label: "Unpaved backroads and byways", limit: 12,
    note: "Named gravel and dirt roads and tracks (grade 1 to 3) and byways mapped in OpenStreetMap, closest first. Adding one puts its closest point in the GPX as a waypoint, not a line.",
    empty: "No named unpaved roads or byways are mapped in OpenStreetMap", loadingText: "Looking up unpaved backroads in OpenStreetMap…",
    load: function (c, r, ctx) {
      return P.stepped(c, r, [20], 8, function (mi) {
        return P.osmQuery(ctx, ['way["highway"="track"]["name"]["tracktype"~"^grade[123]$"]', 'way["highway"~"^(unclassified|tertiary)$"]["name"]["surface"~"^(gravel|dirt|unpaved|compacted|ground|fine_gravel)$"]', 'relation["route"="road"]["name"~"Byway|Backcountry|Back Country",i]'], c, mi, 500).then(function (j) {
          return ctx.toItems(j.elements, c, function (t, e) { return e.type === "relation" ? "Byway" : t.highway === "track" ? "Unpaved track" : "Gravel or dirt road"; }, { maxMi: mi });
        });
      });
    },
    select: selBtn, info: function (it) { return P.osmInfo(it, [["surface", "Surface"], ["tracktype", "Track grade"], ["4wd_only", "4WD only"], ["access", "Access"], ["seasonal", "Seasonal"]]); },
    links: function (it) { return P.commonLinks(it, { onx: true }); }
  };
  function routeBox() {
    var box = document.getElementById("act-extra"); if (!box) return;
    if (!S().dest) { box.innerHTML = ""; return; }
    var cs = camps(), items = sel.map(byId).filter(Boolean);
    var h = '<section class="card act-group" data-fold="route-gpx"' + (items.length ? ' data-fold-count="' + items.length + '"' : '') + '><div class="card-head"><h2>Your overland route and GPX</h2><span class="act-mini">' + items.length + " route" + (items.length === 1 ? "" : "s") + " selected</span></div>";
    h += '<div class="act-route"><div class="row"><label>Start camp <select id="ov-start"><option value="">Search center (' + esc(S().dest.display) + ")</option>" + cs.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === startId ? " selected" : "") + ">" + esc(c.name) + " (" + A.fmtMi(c.mi) + ")</option>"; }).join("") + "</select></label>" +
      '<label>Last night <select id="ov-end"><option value="">Same as start</option>' + cs.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === endId ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + "</select></label></div>";
    if (!items.length) h += '<p class="act-mini" style="margin-top:8px">Add routes with the + buttons below. Camps load from OpenStreetMap and the researched camp list; pick one as your start.</p>';
    else h += "<ol>" + items.map(function (it, i) { return "<li><b>" + esc(it.name) + "</b> " + (it.line ? "(mapped line)" : "(point only)") + ' <button type="button" class="text-link" data-oup="' + i + '">Up</button> <button type="button" class="text-link" data-orm="' + i + '">Remove</button></li>'; }).join("") + "</ol>";
    h += '<div class="row"><button type="button" class="btn gold sm" data-ogpx="1"' + (items.length ? "" : " disabled") + ">Download GPX</button>";
    var pack = window.TT_PACKS && TT_PACKS.matchDest ? TT_PACKS.matchDest(S().dest) : null;
    if (pack) h += '<a class="btn alt sm" href="planner.html?dest=' + esc(pack.id) + '">Plan days in the trip planner (Overland mode)</a>';
    h += '</div><p class="act-mini" style="margin-top:8px">The GPX starts at your camp, runs each route in order (each route is turned to start at the end nearest the last point), adds straight connector lines between them (not road directions), and ends at your last-night camp. The three closest gas stations are added as waypoints.</p></div></section>';
    h = h.replace('</div></section>', '</div><p class="gpx-quota" data-gpx-quota></p></section>');
    box.innerHTML = h;
    if (window.TT_LIMITS) TT_LIMITS.paint();
  }
  function gpx() {
    var d = S().dest, items = sel.map(byId).filter(Boolean); if (!items.length) return;
    var sc = campById(startId), ec = campById(endId) || sc;
    var start = sc || d, wpts = [], tracks = [], cur = start;
    wpts.push({ lat: start.lat, lon: start.lon, name: "Start: " + (sc ? sc.name : d.display), desc: sc ? "Start camp. " + (sc.curated && sc.rec && sc.rec.src ? "Source: " + sc.rec.src.url : "From OpenStreetMap: " + (sc.osm || "")) : "Search center", sym: sc ? "Campground" : "Flag, Green", type: "Start" });
    items.forEach(function (it, i) {
      var pts = it.line ? it.line.slice() : [{ lat: it.lat, lon: it.lon }];
      if (pts.length > 1 && A.distMi(cur, pts[pts.length - 1]) < A.distMi(cur, pts[0])) pts.reverse();
      tracks.push({ name: "Connector to " + it.name + " (straight line, not a road route)", pts: [{ lat: cur.lat, lon: cur.lon }, pts[0]] });
      if (pts.length > 1) {
        tracks.push({ name: (i + 1) + ". " + it.name + " (OpenStreetMap line)", desc: it.guide ? (it.guide.geoNote || "") : "", pts: pts });
        wpts.push({ lat: pts[0].lat, lon: pts[0].lon, name: "Route " + (i + 1) + " start: " + it.name, sym: "Trail Head", type: "Route" });
        wpts.push({ lat: pts[pts.length - 1].lat, lon: pts[pts.length - 1].lon, name: "Route " + (i + 1) + " end: " + it.name, sym: "Flag, Red", type: "Route" });
      } else {
        wpts.push({ lat: pts[0].lat, lon: pts[0].lon, name: "Route " + (i + 1) + ": " + it.name + " (point only)", desc: "Closest mapped point; no line in this file. " + (it.osm || (it.src && it.src.url) || ""), sym: "Trail Head", type: "Route" });
      }
      cur = pts[pts.length - 1];
    });
    var end = ec || d;
    tracks.push({ name: "Connector to " + (ec ? ec.name : "start") + " (straight line, not a road route)", pts: [{ lat: cur.lat, lon: cur.lon }, { lat: end.lat, lon: end.lon }] });
    if (ec && ec !== sc) wpts.push({ lat: ec.lat, lon: ec.lon, name: "Last night: " + ec.name, sym: "Campground", type: "Camp" });
    var fuel = (S().ess.fuel && S().ess.fuel.items) || [];
    fuel.slice(0, 3).forEach(function (f) { wpts.push({ lat: f.lat, lon: f.lon, name: "Fuel: " + f.name, desc: "From OpenStreetMap, " + A.fmtMi(f.mi) + " from the search center. " + f.osm, sym: "Gas Station", type: "Fuel" }); });
    var xml = TT_GPX.build({ name: "TK Adventure Co. overland route near " + d.display, desc: "Routes: " + items.map(function (x) { return x.name; }).join(", ") + ". Connectors are straight lines.", wpts: wpts, routes: [{ name: "Overland route", pts: wpts.filter(function (w) { return w.type === "Start" || w.type === "Route" || w.type === "Camp"; }) }], tracks: tracks });
    var blob = new Blob([xml], { type: "application/gpx+xml" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "tk-adventures-overland-" + d.display.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".gpx";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-osel],[data-oup],[data-orm],[data-ogpx]"); if (!t) return;
    if (t.dataset.osel) { var i = sel.indexOf(t.dataset.osel); if (i >= 0) sel.splice(i, 1); else sel.push(t.dataset.osel); }
    else if (t.dataset.oup) { var u = Number(t.dataset.oup); if (u > 0) { var x = sel[u]; sel[u] = sel[u - 1]; sel[u - 1] = x; } }
    else if (t.dataset.orm) sel.splice(Number(t.dataset.orm), 1);
    else if (t.dataset.ogpx) { if (window.TT_LIMITS) TT_LIMITS.guard("download", "overland route").then(function (ok) { if (ok) gpx(); }); else gpx(); return; }
    save(); A.renderGroups(); routeBox();
  });
  document.addEventListener("change", function (e) {
    if (e.target.id === "ov-start") { startId = e.target.value; save(); }
    else if (e.target.id === "ov-end") { endId = e.target.value; save(); }
  });
  var campCopy = Object.assign({}, P.campGroup, { label: "Camps along the way", limit: 9 });
  /* Hiking, folded in from the old Hiking page: trails, trailheads and researched hikes. */
  var H = {}; (P.hiking.groups || []).forEach(function (g) { H[g.key] = g; });
  var hikes = Object.assign({}, H.routes, { key: "hikes", label: "Hiking trails", noun: "hiking trails" });
  var trailheads = Object.assign({}, H.trailheads, { key: "trailheads", label: "Trailheads", noun: "trailheads" });
  var hikeCur = Object.assign({}, H.curated, { key: "hikecur", label: "Researched hikes", noun: "researched hikes" });
  routes.noun = "researched routes"; backroads.noun = "backroads"; campCopy.noun = "camps";

  /* Weather, radio and emergency: NOAA Weather Radio, ham and GMRS repeaters, and the Safety step. */
  function radioBox() {
    var box = document.getElementById("act-radio"), d = S().dest;
    if (!box) return;
    if (!d) { box.hidden = true; return; }
    box.hidden = false;
    var wx = "https://forecast.weather.gov/MapClick.php?lat=" + d.lat.toFixed(4) + "&lon=" + d.lon.toFixed(4);
    var safety = window.TT_RADIO ? TT_RADIO.safetyUrl(d, S().radius) : "safety.html";
    var link = document.getElementById("ov-safety-link"); if (link) link.href = safety;
    var head = '<div class="card-head"><h2>Weather, radio and emergency</h2><span class="act-mini">Near ' + esc(d.display) + "</span></div>" +
      '<p class="act-note"><a href="' + esc(wx) + '" target="_blank" rel="noopener">National Weather Service forecast for this spot</a> &middot; <a href="https://www.weather.gov/nwr/outages" target="_blank" rel="noopener">Weather radio outages</a> &middot; <a href="' + esc(safety) + '"><b>Safety and emergency services</b></a></p>';
    if (window.TT_RADIO) TT_RADIO.mount(box, { lat: d.lat, lon: d.lon }, d.display, { head: head });
    else box.innerHTML = head;
  }
  P.overland = {
    id: "overland", essParkLabel: "Parks and trails", curatedNote: "the researched trail guide and camp list",
    combined: { title: "Activities", note: "Routes, backroads, hikes and camps in one place, closest first. The two closest in each are shown; use Show all for the rest, and + to add a route to your GPX." },
    groups: [routes, backroads, hikes, trailheads, hikeCur, campCopy],
    render: function () { routeBox(); radioBox(); }
  };
  A.start(P.overland);
})();
