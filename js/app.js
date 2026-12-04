/* TK Adventures beta app. Static, no backend. Sample data for Ouray, CO. */
(function () {
  "use strict";
  var D = window.TT_DATA, G = window.TT_GPX, GEO = window.TT_TRAILS || {};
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
    dest: "Ouray, CO",
    acts: { offroad: true, hiking: true, fishing: false, scenic: true, photo: false },
    length: "weekend",
    mode: "jeep",
    fileMode: "single",
    start: "auto",
    picks: loadArr(PICKS_KEY),
    tripStops: loadArr(TRIP_KEY)
  };
  function persistPicks() {
    saveArr(PICKS_KEY, state.picks);
    saveArr(TRIP_KEY, state.tripStops);
  }

  /* ---------- catalog of selectable stops ---------- */
  var CATALOG = {};
  function addStop(key, rec) { rec.key = key; CATALOG[key] = rec; }
  D.RESTAURANTS.forEach(function (r) {
    addStop("eat:" + r.id, { id: r.id, act: "dining", title: r.name, desc: r.kind + ". " + r.note + ".", lat: r.lat, lon: r.lon, kind: "restaurant" });
  });
  D.BREWERIES.forEach(function (b) {
    addStop("brew:" + b.id, { id: b.id, act: "dining", title: b.name, desc: b.town + ". " + b.note + ".", lat: b.lat, lon: b.lon, kind: "brewery" });
  });
  D.LODGING.forEach(function (l) {
    addStop("stay:" + l.id, { id: l.id, act: "stay", title: l.name, desc: l.area + " · " + l.price + ". Sample lodging, not a recommendation.", lat: l.lat, lon: l.lon, kind: "stay" });
  });
  D.CAMPS.forEach(function (c) {
    addStop("camp:" + c.id, { id: c.id, act: "stay", title: c.name, desc: c.note + ". Sample site, not a recommendation.", lat: c.lat, lon: c.lon, kind: "camp" });
  });
  D.ITEMS.forEach(function (it) {
    addStop("item:" + it.id, { id: it.id, act: it.act, title: it.title, desc: it.desc, lat: it.lat, lon: it.lon, trail: it.trail, kind: "activity" });
  });
  D.TRAILS.forEach(function (t) {
    addStop("trail:" + t.id, { id: t.id, act: "offroad", title: t.name, desc: t.note + ". " + t.diff + " · " + t.elev + ".", lat: t.lat, lon: t.lon, trail: t.id, kind: "trail" });
  });
  D.QUICKSTOPS.forEach(function (q) {
    addStop("poi:" + q.id, { id: q.id, act: "overland", title: q.name, desc: D.TYPE_LABEL[q.type] + ". " + q.note + ".", lat: q.lat, lon: q.lon, kind: "poi", poiType: q.type });
  });
  function getStop(key) {
    var s = CATALOG[key];
    if (!s) return null;
    return { key: s.key, id: s.id, act: s.act, title: s.title, desc: s.desc, lat: s.lat, lon: s.lon, trail: s.trail, kind: s.kind, poiType: s.poiType };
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

  function fromItem(it) {
    return { key: "item:" + it.id, id: it.id, act: it.act, title: it.title, desc: it.desc, lat: it.lat, lon: it.lon, trail: it.trail, kind: "activity" };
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
        if (evenDay) {
          var r = D.RESTAURANTS[idx % D.RESTAURANTS.length];
          day.slots.push({ when: "Dinner", item: getStop("eat:" + r.id) });
        } else {
          var b = D.BREWERIES[idx % D.BREWERIES.length];
          day.slots.push({ when: "Brewery stop", item: getStop("brew:" + b.id) });
        }
      }
      days.push(day);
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
    var span = state.length === "weekend" ? "A weekend" : state.length === "week" ? "A week" : "A year";
    $("hero-title").textContent = span + " in Ouray";
  }

  function renderDining() {
    $("restaurants").innerHTML = D.RESTAURANTS.map(function (r, i) {
      var key = "eat:" + r.id;
      return '<div class="row' + (isPicked(key) ? " is-picked" : "") + '">' + pickBtn(key) + '<span class="num">' + (i + 1) + '</span><div><div class="place">' + escapeHtml(r.name) + '</div><div class="meta">' + escapeHtml(r.kind) + " &middot; " + escapeHtml(r.note) + '</div></div><span class="score">&#9733; ' + r.rating.toFixed(1) + "</span></div>";
    }).join("");
    $("breweries").innerHTML = D.BREWERIES.map(function (b, i) {
      var key = "brew:" + b.id;
      return '<div class="row' + (isPicked(key) ? " is-picked" : "") + '">' + pickBtn(key) + '<span class="num">' + (i + 1) + '</span><div><div class="place">' + escapeHtml(b.name) + '</div><div class="meta">' + escapeHtml(b.town) + " &middot; " + escapeHtml(b.note) + '</div></div><span class="score">&#9733; ' + b.rating.toFixed(1) + "</span></div>";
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
    setSum("stay-sum", acts.length ? "Best fit · " + best : "Pick activities to rank stays, or select a place for your trip");
    var show = ranked.slice(0, 4);
    $("stay").innerHTML = show.map(function (r, i) {
      var l = r.l;
      var key = "stay:" + l.id;
      var tags = l.tags.map(function (t) { return '<span class="' + tagClass(t) + '">' + escapeHtml(t) + "</span>"; }).join("");
      var matches = r.matches.map(function (a) { return '<span class="tag match">Fits ' + ACT_LABEL[a] + "</span>"; }).join("");
      var why = acts.length ? "" : "No activities selected, showing default order.";
      return '<div class="lodge' + (i === 0 ? " best" : "") + (isPicked(key) ? " is-picked" : "") + '" data-lodge="' + l.id + '">' + pickBtn(key) +
        '<div><div class="top-row"><div class="place">' + escapeHtml(l.name) + '</div><span class="rank">' + (i === 0 ? "Best fit " : "#" + (i + 1) + " ") + (acts.length ? r.pct + "%" : "") + "</span></div>" +
        '<div class="why">' + escapeHtml(l.area) + " &middot; " + escapeHtml(l.price) + (why ? " &middot; " + why : "") + '</div><div class="tags">' + tags + matches + "</div></div></div>";
    }).join("");
  }

  function trailRow(tr, sec) {
    var n = getComments(tr.id).length;
    var key = "trail:" + tr.id;
    return '<div class="trail-row' + (sec ? " sec" : "") + (isPicked(key) ? " is-picked" : "") + '" tabindex="0" role="button" data-trail="' + tr.id + '" aria-label="' + escapeHtml(tr.name) + ", details and comments" + '">' + pickBtn(key) +
      "<div><div class=\"place\">" + escapeHtml(tr.name) + '<span class="ccount">' + n + " comment" + (n === 1 ? "" : "s") + '</span></div><div class="meta">' + escapeHtml(tr.note) + " &middot; " + escapeHtml(tr.elev) + " &middot; " + Math.round(miFromOuray(tr)) + ' mi from Ouray</div></div><span class="diff">' + escapeHtml(tr.diff) + '</span><span class="status ' + (tr.earned ? "earned" : "open") + '">' + (tr.earned ? "Earned" : "Open") + "</span></div>";
  }

  function renderTrails() {
    var on = state.acts.offroad;
    var box = $("trails");
    var earned = D.HEADLINE.filter(function (t) { return t.earned; }).length;
    $("chip-earned").textContent = earned + " of " + D.HEADLINE.length + " badges earned";
    $("snap-prog-text").textContent = earned + " of " + D.HEADLINE.length + " earned";
    $("snap-bar").style.width = Math.round(earned / D.HEADLINE.length * 100) + "%";
    if (!on) {
      box.innerHTML = '<div class="empty">Turn on <b>Off-road trails</b> in the sidebar to see the headline routes, this list, and the lines on the map.</div>';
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
      $("plan").innerHTML = '<div class="empty">Turn on an activity in the sidebar to build a sample plan, or select stops from the lists and choose <b>Add to trip</b>.</div>';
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
        return '<div class="slot' + (s.user ? " user" : "") + '"><div class="when">' + escapeHtml(s.when) + "<i>" + escapeHtml(itemTag(s.item)) + "</i></div><b>" + escapeHtml(s.item.title) + "</b><p>" + escapeHtml(s.item.desc) + "</p>" + tools + "</div>";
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
    var on = state.mode === "overland";
    card.hidden = !on;
    if (!on) return;
    var nStops = D.QUICKSTOPS.length + D.CAMPS.length;
    setSum("overland-sum", nStops + " stops · fuel, water, camps, and more");
    var groups = ["fuel", "water", "food", "air", "trash"];
    var h = groups.map(function (g) {
      var items = D.QUICKSTOPS.filter(function (q) { return q.type === g; });
      return '<div class="ov-group"><h3><span class="qs-sm" style="background:' + QS_COLOR[g] + '">' + qsSvg(g, 12) + "</span>" + D.TYPE_LABEL[g] + "</h3>" + items.map(function (q) {
        var key = "poi:" + q.id;
        return '<div class="ov-item' + (isPicked(key) ? " is-picked" : "") + '" tabindex="0" role="button" data-poi="' + q.id + '">' + pickBtn(key) + "<div><b>" + escapeHtml(q.name) + "</b><span>" + escapeHtml(q.note) + " &middot; " + Math.round(miFromOuray(q)) + " mi from Ouray</span></div></div>";
      }).join("") + "</div>";
    }).join("");
    h += '<div class="ov-group"><h3><span class="qs-sm" style="background:' + QS_COLOR.camp + '">' + qsSvg("camp", 12) + "</span>" + D.TYPE_LABEL.camp + "</h3>" + D.CAMPS.map(function (q) {
      var key = "camp:" + q.id;
      return '<div class="ov-item' + (isPicked(key) ? " is-picked" : "") + '" tabindex="0" role="button" data-poi="' + q.id + '">' + pickBtn(key) + "<div><b>" + escapeHtml(q.name) + "</b><span>" + escapeHtml(q.note) + " &middot; " + Math.round(miFromOuray(q)) + " mi from Ouray</span></div></div>";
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
    return g && g.miles ? g.miles + " mi (approx.)" : Math.round(miFromOuray(t)) + " mi from Ouray";
  }
  function trailPopup(t) {
    var n = getComments(t.id).length;
    return '<div class="pop"><h3>' + escapeHtml(t.name) + '</h3><div class="sub">' + escapeHtml(t.elev) + " &middot; " + escapeHtml(t.diff) + " &middot; " + trailMiles(t) + (t.headline ? "" : " &middot; secondary trail") + '</div><span class="st ' + (t.earned ? "earned" : "open") + '">' + (t.earned ? "Badge earned" : "Not yet earned") + "</span><p>" + escapeHtml(t.note) + "." + (t.earned ? " Earned " + escapeHtml(t.earnedOn) + " (sample)." : "") + (t.noCell ? " No cell service on much of this route." : "") + '</p><p><i>Approximate route from OpenStreetMap, simplified. Sample data.</i></p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments (' + n + ")</button></div>";
  }
  function poiPopup(q) {
    return '<div class="pop"><h3>' + escapeHtml(q.name) + '</h3><div class="sub">' + escapeHtml(D.TYPE_LABEL[q.type]) + "</div><p>" + escapeHtml(q.note) + "</p><p><i>Sample location, not a recommendation.</i></p></div>";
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

  function initMap() {
    map = L.map("map", { scrollWheelZoom: false, zoomControl: true }).setView([D.OURAY.lat, D.OURAY.lon], 11);
    var osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
    var topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, subdomains: "abc", attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' });
    osm.addTo(map);
    L.control.layers({ "Street (OpenStreetMap)": osm, "Topo (OpenTopoMap)": topo }, null, { position: "topright" }).addTo(map);
    map.on("click", function () { map.scrollWheelZoom.enable(); });
    map.on("mouseout", function () { map.scrollWheelZoom.disable(); });

    layers.lines = L.layerGroup();
    layers.badges = L.layerGroup();
    D.TRAILS.forEach(function (t) {
      var color = TRAIL_COLOR[t.id] || "#7a5a2a";
      var geo = GEO[t.id];
      if (t.headline && geo && geo.pts && geo.pts.length > 1) {
        var line = L.polyline(geo.pts, { color: color, weight: 5, opacity: 0.92, lineJoin: "round", lineCap: "round" }).bindPopup(trailPopup(t));
        line.trailId = t.id;
        line.on("mouseover", function () { highlightTrail(t.id, true); });
        line.on("mouseout", function () { highlightTrail(t.id, false); });
        line.on("click", function () { highlightTrail(t.id, true); });
        layers.lines.addLayer(line);
        trailLines[t.id] = line;
        var start = geo.pts[0], end = geo.pts[geo.pts.length - 1];
        var sMark = L.marker(start, { icon: endIcon(color, true), title: "Start of " + t.name, zIndexOffset: 200 }).bindPopup('<div class="pop"><h3>Start · ' + escapeHtml(t.name) + '</h3><p>Approximate start of the mapped road, closer to the usual approach. Sample geometry.</p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments</button></div>');
        var eMark = L.marker(end, { icon: endIcon(color, false), title: "End of " + t.name, zIndexOffset: 200 }).bindPopup('<div class="pop"><h3>End · ' + escapeHtml(t.name) + '</h3><p>Approximate end of the mapped road. Sample geometry.</p><button type="button" class="btn" data-open-trail="' + t.id + '">Details &amp; comments</button></div>');
        layers.lines.addLayer(sMark);
        layers.lines.addLayer(eMark);
      }
      var m = L.marker([t.lat, t.lon], { icon: pinIcon(t.earned, !t.headline), title: t.name + (t.earned ? " (earned)" : " (not yet earned)"), alt: t.name, zIndexOffset: t.headline ? 400 : 0 }).bindPopup(trailPopup(t));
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

    var b = L.latLngBounds([[D.OURAY.lat, D.OURAY.lon]]);
    D.HEADLINE.forEach(function (t) {
      if (trailLines[t.id]) b.extend(trailLines[t.id].getBounds());
      else b.extend([t.lat, t.lon]);
    });
    map.fitBounds(b, { padding: [40, 40] });
    renderTrailLegs();
  }

  function renderTrailLegs() {
    var box = $("trail-legs");
    if (!box) return;
    box.innerHTML = D.HEADLINE.map(function (t) {
      var col = TRAIL_COLOR[t.id] || "#888";
      var earned = t.earned ? '<span class="earned-mini" title="Badge earned (sample)" aria-label="Badge earned">✓</span>' : "";
      return '<button type="button" class="trail-leg" data-zoom-trail="' + t.id + '"><i style="background:' + col + '" aria-hidden="true"></i>' + escapeHtml(t.name) + earned + "</button>";
    }).join("");
  }

  function setLayer(g, on) {
    if (on && !map.hasLayer(g)) g.addTo(map);
    if (!on && map.hasLayer(g)) map.removeLayer(g);
  }

  function renderLegend() {
    var h = '<span class="leg">Colored lines: headline trails</span>';
    h += '<span class="leg">Dots: start and end</span>';
    h += '<span class="leg">Gold pin: badge earned (sample)</span>';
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
    L.marker([base.lat, base.lon], { icon: baseIcon(), title: "Start: " + base.name }).bindPopup('<div class="pop"><h3>' + escapeHtml(base.name) + '</h3><div class="sub">Route start (sample)</div></div>').addTo(layers.route);
  }

  /* ---------- GPX composition ---------- */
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
    wpts.push({ lat: base.lat, lon: base.lon, name: prefix + "Start: " + base.name, desc: "Start point (sample). " + (state.mode === "jeep" ? "Save offline maps before leaving cell service." : ""), sym: "Lodging", type: "Start" });
    day.slots.forEach(function (s) {
      var it = s.item;
      var tr = it.trail ? D.TRAILS.filter(function (t) { return t.id === it.trail; })[0] : null;
      var desc = it.desc + " (sample, approximate)";
      if (state.mode === "jeep" && tr && tr.noCell) desc = "NO CELL SERVICE likely. Carry offline maps. " + desc;
      var sym = it.act === "dining" ? "Restaurant" : it.act === "offroad" ? "Summit" : it.act === "stay" ? (it.kind === "camp" ? "Campground" : "Lodging") : it.act === "overland" ? (SYM[it.poiType] || "Flag, Blue") : "Scenic Area";
      var typ = it.act === "dining" ? "Dining" : it.act === "stay" ? "Stay" : it.act === "overland" ? "Quick stop" : "Trailhead";
      wpts.push({ lat: it.lat, lon: it.lon, name: prefix + s.when + ": " + it.title, desc: desc, sym: sym, type: typ });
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
    $("gpx-explain").textContent = MODES[state.mode].note + " Change mode in the sidebar. Waypoints follow your itinerary, including stops you added to the trip.";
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
    var enabled = enabledActs().length > 0 || state.tripStops.length > 0;
    var act = $("gpx-actions");
    if (!enabled) { act.innerHTML = '<div class="empty">Turn on an activity or add stops to your trip to build a sample route.</div>'; return; }
    if (state.fileMode === "single") {
      act.innerHTML = '<button type="button" class="btn gold" data-dl="single">Download GPX (' + escapeHtml(c.files[0].label.toLowerCase()) + ")</button>";
    } else {
      act.innerHTML = '<button type="button" class="btn gold" data-dl="zip">Download all ' + c.files.length + " as ZIP</button>" +
        c.files.map(function (f, i) { return '<button type="button" class="btn alt" data-dl="' + i + '">' + escapeHtml(f.label) + " .gpx</button>"; }).join("");
    }
  }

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
    var link = '<a href="' + href + '" rel="noopener noreferrer" target="_blank">National Weather Service forecast for Ouray</a>';
    if (!data || data.status === "loading") {
      week.innerHTML = '<div class="wx-fallback">Loading the Ouray forecast&hellip;</div>';
      if (sum) sum.textContent = "Loading Ouray conditions";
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
    if (!c) {
      if (now) now.innerHTML = '<p class="wx-fallback">No current observation, and the hourly forecast was also unavailable.</p>' + wxCompact(data.days);
      if (sum) sum.textContent = "Conditions unavailable";
      return;
    }
    var wind = c.windText ? c.windText : (c.windMph != null ? c.windMph + " mph" : "—");
    var srcNote = c.source === "hourly" ? "From the hourly forecast (no observation available)." : (c.station ? "Observation from station " + c.station + "." : "Latest NWS observation.");
    if (now) {
      now.innerHTML = '<div class="wx-now-grid">' +
        wxStat("Temperature", c.tempF != null ? c.tempF + "°F" : "—", c.text) +
        wxStat("Conditions", c.text, srcNote) +
        wxStat("Wind", wind, "") +
        wxStat("Humidity", c.humidity != null ? c.humidity + "%" : "—", c.time && window.TT_WEATHER ? "As of " + TT_WEATHER.fmtTime(c.time) : "") +
        "</div>" + wxCompact(data.days);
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
    $("m-chips").innerHTML = '<span class="m-chip ' + (t.earned ? "earned" : "open") + '">' + (t.earned ? "Badge earned " + t.earnedOn + " (sample)" : "Not yet earned") + '</span><span class="m-chip">' + escapeHtml(t.elev) + '</span><span class="m-chip">' + escapeHtml(t.diff) + '</span><span class="m-chip">Season: ' + escapeHtml(t.season) + '</span><span class="m-chip">' + (t.noCell ? "No cell service" : "Some cell service") + '</span><span class="m-chip">' + trailMiles(t) + "</span>";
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
  function renderAll() {
    var ranked = rankLodging();
    var days = buildPlan();
    var base = startPoint(ranked);
    $("snap-stay").textContent = enabledActs().length ? ranked[0].l.name.split(" & ")[0] : "-";
    renderPills();
    renderDining();
    renderStay(ranked);
    renderTrails();
    renderAlert();
    renderPlan(days);
    renderOverland();
    renderPickBar();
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

  function checkDest() {
    var v = $("dest").value.trim();
    var ok = /ouray/i.test(v) || v === "";
    var note = $("dest-note");
    if (ok) { note.hidden = true; note.textContent = ""; }
    else { note.hidden = false; note.textContent = "Beta: sample data is for Ouray only. “" + v + "” isn’t in the beta yet, so you’re still seeing Ouray, CO results."; }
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
    renderSwitches();
    initMap();
    bind();
    renderAll();
    if (window.TT_WEATHER) {
      TT_WEATHER.onChange(renderWeather);
      TT_WEATHER.start();
    }
    window.TrailTrip = { state: state, openTrail: openTrail };
  }
  init();
})();
