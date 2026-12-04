/* TK Adventures beta app. Static, no backend. Sample data for Ouray, CO. */
(function () {
  "use strict";
  var D = window.TT_DATA, G = window.TT_GPX;
  var $ = function (id) { return document.getElementById(id); };
  function setSum(id, text) { var n = $(id); if (n) n.textContent = text; }
  function nameList(arr, n) {
    var names = arr.slice(0, n).map(function (x) { return x.name.split("&")[0].trim(); });
    return names.join(", ") + (arr.length > n ? "…" : "");
  }

  var MODES = {
    jeep: { label: "Trails and Crawling", fileSlug: "trails-and-crawling", note: "Builds a route from your hotel or camp to the trailheads, for areas with no cell service such as Engineer Pass and Cinnamon Pass." },
    overland: { label: "Overland", fileSlug: "overland", note: "Adds quick stops (fuel, water, food, air-up, trash) and dispersed camping spots along the route, on the map and in your GPX." }
  };
  var LENGTHS = {
    weekend: { label: "Weekend", unit: "Day", count: 2, text: "2 days" },
    week: { label: "Week", unit: "Day", count: 7, text: "7 days" },
    year: { label: "Year", unit: "Month", count: 12, text: "12 months" }
  };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var ACT_LABEL = {};
  D.ACTIVITIES.forEach(function (a) { ACT_LABEL[a.id] = a.label; });

  var state = {
    dest: "Ouray, CO",
    acts: { offroad: true, hiking: true, fishing: false, scenic: true, photo: false },
    length: "weekend",
    mode: "jeep",
    fileMode: "single",
    start: "auto"
  };

  /* ---------- derived data ---------- */
  function enabledActs() { return D.ACTIVITIES.filter(function (a) { return state.acts[a.id]; }).map(function (a) { return a.id; }); }

  function rankLodging() {
    var acts = enabledActs();
    var max = Math.max(1, acts.length * 4);
    var scored = D.LODGING.map(function (l, idx) {
      var s = 0, matches = [];
      acts.forEach(function (a) {
        s += l.w[a];
        if (l.w[a] >= 3) matches.push(a);
      });
      var bonus = 0;
      if (state.length === "weekend" && l.tags.indexOf("Hot springs on-site") > -1) bonus = 1;
      if (state.length !== "weekend" && l.ext) bonus = 2;
      return { l: l, score: s + bonus, pct: Math.min(99, Math.round((s / max) * 100) + (bonus ? 4 : 0)), matches: matches, idx: idx };
    });
    scored.sort(function (a, b) { return b.score - a.score || a.idx - b.idx; });
    return scored;
  }

  function inSeason(item, month) { return month >= item.months[0] && month <= item.months[1]; }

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
          if (it) day.slots.push({ when: "Highlight " + (s + 1), item: it });
        }
        if (!day.slots.length) day.closed = acts.length ? "Nothing on your list is in season this month. Most high passes close Oct to Jun." : "";
      } else {
        day.label = state.length === "weekend" ? (d === 0 ? "Day 1 · Sat" : "Day 2 · Sun") : "Day " + (d + 1);
        var m1 = pick(8), m2 = pick(8);
        if (m1) day.slots.push({ when: "Morning", item: m1 });
        if (m2) day.slots.push({ when: "Afternoon", item: m2 });
        var evenDay = d % 2 === 0;
        var idx = Math.floor(d / 2);
        if (evenDay) {
          var r = D.RESTAURANTS[idx % D.RESTAURANTS.length];
          day.slots.push({ when: "Dinner", item: { id: r.id, act: "dining", title: r.name, desc: r.kind + ". " + r.note + ".", lat: r.lat, lon: r.lon } });
        } else {
          var b = D.BREWERIES[idx % D.BREWERIES.length];
          day.slots.push({ when: "Brewery stop", item: { id: b.id, act: "dining", title: b.name, desc: b.town + ". " + b.note + ".", lat: b.lat, lon: b.lon } });
        }
      }
      days.push(day);
    }
    return days;
  }

  function startPoint(ranked) {
    if (state.start !== "auto") {
      var all = D.LODGING.concat(D.CAMPS);
      for (var i = 0; i < all.length; i++) if (all[i].id === state.start) return all[i];
    }
    return ranked[0].l;
  }

  function miFromOuray(p) { return G.distKm(D.OURAY, p) * 0.621371; }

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
    $("hero-title").textContent = (state.length === "weekend" ? "A weekend" : state.length === "week" ? "A week" : "A year") + " in Ouray";
  }

  function renderDining() {
    $("restaurants").innerHTML = D.RESTAURANTS.map(function (r, i) {
      return '<div class="row"><span class="num">' + (i + 1) + '</span><div><div class="place">' + r.name + '</div><div class="meta">' + r.kind + " &middot; " + r.note + '</div></div><span class="score">&#9733; ' + r.rating.toFixed(1) + "</span></div>";
    }).join("");
    $("breweries").innerHTML = D.BREWERIES.map(function (b, i) {
      return '<div class="row"><span class="num">' + (i + 1) + '</span><div><div class="place">' + b.name + '</div><div class="meta">' + b.town + " &middot; " + b.note + '</div></div><span class="score">&#9733; ' + b.rating.toFixed(1) + "</span></div>";
    }).join("");
    setSum("eat-sum", "Top " + D.RESTAURANTS.length + " · " + nameList(D.RESTAURANTS, 2));
    setSum("brew-sum", D.BREWERIES.length + " picks · " + nameList(D.BREWERIES, 2));
  }

  function tagClass(t) {
    if (/hot springs/i.test(t)) return "tag hot";
    return "tag trail";
  }

  function renderStay(ranked) {
    var acts = enabledActs();
    var best = ranked[0] && ranked[0].l ? ranked[0].l.name.split("&")[0].trim() : "your stay";
    setSum("stay-sum", acts.length ? "Best fit · " + best : "Pick activities to rank stays");
    var show = ranked.slice(0, 4);
    $("stay").innerHTML = show.map(function (r, i) {
      var l = r.l;
      var tags = l.tags.map(function (t) { return '<span class="' + tagClass(t) + '">' + t + "</span>"; }).join("");
      var matches = r.matches.map(function (a) { return '<span class="tag match">Fits ' + ACT_LABEL[a] + "</span>"; }).join("");
      var why = acts.length ? "" : "No activities selected, showing default order.";
      return '<div class="lodge' + (i === 0 ? " best" : "") + '" data-lodge="' + l.id + '"><div class="top-row"><div class="place">' + l.name + '</div><span class="rank">' + (i === 0 ? "Best fit " : "#" + (i + 1) + " ") + (acts.length ? r.pct + "%" : "") + '</span></div>' +
        '<div class="why">' + l.area + " &middot; " + l.price + (why ? " &middot; " + why : "") + '</div><div class="tags">' + tags + matches + "</div></div>";
    }).join("");
  }

  function trailRow(tr, sec) {
    var n = getComments(tr.id).length;
    return '<div class="trail-row' + (sec ? " sec" : "") + '" tabindex="0" role="button" data-trail="' + tr.id + '" aria-label="' + tr.name + ", details and comments" + '"><div><div class="place">' + tr.name + '<span class="ccount">' + n + " comment" + (n === 1 ? "" : "s") + '</span></div><div class="meta">' + tr.note + " &middot; " + tr.elev + " &middot; " + Math.round(miFromOuray(tr)) + ' mi from Ouray</div></div><span class="diff">' + tr.diff + '</span><span class="status ' + (tr.earned ? "earned" : "open") + '">' + (tr.earned ? "Earned" : "Open") + "</span></div>";
  }

  function renderTrails() {
    var on = state.acts.offroad;
    var box = $("trails");
    var earned = D.HEADLINE.filter(function (t) { return t.earned; }).length;
    $("chip-earned").textContent = earned + " of " + D.HEADLINE.length + " badges earned";
    $("snap-prog-text").textContent = earned + " of " + D.HEADLINE.length + " earned";
    $("snap-bar").style.width = Math.round(earned / D.HEADLINE.length * 100) + "%";
    if (!on) {
      box.innerHTML = '<div class="empty">Turn on <b>Off-road trails</b> to see badge trails and pins on the map.</div>';
      setSum("trails-sum", "Off-road trails is off");
      return;
    }
    setSum("trails-sum", D.HEADLINE.length + " headline trails · " + earned + " of " + D.HEADLINE.length + " earned");
    var sec = D.TRAILS.filter(function (t) { return !t.headline; });
    box.innerHTML = D.HEADLINE.map(function (t) { return trailRow(t, false); }).join("") +
      '<div class="sec-h">Also nearby</div>' + sec.map(function (t) { return trailRow(t, true); }).join("");
  }

  function renderAlert() {
    var n = D.HEADLINE.filter(function (t) { return !t.earned && miFromOuray(t) <= 20; }).length;
    $("alert-text").textContent = state.acts.offroad ? n + " unearned badge" + (n === 1 ? "" : "s") + " within 20 mi" : "Off-road trails is off";
  }

  function itemTag(it) {
    if (it.act === "dining") return "Dining";
    return ACT_LABEL[it.act];
  }

  function renderPlan(days) {
    var len = LENGTHS[state.length];
    var stops = 0;
    days.forEach(function (d) { stops += d.slots.length; });
    setSum("plan-sum", len.label + " plan · " + len.text + " · " + stops + " stops");
    $("snap-trip").textContent = len.text;
    $("snap-stops").textContent = stops;
    if (!enabledActs().length) {
      $("plan").innerHTML = '<div class="empty">Turn on at least one activity on the left and your ' + len.label.toLowerCase() + " plan builds here.</div>";
      return;
    }
    $("plan").innerHTML = days.map(function (d) {
      var body = d.slots.length ? d.slots.map(function (s) {
        return '<div class="slot"><div class="when">' + s.when + "<i>" + itemTag(s.item) + "</i></div><b>" + s.item.title + "</b><p>" + s.item.desc + "</p></div>";
      }).join("") : '<p class="closed">' + (d.closed || "") + "</p>";
      return '<div class="day"><h3>' + d.label + "<small>" + d.slots.length + " stop" + (d.slots.length === 1 ? "" : "s") + "</small></h3>" + body + "</div>";
    }).join("");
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
    var on = state.mode === "overland";
    card.hidden = !on;
    if (!on) return;
    var nStops = D.QUICKSTOPS.length + D.CAMPS.length;
    setSum("overland-sum", nStops + " stops · fuel, water, camps, and more");
    var groups = ["fuel", "water", "food", "air", "trash"];
    var h = groups.map(function (g) {
      var items = D.QUICKSTOPS.filter(function (q) { return q.type === g; });
      return '<div class="ov-group"><h3><span class="qs-sm" style="background:' + QS_COLOR[g] + '">' + qsSvg(g, 12) + "</span>" + D.TYPE_LABEL[g] + "</h3>" + items.map(function (q) {
        return '<div class="ov-item" tabindex="0" role="button" data-poi="' + q.id + '"><div><b>' + q.name + "</b><span>" + q.note + " &middot; " + Math.round(miFromOuray(q)) + " mi from Ouray</span></div></div>";
      }).join("") + "</div>";
    }).join("");
    h += '<div class="ov-group"><h3><span class="qs-sm" style="background:' + QS_COLOR.camp + '">' + qsSvg("camp", 12) + "</span>" + D.TYPE_LABEL.camp + "</h3>" + D.CAMPS.map(function (q) {
      return '<div class="ov-item" tabindex="0" role="button" data-poi="' + q.id + '"><div><b>' + q.name + "</b><span>" + q.note + " &middot; " + Math.round(miFromOuray(q)) + " mi from Ouray</span></div></div>";
    }).join("") + "</div>";
    $("overland").innerHTML = h;
  }

  /* ---------- map ---------- */
  var map, layers = {}, markerById = {};
  function pinIcon(earned, secondary) {
    var fill = earned ? "#d4a017" : "#fffaf2";
    var stroke = earned ? "#7a5a0c" : "#b8860b";
    var inner = earned ? '<circle cx="16" cy="15" r="10" fill="#f0c44c"/><path d="M10.6 15.2l3.6 3.7 7.2-8" fill="none" stroke="#3a2c08" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
      : '<circle cx="16" cy="15" r="9" fill="none" stroke="#d4a017" stroke-width="2.2"/>';
    var w = secondary ? 22 : 32, h = secondary ? 29 : 42;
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

  function trailPopup(t) {
    var n = getComments(t.id).length;
    return '<div class="pop"><h3>' + t.name + '</h3><div class="sub">' + t.elev + " &middot; " + t.diff + (t.headline ? "" : " &middot; secondary trail") + '</div><span class="st ' + (t.earned ? "earned" : "open") + '">' + (t.earned ? "Badge earned" : "Not yet earned") + "</span><p>" + t.note + "." + (t.earned ? " Earned " + t.earnedOn + " (sample)." : "") + (t.noCell ? " No cell service on much of this route." : "") + '</p><p><i>Approximate location, sample data.</i></p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments (' + n + ")</button></div>";
  }
  function poiPopup(q) {
    return '<div class="pop"><h3>' + q.name + '</h3><div class="sub">' + D.TYPE_LABEL[q.type] + "</div><p>" + q.note + "</p><p><i>Sample location, not a recommendation.</i></p></div>";
  }

  function initMap() {
    map = L.map("map", { scrollWheelZoom: false, zoomControl: true }).setView([D.OURAY.lat, D.OURAY.lon], 11);
    var osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
    var topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, subdomains: "abc", attribution: 'Map data &copy; OpenStreetMap contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' });
    osm.addTo(map);
    L.control.layers({ "Street (OpenStreetMap)": osm, "Topo (OpenTopoMap)": topo }, null, { position: "topright" }).addTo(map);
    map.on("click", function () { map.scrollWheelZoom.enable(); });
    map.on("mouseout", function () { map.scrollWheelZoom.disable(); });

    layers.badges = L.layerGroup();
    D.TRAILS.forEach(function (t) {
      var m = L.marker([t.lat, t.lon], { icon: pinIcon(t.earned, !t.headline), title: t.name + (t.earned ? " (earned)" : " (not yet earned)"), alt: t.name, zIndexOffset: t.headline ? 500 : 0 }).bindPopup(trailPopup(t));
      m.trailId = t.id;
      markerById["trail-" + t.id] = m;
      layers.badges.addLayer(m);
    });
    layers.quick = L.layerGroup();
    D.QUICKSTOPS.forEach(function (q) {
      var m = L.marker([q.lat, q.lon], { icon: qsIcon(q.type), title: q.name }).bindPopup(poiPopup(q));
      markerById[q.id] = m; layers.quick.addLayer(m);
    });
    layers.camps = L.layerGroup();
    D.CAMPS.forEach(function (q) {
      var m = L.marker([q.lat, q.lon], { icon: qsIcon("camp", 28), title: q.name }).bindPopup(poiPopup(q));
      markerById[q.id] = m; layers.camps.addLayer(m);
    });
    layers.route = L.layerGroup().addTo(map);

    var b = L.latLngBounds(D.HEADLINE.map(function (t) { return [t.lat, t.lon]; }));
    b.extend([D.OURAY.lat, D.OURAY.lon]);
    map.fitBounds(b, { padding: [40, 40] });
  }

  function setLayer(g, on) {
    if (on && !map.hasLayer(g)) g.addTo(map);
    if (!on && map.hasLayer(g)) map.removeLayer(g);
  }

  function renderLegend() {
    var pin = function (earned) {
      return earned ? '<svg width="14" height="18" viewBox="0 0 32 42"><path d="M16 40C16 40 30 24 30 14.5A14 14 0 1 0 2 14.5C2 24 16 40 16 40Z" fill="#d4a017"/><path d="M10.6 15.2l3.6 3.7 7.2-8" fill="none" stroke="#3a2c08" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg width="14" height="18" viewBox="0 0 32 42"><path d="M16 40C16 40 30 24 30 14.5A14 14 0 1 0 2 14.5C2 24 16 40 16 40Z" fill="#fffaf2" stroke="#d4a017" stroke-width="3.4"/></svg>';
    };
    var h = '<span class="leg">' + pin(true) + "Earned</span><span class=\"leg\">" + pin(false) + "Open, not yet earned</span>";
    h += '<span class="leg" style="opacity:.85">Smaller pins: other nearby trails</span>';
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
    setLayer(layers.badges, state.acts.offroad);
    setLayer(layers.quick, state.mode === "overland");
    setLayer(layers.camps, state.mode === "overland");
    var note = $("map-note");
    if (!state.acts.offroad) { note.hidden = false; note.textContent = "Off-road trails is off, so badge pins are hidden."; } else { note.hidden = true; }
    layers.route.clearLayers();
    var all = [];
    days.forEach(function (d) {
      var pts = dayPoints(d, base);
      if (pts.length < 2) return;
      var tr = G.trackThrough(pts);
      all = all.concat(tr);
      L.polyline(tr.map(function (p) { return [p.lat, p.lon]; }), { color: "#e0793e", weight: 3, opacity: 0.85, dashArray: "7 6" }).addTo(layers.route);
    });
    L.marker([base.lat, base.lon], { icon: baseIcon(), title: "Start: " + base.name }).bindPopup('<div class="pop"><h3>' + base.name + '</h3><div class="sub">Route start (sample)</div></div>').addTo(layers.route);
  }

  /* ---------- GPX composition ---------- */
  function poiNear(points, radiusKm) {
    var out = [];
    D.QUICKSTOPS.concat(D.CAMPS).forEach(function (q) {
      var min = Infinity;
      points.forEach(function (p) { min = Math.min(min, G.distKm(p, q)); });
      q._d = min;
    });
    var all = D.QUICKSTOPS.concat(D.CAMPS);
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
  var SYM = { fuel: "Gas Station", water: "Drinking Water", food: "Restaurant", air: "Flag, Blue", trash: "Flag, Red", camp: "Campground" };

  function composeDayData(day, dayIdx, base, prefix) {
    var pts = dayPoints(day, base);
    var wpts = [], routes = [], tracks = [];
    var label = day.label;
    wpts.push({ lat: base.lat, lon: base.lon, name: prefix + "Start: " + base.name, desc: "Start point (sample). " + (state.mode === "jeep" ? "Save offline maps before leaving cell service." : ""), sym: "Lodging", type: "Start" });
    day.slots.forEach(function (s) {
      var it = s.item;
      var tr = it.trail ? D.TRAILS.filter(function (t) { return t.id === it.trail; })[0] : null;
      var desc = it.desc + " (sample, approximate)";
      if (state.mode === "jeep" && tr && tr.noCell) desc = "NO CELL SERVICE likely. Carry offline maps. " + desc;
      wpts.push({ lat: it.lat, lon: it.lon, name: prefix + s.when + ": " + it.title, desc: desc, sym: it.act === "dining" ? "Restaurant" : it.act === "offroad" ? "Summit" : "Scenic Area", type: it.act === "dining" ? "Dining" : "Trailhead" });
    });
    var track = G.trackThrough(pts);
    if (state.mode === "jeep" && pts.length > 1) {
      routes.push({ name: label + " offline route", desc: "Hotel/camp to trailheads, approximate turn points. " + G.SAFETY, pts: pts });
    }
    tracks.push({ name: label + " track", desc: "Approximate sample track. " + G.SAFETY, pts: track });
    var extra = [];
    if (state.mode === "overland") extra = poiNear(pts.concat(track.filter(function (_, i) { return i % 5 === 0; })), 12);
    return { wpts: wpts, routes: routes, tracks: tracks, extra: extra, km: G.trackKm(track) };
  }

  function poiWpt(q, prefix) {
    return { lat: q.lat, lon: q.lon, name: prefix + D.TYPE_LABEL[q.type] + ": " + q.name, desc: q.note + ". Sample data, verify before relying on it.", sym: SYM[q.type], type: q.type === "camp" ? "Dispersed camping" : "Quick stop" };
  }

  function composeFiles(days, base) {
    var slug = "tk-adventures-ouray-" + state.length + "-" + (MODES[state.mode].fileSlug || state.mode);
    var modeDesc = MODES[state.mode].label + ". Start: " + base.name + ".";
    var parts = days.map(function (d, i) { return composeDayData(d, i, base, state.fileMode === "single" ? "D" + (i + 1) + " " : ""); });
    var files = [];
    if (state.fileMode === "single") {
      var wpts = [], routes = [], tracks = [], seen = {};
      var km = 0;
      parts.forEach(function (p) {
        wpts = wpts.concat(p.wpts); routes = routes.concat(p.routes); tracks = tracks.concat(p.tracks); km += p.km;
        p.extra.forEach(function (q) { if (!seen[q.id]) { seen[q.id] = 1; wpts.push(poiWpt(q, "")); } });
      });
      files.push({ filename: slug + ".gpx", label: "All " + days.length + " " + (state.length === "year" ? "months" : "days"), wpts: wpts.length, km: km, xml: G.build({ name: "TK Adventures " + LENGTHS[state.length].label + ", Ouray CO", desc: modeDesc + " Sample data.", wpts: wpts, routes: routes, tracks: tracks }) });
    } else {
      parts.forEach(function (p, i) {
        var w = p.wpts.slice();
        p.extra.forEach(function (q) { w.push(poiWpt(q, "")); });
        var tag = state.length === "year" ? MONTHS[i].toLowerCase() : "day" + (i + 1);
        files.push({ filename: slug + "-" + tag + ".gpx", label: days[i].label, wpts: w.length, km: p.km, xml: G.build({ name: "TK Adventures " + days[i].label + ", Ouray CO", desc: modeDesc + " Sample data.", wpts: w, routes: p.routes, tracks: p.tracks }) });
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
  function status(msg) { $("gpx-status").textContent = msg; }

  function renderGpx(days, base) {
    $("gpx-mode-label").textContent = MODES[state.mode].label;
    $("gpx-explain").textContent = MODES[state.mode].note + " Change mode in the sidebar.";
    // start select
    var sel = $("start-sel");
    var opts = '<option value="auto">Auto: best-fit stay (' + escapeHtml(rankLodging()[0].l.name) + ")</option><optgroup label=\"Lodging\">" +
      D.LODGING.map(function (l) { return '<option value="' + l.id + '">' + escapeHtml(l.name) + "</option>"; }).join("") + "</optgroup><optgroup label=\"Camp\">" +
      D.CAMPS.map(function (c) { return '<option value="' + c.id + '">' + escapeHtml(c.name) + "</option>"; }).join("") + "</optgroup>";
    sel.innerHTML = opts;
    sel.value = state.start;
    var c = composeFiles(days, base);
    current = c;
    var totalW = 0, totalKm = 0;
    c.files.forEach(function (f) { totalW += f.wpts; totalKm += f.km; });
    $("gpx-stats").innerHTML = '<span class="stat-chip">' + c.files.length + (c.files.length === 1 ? " file" : " files") + '</span><span class="stat-chip">' + totalW + ' waypoints</span><span class="stat-chip">~' + Math.round(totalKm * 0.621371) + ' mi sample track</span><span class="stat-chip">GPX 1.1</span>';
    var enabled = enabledActs().length > 0;
    var act = $("gpx-actions");
    if (!enabled) { act.innerHTML = '<div class="empty">Turn on an activity to build a route.</div>'; return; }
    if (state.fileMode === "single") {
      act.innerHTML = '<button type="button" class="btn gold" data-dl="single">Download GPX (' + c.files[0].label.toLowerCase() + ")</button>";
    } else {
      act.innerHTML = '<button type="button" class="btn gold" data-dl="zip">Download all ' + c.files.length + " as ZIP</button>" +
        c.files.map(function (f, i) { return '<button type="button" class="btn alt" data-dl="' + i + '">' + escapeHtml(f.label) + " .gpx</button>"; }).join("");
    }
  }
  function escapeHtml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  function onDownload(which) {
    var files = current.files;
    if (which === "single") {
      download(new Blob([files[0].xml], { type: "application/gpx+xml" }), files[0].filename);
      status("Downloaded " + files[0].filename + ". Sample route, not for navigation.");
    } else if (which === "zip") {
      if (typeof JSZip === "undefined") { status("ZIP library did not load. Use the individual day buttons."); return; }
      var zip = new JSZip();
      files.forEach(function (f) { zip.file(f.filename, f.xml); });
      zip.generateAsync({ type: "blob" }).then(function (b) {
        download(b, current.slug + "-files.zip");
        status("Downloaded " + current.slug + "-files.zip (" + files.length + " GPX files). Sample routes, not for navigation.");
      });
    } else {
      var f = files[Number(which)];
      if (!f) return;
      download(new Blob([f.xml], { type: "application/gpx+xml" }), f.filename);
      status("Downloaded " + f.filename + ". Sample route, not for navigation.");
    }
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
    var seeded = (D.COMMENTS[trailId] || []).map(function (c, i) { return { id: "s-" + trailId + "-" + i, name: c.name, date: c.date, skill: c.skill, text: c.text, sample: true }; });
    var mine = (localComments[trailId] || []).slice().reverse().map(function (c) { return { id: c.id, name: c.name, date: c.date, skill: c.skill, text: c.text, sample: false }; });
    return mine.concat(seeded).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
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
    $("m-kicker").textContent = t.headline ? "Headline Badge of Honor trail" : "Nearby trail (secondary)";
    $("m-title").textContent = t.name;
    $("m-blurb").textContent = t.blurb + " (Sample description, approximate.)";
    $("m-chips").innerHTML = '<span class="m-chip ' + (t.earned ? "earned" : "open") + '">' + (t.earned ? "Badge earned " + t.earnedOn + " (sample)" : "Not yet earned") + '</span><span class="m-chip">' + t.elev + '</span><span class="m-chip">' + t.diff + '</span><span class="m-chip">Season: ' + t.season + '</span><span class="m-chip">' + (t.noCell ? "No cell service" : "Some cell service") + '</span><span class="m-chip">' + Math.round(miFromOuray(t)) + " mi from Ouray</span>";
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
      if (id) focusPoi("trail-" + id);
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
  function renderAll(opts) {
    opts = opts || {};
    var ranked = rankLodging();
    var days = buildPlan();
    var base = startPoint(ranked);
    $("snap-stay").textContent = enabledActs().length ? ranked[0].l.name.split(" & ")[0] : "-";
    renderPills();
    renderStay(ranked);
    renderTrails();
    renderAlert();
    renderPlan(days);
    renderOverland();
    renderLegend();
    $("mode-note").textContent = MODES[state.mode].note;
    renderMapState(days, base);
    renderGpx(days, base);
    document.querySelectorAll("#seg-length button").forEach(function (b) { var on = b.getAttribute("data-len") === state.length; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    document.querySelectorAll("#seg-mode button").forEach(function (b) { var on = b.getAttribute("data-mode") === state.mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    document.querySelectorAll("#seg-file button").forEach(function (b) { var on = b.getAttribute("data-file") === state.fileMode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    syncSwitches();
  }

  function focusPoi(id) {
    var m = markerById[id];
    if (!m) return;
    $("map-panel").scrollIntoView({ behavior: "smooth", block: "center" });
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 12), { animate: true });
    m.openPopup();
  }

  /* ---------- events ---------- */
  function checkDest() {
    var v = $("dest").value.trim();
    var ok = /ouray/i.test(v) || v === "";
    var note = $("dest-note");
    if (ok) { note.hidden = true; note.textContent = ""; }
    else { note.hidden = false; note.textContent = "Beta: sample data for Ouray only. “" + v + "” isn’t in the beta yet, so you’re still seeing Ouray, CO results."; }
    state.dest = v;
  }

  function bind() {
    $("dest").addEventListener("input", checkDest);
    $("switches").addEventListener("click", function (e) {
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
    $("trails").addEventListener("click", function (e) {
      var r = e.target.closest("[data-trail]"); if (r) openTrail(r.getAttribute("data-trail"), r);
    });
    $("trails").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var r = e.target.closest("[data-trail]"); if (r) { e.preventDefault(); openTrail(r.getAttribute("data-trail"), r); }
    });
    $("map").addEventListener("click", function (e) {
      var b = e.target.closest("[data-open-trail]"); if (b) openTrail(b.getAttribute("data-open-trail"), b);
    });
    bindModal();
    $("overland").addEventListener("click", function (e) {
      var r = e.target.closest("[data-poi]"); if (r) focusPoi(r.getAttribute("data-poi"));
    });
    $("overland").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var r = e.target.closest("[data-poi]"); if (r) { e.preventDefault(); focusPoi(r.getAttribute("data-poi")); }
    });
  }

  function init() {
    renderSwitches();
    renderDining();
    initMap();
    bind();
    renderAll();
    window.TrailTrip = { state: state, openTrail: openTrail };
  }
  init();
})();
