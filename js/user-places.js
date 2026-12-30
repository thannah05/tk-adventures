/* TK Adventure Co. — user-added Addresses, Pins, and Trailheads.
   Adds an "Add to Map" control, an add/edit dialog with OpenStreetMap Nominatim geocoding,
   map-click drop mode, distinct markers, and a "Your Pins & Places" list saved in localStorage. */
(function () {
  "use strict";
  var APP = window.TK_APP;
  if (!APP || !APP.map) return;
  var map = APP.map;
  var STORE_KEY = "tk_user_places_v1";
  var SCAN_KEY = "tk_user_places_scan_v1";

  var TYPES = {
    address: {
      label: "Address", color: "#0f766e",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>'
    },
    pin: {
      label: "Pin", color: "#c8102e",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg>'
    },
    trailhead: {
      label: "Trailhead", color: "#7c4a12",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V4"/><path d="M6 5h11l-2 3.5L17 12H6"/></svg>'
    }
  };

  var places = load();
  var markers = {};
  var markerList = [];
  var dropMode = null; // "pin" | "trailhead"
  var pending = null;  // { type, lat, lon, address }

  var dialog = document.getElementById("add-dialog");
  var welcomeCardEl = document.getElementById("welcome-card");
  var overlayBarEl = document.getElementById("overlay-bar");
  var addMenu = document.getElementById("add-menu");
  var addToggle = document.getElementById("btn-add-toggle");
  var dropHint = document.getElementById("drop-hint");
  var dropHintText = document.getElementById("drop-hint-text");
  var myPlaces = document.getElementById("my-places");
  var myList = document.getElementById("my-places-list");
  var myCount = document.getElementById("my-places-count");

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function gUrl(lat, lon) { return "https://www.google.com/maps/dir/?api=1&destination=" + lat.toFixed(6) + "," + lon.toFixed(6); }
  function aUrl(lat, lon, name) { return "https://maps.apple.com/?daddr=" + lat.toFixed(6) + "," + lon.toFixed(6) + "&q=" + encodeURIComponent(name || "Destination"); }
  function fmtCoord(lat, lon) { return lat.toFixed(5) + ", " + lon.toFixed(5); }
  function uid() { return "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (p) {
        return p && TYPES[p.type] && isFinite(p.lat) && isFinite(p.lon);
      }).map(function (p) {
        return { id: String(p.id || uid()), type: p.type, name: String(p.name || TYPES[p.type].label), note: String(p.note || ""), address: String(p.address || ""), lat: +p.lat, lon: +p.lon };
      });
    } catch (e) { return []; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(places)); } catch (e) { /* storage unavailable */ }
  }
  function saveScan(id) {
    try { if (id) localStorage.setItem(SCAN_KEY, id); else localStorage.removeItem(SCAN_KEY); } catch (e) {}
  }
  function loadScan() {
    try { return localStorage.getItem(SCAN_KEY); } catch (e) { return null; }
  }
  function find(id) {
    for (var i = 0; i < places.length; i++) if (places[i].id === id) return places[i];
    return null;
  }

  /* ---------- Geocoding ---------- */
  function parseCoords(text) {
    var m = String(text || "").trim().match(/^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/);
    if (!m) return null;
    var lat = parseFloat(m[1]), lon = parseFloat(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat: lat, lon: lon };
  }

  function shortName(display) {
    return String(display || "").split(",").slice(0, 2).join(",").trim();
  }

  var US_BBOX = "-179.5,18.5,-66.5,71.5";

  function parseZip(text) {
    var m = String(text || "").trim().match(/^(\d{5})(?:-\d{4})?$/);
    return m ? m[1] : null;
  }

  function looksLikeCityQuery(text) {
    var s = String(text || "").trim();
    if (!s || /^\d/.test(s)) return false;
    return /^[A-Za-z .'-]+(?:,\s*[A-Za-z .'-]+)?$/.test(s);
  }

  function formatPhotonFeature(f) {
    var p = (f && f.properties) || {};
    var g = (f && f.geometry && f.geometry.coordinates) || [];
    var lon = parseFloat(g[0]), lat = parseFloat(g[1]);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    if (p.countrycode && String(p.countrycode).toUpperCase() !== "US") return null;
    var isPostcode = p.osm_value === "postcode" || p.type === "postcode";
    var isPlace = /^(city|town|village|hamlet|suburb|locality|district|county|state)$/.test(String(p.type || p.osm_value || ""));
    var street = [p.housenumber, p.street].filter(Boolean).join(" ").trim();
    var locality = p.city || p.town || p.village || p.locality || "";
    var primary = p.name || street || locality || p.county || p.state || "";
    if (isPostcode) {
      var zip = p.postcode || p.name || "";
      var zipParts = [zip, locality, p.county && !locality ? p.county : "", p.state].filter(Boolean);
      var zipDisplay = zipParts.join(", ");
      var zipTitle = locality ? locality + (p.state ? ", " + p.state : "") + " " + zip : zip + (p.state ? ", " + p.state : "");
      return { lat: lat, lon: lon, name: zipTitle || zip, display: zipDisplay || zip, postcode: zip, isPostcode: true, isPlace: true };
    }
    var parts = [primary];
    if (street && street !== primary) parts.push(street);
    if (locality && locality !== primary) parts.push(locality);
    if (p.state && p.state !== primary) parts.push(p.state);
    if (p.postcode && p.postcode !== primary) parts.push(p.postcode);
    var display = parts.filter(Boolean).join(", ");
    if (!display) return null;
    var title = (isPlace && p.state && primary !== p.state) ? primary + ", " + p.state : (primary || shortName(display));
    return { lat: lat, lon: lon, name: title, display: display, postcode: p.postcode || "", isPostcode: false, isPlace: isPlace };
  }

  function fetchJsonWithTimeout(url, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 6000);
    return fetch(url, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .finally(function () { clearTimeout(timer); });
  }

  function geocodePhoton(q, opts) {
    opts = opts || {};
    var c = (!opts.noBias && map) ? map.getCenter() : null;
    var bias = (c && isFinite(c.lat) && isFinite(c.lng))
      ? "&lat=" + c.lat.toFixed(4) + "&lon=" + c.lng.toFixed(4)
      : "";
    var limit = opts.zip ? 10 : 8;
    var u = "https://photon.komoot.io/api/?q=" + encodeURIComponent(q) +
      "&limit=" + limit + "&lang=en&bbox=" + US_BBOX + bias;
    return fetchJsonWithTimeout(u, 5500).then(function (j) {
      var feats = (j && Array.isArray(j.features)) ? j.features : [];
      var hits = feats.map(formatPhotonFeature).filter(Boolean);
      if (opts.zip) {
        var exact = hits.filter(function (h) { return h.isPostcode && h.postcode === opts.zip; });
        var anyZip = exact.length ? exact : hits.filter(function (h) { return h.postcode === opts.zip; });
        return anyZip.slice(0, 6);
      }
      if (opts.preferPlace) {
        var placesOnly = hits.filter(function (h) { return h.isPlace; });
        var rest = hits.filter(function (h) { return !h.isPlace; });
        hits = placesOnly.concat(rest);
      }
      return hits.slice(0, 6);
    });
  }

  function geocodeNominatim(q, opts) {
    opts = opts || {};
    var u = opts.zip
      ? "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=0&countrycodes=us&limit=6&postalcode=" + encodeURIComponent(opts.zip)
      : "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=0&countrycodes=us&limit=6&q=" + encodeURIComponent(q);
    return fetchJsonWithTimeout(u, 10000).then(function (arr) {
      return (arr || []).map(function (x) {
        return { lat: parseFloat(x.lat), lon: parseFloat(x.lon), name: x.name || shortName(x.display_name), display: x.display_name };
      }).filter(function (x) { return isFinite(x.lat) && isFinite(x.lon); });
    });
  }

  function geocode(q) {
    var coords = parseCoords(q);
    if (coords) {
      var pUrl = "https://photon.komoot.io/reverse?lat=" + coords.lat + "&lon=" + coords.lon + "&lang=en";
      return fetchJsonWithTimeout(pUrl, 4500)
        .then(function (j) {
          var hit = j && j.features && j.features[0] ? formatPhotonFeature(j.features[0]) : null;
          if (hit && hit.display) return hit.display;
          throw new Error("no photon reverse");
        })
        .catch(function () {
          var nUrl = "https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=" + coords.lat + "&lon=" + coords.lon;
          return fetchJsonWithTimeout(nUrl, 6000)
            .then(function (j) { return (j && j.display_name) || ""; })
            .catch(function () { return ""; });
        })
        .then(function (label) {
          return [{ lat: coords.lat, lon: coords.lon, name: fmtCoord(coords.lat, coords.lon), display: label || "Coordinates " + fmtCoord(coords.lat, coords.lon), coords: true }];
        });
    }
    var zip = parseZip(q);
    var isCity = !zip && looksLikeCityQuery(q);
    var hasState = /,/.test(q);
    var opts = { zip: zip, preferPlace: isCity, noBias: !!(zip || hasState) };
    return geocodePhoton(zip || q, opts)
      .then(function (hits) {
        if (hits && hits.length) return hits;
        return geocodeNominatim(q, opts);
      })
      .catch(function () {
        return geocodeNominatim(q, opts);
      })
      .catch(function (e) {
        if (e && e.name === "AbortError") throw new Error("Location search timed out. Check your connection and try again.");
        if (e && /HTTP/.test(e.message)) throw new Error("Location search failed (" + e.message + "). Try again in a moment.");
        throw new Error("Could not reach the location search. Check your connection and try again.");
      });
  }

  /* ---------- Add menu ---------- */
  function setMenu(open) {
    addMenu.hidden = !open;
    addToggle.setAttribute("aria-expanded", open ? "true" : "false");
  }
  addToggle.addEventListener("click", function (e) { e.stopPropagation(); setMenu(addMenu.hidden); });
  document.addEventListener("click", function (e) {
    if (!addMenu.hidden && !e.target.closest("#add-control")) setMenu(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (!addMenu.hidden) setMenu(false);
      if (dropMode) cancelDrop();
    }
  });
  document.querySelectorAll("[data-add]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      setMenu(false);
      startAdd(btn.getAttribute("data-add"));
    });
  });

  function startAdd(type) {
    cancelDrop();
    if (type === "address") openSearchDialog("address");
    else openChoiceDialog(type);
  }

  /* ---------- Dialog ---------- */
  function openDialog(html) {
    dialog.innerHTML = html;
    if (!dialog.open) {
      if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
    }
  }
  function closeDialog() {
    if (dialog.open && dialog.close) dialog.close(); else dialog.removeAttribute("open");
    dialog.innerHTML = "";
  }
  dialog.addEventListener("click", function (e) { if (e.target === dialog) closeDialog(); });
  dialog.addEventListener("cancel", function () { setTimeout(function () { dialog.innerHTML = ""; }, 0); });

  function head(title, sub) {
    return '<div class="ad-head"><div><h2 id="add-dialog-title">' + esc(title) + '</h2>' +
      (sub ? '<p class="ad-sub">' + esc(sub) + '</p>' : "") + '</div>' +
      '<button type="button" class="ad-x" data-act="close" aria-label="Close">&times;</button></div>';
  }

  function openSearchDialog(type, preset) {
    var t = TYPES[type];
    var intro = type === "address"
      ? (APP.hasGPX() ? "Centers the map on a city, ZIP code, or address. Your GPX overlays stay as they are; use “Scan area here” to switch." : "Centers the map on a city, ZIP code, or address and loads area overlays around it.")
      : "Type a city, ZIP code, street address, landmark, or “lat, lng” coordinates.";
    openDialog(
      head(type === "address" ? "Search city or ZIP code" : "Add a " + t.label.toLowerCase() + " by location", intro) +
      '<form class="ad-form" id="ad-search-form">' +
        '<label for="ad-query">City, ZIP code, address, or coordinates</label>' +
        '<div class="ad-row">' +
          '<input id="ad-query" type="text" autocomplete="off" placeholder="e.g. Austin, TX · 76426 · Ouray CO · 38.02, -107.67" value="' + esc(preset || "") + '" />' +
          '<button type="submit" class="btn gold" id="ad-search-btn">Find</button>' +
        '</div>' +
      '</form>' +
      '<div class="ad-results" id="ad-results" role="status"></div>'
    );
    var form = document.getElementById("ad-search-form");
    var input = document.getElementById("ad-query");
    var results = document.getElementById("ad-results");
    var btn = document.getElementById("ad-search-btn");
    input.focus();
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = input.value.trim();
      if (!q) { results.innerHTML = '<p class="ad-msg err">Enter a city, 5-digit ZIP code, address, or coordinates.</p>'; input.focus(); return; }
      btn.disabled = true;
      results.innerHTML = '<p class="ad-msg loading">Searching…</p>';
      geocode(q).then(function (list) {
        btn.disabled = false;
        if (!list.length) {
          results.innerHTML = '<p class="ad-msg err">No matches found for “' + esc(q) + '”. Try adding a city or state, or enter “lat, lng”.</p>';
          return;
        }
        results.innerHTML = '<p class="ad-msg">' + (list.length === 1 ? "1 match" : list.length + " matches — pick one") + '</p>' +
          '<ul class="ad-match-list">' + list.map(function (m, i) {
            return '<li><button type="button" class="ad-match" data-i="' + i + '"><span class="add-chip-ico ' + type + '" aria-hidden="true"></span><span><b>' + esc(m.name) + '</b><small>' + esc(m.display) + '</small></span></button></li>';
          }).join("") + '</ul>';
        results.querySelectorAll(".ad-match").forEach(function (b) {
          b.addEventListener("click", function () {
            var m = list[+b.getAttribute("data-i")];
            if (type === "address") {
              closeDialog();
              addPlace({ type: "address", name: m.coords ? (shortName(m.display) || m.name) : m.name, note: "", address: m.display, lat: m.lat, lon: m.lon }, { fly: true });
            } else {
              openDetailsDialog({ type: type, lat: m.lat, lon: m.lon, address: m.display, name: "" });
            }
          });
        });
      }).catch(function (err) {
        btn.disabled = false;
        results.innerHTML = '<p class="ad-msg err">' + esc(err.message) + '</p>';
      });
    });
    dialog.onclick = function (e) {
      if (e.target === dialog) closeDialog();
      if (e.target.closest('[data-act="close"]')) closeDialog();
    };
  }

  function openChoiceDialog(type) {
    var t = TYPES[type];
    openDialog(
      head("Add a " + t.label.toLowerCase(), type === "trailhead" ? "Mark a trailhead on the map, with optional parking or access notes." : "Place a custom pin and give it a name and note.") +
      '<div class="ad-choice">' +
        '<button type="button" class="ad-choice-btn" data-act="click-map"><span class="add-chip-ico ' + type + '" aria-hidden="true"></span><span><b>Click on the map</b><small>Then click where the ' + t.label.toLowerCase() + ' goes</small></span></button>' +
        '<button type="button" class="ad-choice-btn" data-act="by-address"><span class="add-chip-ico address" aria-hidden="true"></span><span><b>Enter an address or coordinates</b><small>Search by street, town, or “lat, lng”</small></span></button>' +
      '</div>'
    );
    dialog.onclick = function (e) {
      if (e.target === dialog || e.target.closest('[data-act="close"]')) { closeDialog(); return; }
      if (e.target.closest('[data-act="click-map"]')) { closeDialog(); beginDrop(type); return; }
      if (e.target.closest('[data-act="by-address"]')) { openSearchDialog(type); }
    };
  }

  var DEFAULT_NAMES = { pin: "Custom Pin", trailhead: "Custom Trailhead" };

  function openDetailsDialog(info, editingId) {
    var existing = editingId ? find(editingId) : null;
    var curType = existing ? existing.type : (info.type === "trailhead" ? "trailhead" : "pin");
    function typeSwitch() {
      if (editingId) return "";
      return '<div class="ad-type" role="radiogroup" aria-label="Marker type">' +
        ["pin", "trailhead"].map(function (k) {
          return '<button type="button" class="ad-type-btn' + (k === curType ? " on" : "") + '" role="radio" aria-checked="' + (k === curType) + '" data-type="' + k + '"><span class="add-chip-ico ' + k + '" aria-hidden="true"></span>' + TYPES[k].label + '</button>';
        }).join("") + '</div>';
    }
    openDialog(
      head(editingId ? "Edit " + TYPES[curType].label.toLowerCase() : "Drop a pin", fmtCoord(info.lat, info.lon) + (info.address ? " · " + info.address : "")) +
      '<form class="ad-form" id="ad-details-form">' +
        typeSwitch() +
        '<label for="ad-name" id="ad-name-label">' + TYPES[curType].label + ' name</label>' +
        '<input id="ad-name" type="text" maxlength="80" value="' + esc(existing ? existing.name : (info.name || "")) + '" />' +
        '<label for="ad-note" id="ad-note-label"></label>' +
        '<textarea id="ad-note" rows="3" maxlength="300">' + esc(existing ? existing.note : "") + '</textarea>' +
        '<div class="ad-actions">' +
          (editingId ? "" : '<button type="button" class="btn alt" data-act="close">Cancel</button>') +
          (editingId ? "" : '<button type="button" class="btn alt" data-act="save-camp">Save camp spot</button>') +
          '<button type="submit" class="btn gold" id="ad-save">Save</button>' +
        '</div>' +
      '</form>'
    );
    var nameIn = document.getElementById("ad-name");
    function paintType() {
      document.getElementById("ad-name-label").textContent = TYPES[curType].label + " name";
      nameIn.placeholder = DEFAULT_NAMES[curType] + (curType === "trailhead" ? " (or e.g. Yankee Boy Basin Trailhead)" : " (or e.g. Camp spot)");
      document.getElementById("ad-note-label").textContent = curType === "trailhead" ? "Notes (parking, access, road conditions…)" : "Note (optional)";
      if (!editingId) document.getElementById("ad-save").textContent = "Save " + TYPES[curType].label;
      dialog.querySelectorAll(".ad-type-btn").forEach(function (b) {
        var on = b.getAttribute("data-type") === curType;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
    }
    paintType();
    dialog.querySelectorAll(".ad-type-btn").forEach(function (b) {
      b.addEventListener("click", function () { curType = b.getAttribute("data-type"); paintType(); nameIn.focus(); });
    });
    nameIn.focus();
    document.getElementById("ad-details-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = nameIn.value.trim() || DEFAULT_NAMES[curType];
      var note = document.getElementById("ad-note").value.trim();
      closeDialog();
      if (editingId && existing) {
        existing.name = name; existing.note = note;
        save(); drawMarkers(); renderList();
        openPlaceModal(existing);
      } else {
        addPlace({ type: curType, name: name, note: note, address: info.address || "", lat: info.lat, lon: info.lon }, { fly: false, open: true });
      }
    });
    dialog.onclick = function (e) {
      if (e.target === dialog || e.target.closest('[data-act="close"]')) closeDialog();
      if (e.target.closest('[data-act="save-camp"]')) {
        closeDialog();
        if (window.TK_CAMP_SPOTS && TK_CAMP_SPOTS.startSaveAt) {
          TK_CAMP_SPOTS.startSaveAt(info.lat, info.lon);
        }
      }
    };
  }

  /* ---------- Drop mode ---------- */
  function beginDrop(type) {
    dropMode = type;
    dropHint.hidden = false;
    dropHintText.textContent = type === "pin"
      ? "Click anywhere on the map to drop a pin \u00b7 Esc to cancel"
      : "Click anywhere on the map to place a trailhead \u00b7 Esc to cancel";
    map.getContainer().classList.add("drop-cursor");
    syncDropBtn();
  }
  function cancelDrop() {
    dropMode = null;
    dropHint.hidden = true;
    map.getContainer().classList.remove("drop-cursor");
    syncDropBtn();
  }
  var dropPinBtn = document.getElementById("btn-drop-pin");
  function syncDropBtn() {
    var on = dropMode === "pin";
    dropPinBtn.classList.toggle("active", on);
    dropPinBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  dropPinBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    setMenu(false);
    if (dropMode === "pin") { cancelDrop(); return; }
    beginDrop("pin");
  });

  /* Right-click (desktop) or long-press (mobile) opens the pin dialog at that spot. */
  function openPinAt(latlng) {
    if (!latlng) return;
    cancelDrop();
    setMenu(false);
    map.closePopup();
    if (window.TK_CAMP_SPOTS && TK_CAMP_SPOTS.openPinChoice) {
      TK_CAMP_SPOTS.openPinChoice(latlng);
      return;
    }
    openDetailsDialog({ type: "pin", lat: latlng.lat, lon: latlng.lng, address: "" });
  }
  map.on("contextmenu", function (e) {
    if (e.originalEvent) e.originalEvent.preventDefault();
    openPinAt(e && (e.lngLat || e.latlng));
  });
  (function longPress() {
    var c = map.getContainer();
    var timer = null, sx = 0, sy = 0, fired = false;
    function clear() { if (timer) { clearTimeout(timer); timer = null; } }
    c.addEventListener("touchstart", function (e) {
      clear();
      if (e.touches.length !== 1 || dropMode) return;
      var t = e.touches[0];
      sx = t.clientX; sy = t.clientY;
      timer = setTimeout(function () {
        timer = null;
        fired = true;
        var r = c.getBoundingClientRect();
        openPinAt(map.containerPointToLatLng([sx - r.left, sy - r.top]));
      }, 600);
    }, { passive: true });
    c.addEventListener("touchmove", function (e) {
      if (!timer) return;
      var t = e.touches[0];
      if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) clear();
    }, { passive: true });
    c.addEventListener("touchend", function (e) {
      clear();
      if (fired) { fired = false; e.preventDefault(); }
    });
    c.addEventListener("touchcancel", clear, { passive: true });
  })();
  document.getElementById("btn-drop-cancel").addEventListener("click", cancelDrop);
  map.on("click", function (e) {
    if (!dropMode) return;
    var ll = e && (e.lngLat || e.latlng);
    if (!ll) return;
    var type = dropMode;
    cancelDrop();
    openDetailsDialog({ type: type, lat: ll.lat, lon: ll.lng, address: "" });
  });

  /* ---------- Places ---------- */
  function addPlace(p, opts) {
    opts = opts || {};
    p.id = uid();
    places.push(p);
    save();
    drawMarkers();
    renderList();
    if (opts.fly !== false || p.type === "address") {
      map.setView([p.lat, p.lon], p.type === "address" ? 12 : Math.max(map.getZoom(), 12));
    }
    if (p.type === "address" && !APP.hasGPX()) {
      scanHere(p);
    } else if (opts.open !== false || p.type === "address") {
      openPlaceModal(p);
    }
    if (p.type === "address" && APP.hasGPX()) {
      openPlaceModal(p);
    }
  }

  function scanHere(p) {
    APP.scanAround({ id: p.id, lat: p.lat, lon: p.lon, name: p.name, typeLabel: TYPES[p.type].label.toLowerCase() }, { fly: false });
    saveScan(p.id);
    drawMarkers();
    renderList();
  }

  function removePlace(id) {
    var p = find(id);
    if (!p) return;
    places = places.filter(function (x) { return x.id !== id; });
    save();
    if (loadScan() === id) saveScan(null);
    APP.dropPointScanIf(id);
    drawMarkers();
    renderList();
  }

  function popupHtml(p) {
    var t = TYPES[p.type];
    var scan = APP.pointScan();
    var isCenter = scan && scan.id === p.id && APP.scanIsPoint();
    var html = '<div class="pop-cat" style="color:' + t.color + '">Your ' + t.label + '</div>' +
      '<div class="pop-title">' + esc(p.name) + '</div>' +
      (p.note ? '<div class="pop-sub up-note">' + esc(p.note) + '</div>' : "") +
      (p.address && p.address !== p.name ? '<div class="pop-sub">' + esc(p.address) + '</div>' : "") +
      '<div class="pop-sub up-coords">' + fmtCoord(p.lat, p.lon) + '</div>' +
      '<div class="pop-links">' +
        '<a href="' + gUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google Maps</a>' +
        '<a href="' + aUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple Maps</a>' +
      '</div>' +
      '<div class="up-pop-actions">' +
        (isCenter
          ? '<span class="up-center-tag">Area scanned here</span>'
          : '<button type="button" class="btn gold sm" data-up="scan" data-id="' + p.id + '">Scan area here</button>') +
        (p.type !== "address" ? '<button type="button" class="btn alt sm" data-up="edit" data-id="' + p.id + '">Edit</button>' : "") +
        '<button type="button" class="btn alt sm" data-up="remove" data-id="' + p.id + '">Remove</button>' +
      '</div>';
    return html;
  }

  function openPlaceModal(p) {
    if (!APP.openUserPlaceModal) return;
    var t = TYPES[p.type];
    var scan = APP.pointScan();
    var isCenter = !!(scan && scan.id === p.id && APP.scanIsPoint());
    var bgMap = { address: "#ccfbf1", pin: "#fee2e2", trailhead: "#fef3c7" };
    APP.openUserPlaceModal({
      id: "user:" + p.id,
      userPlaceId: p.id,
      userPlaceType: p.type,
      isUserPlace: true,
      isScanCenter: isCenter,
      name: p.name,
      category: p.type === "trailhead" ? "hiking" : "mustsee",
      subtype: "Your " + t.label,
      badgeText: "Your " + t.label,
      accentColor: t.color,
      accentBg: bgMap[p.type] || "#f1f5f9",
      accentIcon: t.icon,
      lat: p.lat,
      lon: p.lon,
      address: p.address || "",
      note: p.note || "",
      description: p.note || "",
      specs: [],
      media: {}
    });
  }

  function drawMarkers() {
    markerList.forEach(function (m) { m.remove(); });
    markerList = [];
    markers = {};
    places.forEach(function (p) {
      var t = TYPES[p.type];
      var el = document.createElement("div");
      el.className = "up-marker-wrap";
      el.innerHTML = '<div class="up-marker ' + p.type + '" style="--c:' + t.color + '"><span>' + t.icon + '</span></div>';
      el.title = t.label + ": " + p.name + (p.type !== "address" ? " (drag to move)" : "");
      var mk = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
        draggable: p.type !== "address"
      }).setLngLat([p.lon, p.lat]).addTo(map);
      (function (place, markerEl) {
        markerEl.addEventListener("click", function (ev) {
          if (dropMode) return;
          ev.stopPropagation();
          openPlaceModal(place);
        });
      })(p, el);
      if (p.type !== "address") {
        (function (place, marker) {
          marker.on("dragend", function () {
            var ll = marker.getLngLat();
            place.lat = ll.lat; place.lon = ll.lng;
            place.address = "";
            save();
            if (window.TK_ITEM_MODAL && window.TK_ITEM_MODAL.currentId() === "user:" + place.id) openPlaceModal(place);
            renderList();
            var scan = APP.pointScan();
            if (scan && scan.id === place.id) {
              scan.lat = ll.lat; scan.lon = ll.lng;
              APP.refreshPanelHead();
            }
          });
        })(p, mk);
      }
      markerList.push(mk);
      markers[p.id] = mk;
    });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-up]");
    if (!b) return;
    var id = b.getAttribute("data-id");
    var p = find(id);
    if (!p) return;
    var act = b.getAttribute("data-up");
    if (act === "scan") { map.closePopup(); if (APP.closeItemModal) APP.closeItemModal(); scanHere(p); }
    else if (act === "remove") { map.closePopup(); if (APP.closeItemModal) APP.closeItemModal(); removePlace(id); }
    else if (act === "edit") { map.closePopup(); if (APP.closeItemModal) APP.closeItemModal(); openDetailsDialog(p, id); }
    else if (act === "focus") { focusPlace(id); }
  });

  function focusPlace(id) {
    var p = find(id);
    if (!p) return;
    document.getElementById("area-panel").classList.remove("open");
    map.setView([p.lat, p.lon], Math.max(map.getZoom(), 13));
    openPlaceModal(p);
  }

  /* ---------- Side panel list ---------- */
  function renderList() {
    myCount.textContent = String(places.length);
    if (APP.refreshRadio) setTimeout(APP.refreshRadio, 0);
    if (!places.length) {
      myPlaces.hidden = true;
      if (!APP.hasScan() && !APP.hasGPX() && !(APP.isLiveMode && APP.isLiveMode())) {
        welcomeCardEl.hidden = false;
        overlayBarEl.hidden = true;
      }
      APP.hidePanelIfIdle();
      return;
    }
    myPlaces.hidden = false;
    APP.showPanelForPlaces();
    var scan = APP.pointScan();
    myList.innerHTML = places.map(function (p) {
      var t = TYPES[p.type];
      var isCenter = scan && scan.id === p.id && APP.scanIsPoint();
      return '<li class="up-item" data-id="' + p.id + '">' +
        '<button type="button" class="up-main" data-up="focus" data-id="' + p.id + '">' +
          '<span class="up-badge ' + p.type + '" style="--c:' + t.color + '"><span class="up-badge-ico">' + t.icon + '</span>' + t.label + '</span>' +
          '<b>' + esc(p.name) + '</b>' +
          (p.note ? '<small>' + esc(p.note) + '</small>' : (p.address && p.address !== p.name ? '<small>' + esc(p.address) + '</small>' : "")) +
          '<small class="up-coords">' + fmtCoord(p.lat, p.lon) + (isCenter ? ' · <span class="up-center-tag">Area center</span>' : "") + '</small>' +
        '</button>' +
        '<div class="up-actions">' +
          (isCenter ? "" : '<button type="button" class="mini-link" data-up="scan" data-id="' + p.id + '">Scan area here</button>') +
          '<a class="mini-link" href="' + gUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google</a>' +
          '<a class="mini-link" href="' + aUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple</a>' +
          (p.type !== "address" ? '<button type="button" class="mini-link" data-up="edit" data-id="' + p.id + '">Edit</button>' : "") +
          '<button type="button" class="mini-link danger" data-up="remove" data-id="' + p.id + '">Remove</button>' +
        '</div>' +
      '</li>';
    }).join("");
  }

  var collapsed = false;
  document.getElementById("my-places-toggle").addEventListener("click", function () {
    collapsed = !collapsed;
    myList.hidden = collapsed;
    this.setAttribute("aria-expanded", collapsed ? "false" : "true");
    myPlaces.classList.toggle("collapsed", collapsed);
  });
  document.getElementById("btn-my-places-clear").addEventListener("click", function () {
    var btn = this;
    if (!btn.classList.contains("armed")) {
      btn.classList.add("armed");
      btn.textContent = "Confirm clear all";
      setTimeout(function () { btn.classList.remove("armed"); btn.textContent = "Clear all"; }, 4000);
      return;
    }
    btn.classList.remove("armed"); btn.textContent = "Clear all";
    var scan = APP.pointScan();
    places = [];
    save();
    saveScan(null);
    map.closePopup();
    if (scan) APP.dropPointScanIf(scan.id);
    drawMarkers();
    renderList();
  });

  APP.onAreaCleared = function () {
    saveScan(null);
    renderList();
  };

  /* Re-render list badges when scans change (center tag) */
  map.on("popupopen", function () { /* popups are rebuilt on drawMarkers */ });

  /* ---------- Init ---------- */
  drawMarkers();
  renderList();
  // Restore the last address/place area scan after a refresh (no GPX is loaded on page load).
  var scanId = loadScan();
  var scanPlace = scanId && find(scanId);
  if (scanPlace && !APP.hasGPX()) {
    APP.scanAround({ id: scanPlace.id, lat: scanPlace.lat, lon: scanPlace.lon, name: scanPlace.name, typeLabel: TYPES[scanPlace.type].label.toLowerCase() });
    renderList();
  }

  window.TK_USER_PLACES = {
    list: function () { return places.slice(); },
    onAreaCleared: APP.onAreaCleared,
    refresh: function () { drawMarkers(); renderList(); },
    openPinDialog: function (info) {
      openDetailsDialog({ type: "pin", lat: info.lat, lon: info.lon, address: info.address || "" });
    }
  };

  // Keep "Area center" tag in sync after scans triggered elsewhere (e.g. GPX cleared).
  var origRefresh = APP.refreshPanelHead;
  APP.refreshPanelHead = function () { origRefresh(); renderList(); };
})();
