/* TK Adventure Co. — Near me.
   One tap asks the browser for a location reading. The reading stays in
   memory on this device: it is not stored and it is not sent to a server.
   Follow mode / background watching is intentionally not used. */
(function () {
  "use strict";

  var APP = window.TK_APP;
  if (!APP || !APP.map) return;

  var map = APP.map;
  var ACCURACY_SOURCE = "tk-near-me-accuracy";
  var ACCURACY_FILL = "tk-near-me-accuracy-fill";
  var LOCATE_ZOOM = 12;
  var GEO_OPTS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 };

  var lastFix = null;
  var locating = false;
  var marker = null;
  var btn = null;
  var summaryEl = null;
  var msgEl = null;
  var summaryTimer = null;

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function milesBetween(lat1, lon1, lat2, lon2) {
    if (window.TK_GPX && window.TK_GPX.haversineMiles) {
      return window.TK_GPX.haversineMiles(lat1, lon1, lat2, lon2);
    }
    var toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad;
    var dLon = (lon2 - lon1) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * 3958.7613 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatMi(mi) {
    if (!isFinite(mi)) return "";
    if (mi < 0.1) return "0.1 mi";
    if (mi < 10) return mi.toFixed(1) + " mi";
    return Math.round(mi) + " mi";
  }

  function googleMapsUrl(lat, lon) {
    return "https://www.google.com/maps/dir/?api=1&destination=" + lat.toFixed(6) + "," + lon.toFixed(6);
  }

  function appleMapsUrl(lat, lon, name) {
    return "https://maps.apple.com/?daddr=" + lat.toFixed(6) + "," + lon.toFixed(6) +
      "&q=" + encodeURIComponent(name || "Destination");
  }

  function toast(msg) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.hidden = false;
    t.textContent = msg;
    clearTimeout(toast._nmTid);
    toast._nmTid = setTimeout(function () { t.hidden = true; }, 5200);
  }

  function coveringSavedArea(lat, lon) {
    var list = window.TK_OFFLINE && window.TK_OFFLINE.list ? window.TK_OFFLINE.list() : [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i] && list[i].bounds;
      if (!b) continue;
      if (lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east) return list[i];
    }
    return null;
  }

  function setSortLabel() {
    var sortEl = document.querySelector(".list-sort");
    if (sortEl) sortEl.textContent = "Sorted by distance from you";
  }

  function hideMessage() {
    if (msgEl) msgEl.hidden = true;
  }

  function showMessage(title, body) {
    if (!msgEl) {
      msgEl = document.createElement("div");
      msgEl.className = "tk-near-me-msg";
      msgEl.id = "near-me-msg";
      msgEl.setAttribute("role", "alert");
      var stage = document.querySelector(".map-stage") || document.body;
      stage.appendChild(msgEl);
    }
    msgEl.hidden = false;
    msgEl.innerHTML =
      "<b>" + esc(title) + "</b>" +
      "<p>" + esc(body) + "</p>" +
      '<button type="button" class="btn alt sm" id="near-me-msg-ok">OK</button>';
    var ok = document.getElementById("near-me-msg-ok");
    if (ok) ok.addEventListener("click", hideMessage);
  }

  function permissionHelp() {
    return "Location is blocked for this site. Open the browser or site settings, allow Location for TK Adventure Co., then tap Near me again. You can still pan the map without sharing location.";
  }

  function metersToPixels(meters, lat, zoom) {
    var mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom);
    if (!isFinite(mpp) || mpp <= 0) return 18;
    return meters / mpp;
  }

  function accuracyRadiusPx() {
    if (!lastFix) return 18;
    var px = metersToPixels(Math.max(lastFix.accuracyM || 25, 12), lastFix.lat, map.getZoom());
    return Math.max(18, Math.min(px, 220));
  }

  function accuracyPoint() {
    if (!lastFix) return { type: "FeatureCollection", features: [] };
    return {
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [lastFix.lon, lastFix.lat] }
      }]
    };
  }

  function ensureAccuracyLayers() {
    if (!map.getSource) return;
    if (!map.isStyleLoaded || !map.isStyleLoaded()) return;
    var data = accuracyPoint();
    var radius = accuracyRadiusPx();
    if (!map.getSource(ACCURACY_SOURCE)) {
      map.addSource(ACCURACY_SOURCE, { type: "geojson", data: data });
      map.addLayer({
        id: ACCURACY_FILL,
        type: "circle",
        source: ACCURACY_SOURCE,
        paint: {
          "circle-radius": radius,
          "circle-color": "#2563eb",
          "circle-opacity": 0.18,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#1d4ed8",
          "circle-stroke-opacity": 0.85
        }
      });
    } else {
      map.getSource(ACCURACY_SOURCE).setData(data);
      if (map.getLayer(ACCURACY_FILL)) map.setPaintProperty(ACCURACY_FILL, "circle-radius", radius);
    }
  }

  function drawUserMarker() {
    if (!lastFix || typeof maplibregl === "undefined") return;
    if (!marker) {
      var el = document.createElement("div");
      el.className = "tk-you-are-here";
      el.setAttribute("title", "You are here");
      el.innerHTML = '<span class="tk-you-are-here-pulse" aria-hidden="true"></span><span class="tk-you-are-here-dot" aria-hidden="true"></span><span class="tk-you-are-here-label">You are here</span>';
      marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([lastFix.lon, lastFix.lat])
        .addTo(map);
    } else {
      marker.setLngLat([lastFix.lon, lastFix.lat]);
    }
    ensureAccuracyLayers();
  }

  function centerOnUser() {
    if (!lastFix) return;
    map.setView([lastFix.lat, lastFix.lon], Math.max(map.getZoom(), LOCATE_ZOOM), { animate: true });
  }

  function hospitalRank(p) {
    var sub = String(p.subtype || "").toLowerCase();
    var name = String(p.name || "").toLowerCase();
    if (/outpatient|behavioral|psychiatric|dental|veterinary/.test(name)) return 0;
    if (sub === "hospital" || /\bhospital\b/.test(name) || /medical city|medical center|regional medical/.test(name)) return 3;
    if (/urgent/.test(sub) || /urgent/.test(name)) return 2;
    if (/clinic/.test(sub) || /clinic/.test(name)) return 1;
    return 0;
  }

  function pickClosest(places, pred) {
    var best = null;
    var bestD = Infinity;
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      if (!p || !isFinite(p.lat) || !isFinite(p.lon) || !pred(p)) continue;
      var d = milesBetween(lastFix.lat, lastFix.lon, p.lat, p.lon);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best ? { place: best, distanceMi: bestD } : null;
  }

  function closestRows() {
    if (!lastFix || !APP.getAllPlaces) return [];
    var places = APP.getAllPlaces() || [];
    var ohvPark = pickClosest(places, function (p) {
      return p.category === "ohv" && p.ohvKind !== "trail" && p.placeKind !== "boh";
    }) || pickClosest(places, function (p) { return p.category === "ohv"; });
    var fuel = pickClosest(places, function (p) { return p.category === "fuel"; });
    var camp = pickClosest(places, function (p) {
      return p.category === "camp" && p.name && !/^(campground|rv park|dispersed camping|camp site)$/i.test(p.name);
    }) || pickClosest(places, function (p) { return p.category === "camp"; });
    var repair = pickClosest(places, function (p) {
      return p.category === "poi" && p.poiKind === "repair";
    });
    var hospital = pickClosest(places, function (p) {
      return p.category === "emergency" && hospitalRank(p) >= 3;
    }) || pickClosest(places, function (p) {
      return p.category === "emergency" && hospitalRank(p) >= 1;
    });
    var emergency = hospital || pickClosest(places, function (p) {
      return p.category === "emergency";
    });
    return [
      { key: "ohv", label: "OHV park", hit: ohvPark },
      { key: "fuel", label: "Fuel", hit: fuel },
      { key: "camp", label: "Campground", hit: camp },
      { key: "repair", label: "Repair shop", hit: repair },
      { key: "emergency", label: hospital ? "Hospital" : "Emergency", hit: emergency }
    ];
  }

  function renderSummary() {
    if (!lastFix) return;
    if (!summaryEl) {
      summaryEl = document.createElement("section");
      summaryEl.className = "tk-near-me-summary";
      summaryEl.id = "near-me-summary";
      summaryEl.setAttribute("aria-label", "Closest places near you");
      var panel = document.getElementById("area-panel");
      var listHead = document.querySelector(".panel-list-head");
      if (panel && listHead) panel.insertBefore(summaryEl, listHead);
      else if (panel) panel.appendChild(summaryEl);
      else (document.querySelector(".map-stage") || document.body).appendChild(summaryEl);
    }
    var rows = closestRows();
    var any = rows.some(function (r) { return !!r.hit; });
    var html = '<div class="tk-near-me-summary-head"><b>Closest to you</b><span>Distances in miles</span></div>';
    if (!any) {
      html += '<p class="tk-near-me-summary-wait">Looking up nearby parks, fuel, campgrounds, repair shops, and emergency care…</p>';
    } else {
      html += '<ul class="tk-near-me-summary-list">';
      rows.forEach(function (row) {
        if (!row.hit) {
          html += '<li class="tk-near-me-row is-empty"><span class="tk-near-me-kind">' + esc(row.label) +
            '</span><span class="tk-near-me-none">None loaded yet</span></li>';
          return;
        }
        var p = row.hit.place;
        html +=
          '<li class="tk-near-me-row" data-place-id="' + esc(p.id) + '">' +
            '<span class="tk-near-me-kind">' + esc(row.label) + "</span>" +
            '<span class="tk-near-me-name">' + esc(p.name) + "</span>" +
            '<span class="tk-near-me-dist">' + esc(formatMi(row.hit.distanceMi)) + "</span>" +
            '<span class="tk-near-me-dirs">' +
              '<a href="' + googleMapsUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google</a>' +
              '<a href="' + appleMapsUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple</a>' +
            "</span>" +
          "</li>";
      });
      html += "</ul>";
    }
    summaryEl.innerHTML = html;
    summaryEl.hidden = false;
    summaryEl.querySelectorAll(".tk-near-me-row[data-place-id]").forEach(function (row) {
      row.addEventListener("click", function (e) {
        if (e.target && e.target.closest("a")) return;
        var id = row.getAttribute("data-place-id");
        var card = document.querySelector('.place-card[data-place-id="' + id + '"]');
        if (card) card.click();
      });
    });
    setSortLabel();
  }

  function scheduleSummaryRefresh() {
    clearTimeout(summaryTimer);
    var tries = 0;
    function tick() {
      tries++;
      renderSummary();
      var live = APP.getLiveState ? APP.getLiveState() : null;
      var loading = live && live.loading;
      if ((loading || tries < 4) && tries < 20) {
        summaryTimer = setTimeout(tick, 700);
      }
    }
    tick();
  }

  function applyFix(lat, lon, accuracyM) {
    lastFix = { lat: lat, lon: lon, accuracyM: accuracyM || 0 };
    hideMessage();
    drawUserMarker();

    if (!navigator.onLine) {
      var saved = coveringSavedArea(lat, lon);
      if (saved) {
        toast("Offline · using saved area " + (saved.name || "nearby") + ".");
      } else {
        toast("You are offline and this spot is not in a saved offline area. The map can still center on you.");
      }
    }

    if (APP.scanAround) {
      APP.scanAround({
        id: "near-me",
        lat: lat,
        lon: lon,
        name: "Your location",
        typeLabel: "you"
      }, { fly: true });
    } else {
      centerOnUser();
    }
    setSortLabel();
    scheduleSummaryRefresh();
  }

  function setBusy(on) {
    locating = on;
    if (!btn) return;
    btn.disabled = on;
    btn.classList.toggle("is-busy", on);
    btn.setAttribute("aria-busy", on ? "true" : "false");
    btn.title = on ? "Finding your location…" : (lastFix ? "Re-center on you" : "Near me");
  }

  function onGeoError(err) {
    setBusy(false);
    var code = err && err.code;
    if (code === 1) {
      showMessage("Location permission needed", permissionHelp());
      return;
    }
    if (code === 3) {
      showMessage("Location timed out", "The browser did not return a location in time. Move to a clearer view of the sky if you can, then tap Near me again.");
      return;
    }
    showMessage("No GPS location", "This device could not get a location fix. Check that location / GPS is turned on, then tap Near me again.");
  }

  function requestLocation() {
    if (locating) return;
    hideMessage();
    if (!navigator.geolocation) {
      showMessage("No GPS location", "This browser cannot share a location. Pan the map to the area you want instead.");
      return;
    }
    if (lastFix) centerOnUser();
    setBusy(true);
    navigator.geolocation.getCurrentPosition(function (pos) {
      setBusy(false);
      var lat = pos && pos.coords ? Number(pos.coords.latitude) : NaN;
      var lon = pos && pos.coords ? Number(pos.coords.longitude) : NaN;
      var acc = pos && pos.coords ? Number(pos.coords.accuracy) : 0;
      if (!isFinite(lat) || !isFinite(lon)) {
        onGeoError({ code: 2 });
        return;
      }
      applyFix(lat, lon, isFinite(acc) ? acc : 0);
    }, onGeoError, GEO_OPTS);
  }

  function NearMeControl() {}
  NearMeControl.prototype.onAdd = function () {
    var wrap = document.createElement("div");
    wrap.className = "maplibregl-ctrl tk-near-me-ctrl";
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-near-me";
    btn.className = "tk-near-me-btn";
    btn.setAttribute("aria-label", "Near me");
    btn.title = "Near me";
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="3.2"/>' +
        '<path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21"/>' +
        '<circle cx="12" cy="12" r="7.2"/>' +
      "</svg>" +
      '<span class="tk-near-me-btn-label">Near me</span>';
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      requestLocation();
    });
    wrap.appendChild(btn);
    return wrap;
  };
  NearMeControl.prototype.onRemove = function () {
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
    btn = null;
  };

  map.addControl(new NearMeControl(), "top-left");

  map.on("style.load", function () {
    if (lastFix) ensureAccuracyLayers();
  });
  map.on("load", function () {
    if (lastFix) ensureAccuracyLayers();
  });
  map.on("zoom", function () {
    if (lastFix) ensureAccuracyLayers();
  });

  var placeList = document.getElementById("place-list");
  if (placeList && typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function () {
      if (lastFix) renderSummary();
    });
    obs.observe(placeList, { childList: true, subtree: true });
  }

  window.TK_NEAR_ME = {
    locate: requestLocation,
    lastFix: function () { return lastFix ? { lat: lastFix.lat, lon: lastFix.lon, accuracyM: lastFix.accuracyM } : null; }
  };
})();
