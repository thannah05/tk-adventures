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
    statusEl.textContent = text || "";
    statusEl.dataset.kind = kind || "";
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
      '<p class="trip-status" id="trip-status" role="status"></p>' +
      '<div class="trip-panel-body" id="trip-list-view"></div>' +
      '<div class="trip-panel-body" id="trip-detail-view" hidden></div>';
    host.appendChild(panel);
    listView = $("trip-list-view");
    detailView = $("trip-detail-view");
    statusEl = $("trip-status");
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

  function openPanel() {
    ensureUi();
    panel.hidden = false;
    document.body.classList.add("trip-panel-open");
  }
  function closePanel() {
    if (!panel) return;
    panel.hidden = true;
    document.body.classList.remove("trip-panel-open");
    clearMarkers();
  }

  function clearMarkers() {
    markers.forEach(function (m) { try { m.remove(); } catch (e) {} });
    markers = [];
    var m = map();
    if (m && m.getLayer && m.getLayer("tk-trip-line")) {
      m.removeLayer("tk-trip-line");
    }
    if (m && m.getSource && m.getSource("tk-trip-line")) m.removeSource("tk-trip-line");
  }

  function showStopsOnMap(stops) {
    clearMarkers();
    var m = map();
    if (!m || !window.maplibregl || !stops || !stops.length) return;
    var coords = [];
    stops.forEach(function (s, i) {
      var lat = Number(s.lat), lon = Number(s.lon);
      if (!isFinite(lat) || !isFinite(lon)) return;
      coords.push([lon, lat]);
      var el = document.createElement("div");
      el.className = "trip-stop-marker";
      el.textContent = String(i + 1);
      el.setAttribute("aria-label", "Stop " + (i + 1) + ": " + s.name);
      var marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(m);
      markers.push(marker);
    });
    if (coords.length > 1 && m.addSource) {
      try {
        m.addSource("tk-trip-line", {
          type: "geojson",
          data: { type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {} }
        });
        m.addLayer({
          id: "tk-trip-line",
          type: "line",
          source: "tk-trip-line",
          paint: { "line-color": "#c4a35a", "line-width": 3, "line-dasharray": [1.5, 1.2] }
        });
      } catch (e) {}
    }
    if (!coords.length) return;
    var phone = window.matchMedia("(max-width: 760px)").matches;
    var pad = phone
      ? { top: 56, bottom: Math.round((panel ? panel.getBoundingClientRect().height : window.innerHeight * 0.46) + 70), left: 28, right: 64 }
      : { top: 60, bottom: 60, left: 400, right: 80 };
    if (coords.length === 1) {
      m.easeTo({ center: coords[0], zoom: Math.max(m.getZoom(), 11), duration: 500 });
    } else {
      var bounds = coords.reduce(function (b, c) { return b.extend(c); }, new maplibregl.LngLatBounds(coords[0], coords[0]));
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
      loadStops(id)
    ]).then(function (pair) {
      if (pair[0].error) throw pair[0].error;
      current = pair[0].data;
      current.stops = pair[1];
      shared = null;
      renderDetail(false);
    }).catch(function (err) {
      setStatus(friendly(err), "error");
    });
  }

  function renderDetail(readOnly) {
    var trip = readOnly ? shared : current;
    if (!trip) return;
    listView.hidden = true;
    detailView.hidden = false;
    $("trip-back").hidden = !!readOnly || !user();
    $("trip-panel-title").textContent = readOnly ? "Shared trip" : "Trip";
    var stops = trip.stops || [];
    var html = "";
    if (readOnly) {
      html += '<h3 class="trip-name">' + esc(trip.name) + '</h3>';
      var dates = [trip.start_date, trip.end_date].filter(Boolean).join(" – ");
      if (dates) html += '<p class="trip-muted">' + esc(dates) + '</p>';
      if (trip.notes) html += '<p class="trip-notes">' + esc(trip.notes) + '</p>';
    } else {
      html += '<details class="trip-details"><summary>Trip details</summary>';
      html += '<label class="trip-field">Trip name<input id="trip-name" maxlength="80" value="' + esc(trip.name) + '"></label>';
      html += '<div class="trip-dates">' +
        '<label class="trip-field">Start<input id="trip-start" type="date" value="' + esc(trip.start_date || "") + '"></label>' +
        '<label class="trip-field">End<input id="trip-end" type="date" value="' + esc(trip.end_date || "") + '"></label>' +
      '</div>';
      html += '<label class="trip-field">Notes<textarea id="trip-notes" maxlength="1000" rows="2">' + esc(trip.notes || "") + '</textarea></label>';
      html += '<button type="button" class="btn alt sm" id="trip-save-details">Save details</button></details>';
    }

    html += '<ol class="trip-stops" id="trip-stops">';
    stops.forEach(function (s, i) {
      html += '<li class="trip-stop" data-stop="' + esc(s.id) + '"' + (readOnly ? "" : ' draggable="true"') + '>';
      html += '<div class="trip-stop-top"><span class="trip-stop-num">' + (i + 1) + '</span><div><b>' + esc(s.name) + '</b><span class="trip-stop-cat">' + esc(categoryLabel(s)) + '</span></div></div>';
      if (i > 0) {
        var prev = stops[i - 1];
        html += '<p class="trip-leg">' + esc(distLabel(milesBetween({ lat: Number(prev.lat), lon: Number(prev.lon) }, { lat: Number(s.lat), lon: Number(s.lon) }))) + ' from previous stop</p>';
      }
      if (readOnly) {
        if (s.note) html += '<p class="trip-stop-note">' + esc(s.note) + '</p>';
      } else {
        html += '<label class="trip-field">Stop note<input class="trip-stop-note-input" data-note="' + esc(s.id) + '" maxlength="500" value="' + esc(s.note || "") + '" placeholder="Optional note"></label>';
      }
      html += '<div class="trip-stop-actions">';
      html += '<a class="btn gold sm" href="' + googleUrl(s.lat, s.lon) + '" target="_blank" rel="noopener">Google Maps</a>';
      html += '<a class="btn alt sm" href="' + appleUrl(s.lat, s.lon, s.name) + '" target="_blank" rel="noopener">Apple Maps</a>';
      if (!readOnly) {
        html += '<button type="button" class="btn alt sm trip-up" data-up="' + esc(s.id) + '"' + (i === 0 ? " disabled" : "") + ' aria-label="Move stop up">Up</button>';
        html += '<button type="button" class="btn alt sm trip-down" data-down="' + esc(s.id) + '"' + (i === stops.length - 1 ? " disabled" : "") + ' aria-label="Move stop down">Down</button>';
        html += '<button type="button" class="btn alt sm trip-remove" data-remove="' + esc(s.id) + '">Remove</button>';
      }
      html += '</div></li>';
    });
    html += '</ol>';
    if (!stops.length) html += '<p class="trip-muted">No stops yet. Use Add to trip on a place.</p>';
    if (stops.length > 1) html += '<p class="trip-muted">Distances are straight-line, not driving.</p>';

    html += '<div class="trip-tools">';
    html += '<button type="button" class="btn alt sm" id="trip-gpx"' + (stops.length ? "" : " disabled") + '>Export GPX</button>';
    if (!readOnly) {
      html += '<button type="button" class="btn gold sm" id="trip-share">' + (trip.share_enabled ? "Copy share link" : "Share") + '</button>';
      if (trip.share_enabled) html += '<button type="button" class="btn alt sm" id="trip-unshare">Turn sharing off</button>';
      html += '<button type="button" class="btn alt sm" id="trip-delete">Delete trip</button>';
    }
    html += '</div>';
    if (readOnly) {
      html += signInPrompt(user() ? "This shared trip is read-only. Open My trips to plan your own." : "Sign in to make your own trip. This shared link is read-only.");
      if (user()) {
        html = html.replace('id="trip-signin-btn">Sign in', 'id="trip-signin-btn">My trips');
      }
    }
    detailView.innerHTML = html;
    showStopsOnMap(stops);
    wireDetail(readOnly);
  }

  function wireDetail(readOnly) {
    var gpx = $("trip-gpx");
    if (gpx) gpx.addEventListener("click", exportGpx);
    if (readOnly) {
      var btn = detailView.querySelector("#trip-signin-btn");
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
          else setStatus("Stop note saved.", "ok");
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
      return copyText(shareUrl(token)).then(function () {
        renderDetail(false);
        setStatus("Share link copied. Anyone with the link can view this trip.", "ok");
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
      return { name: s.name, lat: Number(s.lat), lon: Number(s.lon), category: s.category || "mustsee" };
    });
    if (!places.length) return;
    var xml = TK_GPX_EXPORT.buildGpx(places, trip.name || "Trip");
    var blob = new Blob([xml], { type: "application/gpx+xml" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = String(trip.name || "trip").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) + ".gpx";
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

  function openPicker(place) {
    ensureUi();
    if (!place || !isFinite(Number(place.lat))) return;
    picker.hidden = false;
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
