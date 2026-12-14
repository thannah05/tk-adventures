/* Itinerary builder.
   "Add to itinerary" on trail and campsite result cards (Overland, Off-road, Camping, Planner).
   One itinerary, saved in localStorage and shared across pages. The Itinerary panel lists stops in order,
   lets you reorder or remove them, and exports one continuous routed GPX or KMZ:
   each trail's own OpenStreetMap line, with road routes between stops (js/path-export.js).
   Each stop-to-stop leg is its own track, in order. Straight lines only when routing fails, labelled as such. */
(function () {
  "use strict";
  var KEY = "tk.itinerary.v1";
  var TRAIL_GROUPS = { routes: "trail", backroads: "trail", hikes: "trail", hikecur: "trail", curated: "trail", parks: "trail", trails: "trail" };
  var CAMP_GROUPS = { camps: "camp" };

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function load() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a.filter(function (s) { return s && s.key && isFinite(s.lat) && isFinite(s.lon); }) : []; } catch (e) { return []; }
  }
  function save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* ignore */ } }
  var stops = load();

  /* ---------- finding result cards ---------- */
  function actItem(card) {
    var A = window.TT_ACT; if (!A || !A.state) return null;
    var id = card.getAttribute("data-id"), host = card.closest("[id^='grp-']");
    var gk = host ? host.id.slice(4) : null, res = A.state.results || {};
    var type = gk && (TRAIL_GROUPS[gk] || CAMP_GROUPS[gk]);
    var lists = [];
    if (gk && res[gk]) lists.push([gk, res[gk].items || []]);
    else Object.keys(res).forEach(function (k) { lists.push([k, res[k].items || []]); });
    if (gk && !type) return null;
    for (var i = 0; i < lists.length; i++) {
      var k = lists[i][0], t = TRAIL_GROUPS[k] || CAMP_GROUPS[k];
      if (!t) continue;
      for (var j = 0; j < lists[i][1].length; j++) {
        var it = lists[i][1][j];
        if (String(it.id) === id) return fromAct(it, k, t);
      }
    }
    return null;
  }
  function fromAct(it, group, type) {
    var s = { key: "act:" + group + ":" + it.id, id: String(it.id), name: it.name, kind: it.kind || "", lat: +it.lat, lon: +it.lon, type: type, group: group, page: location.pathname.split("/").pop() || "index.html" };
    if (it.line && it.line.length > 1) s.line = it.line.map(function (p) { return [+p.lat.toFixed(6), +p.lon.toFixed(6)]; });
    if (it.guide && it.guide.geo) s.geo = it.guide.geo;
    if (it.unnamed) s.unnamed = true;
    if (it.osm) s.osm = it.osm;
    return s;
  }
  function plannerTrail(row) {
    var id = row.getAttribute("data-trail"), D = window.TT_DATA || {};
    var tr = (D.TRAILS || []).filter(function (t) { return String(t.id) === id; })[0];
    if (!tr) return null;
    return { key: "ptrail:" + id, id: id, name: tr.name, kind: tr.act === "hiking" ? "Hiking trail" : "Trail", lat: +tr.lat, lon: +tr.lon, type: "trail", trail: id, page: "planner.html" };
  }
  function plannerCamp(card) {
    var id = card.getAttribute("data-camp"), D = window.TT_DATA || {};
    var c = (D.CAMPS || []).filter(function (x) { return String(x.id) === id; })[0];
    if (!c) return null;
    return { key: "pcamp:" + id, id: id, name: c.name, kind: "Camp", lat: +c.lat, lon: +c.lon, type: "camp", page: "planner.html" };
  }
  function guideRow(row) {
    var id = row.getAttribute("data-gt"), G = window.TT_TRAIL_GUIDE;
    var t = G && G.list.filter(function (x) { return String(x.id) === id; })[0];
    if (!t) return null;
    var geo = t.geo && window.TT_TRAIL_GEO && TT_TRAIL_GEO[t.geo];
    var p = geo ? geo.pts[0] : (t.pt ? [t.pt.lat, t.pt.lon] : null);
    if (!p) return null;
    var s = { key: "guide:" + id, id: id, name: t.name, kind: "Trail guide", lat: +p[0], lon: +p[1], type: "trail", page: "planner.html" };
    if (t.geo) s.geo = t.geo;
    return s;
  }
  var CARDS = [
    { sel: "article.act-item[data-id]", get: actItem },
    { sel: ".trail-row[data-trail]", get: plannerTrail },
    { sel: ".camp[data-camp]", get: plannerCamp },
    { sel: ".gt-row[data-gt]", get: guideRow }
  ];
  function indexOf(key) { for (var i = 0; i < stops.length; i++) if (stops[i].key === key) return i; return -1; }

  function decorate() {
    CARDS.forEach(function (c) {
      Array.prototype.forEach.call(document.querySelectorAll(c.sel), function (card) {
        var s = c.get(card);
        var btn = card.querySelector(".itin-add");
        if (!s) { if (btn) btn.remove(); return; }
        if (!btn) {
          btn = document.createElement("button");
          btn.type = "button"; btn.className = "itin-add";
          var body = card.querySelector(".act-item-body") || card;
          body.appendChild(btn);
        }
        if (btn._stopKey !== s.key) { btn._stopKey = s.key; btn._stop = s; }
        else btn._stop = s;
        var i = indexOf(s.key);
        var txt = i >= 0 ? "✓ In itinerary (#" + (i + 1) + ")" : "+ Add to itinerary";
        if (btn.textContent !== txt) btn.textContent = txt;
        btn.classList.toggle("on", i >= 0);
        btn.setAttribute("aria-pressed", String(i >= 0));
        btn.setAttribute("aria-label", (i >= 0 ? "Remove " : "Add ") + s.name + (i >= 0 ? " from" : " to") + " itinerary");
      });
    });
  }

  /* ---------- UI ---------- */
  var fab, panel, open = false;
  function css() {
    var st = document.createElement("style");
    st.textContent = [
      ".itin-add{margin-top:6px;font:inherit;font-size:.82rem;padding:3px 10px;border:1px solid #8a6a2f;border-radius:999px;background:#fff;color:#5a4416;cursor:pointer}",
      ".itin-add.on{background:#f0c44c;border-color:#b8902a;color:#2b2208}",
      ".itin-fab{position:fixed;right:14px;bottom:14px;z-index:1200;font:inherit;font-weight:600;padding:10px 16px;border-radius:999px;border:1px solid #8a6a2f;background:#f0c44c;color:#2b2208;box-shadow:0 3px 10px rgba(0,0,0,.25);cursor:pointer}",
      ".itin-panel{position:fixed;right:0;top:0;bottom:0;width:min(420px,100vw);z-index:1300;background:#fff;color:#222;box-shadow:-4px 0 18px rgba(0,0,0,.25);display:flex;flex-direction:column;font:inherit}",
      ".itin-panel[hidden]{display:none}",
      ".itin-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #ddd}",
      ".itin-head h2{margin:0;font-size:1.15rem}",
      ".itin-body{overflow:auto;padding:10px 16px;flex:1}",
      ".itin-list{list-style:none;margin:0;padding:0}",
      ".itin-list li{display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #eee}",
      ".itin-n{flex:none;width:26px;height:26px;border-radius:50%;background:#3a3a3a;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:.85rem}",
      ".itin-info{flex:1;min-width:0}.itin-info b{display:block}.itin-info small{color:#666}",
      ".itin-ctl{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}",
      ".itin-ctl button{font:inherit;font-size:.8rem;padding:2px 8px;border:1px solid #bbb;border-radius:6px;background:#f7f7f7;cursor:pointer}",
      ".itin-ctl button[disabled]{opacity:.4;cursor:default}",
      ".itin-foot{padding:12px 16px;border-top:1px solid #ddd;display:flex;flex-direction:column;gap:8px}",
      ".itin-foot .row{display:flex;gap:8px;flex-wrap:wrap}",
      ".itin-status{margin:0;font-size:.88rem}",
      ".itin-legs{margin:6px 0 0;padding-left:18px;font-size:.85rem}"
    ].join("\n");
    document.head.appendChild(st);
  }
  function build() {
    fab = document.createElement("button");
    fab.type = "button"; fab.className = "itin-fab"; fab.id = "itin-fab"; fab.setAttribute("aria-controls", "itin-panel");
    panel = document.createElement("aside");
    panel.className = "itin-panel"; panel.id = "itin-panel"; panel.hidden = true;
    panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Itinerary");
    document.body.appendChild(fab); document.body.appendChild(panel);
    fab.addEventListener("click", function () { setOpen(!open); });
    panel.addEventListener("click", onPanelClick);
  }
  function setOpen(v) { open = v; panel.hidden = !v; fab.setAttribute("aria-expanded", String(v)); renderPanel(); if (v) panel.querySelector("button").focus(); }
  function renderFab() { fab.textContent = "Itinerary (" + stops.length + ")"; }

  var statusMsg = "", legsHtml = "";
  function renderPanel() {
    renderFab();
    if (!panel || panel.hidden) return;
    var h = '<div class="itin-head"><h2>Itinerary</h2><button type="button" class="itin-close" data-itin-close="1" aria-label="Close itinerary">✕</button></div><div class="itin-body">';
    if (!stops.length) h += '<p>No stops yet. Use <b>+ Add to itinerary</b> on trail and campsite results on the Overland, Off-road, Camping and Planner pages.</p>';
    else {
      h += '<p class="itin-status">Stops in driving order. The export follows each trail\'s OpenStreetMap line and uses road routes between stops.</p><ol class="itin-list">';
      stops.forEach(function (s, i) {
        h += '<li data-itin-i="' + i + '"><span class="itin-n">' + (i + 1) + '</span><div class="itin-info"><b>' + esc(s.name) + '</b><small>' + esc(s.type === "camp" ? "Campsite" : "Trail") + (s.kind ? " · " + esc(s.kind) : "") + (hasLineHint(s) ? " · mapped line" : "") + '</small></div>' +
          '<div class="itin-ctl"><button type="button" data-itin-up="' + i + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move ' + esc(s.name) + ' up">Up</button>' +
          '<button type="button" data-itin-down="' + i + '"' + (i === stops.length - 1 ? " disabled" : "") + ' aria-label="Move ' + esc(s.name) + ' down">Down</button>' +
          '<button type="button" data-itin-rm="' + i + '" aria-label="Remove ' + esc(s.name) + '">Remove</button></div></li>';
      });
      h += "</ol>";
    }
    h += '</div><div class="itin-foot"><div class="row"><button type="button" class="btn gold" data-itin-exp="gpx"' + (stops.length ? "" : " disabled") + '>Export itinerary GPX</button>' +
      '<button type="button" class="btn alt" data-itin-exp="kmz"' + (stops.length ? "" : " disabled") + '>Export itinerary KMZ</button>' +
      (stops.length ? '<button type="button" class="btn alt" data-itin-clear="1">Clear</button>' : "") + "</div>" +
      '<p class="itin-status" id="itin-status" role="status">' + esc(statusMsg) + "</p>" + legsHtml + '<p class="gpx-quota" data-gpx-quota></p></div>';
    panel.innerHTML = h;
    if (window.TT_LIMITS && TT_LIMITS.paint) TT_LIMITS.paint();
  }
  function hasLineHint(s) { return !!(s.line || s.geo || s.trail || (s.type === "trail" && /^[wr]\d+$/.test(s.id))); }

  function move(i, j) { if (j < 0 || j >= stops.length) return; var x = stops[i]; stops[i] = stops[j]; stops[j] = x; changed(); }
  function changed() { save(stops); legsHtml = ""; statusMsg = ""; renderPanel(); decorate(); }
  function onPanelClick(e) {
    var t = e.target.closest("button"); if (!t) return;
    var d = t.dataset;
    if (d.itinClose) { setOpen(false); fab.focus(); }
    else if (d.itinUp != null) move(+d.itinUp, +d.itinUp - 1);
    else if (d.itinDown != null) move(+d.itinDown, +d.itinDown + 1);
    else if (d.itinRm != null) { stops.splice(+d.itinRm, 1); changed(); }
    else if (d.itinClear) { stops = []; changed(); }
    else if (d.itinExp) {
      var kind = d.itinExp;
      if (window.TT_LIMITS) TT_LIMITS.guard("download", "itinerary " + kind).then(function (ok) { if (ok) exportItin(kind); });
      else exportItin(kind);
    }
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".itin-add"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var s = b._stop; if (!s) return;
    var i = indexOf(s.key);
    if (i >= 0) stops.splice(i, 1); else stops.push(JSON.parse(JSON.stringify(s)));
    changed();
  }, true);
  window.addEventListener("storage", function (e) { if (e.key === KEY) { stops = load(); renderPanel(); decorate(); } });

  /* ---------- export ---------- */
  function geoLine(key) {
    var g = key && window.TT_TRAIL_GEO && TT_TRAIL_GEO[key];
    return g && g.pts && g.pts.length > 1 ? [g.pts.map(function (p) { return { lat: p[0], lon: p[1] }; })] : null;
  }
  function pathsFor(s) {
    var P = window.TT_PATH;
    if (s.type !== "trail") return Promise.resolve(null);
    if (s.line && s.line.length > 1) return Promise.resolve([s.line.map(function (p) { return { lat: p[0], lon: p[1] }; })]);
    var g = geoLine(s.geo); if (g) return Promise.resolve(g);
    if (s.trail || s.page === "planner.html") {
      var st = P.storedLine({ id: s.id, trail: s.trail, title: s.name });
      if (st) return Promise.resolve([st]);
    }
    if (/^[wr]\d+$/.test(s.id)) return P.osmPaths({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, unnamed: s.unnamed }).then(function (p) {
      if (p && p.length) return p;
      return P.namedPaths(s.unnamed ? "" : s.name, s.lat, s.lon);
    });
    return P.namedPaths(s.name, s.lat, s.lon);
  }
  function buildSpec() {
    var P = window.TT_PATH, list = stops.slice();
    var wpts = [], tracks = [], stats = { straight: 0, missing: [] }, cur = null, legNo = 0;
    var pending = [];
    function flush() {
      pending.forEach(function (t) { legNo++; t.name = "Leg " + legNo + ": " + t.name; tracks.push(t); });
      pending = [];
    }
    function road(to, label) {
      if (!cur) return Promise.resolve();
      var from = cur;
      if (P.distKm(from, to) < 0.03) { cur = to; return Promise.resolve(); }
      return P.leg(from, to).then(function (r) {
        if (!r.routed) stats.straight++;
        /* Start and end exactly at the stops, even when the router snaps to a road a little way off. */
        var pts = r.pts.slice();
        /* If the router snapped to a road more than 0.5 km from a stop, join it with a short labelled straight line. */
        var gapA = P.distKm(pts[0], from) > 0.5, gapB = P.distKm(pts[pts.length - 1], to) > 0.5;
        if (gapA) pending.push({ name: "from " + "the previous stop to the road (straight line: stop is off the routed road)", desc: "Short straight line from the stop to the nearest road the router used.", pts: [{ lat: from.lat, lon: from.lon }, pts[0]] });
        pending.push({ name: label + (r.routed ? " (road route)" : " (straight line: routing unavailable)"),
          desc: r.routed ? "Road route from " + r.src + " routing along OpenStreetMap roads and tracks." : r.note, pts: pts });
        if (gapB) pending.push({ name: "from the road to " + label.replace(/^to /, "") + " (straight line: stop is off the routed road)", desc: "Short straight line from the nearest road the router used to the stop.", pts: [pts[pts.length - 1], { lat: to.lat, lon: to.lon }] });
        cur = to;
      });
    }
    var seq = Promise.resolve();
    list.forEach(function (s, i) {
      seq = seq.then(function () { return pathsFor(s); }).catch(function () { return null; }).then(function (paths) {
        paths = (paths || []).filter(function (p) { return p && p.length > 1; });
        var n = i + 1;
        if (!paths.length) {
          var pt = { lat: s.lat, lon: s.lon };
          if (s.type === "trail") stats.missing.push(s.name);
          return road(pt, "to stop " + n + ", " + s.name).then(function () {
            wpts.push({ lat: pt.lat, lon: pt.lon, name: n + ". " + s.name, desc: (s.type === "camp" ? "Campsite." : "Trail stop. No mapped trail line was found, so this stop is a point.") + (s.osm ? " " + s.osm : ""), sym: s.type === "camp" ? "Campground" : "Trail Head", type: s.type === "camp" ? "Camp" : "Trail" });
            cur = pt;
            flush();
          });
        }
        var pieces = P.chain(paths, cur || paths[0][0]);
        return road(pieces[0][0], "to stop " + n + ", " + s.name).then(function () {
          var inner = Promise.resolve(), prev = null, part = 0;
          pieces.forEach(function (pc) {
            inner = inner.then(function () {
              var link = Promise.resolve();
              if (prev && P.distKm(prev, pc[0]) >= 0.03) { cur = prev; link = road(pc[0], "between mapped pieces of " + s.name); }
              return link.then(function () {
                part++;
                pending.push({ name: "stop " + n + ", " + s.name + " (OpenStreetMap trail line" + (pieces.length > 1 ? ", part " + part : "") + ")", desc: "Trail line from OpenStreetMap.", pts: pc });
                prev = pc[pc.length - 1];
              });
            });
          });
          return inner.then(function () {
            var a = pieces[0][0], lp = pieces[pieces.length - 1], b = lp[lp.length - 1];
            wpts.push({ lat: a.lat, lon: a.lon, name: n + ". " + s.name + " (start)", sym: "Trail Head", type: "Trail" });
            wpts.push({ lat: b.lat, lon: b.lon, name: n + ". " + s.name + " (end)", sym: "Flag, Red", type: "Trail" });
            cur = { lat: b.lat, lon: b.lon };
            flush();
          });
        });
      });
    });
    return seq.then(function () {
      var desc = "Itinerary: " + list.map(function (s, i) { return (i + 1) + ". " + s.name; }).join("; ") + ". Each leg is a separate track, in order. Trails follow their OpenStreetMap lines; legs between stops follow road routing." +
        (stats.straight ? " " + stats.straight + " leg(s) are straight lines because road routing was unavailable." : "") +
        (stats.missing.length ? " No mapped line was found for: " + stats.missing.join(", ") + "." : "");
      return { spec: { name: "TK Adventure Co. itinerary", desc: desc, wpts: wpts, routes: [], tracks: tracks }, stats: stats };
    });
  }
  function saveBlob(blob, filename) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function exportItin(kind) {
    if (!stops.length) return;
    if (!window.TT_PATH) { statusMsg = "The route export code did not load. Reload the page and try again."; renderPanel(); return; }
    statusMsg = "Building your " + kind.toUpperCase() + ": following roads and trails…"; legsHtml = ""; renderPanel();
    buildSpec().then(function (r) {
      var fn = "tk-adventures-itinerary." + kind;
      if (kind === "kmz") saveBlob(TT_PATH.kmzBlob(TT_PATH.kml(r.spec)), fn);
      else saveBlob(new Blob([TT_GPX.build(r.spec)], { type: "application/gpx+xml" }), fn);
      statusMsg = "Downloaded " + fn + ". " + TT_PATH.summary(r.stats) + (r.stats.missing.length ? " No mapped line found for: " + r.stats.missing.join(", ") + " (shown as a point)." : "");
      legsHtml = '<ol class="itin-legs">' + r.spec.tracks.map(function (t) { var n = (t.segs ? [].concat.apply([], t.segs) : t.pts).length; return "<li>" + esc(t.name) + " · " + n + " points</li>"; }).join("") + "</ol>";
      renderPanel();
    }).catch(function (e) { statusMsg = "Could not build the " + kind.toUpperCase() + ": " + (e && e.message || e); renderPanel(); });
  }

  function init() {
    css(); build(); renderFab();
    decorate();
    var pending = false;
    new MutationObserver(function () {
      if (pending) return; pending = true;
      setTimeout(function () { pending = false; decorate(); }, 150);
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && open) { setOpen(false); fab.focus(); } });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.TT_ITIN = { stops: function () { return stops.slice(); }, buildSpec: buildSpec };
})();
