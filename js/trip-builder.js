/* TK Adventure Co.: trip builder. Combine places into an ordered trip and share a link. */
(function () {
  "use strict";

  var panel, picker, listView, detailView, statusEl;
  var trips = [];
  var current = null;
  var shared = null;
  var markers = [];
  var modalItem = null;
  var dragId = null;
  var summaryEl;
  var mapFocus = false;
  var focusedStops = [];
  var fadedLayers = {};
  var focusedMap = null;
  var expandedStop = null;
  var detailsOpen = false;
  var lastRenderedTrip = null;
  var tripCount = 0;
  var tripPlan = null;
  var headerSeq = 0;
  var statusTimer = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function user() {
    return window.TT_AUTH && TT_AUTH.user ? TT_AUTH.user() : null;
  }
  function db() {
    return window.TT_AUTH && TT_AUTH.client ? TT_AUTH.client() : null;
  }
  function map() {
    return window.TK_APP && TK_APP.map ? TK_APP.map : null;
  }
  function stage() {
    return document.querySelector(".map-stage") || document.getElementById("workspace");
  }

  function googleUrl(lat, lon) {
    return "https://www.google.com/maps/dir/?api=1&destination=" + Number(lat).toFixed(6) + "," + Number(lon).toFixed(6);
  }
  function appleUrl(lat, lon, name) {
    return "https://maps.apple.com/?daddr=" + Number(lat).toFixed(6) + "," + Number(lon).toFixed(6) + "&q=" + encodeURIComponent(name || "Destination");
  }

  function milesBetween(a, b) {
    var R = 3958.8;
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad;
    var dLon = (b.lon - a.lon) * toRad;
    var la1 = a.lat * toRad, la2 = b.lat * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function distLabel(mi) {
    if (mi < 10) return mi.toFixed(1) + " mi straight-line";
    return Math.round(mi) + " mi straight-line";
  }

  function categoryLabel(stop) {
    var c = stop.category || "";
    if (c === "ohv") return "Park";
    if (c === "camp") return "Campsite";
    if (c === "fuel") return "Fuel";
    if (c === "poi") return "Food";
    if (c === "club") return "Club event";
    if (c === "hiking") return "Trail";
    if (c === "mustsee") return "Place";
    return c || "Stop";
  }

  function snapshotFromPlace(p) {
    var cat = p.category || "";
    if (cat === "poi" && p.poiKind === "restaurant") cat = "poi";
    return {
      place_id: p.id != null ? String(p.id) : null,
      source_key: p.sourceKey || p.source_key || (p.id != null ? String(p.id) : null),
      name: String(p.name || "Stop").slice(0, 160),
      category: String(cat || "").slice(0, 60) || null,
      lat: Number(p.lat),
      lon: Number(p.lon != null ? p.lon : p.lng)
    };
  }

  function setStatus(text, kind) {
    if (!statusEl) return;
    clearTimeout(statusTimer);
    statusEl.textContent = text || "";
    statusEl.dataset.kind = kind || "";
    if (text && kind === "ok") {
      statusTimer = setTimeout(function () {
        if (statusEl.textContent === text) {
          statusEl.textContent = "";
          statusEl.dataset.kind = "";
        }
      }, 3000);
    }
  }

  function friendly(err) {
    var msg = (err && (err.message || err.error_description)) || "Something went wrong.";
    if (/Free accounts can save|Premium accounts can save/i.test(msg)) return msg;
    if (/trip_stops|trip_enable_share|trip_by_share_token|schema cache|does not exist|relation .*trips/i.test(msg)) {
      return "Trips are not available yet. The trip database update has not been applied.";
    }
    return msg;
  }


  function lockIcon() {
    return '<svg class="trip-lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function planLimit() {
    var u = user();
    if (!u || !db()) return Promise.resolve({ premium: false, limit: 1 });
    return db().from("profiles").select("premium, account_type").eq("id", u.id).maybeSingle().then(function (res) {
      var p = res && res.data;
      var premium = !!(p && (p.premium || p.account_type === "master" || p.account_type === "club"));
      return { premium: premium, limit: premium ? 30 : 1 };
    }).catch(function () {
      var acct = window.TT_ACCOUNT;
      var type = acct && acct.getAccountType ? acct.getAccountType() : null;
      var premium = type === "master" || type === "club";
      return { premium: premium, limit: premium ? 30 : 1 };
    });
  }

  function limitReached(rows, plan) {
    return rows.length >= plan.limit;
  }

  function countLabel(rows, plan) {
    return '<p class="trip-count">' + rows.length + " of " + plan.limit + " trips</p>";
  }

  function upsellHtml(plan) {
    if (plan.premium) {
      return '<p class="trip-upsell">Premium accounts can save up to 30 trips. Delete a trip to save another.</p>';
    }
    return '<p class="trip-upsell" id="trip-upsell">' + lockIcon() + '<span>Upgrade to Premium to save up to 30 trips</span></p>';
  }

  function ensureUi() {
    if (panel) return;
    var host = stage();
    panel = document.createElement("aside");
    panel.id = "trip-panel";
    panel.className = "trip-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-labelledby", "trip-panel-title");
    panel.innerHTML =
      '<div class="trip-panel-head">' +
        '<button type="button" class="trip-back" id="trip-back" hidden>Back</button>' +
        '<h2 id="trip-panel-title">My trips</h2>' +
        '<button type="button" class="trip-close" id="trip-close" aria-label="Close trips">\u00d7</button>' +
      '</div>' +
      '<div class="trip-summary" id="trip-summary" hidden></div>' +
      '<p class="trip-status" id="trip-status" role="status"></p>' +
      '<div class="trip-panel-body" id="trip-list-view"></div>' +
      '<div class="trip-panel-body" id="trip-detail-view" hidden></div>';
    host.appendChild(panel);
    listView = $("trip-list-view");
    detailView = $("trip-detail-view");
    statusEl = $("trip-status");
    summaryEl = $("trip-summary");
    $("trip-close").addEventListener("click", closePanel);
    $("trip-back").addEventListener("click", function () { showList(); });

    picker = document.createElement("div");
    picker.id = "trip-picker";
    picker.className = "trip-picker";
    picker.hidden = true;
    picker.setAttribute("role", "dialog");
    picker.setAttribute("aria-modal", "true");
    picker.setAttribute("aria-labelledby", "trip-picker-title");
    document.body.appendChild(picker);
  }

  function resizeTripMap() {
    var m = map();
    try { if (m && m.resize) m.resize(); } catch (e) {}
  }
  function openPanel() {
    ensureUi();
    var wasHidden = panel.hidden;
    panel.hidden = false;
    document.body.classList.add("trip-panel-open");
    if (wasHidden && window.matchMedia("(min-width: 761px) and (max-width: 1100px)").matches) resizeTripMap();
  }
  function closePanel() {
    if (!panel) return;
    panel.hidden = true;
    document.body.classList.remove("trip-panel-open");
    clearMarkers();
    if (window.matchMedia("(min-width: 761px) and (max-width: 1100px)").matches) resizeTripMap();
  }

  function placeLayerProps(layer) {
    if (!layer || !layer.id) return [];
    if (/^tk-(cluster-bg|cluster-lbl|point)-/.test(layer.id)) {
      if (layer.type === "circle") return ["circle-opacity", "circle-stroke-opacity"];
      if (layer.type === "symbol") return ["icon-opacity", "text-opacity"];
    }
    if (layer.id === "tk-selected" || /^tk-selected/.test(layer.id)) return ["circle-stroke-opacity"];
    return [];
  }

  function fadePlaces(m) {
    if (!m || !m.getStyle) return;
    var style;
    try { style = m.getStyle(); } catch (e) { return; }
    if (!style || !style.layers) return;
    style.layers.forEach(function (layer) {
      placeLayerProps(layer).forEach(function (prop) {
        try {
          var key = layer.id + "|" + prop;
          var live = m.getLayer(layer.id);
          var saved = fadedLayers[key];
          var now = m.getPaintProperty(layer.id, prop);
          if (saved && saved.live === live && (now === saved.faded || JSON.stringify(now) === JSON.stringify(saved.faded))) return;
          var original = now;
          var faded = 0.35;
          if (typeof now === "number") faded = now * 0.35;
          else if (now != null) faded = ["*", 0.35, now];
          fadedLayers[key] = { id: layer.id, prop: prop, original: original, faded: faded, live: live };
          m.setPaintProperty(layer.id, prop, faded);
          // MapLibre may return a normalized value for the same property.
          var applied = m.getPaintProperty(layer.id, prop);
          if (applied !== undefined) fadedLayers[key].faded = applied;
        } catch (e) {}
      });
    });
  }

  function restorePlaces() {
    var m = focusedMap || map();
    if (m && m.getLayer) {
      Object.keys(fadedLayers).forEach(function (key) {
        var saved = fadedLayers[key];
        try {
          if (m.getLayer(saved.id)) {
            var now = m.getPaintProperty(saved.id, saved.prop);
            if (JSON.stringify(now) === JSON.stringify(saved.faded)) {
              m.setPaintProperty(saved.id, saved.prop, saved.original == null ? null : saved.original);
            }
          }
        } catch (e) {}
      });
    }
    fadedLayers = {};
    document.body.classList.remove("trip-map-active");
  }

  function lineData(stops) {
    var coords = stops.filter(function (s) {
      return isFinite(Number(s.lat)) && isFinite(Number(s.lon));
    }).map(function (s) { return [Number(s.lon), Number(s.lat)]; });
    return { type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {} };
  }

  function drawTripLine(m) {
    var data = lineData(focusedStops);
    if (!m || data.geometry.coordinates.length < 2 || !m.addSource) return;
    try {
      if (!m.getSource("tk-trip-line")) m.addSource("tk-trip-line", { type: "geojson", data: data });
      if (!m.getLayer("tk-trip-line-casing")) {
        m.addLayer({
          id: "tk-trip-line-casing",
          type: "line",
          source: "tk-trip-line",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#ffffff", "line-width": 6, "line-opacity": 0.9 }
        });
      }
      if (!m.getLayer("tk-trip-line")) {
        m.addLayer({
          id: "tk-trip-line",
          type: "line",
          source: "tk-trip-line",
          layout: { "line-join": "round", "line-cap": "butt" },
          paint: { "line-color": "#c8102e", "line-width": 3, "line-dasharray": [2, 1.5] }
        });
      }
    } catch (e) {}
  }

  var syncingMap = false;
  function syncTripMap() {
    if (!mapFocus || syncingMap || !focusedMap) return;
    syncingMap = true;
    try {
      fadePlaces(focusedMap);
      drawTripLine(focusedMap);
      spreadTripMarkers();
    } finally {
      syncingMap = false;
    }
  }

function overlapRect(a, b, gap) {
    gap = gap || 0;
    return a.left < b.right + gap && a.right > b.left - gap &&
      a.top < b.bottom + gap && a.bottom > b.top - gap;
  }

  function setMarkerOffset(marker, x, y) {
    x = Math.round(x); y = Math.round(y);
    if (marker._tripX === x && marker._tripY === y) return;
    marker._tripX = x;
    marker._tripY = y;
    if (marker.setOffset) marker.setOffset([x, y]);
  }

  // Offset nearby pins so every stop number remains readable.
  // The dashed route and stored coordinates stay at the actual locations.
  function spreadTripMarkers() {
    if (!mapFocus || !focusedMap || !panel || panel.hidden) return;
    var m = focusedMap;
    var container = m.getContainer ? m.getContainer() : stage();
    var host = container.getBoundingClientRect();
    var blockers = [];
    [panel, document.getElementById("map-icon-rail"), document.getElementById("live-pill")].forEach(function (e) {
      if (!e || e.hidden) return;
      var r = e.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(e).display !== "none") {
        blockers.push({ left: r.left - host.left, right: r.right - host.left, top: r.top - host.top, bottom: r.bottom - host.top });
      }
    });

    function penalty(box, placed) {
      var score = 0;
      if (box.left < 4 || box.top < 4 || box.right > host.width - 4 || box.bottom > host.height - 4) score += 10000;
      blockers.forEach(function (b) { if (overlapRect(box, b, 3)) score += 10000; });
      placed.forEach(function (b) { if (overlapRect(box, b, 2)) score += 1000; });
      return score;
    }

    var placed = [];
    var labelMarker = null;
    markers.forEach(function (marker) {
      var el = marker.getElement();
      if (el.classList.contains("trip-line-label")) { labelMarker = marker; return; }
      var pt = m.project(marker.getLngLat());
      var w = el.offsetWidth || 34, h = el.offsetHeight || 44;
      function boxAt(dx, dy) {
        return { left: pt.x + dx - w / 2, right: pt.x + dx + w / 2, top: pt.y + dy - h, bottom: pt.y + dy };
      }
      var best = { x: 0, y: 0, score: penalty(boxAt(0, 0), placed) };
      if (best.score > 0) {
        [28, 38, 48, 60, 74, 90, 110].forEach(function (radius) {
          for (var k = 0; k < 16; k++) {
            var angle = k * Math.PI / 8;
            var dx = Math.round(Math.cos(angle) * radius);
            var dy = Math.round(Math.sin(angle) * radius);
            var score = penalty(boxAt(dx, dy), placed) + radius;
            if (score < best.score) best = { x: dx, y: dy, score: score };
          }
        });
      }
      setMarkerOffset(marker, best.x, best.y);
      placed.push(boxAt(best.x, best.y));
      var leader = el.querySelector(".trip-stop-leader");
      if (leader) {
        var dist = Math.sqrt(best.x * best.x + best.y * best.y);
        leader.hidden = dist < 1;
        if (dist >= 1) {
          leader.style.width = dist + "px";
          leader.style.transform = "rotate(" + Math.atan2(-best.y, -best.x) + "rad)";
        }
      }
    });

    if (labelMarker) {
      var coords = lineData(focusedStops).geometry.coordinates.map(function (c) { return m.project(c); });
      var lel = labelMarker.getElement();
      var lw = lel.offsetWidth || 80, lh = lel.offsetHeight || 20;
      var bestLabel = null;
      var start = m.project(labelMarker.getLngLat());
      for (var j = 1; j < coords.length; j++) {
        [0.5, 0.4, 0.6, 0.3, 0.7].forEach(function (t) {
          [[0, 0], [0, -18], [0, 18], [lw / 2 + 8, 0], [-lw / 2 - 8, 0]].forEach(function (o) {
            var x = coords[j - 1].x + (coords[j].x - coords[j - 1].x) * t + o[0];
            var y = coords[j - 1].y + (coords[j].y - coords[j - 1].y) * t + o[1];
            var box = { left: x - lw / 2, right: x + lw / 2, top: y - lh / 2, bottom: y + lh / 2 };
            var score = penalty(box, placed) + Math.abs(t - 0.5) * 40 + (o[0] || o[1] ? 30 : 0);
            if (!bestLabel || score < bestLabel.score) bestLabel = { x: x, y: y, score: score };
          });
        });
      }
      if (!bestLabel || bestLabel.score >= 1000) {
        for (var gy = lh / 2 + 4; gy <= host.height - lh / 2 - 4; gy += 8) {
          for (var gx = lw / 2 + 4; gx <= host.width - lw / 2 - 4; gx += 8) {
            var candidate = { left: gx - lw / 2, right: gx + lw / 2, top: gy - lh / 2, bottom: gy + lh / 2 };
            var nearest = Infinity;
            for (var k = 1; k < coords.length; k++) {
              var p1 = coords[k - 1], p2 = coords[k];
              var vx = p2.x - p1.x, vy = p2.y - p1.y;
              var length2 = vx * vx + vy * vy;
              var fraction = length2 ? Math.max(0, Math.min(1, ((gx - p1.x) * vx + (gy - p1.y) * vy) / length2)) : 0;
              var ex = gx - (p1.x + fraction * vx), ey = gy - (p1.y + fraction * vy);
              nearest = Math.min(nearest, Math.sqrt(ex * ex + ey * ey));
            }
            var candidateScore = penalty(candidate, placed) + 60 + nearest;
            if (!bestLabel || candidateScore < bestLabel.score) bestLabel = { x: gx, y: gy, score: candidateScore };
          }
        }
      }
      if (bestLabel) setMarkerOffset(labelMarker, bestLabel.x - start.x, bestLabel.y - start.y);
    }
  }

  function removeTripMarkers() {
    markers.forEach(function (m) { try { m.remove(); } catch (e) {} });
    markers = [];
    var m = focusedMap || map();
    if (m && m.getLayer) {
      try {
        ["tk-trip-line", "tk-trip-line-casing"].forEach(function (id) {
          if (m.getLayer(id)) m.removeLayer(id);
        });
        if (m.getSource && m.getSource("tk-trip-line")) m.removeSource("tk-trip-line");
      } catch (e) {}
    }
  }

  function clearMarkers() {
    mapFocus = false;
    focusedStops = [];
    removeTripMarkers();
    restorePlaces();
    if (focusedMap && focusedMap.off) {
      focusedMap.off("styledata", syncTripMap);
      focusedMap.off("idle", syncTripMap);
      focusedMap.off("move", spreadTripMarkers);
      focusedMap.off("resize", spreadTripMarkers);
    }
    focusedMap = null;
  }

  function showStopsOnMap(stops) {
    removeTripMarkers();
    var m = map();
    if (!m || !window.maplibregl || !stops) return;
    if (focusedMap && focusedMap !== m) clearMarkers();
    focusedStops = stops.slice();
    if (!mapFocus) {
      mapFocus = true;
      focusedMap = m;
      document.body.classList.add("trip-map-active");
      m.on("styledata", syncTripMap);
      m.on("idle", syncTripMap);
      m.on("move", spreadTripMarkers);
      m.on("resize", spreadTripMarkers);
    }
    var coords = [];
    stops.forEach(function (s, i) {
      var lat = Number(s.lat), lon = Number(s.lon);
      if (!isFinite(lat) || !isFinite(lon)) return;
      coords.push([lon, lat]);
      var el = document.createElement("div");
      el.className = "trip-stop-marker";
      el.innerHTML = '<svg viewBox="0 0 36 46" aria-hidden="true"><path d="M18 44C15 38 2 28 2 17.5C2 8.4 9.1 2 18 2s16 6.4 16 15.5C34 28 21 38 18 44z" fill="#c8102e" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/></svg><span>' + (i + 1) + '</span><i class="trip-stop-leader" hidden></i>';
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", "Stop " + (i + 1) + ": " + s.name);
      el.title = "Stop " + (i + 1) + ": " + s.name;
      var marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([lon, lat]).addTo(m);
      el.style.zIndex = String(20 + i);
      markers.push(marker);
    });
    syncTripMap();
    if (coords.length > 1) {
      // Label the longest leg so the label stays readable.
      var best = 0, bestLen = -1;
      for (var i = 1; i < coords.length; i++) {
        var len = milesBetween({ lon: coords[i - 1][0], lat: coords[i - 1][1] }, { lon: coords[i][0], lat: coords[i][1] });
        if (len > bestLen) { bestLen = len; best = i; }
      }
      var a = coords[best - 1], b = coords[best];
      var label = document.createElement("div");
      label.className = "trip-line-label";
      label.textContent = "Straight-line";
      label.title = "Dashed line shows straight-line distance, not driving";
      var lm = new maplibregl.Marker({ element: label, anchor: "center" })
        .setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).addTo(m);
      label.style.zIndex = "10";
      markers.push(lm);
    }
    spreadTripMarkers();
    fitTripMap();
  }

  function fitTripMap() {
    var m = map();
    if (!mapFocus || !m || !panel || panel.hidden) return;
    var coords = lineData(focusedStops).geometry.coordinates;
    if (!coords.length) return;
    var phone = window.matchMedia("(max-width: 760px)").matches;
    var pad;
    if (phone) {
      var host = stage().getBoundingClientRect();
      var pr = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
      var bottom = pr ? Math.max(0, host.bottom - pr.top) + 18 : Math.round(host.height * 0.52);
      var top = host.height < 450 ? 54 : 82;
      if (top + bottom > host.height - 50) {
        top = 46;
        bottom = Math.max(40, host.height - top - 50);
      }
      pad = { top: top, bottom: Math.round(bottom + 12), left: 30, right: 76 };
    } else {
      var hostD = stage().getBoundingClientRect();
      var prD = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
      pad = { top: 80, bottom: 60, left: prD ? Math.round(prD.right - hostD.left + 36) : 400, right: 84 };
    }
    if (coords.length === 1) {
      m.easeTo({ center: coords[0], zoom: Math.max(m.getZoom(), 11), duration: 600, offset: [0, phone ? -Math.round(pad.bottom / 2) : 0] });
    } else {
      var bounds = coords.reduce(function (b, c) { return b.extend(c); }, new maplibregl.LngLatBounds(coords[0], coords[0]));
      // Clear any padding left by a previous single-stop view.
      m.fitBounds(bounds, { padding: pad, maxZoom: 12, duration: 600 });
    }
  }

  function signInPrompt(message) {
    return '<div class="trip-signin">' +
      '<p>' + esc(message) + '</p>' +
      '<button type="button" class="btn gold sm" id="trip-signin-btn">Sign in</button>' +
    '</div>';
  }
  function wireSignIn(root) {
    var btn = root.querySelector("#trip-signin-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var acct = $("acct-btn");
      if (acct) acct.click();
    });
  }

  function loadTrips() {
    var client = db();
    if (!user() || !client) return Promise.resolve([]);
    return client.from("trips").select("id, name, start_date, end_date, notes, share_enabled, share_token, updated_at").order("updated_at", { ascending: false }).then(function (res) {
      if (res.error) throw res.error;
      trips = res.data || [];
      return trips;
    });
  }

  function loadStops(tripId) {
    return db().from("trip_stops").select("id, trip_id, position, place_id, source_key, name, category, lat, lon, note").eq("trip_id", tripId).order("position", { ascending: true }).order("created_at", { ascending: true }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || [];
    });
  }

  function showList() {
    openPanel();
    current = null;
    shared = null;
    $("trip-back").hidden = true;
    $("trip-panel-title").textContent = "My trips";
    summaryEl.hidden = true;
    summaryEl.innerHTML = "";
    panel.classList.remove("trip-panel-detail");
    headerSeq++;
    lastRenderedTrip = null;
    detailView.hidden = true;
    listView.hidden = false;
    clearMarkers();
    if (!user()) {
      listView.innerHTML = signInPrompt("Sign in to create and save trips. A shared trip link can still be opened without an account.");
      wireSignIn(listView);
      return;
    }
    listView.innerHTML = '<p class="trip-muted">Loading trips…</p>';
    Promise.all([loadTrips(), planLimit()]).then(function (pair) {
      var rows = pair[0];
      var plan = pair[1];
      var html = countLabel(rows, plan);
      if (limitReached(rows, plan)) html += upsellHtml(plan);
      else html += '<button type="button" class="btn gold sm" id="trip-new">New trip</button>';
      if (!rows.length) html += '<p class="trip-muted">No trips yet. Open a place and tap Add to trip, or start a new trip.</p>';
      else {
        html += '<ul class="trip-list">' + rows.map(function (t) {
          var dates = [t.start_date, t.end_date].filter(Boolean).join(" – ");
          return '<li><button type="button" class="trip-list-item" data-trip="' + esc(t.id) + '">' +
            '<b>' + esc(t.name) + '</b>' +
            (dates ? '<span>' + esc(dates) + '</span>' : "") +
            (t.share_enabled ? '<span class="trip-shared-flag">Shared</span>' : "") +
          '</button></li>';
        }).join("") + "</ul>";
      }
      listView.innerHTML = html;
      var newBtn = $("trip-new");
      if (newBtn) newBtn.addEventListener("click", function () { createTrip("New trip").then(function (t) { openTrip(t.id); }).catch(function (err) { setStatus(friendly(err), "error"); }); });
      listView.querySelectorAll("[data-trip]").forEach(function (btn) {
        btn.addEventListener("click", function () { openTrip(btn.getAttribute("data-trip")); });
      });
    }).catch(function (err) {
      listView.innerHTML = '<p class="trip-error">' + esc(friendly(err)) + '</p>';
    });
  }

  function createTrip(name) {
    return db().from("trips").insert({ name: name || "New trip" }).select("id, name, start_date, end_date, notes, share_enabled, share_token").single().then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function openTrip(id) {
    openPanel();
    setStatus("");
    Promise.all([
      db().from("trips").select("id, name, start_date, end_date, notes, share_enabled, share_token").eq("id", id).single(),
      loadStops(id),
      loadTrips(),
      planLimit()
    ]).then(function (pair) {
      if (pair[0].error) throw pair[0].error;
      if (panel.hidden) return;
      tripCount = (pair[2] || []).length;
      tripPlan = pair[3];
      current = pair[0].data;
      current.stops = pair[1];
      shared = null;
      renderDetail(false);
    }).catch(function (err) {
      setStatus(friendly(err), "error");
    });
  }

  function formatDay(value) {
    if (!value) return "";
    var parts = String(value).slice(0, 10).split("-");
    if (parts.length !== 3) return String(value);
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function formatDates(trip) {
    if (trip.start_date && trip.end_date) {
      if (trip.start_date === trip.end_date) return formatDay(trip.start_date);
      return formatDay(trip.start_date) + " – " + formatDay(trip.end_date);
    }
    if (trip.start_date) return "From " + formatDay(trip.start_date);
    if (trip.end_date) return "Until " + formatDay(trip.end_date);
    return "No dates";
  }

  function updateHeader(trip, readOnly) {
    $("trip-panel-title").textContent = trip.name;
    $("trip-panel-title").title = trip.name || "";
    var count = tripPlan ? '<span class="trip-head-count" id="trip-head-count">' + tripCount + " of " + tripPlan.limit + " trips</span>" : '<span class="trip-head-count" id="trip-head-count"></span>';
    var h = '<div class="trip-summary-meta">';
    if (readOnly) h += '<span class="trip-shared-name">Shared · read-only</span>';
    h += '<span id="trip-head-dates">' + esc(formatDates(trip)) + "</span>";
    if (!readOnly || user()) {
      h += '<span aria-hidden="true">·</span>' + count;
    }
    h += "</div>";
    h += '<div class="trip-summary-actions">';
    if (!readOnly) {
      h += '<button type="button" class="btn gold sm" id="trip-share" aria-label="' + (trip.share_enabled ? "Copy share link" : "Share") + '">' + (trip.share_enabled ? "Copy link" : "Share") + "</button>";
    }
    if (!readOnly) {
      h += '<button type="button" class="btn alt sm" id="trip-edit" aria-expanded="' + (detailsOpen ? "true" : "false") + '" aria-controls="trip-details">Edit</button>';
    }
    if (!readOnly && trip.share_enabled) {
      h += '<button type="button" class="trip-unshare" id="trip-unshare">Turn sharing off</button>';
    }
    if (readOnly) {
      h += '<button type="button" class="btn gold sm" id="trip-signin-btn">' + (user() ? "My trips" : "Sign in") + "</button>";
    }
    h += "</div>";
    h += '<div class="trip-gpx-export"><button type="button" class="btn alt sm" id="trip-gpx" aria-describedby="trip-gpx-hint"' + ((trip.stops || []).length ? "" : " disabled") + '>Export GPX (onX, Trails Offroad, Gaia)</button>';
    h += '<p class="trip-gpx-hint" id="trip-gpx-hint">Import this file into onX Offroad, Trails Offroad, or Gaia.</p></div>';
    summaryEl.innerHTML = h;
    summaryEl.hidden = false;
    panel.classList.add("trip-panel-detail");

    if (readOnly && user()) {
      var seq = ++headerSeq;
      Promise.all([loadTrips(), planLimit()]).then(function (pair) {
        if (seq !== headerSeq) return;
        var el = $("trip-head-count");
        if (el) el.textContent = pair[0].length + " of " + pair[1].limit + " trips";
      }).catch(function () {});
    }
  }

  function renderDetail(readOnly) {
    var trip = readOnly ? shared : current;
    if (!trip) return;
    if (panel.hidden) return;
    var renderKey = (readOnly ? "shared:" : "own:") + trip.id;
    if (lastRenderedTrip !== renderKey) {
      expandedStop = null;
      detailsOpen = !readOnly && !(trip.stops || []).length && trip.name === "New trip";
      lastRenderedTrip = renderKey;
    }
    var prevScroll = detailView.scrollTop || 0;
    listView.hidden = true;
    detailView.hidden = false;
    $("trip-back").hidden = !!readOnly || !user();
    updateHeader(trip, readOnly);
    var stops = trip.stops || [];
    var html = "";
    if (readOnly) {
      if (trip.notes) html += '<p class="trip-notes">' + esc(trip.notes) + "</p>";

    } else {
      html += '<div class="trip-details" id="trip-details"' + (detailsOpen ? "" : " hidden") + ">";
      html += '<label class="trip-field">Trip name<input id="trip-name" maxlength="80" value="' + esc(trip.name) + '"></label>';
      html += '<div class="trip-dates">' +
        '<label class="trip-field">Start<input id="trip-start" type="date" value="' + esc(trip.start_date || "") + '"></label>' +
        '<label class="trip-field">End<input id="trip-end" type="date" value="' + esc(trip.end_date || "") + '"></label>' +
      "</div>";
      html += '<label class="trip-field">Notes<textarea id="trip-notes" maxlength="1000" rows="2">' + esc(trip.notes || "") + "</textarea></label>";
      html += '<div class="trip-tools"><button type="button" class="btn gold sm" id="trip-save-details">Save details</button><button type="button" class="btn alt sm" id="trip-delete">Delete trip</button></div></div>';
    }

    html += '<ol class="trip-stops" id="trip-stops">';
    stops.forEach(function (s, i) {
      var expanded = expandedStop === String(s.id);
      html += '<li class="trip-stop' + (expanded ? " expanded" : "") + '" data-stop="' + esc(s.id) + '"' + (readOnly ? "" : ' draggable="true"') + ">";
      html += '<button type="button" class="trip-stop-top" data-expand="' + esc(s.id) + '" aria-expanded="' + (expanded ? "true" : "false") + '" aria-controls="trip-stop-extra-' + i + '">';
      html += '<span class="trip-stop-num">' + (i + 1) + '</span><span class="trip-stop-text"><b>' + esc(s.name) + '</b><span class="trip-stop-sub"><span class="trip-stop-cat">' + esc(categoryLabel(s)) + "</span>";
      if (i > 0) {
        var prev = stops[i - 1];
        html += '<span aria-hidden="true"> · </span><span class="trip-leg" title="Straight-line distance from previous stop">' + esc(distLabel(milesBetween({ lat: Number(prev.lat), lon: Number(prev.lon) }, { lat: Number(s.lat), lon: Number(s.lon) }))) + "</span>";
      } else {
        html += '<span aria-hidden="true"> · </span><span>Start</span>';
      }
      html += '</span></span><svg class="trip-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
      html += '<div class="trip-stop-extra" id="trip-stop-extra-' + i + '"' + (expanded ? "" : " hidden") + ">";
      if (readOnly) {
        if (s.note) html += '<p class="trip-stop-note">' + esc(s.note) + "</p>";
      } else {
        html += '<label class="trip-field">Stop note<input class="trip-stop-note-input" data-note="' + esc(s.id) + '" maxlength="500" value="' + esc(s.note || "") + '" placeholder="Optional note"></label>';
      }
      html += '<div class="trip-directions-label">Directions</div><div class="trip-stop-actions">';
      html += '<a class="btn gold sm" href="' + googleUrl(s.lat, s.lon) + '" target="_blank" rel="noopener">Google Maps</a>';
      html += '<a class="btn alt sm" href="' + appleUrl(s.lat, s.lon, s.name) + '" target="_blank" rel="noopener">Apple Maps</a>';
      html += "</div>";
      if (!readOnly) {
        html += '<div class="trip-stop-actions">';
        html += '<button type="button" class="btn alt sm trip-up" data-up="' + esc(s.id) + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move stop up">Up</button>';
        html += '<button type="button" class="btn alt sm trip-down" data-down="' + esc(s.id) + '"' + (i === stops.length - 1 ? " disabled" : "") + ' aria-label="Move stop down">Down</button>';
        html += '<button type="button" class="btn alt sm trip-remove" data-remove="' + esc(s.id) + '">Remove</button>';
        html += "</div>";
      }
      html += "</div></li>";
    });
    html += "</ol>";
    if (!stops.length) html += '<p class="trip-muted">No stops yet. Use Add to trip on a place.</p>';
    if (stops.length > 1) html += '<p class="trip-muted trip-distance-note">Distances are straight-line, not driving.</p>';

    if (readOnly && !user()) {
      html += '<p class="trip-muted trip-shared-prompt">Sign in to make your own trip.</p>';
    }
    detailView.innerHTML = html;
    detailView.scrollTop = prevScroll;
    showStopsOnMap(stops);
    wireDetail(readOnly);
  }

  function wireDetail(readOnly) {
    detailView.querySelectorAll("[data-expand]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-expand");
        var open = b.getAttribute("aria-expanded") !== "true";
        detailView.querySelectorAll("[data-expand]").forEach(function (other) {
          var active = other === b && open;
          other.setAttribute("aria-expanded", active ? "true" : "false");
          var extra = $(other.getAttribute("aria-controls"));
          if (extra) extra.hidden = !active;
          other.closest(".trip-stop").classList.toggle("expanded", active);
        });
        expandedStop = open ? id : null;
      });
    });
    var edit = $("trip-edit");
    if (edit) edit.addEventListener("click", function () {
      detailsOpen = !detailsOpen;
      $("trip-details").hidden = !detailsOpen;
      edit.setAttribute("aria-expanded", detailsOpen ? "true" : "false");
      if (detailsOpen) detailView.scrollTop = 0;
    });
    var gpx = $("trip-gpx");
    if (gpx) gpx.addEventListener("click", exportGpx);
    if (readOnly) {
      var btn = panel.querySelector("#trip-signin-btn");
      if (btn) btn.addEventListener("click", function () {
        if (user()) showList();
        else if ($("acct-btn")) $("acct-btn").click();
      });
      return;
    }
    $("trip-save-details").addEventListener("click", saveDetails);
    var share = $("trip-share");
    if (share) share.addEventListener("click", shareTrip);
    var unshare = $("trip-unshare");
    if (unshare) unshare.addEventListener("click", unshareTrip);
    $("trip-delete").addEventListener("click", deleteTrip);
    detailView.querySelectorAll("[data-up]").forEach(function (b) {
      b.addEventListener("click", function () { moveStop(b.getAttribute("data-up"), -1); });
    });
    detailView.querySelectorAll("[data-down]").forEach(function (b) {
      b.addEventListener("click", function () { moveStop(b.getAttribute("data-down"), 1); });
    });
    detailView.querySelectorAll("[data-remove]").forEach(function (b) {
      b.addEventListener("click", function () { removeStop(b.getAttribute("data-remove")); });
    });
    detailView.querySelectorAll("[data-note]").forEach(function (input) {
      input.addEventListener("change", function () {
        db().from("trip_stops").update({ note: input.value.trim() || null }).eq("id", input.getAttribute("data-note")).then(function (res) {
          if (res.error) setStatus(friendly(res.error), "error");
          else {
            var noteId = input.getAttribute("data-note");
            if (current && current.stops) current.stops.forEach(function (st) {
              if (st.id === noteId) st.note = input.value.trim() || null;
            });
            setStatus("Stop note saved.", "ok");
          }
        });
      });
    });
    wireDrag();
  }

  function saveDetails() {
    var name = $("trip-name").value.trim();
    if (!name) { setStatus("Give the trip a name.", "error"); return; }
    var patch = {
      name: name,
      start_date: $("trip-start").value || null,
      end_date: $("trip-end").value || null,
      notes: $("trip-notes").value.trim() || null
    };
    db().from("trips").update(patch).eq("id", current.id).select("id, name, start_date, end_date, notes, share_enabled, share_token").single().then(function (res) {
      if (res.error) throw res.error;
      current.name = res.data.name;
      current.start_date = res.data.start_date;
      current.end_date = res.data.end_date;
      current.notes = res.data.notes;
      $("trip-panel-title").textContent = current.name;
      $("trip-panel-title").title = current.name;
      $("trip-head-dates").textContent = formatDates(current);
      detailsOpen = false;
      $("trip-details").hidden = true;
      $("trip-edit").setAttribute("aria-expanded", "false");
      setStatus("Trip saved.", "ok");
    }).catch(function (err) { setStatus(friendly(err), "error"); });
  }

  function persistOrder(stops) {
    var jobs = stops.map(function (s, i) {
      s.position = i + 1;
      return db().from("trip_stops").update({ position: i + 1 }).eq("id", s.id);
    });
    return Promise.all(jobs).then(function (results) {
      var bad = results.filter(function (r) { return r.error; })[0];
      if (bad) throw bad.error;
    });
  }

  function moveStop(id, dir) {
    var stops = current.stops.slice();
    var i = stops.findIndex(function (s) { return s.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= stops.length) return;
    var tmp = stops[i];
    stops[i] = stops[j];
    stops[j] = tmp;
    persistOrder(stops).then(function () {
      current.stops = stops;
      renderDetail(false);
    }).catch(function (err) { setStatus(friendly(err), "error"); });
  }

  function wireDrag() {
    var list = $("trip-stops");
    if (!list) return;
    list.querySelectorAll(".trip-stop").forEach(function (li) {
      li.addEventListener("dragstart", function (e) {
        dragId = li.getAttribute("data-stop");
        if (e.dataTransfer) e.dataTransfer.setData("text/plain", dragId);
      });
      li.addEventListener("dragover", function (e) { e.preventDefault(); });
      li.addEventListener("drop", function (e) {
        e.preventDefault();
        var target = li.getAttribute("data-stop");
        if (!dragId || dragId === target) return;
        var stops = current.stops.slice();
        var from = stops.findIndex(function (s) { return s.id === dragId; });
        var to = stops.findIndex(function (s) { return s.id === target; });
        if (from < 0 || to < 0) return;
        var moved = stops.splice(from, 1)[0];
        stops.splice(to, 0, moved);
        dragId = null;
        persistOrder(stops).then(function () {
          current.stops = stops;
          renderDetail(false);
        }).catch(function (err) { setStatus(friendly(err), "error"); });
      });
    });
  }

  function removeStop(id) {
    db().from("trip_stops").delete().eq("id", id).then(function (res) {
      if (res.error) throw res.error;
      current.stops = current.stops.filter(function (s) { return s.id !== id; });
      return persistOrder(current.stops);
    }).then(function () { renderDetail(false); }).catch(function (err) { setStatus(friendly(err), "error"); });
  }

  function shareUrl(token) {
    var url = new URL(location.href);
    url.searchParams.delete("event");
    url.searchParams.delete("k");
    url.searchParams.set("trip", token);
    return url.toString();
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); resolve(); } catch (e) { reject(e); }
      ta.remove();
    });
  }

  function shareTrip() {
    db().rpc("trip_enable_share", { p_trip: current.id }).then(function (res) {
      if (res.error) throw res.error;
      var token = res.data;
      current.share_enabled = true;
      current.share_token = token;
      renderDetail(false);
      return copyText(shareUrl(token)).then(function () {
        setStatus("Share link copied. Anyone with the link can view this trip.", "ok");
      }, function () {
        setStatus("Sharing is on. Copy this link: " + shareUrl(token), "error");
      });
    }).catch(function (err) { setStatus(friendly(err), "error"); });
  }

  function unshareTrip() {
    db().rpc("trip_disable_share", { p_trip: current.id }).then(function (res) {
      if (res.error) throw res.error;
      current.share_enabled = false;
      current.share_token = null;
      renderDetail(false);
      setStatus("Sharing is off. The old link no longer works.", "ok");
    }).catch(function (err) { setStatus(friendly(err), "error"); });
  }

  function deleteTrip() {
    if (!confirm("Delete this trip?")) return;
    db().from("trips").delete().eq("id", current.id).then(function (res) {
      if (res.error) throw res.error;
      showList();
    }).catch(function (err) { setStatus(friendly(err), "error"); });
  }

  function exportGpx() {
    var trip = shared || current;
    if (!trip || !window.TK_GPX_EXPORT || !TK_GPX_EXPORT.buildGpx) return;
    var places = (trip.stops || []).map(function (s) {
      var note = s.note || "";
      if (!shared) {
        detailView.querySelectorAll("[data-note]").forEach(function (input) {
          if (input.getAttribute("data-note") === String(s.id) && document.activeElement === input) note = input.value.trim();
        });
      }
      return {
        name: s.name, lat: Number(s.lat), lon: Number(s.lon),
        category: s.category || "mustsee", categoryLabel: categoryLabel(s), note: note
      };
    });
    if (!places.length) return;
    var xml = TK_GPX_EXPORT.buildGpx(places, trip.name || "Trip", { trip: true, notes: trip.notes || "" });
    var blob = new Blob([xml], { type: "application/gpx+xml" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = TK_GPX_EXPORT.tripGpxFilename(trip.name);
    a.id = "trip-gpx-download";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
    setStatus("GPX downloaded.", "ok");
  }

  function addStop(tripId, place) {
    var snap = snapshotFromPlace(place);
    if (!isFinite(snap.lat) || !isFinite(snap.lon)) return Promise.reject(new Error("That place has no map location."));
    return db().from("trip_stops").insert({
      trip_id: tripId,
      place_id: snap.place_id,
      source_key: snap.source_key,
      name: snap.name,
      category: snap.category,
      lat: snap.lat,
      lon: snap.lon,
      position: 0
    }).select("id").single().then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function closePicker() {
    if (picker) picker.hidden = true;
  }

  function positionPicker() {
    if (!picker || picker.hidden) return;
    var footer = document.querySelector(".app-footer");
    var bottom = 36;
    if (footer) {
      var fr = footer.getBoundingClientRect();
      if (fr.height) bottom = Math.max(0, window.innerHeight - fr.top);
    }
    picker.style.setProperty("--trip-picker-bottom", Math.ceil(bottom) + "px");
  }

  function openPicker(place) {
    ensureUi();
    if (!place || !isFinite(Number(place.lat))) return;
    picker.hidden = false;
    positionPicker();
    if (!user()) {
      picker.innerHTML = '<div class="trip-picker-card"><h2 id="trip-picker-title">Add to trip</h2>' +
        signInPrompt("Sign in to add this place to a trip.") +
        '<button type="button" class="btn alt sm" id="trip-picker-close">Close</button></div>';
      wireSignIn(picker);
      $("trip-picker-close").addEventListener("click", closePicker);
      return;
    }
    picker.innerHTML = '<div class="trip-picker-card"><h2 id="trip-picker-title">Add to trip</h2><p class="trip-muted">Adding ' + esc(place.name || "this place") + '</p><p class="trip-muted">Loading trips…</p></div>';
    Promise.all([loadTrips(), planLimit()]).then(function (pair) {
      var rows = pair[0];
      var plan = pair[1];
      var html = '<div class="trip-picker-card"><h2 id="trip-picker-title">Add to trip</h2>';
      html += '<p class="trip-muted">Adding ' + esc(place.name || "this place") + '</p>';
      html += countLabel(rows, plan);
      if (limitReached(rows, plan)) {
        html += upsellHtml(plan);
        if (rows.length) html += '<p class="trip-muted">You can still add this place to a trip you already saved.</p>';
      } else {
        html += '<button type="button" class="btn gold sm" id="trip-picker-new">Create a new trip</button>';
      }
      if (rows.length) {
        html += '<ul class="trip-list">' + rows.map(function (t) {
          return '<li><button type="button" class="trip-list-item" data-pick="' + esc(t.id) + '"><b>' + esc(t.name) + '</b></button></li>';
        }).join("") + "</ul>";
      }
      html += '<p class="trip-status" id="trip-picker-status" role="status"></p>';
      html += '<button type="button" class="btn alt sm" id="trip-picker-close">Cancel</button></div>';
      picker.innerHTML = html;
      $("trip-picker-close").addEventListener("click", closePicker);
      var pickerNew = $("trip-picker-new");
      if (pickerNew) pickerNew.addEventListener("click", function () {
        createTrip(place.name ? (place.name + " trip").slice(0, 80) : "New trip").then(function (t) {
          return addStop(t.id, place).then(function () { return t; });
        }).then(function (t) {
          closePicker();
          openTrip(t.id);
        }).catch(function (err) { $("trip-picker-status").textContent = friendly(err); });
      });
      picker.querySelectorAll("[data-pick]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-pick");
          addStop(id, place).then(function () {
            closePicker();
            openTrip(id);
          }).catch(function (err) { $("trip-picker-status").textContent = friendly(err); });
        });
      });
    }).catch(function (err) {
      picker.innerHTML = '<div class="trip-picker-card"><h2 id="trip-picker-title">Add to trip</h2><p class="trip-error">' + esc(friendly(err)) + '</p><button type="button" class="btn alt sm" id="trip-picker-close">Close</button></div>';
      $("trip-picker-close").addEventListener("click", closePicker);
    });
  }

  function placeById(id) {
    if (!window.TK_APP || !TK_APP.getAllPlaces) return null;
    var all = TK_APP.getAllPlaces() || [];
    for (var i = 0; i < all.length; i++) if (String(all[i].id) === String(id)) return all[i];
    if (TK_APP.getVisiblePlaces) {
      var vis = TK_APP.getVisiblePlaces() || [];
      for (var j = 0; j < vis.length; j++) if (String(vis[j].id) === String(id)) return vis[j];
    }
    return null;
  }

  function buttonHtml() {
    return '<button type="button" class="btn alt sm trip-add-btn">Add to trip</button>';
  }

  function decorateModal() {
    var modal = $("item-modal");
    if (!modal || modal.hidden || !modalItem) return;
    if (modalItem.category === "radio") return;
    var actions = modal.querySelector(".im-actions");
    if (!actions || actions.querySelector(".trip-add-btn")) return;
    var lat = Number(modalItem.lat), lon = Number(modalItem.lon);
    if (!isFinite(lat) || !isFinite(lon)) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn alt sm trip-add-btn";
    btn.textContent = "Add to trip";
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      openPicker(modalItem);
    });
    actions.appendChild(btn);
  }

  function decorateCards() {
    document.querySelectorAll("#place-list .place-card").forEach(function (card) {
      if (card.querySelector(".trip-add-btn")) return;
      var id = card.getAttribute("data-place-id");
      var place = placeById(id);
      if (!place || place.category === "radio") return;
      if (!isFinite(Number(place.lat)) || !isFinite(Number(place.lon))) return;
      var links = card.querySelector(".pc-links");
      if (!links) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "trip-add-btn trip-add-card";
      btn.textContent = "Add to trip";
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        openPicker(place);
      });
      links.appendChild(btn);
    });
  }

  function hookModal() {
    if (!window.TK_ITEM_MODAL || TK_ITEM_MODAL.__tripHooked) return;
    var orig = TK_ITEM_MODAL.open;
    TK_ITEM_MODAL.open = function (item, opts) {
      modalItem = item;
      var result = orig.call(TK_ITEM_MODAL, item, opts);
      setTimeout(decorateModal, 0);
      return result;
    };
    TK_ITEM_MODAL.__tripHooked = true;
  }

  function addMoreEntry() {
    var menu = $("map-more-menu");
    if (!menu || menu.querySelector("[data-trip-more]")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    var sample = menu.querySelector("button");
    btn.className = sample ? sample.className : "";
    var lab = document.createElement("span");
    lab.className = "menu-label";
    lab.textContent = "My trips";
    btn.setAttribute("role", "menuitem");
    btn.setAttribute("data-trip-more", "1");
    btn.appendChild(lab);
    btn.addEventListener("click", function () {
      menu.hidden = true;
      var more = $("btn-map-more");
      if (more) more.setAttribute("aria-expanded", "false");
      showList();
    });
    var plan = menu.querySelector('[data-more="plan-event"], #more-plan-event');
    if (plan && plan.parentNode === menu) menu.insertBefore(btn, plan.nextSibling);
    else menu.appendChild(btn);
  }

  function openSharedFromUrl(attempt) {
    var token = new URLSearchParams(location.search).get("trip");
    if (!token) return;
    ensureUi();
    var client = db();
    if (!client) {
      if ((attempt || 0) < 20) setTimeout(function () { openSharedFromUrl((attempt || 0) + 1); }, 200);
      return;
    }
    client.rpc("trip_by_share_token", { p_token: token }).then(function (res) {
      if (res.error) throw res.error;
      if (!res.data) {
        openPanel();
        summaryEl.hidden = true;
        panel.classList.remove("trip-panel-detail");
        $("trip-back").hidden = true;
        detailView.hidden = false;
        listView.hidden = true;
        $("trip-panel-title").textContent = "Shared trip";
        detailView.innerHTML = '<p class="trip-error">This trip link is no longer available.</p>';
        return;
      }
      shared = res.data;
      shared.stops = shared.stops || [];
      current = null;
      openPanel();
      renderDetail(true);
      setTimeout(function () {
        if (mapFocus && shared) fitTripMap();
      }, 700);
    }).catch(function (err) {
      openPanel();
      setStatus(friendly(err), "error");
    });
  }

  function boot() {
    ensureUi();
    hookModal();
    addMoreEntry();
    decorateCards();
    var list = $("place-list");
    if (list) {
      var obs = new MutationObserver(function () { decorateCards(); });
      obs.observe(list, { childList: true, subtree: true });
    }
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      hookModal();
      addMoreEntry();
      if ((window.TK_ITEM_MODAL && $("map-more-menu")) || tries > 40) clearInterval(timer);
    }, 250);
    if (window.TT_AUTH && TT_AUTH.onChange) TT_AUTH.onChange(function () {
      if (panel && !panel.hidden && !shared) showList();
    });
    var fitTimer = null;
    var lastGeometry = "";
    function panelGeometry() {
      if (!mapFocus || !panel || panel.hidden) return "";
      var pr = panel.getBoundingClientRect();
      var sr = stage().getBoundingClientRect();
      return [pr.left, pr.top, pr.right, pr.bottom, sr.width, sr.height].map(Math.round).join(",");
    }
    function checkGeometry() {
      var g = panelGeometry();
      if (!g) { lastGeometry = ""; return; }
      if (lastGeometry && g !== lastGeometry) {
        clearTimeout(fitTimer);
        fitTimer = setTimeout(function () {
          lastGeometry = panelGeometry();
          if (mapFocus) fitTripMap();
        }, 180);
      }
      lastGeometry = g;
    }
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(checkGeometry);
      ro.observe(panel);
      ro.observe(stage());
    }
    var geomTimer = setInterval(checkGeometry, 500);
    window.addEventListener("resize", positionPicker);
    if (window.ResizeObserver) {
      var footerEl = document.querySelector(".app-footer");
      if (footerEl) new ResizeObserver(positionPicker).observe(footerEl);
    }

    ["btn-explore-welcome", "btn-close-welcome"].forEach(function (id) {
      var b = $(id);
      if (b) b.addEventListener("click", function () {
        setTimeout(function () {
          if (mapFocus) {
            resizeTripMap();
            fitTripMap();
          }
        }, 80);
      });
    });
    openSharedFromUrl();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.TK_TRIPS = {
    open: showList,
    openPicker: openPicker,
    openTrip: openTrip
  };
})();
