/* TK Adventure Co. — Simple GPX Area Map Controller */
(function () {
  "use strict";

  var CATEGORIES = window.TK_OVERLAYS.CATEGORIES;
  var CAT_MAP = window.TK_OVERLAYS.CAT_MAP;

  var state = {
    gpx: null,
    places: [],
    activeOverlays: {},
    listFilter: "all",
    search: "",
    selectedId: null,
    loading: false,
    error: null,
    /* Area scan centered on a user-added address/pin/trailhead (used when no GPX is loaded,
       or when the user clicks "Scan area here" on one of their places). */
    pointScan: null,
    scanSeq: 0,
    osmPlaces: [],
    radioPlaces: [],
    radioSeq: 0
  };

  /* ---------- Ham & NOAA Radio (within 50 mi of the route, scanned address, and user places) ---------- */
  function userPlacesList() {
    return window.TK_USER_PLACES ? window.TK_USER_PLACES.list() : [];
  }
  function radioRefs() {
    var refs = [];
    if (state.gpx && state.gpx.sampledPoints) {
      state.gpx.sampledPoints.forEach(function (p) { refs.push({ lat: p.lat, lon: p.lon, label: "route" }); });
    }
    if (state.pointScan && !state.gpx) refs.push({ lat: state.pointScan.lat, lon: state.pointScan.lon, label: state.pointScan.name });
    userPlacesList().forEach(function (p) { refs.push({ lat: p.lat, lon: p.lon, label: p.name }); });
    return refs;
  }
  function pinsOnlyMode() {
    return !currentScanSource() && userPlacesList().length > 0;
  }
  function combinePlaces() {
    state.places = state.osmPlaces.concat(state.radioPlaces);
  }
  function refreshRadio() {
    if (!window.TK_RADIO) return;
    var refs = radioRefs();
    var seq = ++state.radioSeq;
    if (!refs.length) {
      state.radioPlaces = [];
      combinePlaces();
      if (!state.loading) {
        drawPlaceOverlays();
        renderOverlayTiles();
        renderFilterPills();
        renderPlaceList();
      }
      return;
    }
    window.TK_RADIO.findNearby(refs).then(function (items) {
      if (seq !== state.radioSeq) return;
      state.radioPlaces = items;
      combinePlaces();
      if (pinsOnlyMode()) showRadioOnlyWorkspace();
      drawPlaceOverlays();
      renderOverlayTiles();
      renderFilterPills();
      renderPlaceList();
    }).catch(function (err) {
      if (seq !== state.radioSeq) return;
      console.warn("Radio data unavailable:", err);
    });
  }
  function showRadioOnlyWorkspace() {
    welcomeCard.hidden = true;
    overlayBar.hidden = false;
    areaPanel.hidden = false;
    mobileDrawerBtn.hidden = false;
    var kicker = document.getElementById("route-kicker");
    kicker.textContent = "Your pins & places";
    routeNameEl.textContent = "Ham & NOAA radio within 50 mi";
    routeStatsEl.innerHTML = '<div class="stat-chip"><b>' + userPlacesList().length + '</b><span>saved place' + (userPlacesList().length === 1 ? '' : 's') + '</span></div>';
    document.getElementById("btn-clear-route").hidden = true;
    var sortEl = document.querySelector(".list-sort");
    if (sortEl) sortEl.textContent = "Sorted by distance";
    setTimeout(function () { map.invalidateSize(); }, 30);
  }

  function scanIsPoint() { return !!state.pointScan && (!state.gpx || state.pointScan.override); }
  function pointSource(p) {
    return {
      bounds: { south: p.lat - 0.01, north: p.lat + 0.01, west: p.lon - 0.012, east: p.lon + 0.012 },
      sampledPoints: [{ lat: p.lat, lon: p.lon }]
    };
  }
  function currentScanSource() {
    if (scanIsPoint()) return pointSource(state.pointScan);
    return state.gpx;
  }

  CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = true; });

  // DOM refs
  var fileInput = document.getElementById("gpx-file-input");
  var welcomeCard = document.getElementById("welcome-card");
  var welcomeDrop = document.getElementById("welcome-dropzone");
  var overlayBar = document.getElementById("overlay-bar");
  var overlayTilesEl = document.getElementById("overlay-tiles");
  var areaPanel = document.getElementById("area-panel");
  var routeNameEl = document.getElementById("route-name");
  var routeStatsEl = document.getElementById("route-stats");
  var panelStatusEl = document.getElementById("panel-status");
  var filterPillsEl = document.getElementById("filter-pills");
  var searchInput = document.getElementById("place-search");
  var listSummaryEl = document.getElementById("list-summary");
  var placeListEl = document.getElementById("place-list");
  var dropScrim = document.getElementById("drop-scrim");
  var toastEl = document.getElementById("toast");
  var mobileDrawerBtn = document.getElementById("mobile-drawer-btn");
  var mobileDrawerLabel = document.getElementById("mobile-drawer-label");

  // Initialize Leaflet Map
  var map = L.map("map", {
    center: [38.5, -106.8],
    zoom: 6,
    zoomControl: true
  });

  var basemaps = {
    street: L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }),
    topo: L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      maxZoom: 17,
      attribution: 'Map data: &copy; OpenStreetMap, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>'
    }),
    satellite: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 18,
      attribution: "Tiles &copy; Esri"
    })
  };
  var activeBasemap = "street";
  basemaps.street.addTo(map);

  var gpxLayerGroup = L.layerGroup().addTo(map);
  var overlayGroups = {};
  CATEGORIES.forEach(function (c) {
    overlayGroups[c.id] = L.layerGroup().addTo(map);
  });

  // Lookup maps for bidirectional sync
  var markersById = {};
  var trailsById = {};

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4200);
  }

  function googleMapsUrl(lat, lon) {
    return "https://www.google.com/maps/dir/?api=1&destination=" + lat.toFixed(6) + "," + lon.toFixed(6);
  }
  function appleMapsUrl(lat, lon, name) {
    return "https://maps.apple.com/?daddr=" + lat.toFixed(6) + "," + lon.toFixed(6) + "&q=" + encodeURIComponent(name || "Destination");
  }

  function formatDist(mi) {
    if (mi < 0.1) return scanIsPoint() ? "At center" : "On route";
    if (mi < 10) return mi.toFixed(1) + " mi";
    return Math.round(mi) + " mi";
  }

  // Basemap switcher
  document.querySelectorAll(".bm-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var key = btn.getAttribute("data-basemap");
      if (!basemaps[key] || key === activeBasemap) return;
      map.removeLayer(basemaps[activeBasemap]);
      basemaps[key].addTo(map);
      activeBasemap = key;
      document.querySelectorAll(".bm-btn").forEach(function (b) {
        var on = b === btn;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    });
  });

  // Render GPX on Map
  function drawGPX(gpx) {
    gpxLayerGroup.clearLayers();
    gpx.lines.forEach(function (line) {
      var latlngs = line.map(function (pt) { return [pt.lat, pt.lon]; });
      // White halo for contrast over topo & satellite
      L.polyline(latlngs, {
        color: "#ffffff",
        weight: 7,
        opacity: 0.9,
        lineJoin: "round",
        lineCap: "round"
      }).addTo(gpxLayerGroup);
      // Primary TK Red track line
      L.polyline(latlngs, {
        color: "#c8102e",
        weight: 4,
        opacity: 0.98,
        lineJoin: "round",
        lineCap: "round"
      }).addTo(gpxLayerGroup);
    });

    if (gpx.startPoint) {
      L.marker([gpx.startPoint.lat, gpx.startPoint.lon], {
        icon: L.divIcon({
          className: "",
          html: '<div class="tk-end-pin start" title="Start">S</div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        }),
        zIndexOffset: 600
      }).bindPopup('<div class="pop-title">Route Start</div>').addTo(gpxLayerGroup);
    }

    if (gpx.endPoint && gpx.lines.length) {
      var sameAsStart = gpx.startPoint &&
        window.TK_GPX.haversineMiles(gpx.startPoint.lat, gpx.startPoint.lon, gpx.endPoint.lat, gpx.endPoint.lon) < 0.08;
      if (!sameAsStart) {
        L.marker([gpx.endPoint.lat, gpx.endPoint.lon], {
          icon: L.divIcon({
            className: "",
            html: '<div class="tk-end-pin end" title="End">E</div>',
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          }),
          zIndexOffset: 600
        }).bindPopup('<div class="pop-title">Route End</div>').addTo(gpxLayerGroup);
      }
    }

    gpx.waypoints.forEach(function (wp) {
      L.marker([wp.lat, wp.lon], {
        icon: L.divIcon({
          className: "",
          html: '<div class="tk-wpt-pin"></div>',
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        }),
        zIndexOffset: 500
      }).bindPopup(
        '<div class="pop-cat" style="color:#111">GPX Waypoint</div>' +
        '<div class="pop-title">' + esc(wp.name) + '</div>' +
        (wp.desc ? '<div class="pop-sub">' + esc(wp.desc) + '</div>' : '')
      ).addTo(gpxLayerGroup);
    });

    fitToRoute();
  }

  function fitToRoute() {
    if (scanIsPoint() && !state.gpx) {
      map.setView([state.pointScan.lat, state.pointScan.lon], 12);
      return;
    }
    if (!state.gpx) return;
    var b = state.gpx.bounds;
    var bounds = L.latLngBounds([b.south, b.west], [b.north, b.east]);
    map.fitBounds(bounds, { paddingTopLeft: [40, 40], paddingBottomRight: [40, 130], maxZoom: 14 });
  }

  function renderRouteStats(gpx) {
    routeNameEl.textContent = gpx.name;
    var s = gpx.stats;
    var chips = [];
    chips.push('<div class="stat-chip"><b>' + (s.distanceMi >= 10 ? s.distanceMi.toFixed(1) : s.distanceMi.toFixed(2)) + ' mi</b><span>distance</span></div>');
    if (s.hasElevation) {
      if (s.elevationGainFt !== null) {
        chips.push('<div class="stat-chip"><b>+' + s.elevationGainFt.toLocaleString() + ' ft</b><span>gain</span></div>');
      }
      if (s.elevationMinFt !== null && s.elevationMaxFt !== null) {
        chips.push('<div class="stat-chip"><b>' + s.elevationMinFt.toLocaleString() + '–' + s.elevationMaxFt.toLocaleString() + ' ft</b><span>elev</span></div>');
      }
    }
    if (s.waypointCount > 0) {
      chips.push('<div class="stat-chip"><b>' + s.waypointCount + '</b><span>waypoint' + (s.waypointCount === 1 ? '' : 's') + '</span></div>');
    }
    routeStatsEl.innerHTML = chips.join("");
  }

  function categoryCounts() {
    var counts = {};
    CATEGORIES.forEach(function (c) { counts[c.id] = 0; });
    state.places.forEach(function (p) {
      if (counts[p.category] !== undefined) counts[p.category]++;
    });
    return counts;
  }

  // Render 6-category Overlay Tile Bar
  function renderOverlayTiles() {
    var counts = categoryCounts();
    overlayTilesEl.innerHTML = "";
    CATEGORIES.forEach(function (cat) {
      var on = !!state.activeOverlays[cat.id];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ov-tile" + (on ? " on" : "");
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("data-cat", cat.id);
      btn.style.setProperty("--cat-color", cat.color);
      btn.style.setProperty("--cat-bg", cat.bg);
      btn.innerHTML =
        '<div class="ov-tile-top">' +
          '<span class="ov-ico" aria-hidden="true">' + cat.icon + '</span>' +
          '<span class="ov-count">' + (state.loading ? "&hellip;" : counts[cat.id]) + '</span>' +
        '</div>' +
        '<span class="ov-label">' + esc(cat.label) + '</span>';

      btn.addEventListener("click", function () {
        toggleOverlay(cat.id);
      });
      overlayTilesEl.appendChild(btn);
    });
  }

  function toggleOverlay(catId) {
    state.activeOverlays[catId] = !state.activeOverlays[catId];
    syncOverlayLayers();
    renderOverlayTiles();
    renderPlaceList();
  }

  function setAllOverlays(on) {
    CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = on; });
    syncOverlayLayers();
    renderOverlayTiles();
    renderPlaceList();
  }

  function syncOverlayLayers() {
    CATEGORIES.forEach(function (c) {
      var grp = overlayGroups[c.id];
      var shouldShow = !!state.activeOverlays[c.id];
      if (shouldShow && !map.hasLayer(grp)) grp.addTo(map);
      if (!shouldShow && map.hasLayer(grp)) map.removeLayer(grp);
    });
  }

  function radioDistText(p) {
    var d = p.distanceMi < 10 ? p.distanceMi.toFixed(1) : String(Math.round(p.distanceMi));
    var near = p.nearestLabel && p.nearestLabel !== "route" ? p.nearestLabel : (p.nearestLabel === "route" ? "route" : "your places");
    return d + " mi from " + near;
  }

  function makePopupHtml(p) {
    var cat = CAT_MAP[p.category];
    var parts = [];
    parts.push('<div class="pop-cat" style="color:' + (p.category === "radio" ? RADIO_COLORS[p.radioKind] : cat.color) + '">' + (p.subtype === "Trailhead" ? "&#9650; Trailhead &middot; " : "") + (p.category === "radio" ? esc(p.subtype) : esc(cat.label) + (p.subtype === "Trailhead" ? "" : ' &middot; ' + esc(p.subtype))) + '</div>');
    parts.push('<div class="pop-title">' + esc(p.name) + '</div>');
    if (p.category === "radio") {
      parts.push('<div class="pop-sub">' + esc(radioDistText(p)) + '</div>');
      parts.push('<div class="radio-rows">' + p.radioRows.map(function (r) { return '<div><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>'; }).join("") + '</div>');
    } else {
    parts.push('<div class="pop-sub">' + esc(formatDist(p.distanceMi)) + (scanIsPoint() ? ' from center' : ' from route') + '</div>');
    }
    if (p.hours) parts.push('<div class="pop-sub"><b>Hours:</b> ' + esc(p.hours) + '</div>');
    if (p.category !== "radio") {
      if (p.address) parts.push('<div class="pop-sub">' + esc(p.address) + '</div>');
      if (p.details.length) parts.push('<div class="pop-sub">' + esc(p.details.join(" · ")) + '</div>');
    }
    var links = [
      '<a href="' + googleMapsUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google Maps</a>',
      '<a href="' + appleMapsUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple Maps</a>'
    ];
    if (p.phone) links.push('<a href="tel:' + esc(p.phone) + '">' + esc(p.phone) + '</a>');
    if (p.website) links.push('<a href="' + esc(p.website) + '" target="_blank" rel="noopener">Website</a>');
    parts.push('<div class="pop-links">' + links.join("") + '</div>');
    return parts.join("");
  }

  var RADIO_COLORS = { noaa: "#0e7490", ham: "#4338ca", gmrs: "#a16207" };
  var RADIO_ICONS = {
    noaa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3z"/><path d="M3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>',
    ham: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V10"/><circle cx="12" cy="8" r="1.8"/><path d="M8.8 4.8a4.5 4.5 0 0 0 0 6.4"/><path d="M15.2 4.8a4.5 4.5 0 0 1 0 6.4"/></svg>',
    gmrs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="8" width="10" height="13" rx="2"/><path d="M12 8V3"/><path d="M10 12h4"/></svg>'
  };

  function drawPlaceOverlays() {
    CATEGORIES.forEach(function (c) { overlayGroups[c.id].clearLayers(); });
    markersById = {};
    trailsById = {};

    state.places.forEach(function (p) {
      var cat = CAT_MAP[p.category];
      var grp = overlayGroups[p.category];

      // Render hiking trail polylines when geometry is present
      if (p.category === "hiking" && p.lines && p.lines.length) {
        var trailLayers = [];
        p.lines.forEach(function (seg) {
          var pl = L.polyline(seg, {
            color: cat.color,
            weight: 3,
            opacity: 0.85,
            dashArray: "6 5"
          }).bindPopup(makePopupHtml(p));
          pl.on("click", function () { selectPlace(p.id, false); });
          pl.addTo(grp);
          trailLayers.push(pl);
        });
        trailsById[p.id] = trailLayers;
      }

      var marker = L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: "",
          html: '<div class="tk-pin' + (p.category === "radio" ? " radio-" + p.radioKind : "") + '" style="--cat-color:' + (p.category === "radio" ? RADIO_COLORS[p.radioKind] : cat.color) + '">' + (p.category === "radio" ? RADIO_ICONS[p.radioKind] : cat.icon) + '</div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        })
      }).bindPopup(makePopupHtml(p));

      marker.on("click", function () {
        selectPlace(p.id, false);
      });
      marker.addTo(grp);
      markersById[p.id] = marker;
    });

    syncOverlayLayers();
  }

  function renderFilterPills() {
    var counts = categoryCounts();
    var html = '<button type="button" class="fpill' + (state.listFilter === "all" ? " on" : "") + '" data-filter="all">All (' + state.places.length + ')</button>';
    CATEGORIES.forEach(function (cat) {
      var on = state.listFilter === cat.id;
      html +=
        '<button type="button" class="fpill' + (on ? " on" : "") + '" data-filter="' + cat.id + '">' +
          '<span class="fdot" style="background:' + cat.color + '"></span>' +
          esc(cat.shortLabel) + ' (' + counts[cat.id] + ')' +
        '</button>';
    });
    filterPillsEl.innerHTML = html;
    filterPillsEl.querySelectorAll(".fpill").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.listFilter = btn.getAttribute("data-filter");
        // If user filters to a specific category whose map overlay is off, turn it on
        if (state.listFilter !== "all" && !state.activeOverlays[state.listFilter]) {
          state.activeOverlays[state.listFilter] = true;
          syncOverlayLayers();
          renderOverlayTiles();
        }
        renderFilterPills();
        renderPlaceList();
      });
    });
  }

  function visiblePlaces() {
    var q = state.search.trim().toLowerCase();
    return state.places.filter(function (p) {
      if (state.listFilter !== "all" && p.category !== state.listFilter) return false;
      if (state.listFilter === "all" && !state.activeOverlays[p.category]) return false;
      if (q) {
        var hay = (p.name + " " + p.subtype + " " + p.address + " " + p.details.join(" ") + " " + (p.radioRows || []).map(function (r) { return r[1]; }).join(" ")).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderPlaceList() {
    var list = visiblePlaces();
    var total = state.places.length;
    listSummaryEl.textContent = list.length + (list.length === 1 ? " place" : " places") + " shown";
    mobileDrawerLabel.textContent = "Area Guide (" + total + ")";

    if (state.loading) {
      placeListEl.innerHTML = '<li class="place-empty">Scanning the area around your GPX route&hellip;</li>';
      return;
    }
    if (!list.length) {
      placeListEl.innerHTML = '<li class="place-empty">No places match the current overlay toggles or search.</li>';
      return;
    }

    var frag = document.createDocumentFragment();
    list.forEach(function (p) {
      var cat = CAT_MAP[p.category];
      var li = document.createElement("li");
      li.className = "place-card" + (state.selectedId === p.id ? " active" : "");
      li.setAttribute("data-place-id", p.id);
      li.style.setProperty("--cat-color", cat.color);
      li.style.setProperty("--cat-bg", cat.bg);

      var metaLines = [];
      var tagsHtml;
      if (p.category === "radio") {
        tagsHtml = '<div class="radio-rows">' + p.radioRows.map(function (r) { return '<div><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>'; }).join("") +
          '<div><span>Distance</span><b>' + esc(radioDistText(p)) + '</b></div></div>';
      } else {
      if (p.hours) metaLines.push("<div>Hours: " + esc(p.hours) + "</div>");
      if (p.address) metaLines.push("<div>" + esc(p.address) + "</div>");

      tagsHtml = p.details.length
        ? '<div class="pc-tags">' + p.details.map(function (d) { return '<span class="pc-tag">' + esc(d) + '</span>'; }).join("") + '</div>'
        : "";
      }

      var links = [
        '<a href="' + googleMapsUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google Maps</a>',
        '<a href="' + appleMapsUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple Maps</a>'
      ];
      if (p.phone) links.push('<a href="tel:' + esc(p.phone) + '">' + esc(p.phone) + '</a>');
      if (p.website) links.push('<a href="' + esc(p.website) + '" target="_blank" rel="noopener">Website</a>');

      li.innerHTML =
        '<div class="pc-top">' +
          '<span class="pc-badge' + (p.subtype === "Trailhead" ? " trailhead" : "") + (p.category === "radio" ? " radio-" + p.radioKind : "") + '">' + (p.subtype === "Trailhead" ? "&#9650; Trailhead" : p.category === "radio" ? esc(p.subtype) : esc(cat.shortLabel) + ' &middot; ' + esc(p.subtype)) + '</span>' +
          '<span class="pc-dist">' + esc(p.category === "radio" ? (p.distanceMi < 10 ? p.distanceMi.toFixed(1) : String(Math.round(p.distanceMi))) + " mi" : formatDist(p.distanceMi)) + '</span>' +
        '</div>' +
        '<h3 class="pc-name">' + esc(p.name) + '</h3>' +
        (metaLines.length ? '<div class="pc-meta">' + metaLines.join("") + '</div>' : "") +
        tagsHtml +
        '<div class="pc-links">' + links.join("") + '</div>';

      li.addEventListener("click", function (e) {
        if (e.target && e.target.closest("a")) return;
        selectPlace(p.id, true);
      });
      frag.appendChild(li);
    });

    placeListEl.innerHTML = "";
    placeListEl.appendChild(frag);
  }

  function selectPlace(id, panMap) {
    state.selectedId = id;
    var place = null;
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].id === id) { place = state.places[i]; break; }
    }
    if (!place) return;

    // Highlight active card
    placeListEl.querySelectorAll(".place-card").forEach(function (card) {
      var match = card.getAttribute("data-place-id") === id;
      card.classList.toggle("active", match);
      if (match && !panMap) {
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });

    // Highlight marker
    Object.keys(markersById).forEach(function (k) {
      var el = markersById[k].getElement();
      if (el) {
        var pin = el.querySelector(".tk-pin");
        if (pin) pin.classList.toggle("selected", k === id);
      }
    });

    if (panMap) {
      if (!state.activeOverlays[place.category]) {
        state.activeOverlays[place.category] = true;
        syncOverlayLayers();
        renderOverlayTiles();
      }
      var marker = markersById[id];
      if (marker) {
        map.setView([place.lat, place.lon], Math.max(map.getZoom(), 13), { animate: true });
        marker.openPopup();
      }
      // Close mobile drawer so user sees the map marker
      areaPanel.classList.remove("open");
      mobileDrawerBtn.setAttribute("aria-expanded", "false");
    }
  }

  function setStatus(kind, html) {
    if (!html) {
      panelStatusEl.hidden = true;
      panelStatusEl.className = "panel-status";
      panelStatusEl.innerHTML = "";
      return;
    }
    panelStatusEl.hidden = false;
    panelStatusEl.className = "panel-status " + (kind || "");
    panelStatusEl.innerHTML = html;
  }

  function fetchOverlaysForCurrentGPX() {
    var source = currentScanSource();
    if (!source) return;
    var seq = ++state.scanSeq;
    state.loading = true;
    state.error = null;
    state.osmPlaces = [];
    combinePlaces();
    state.selectedId = null;
    refreshRadio();

    setStatus("loading", "<span>Loading camp sites, trails, fuel, food, emergency &amp; must-see sites&hellip;</span>");
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();

    window.TK_OVERLAYS.fetchForGPX(source)
      .then(function (result) {
        if (seq !== state.scanSeq) return;
        state.loading = false;
        state.osmPlaces = result.places;
        combinePlaces();
        if (result.bbox.clipped) {
          setStatus("", "<span>Showing area highlights around the route center (long route capped for speed).</span>");
        } else {
          setStatus("", "");
        }
        drawPlaceOverlays();
        renderOverlayTiles();
        renderFilterPills();
        renderPlaceList();
      })
      .catch(function (err) {
        if (seq !== state.scanSeq) return;
        state.loading = false;
        state.error = (err && err.message) || "Could not load area overlays.";
        setStatus(
          "err",
          '<span>' + esc(state.error) + '</span><button type="button" class="btn alt sm" id="btn-retry-overlays">Retry</button>'
        );
        var retryBtn = document.getElementById("btn-retry-overlays");
        if (retryBtn) retryBtn.addEventListener("click", fetchOverlaysForCurrentGPX);
        renderOverlayTiles();
        renderPlaceList();
      });
  }

  function loadGPXText(xmlText, fileName) {
    try {
      var parsed = window.TK_GPX.parse(xmlText, fileName);
      state.gpx = parsed;
      if (state.pointScan) state.pointScan.override = false;
      updatePanelHead();
      state.listFilter = "all";
      state.search = "";
      searchInput.value = "";
      CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = true; });

      welcomeCard.hidden = true;
      overlayBar.hidden = false;
      areaPanel.hidden = false;
      mobileDrawerBtn.hidden = false;

      // Let flex layout settle before Leaflet recalculates size & fits bounds
      setTimeout(function () {
        map.invalidateSize();
        drawGPX(parsed);
      }, 30);

      renderRouteStats(parsed);
      fetchOverlaysForCurrentGPX();
    } catch (err) {
      showToast((err && err.message) || "Could not read that GPX file.");
    }
  }

  function handleFile(file) {
    if (!file) return;
    if (!/\.gpx$/i.test(file.name) && file.type && !/xml|gpx/i.test(file.type)) {
      showToast("Please choose a .gpx file.");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      loadGPXText(reader.result, file.name);
    };
    reader.onerror = function () {
      showToast("Could not read the selected file.");
    };
    reader.readAsText(file);
  }

  function loadSampleGPX() {
    fetch("samples/alpine-loop-sample.gpx")
      .then(function (r) {
        if (!r.ok) throw new Error("Sample GPX could not be loaded (" + r.status + ").");
        return r.text();
      })
      .then(function (xml) {
        loadGPXText(xml, "alpine-loop-sample.gpx");
      })
      .catch(function (err) {
        showToast((err && err.message) || "Could not load sample GPX.");
      });
  }

  function setWorkspaceVisible(on) {
    welcomeCard.hidden = on;
    overlayBar.hidden = !on;
    areaPanel.hidden = !on;
    mobileDrawerBtn.hidden = !on;
    if (!on) areaPanel.classList.remove("open");
    setTimeout(function () { map.invalidateSize(); }, 30);
  }

  function updatePanelHead() {
    var kicker = document.getElementById("route-kicker");
    var fitBtn = document.getElementById("btn-fit-route");
    var clearBtn = document.getElementById("btn-clear-route");
    var sortEl = document.querySelector(".list-sort");
    if (state.gpx && scanIsPoint()) {
      kicker.textContent = "Area around " + (state.pointScan.typeLabel || "your place") + " (GPX kept on map)";
      routeNameEl.textContent = state.pointScan.name;
      fitBtn.title = fitBtn.ariaLabel = "Zoom to route";
      clearBtn.title = clearBtn.ariaLabel = "Clear GPX";
      clearBtn.hidden = false;
    } else if (state.gpx) {
      kicker.textContent = "GPX Route";
      routeNameEl.textContent = state.gpx.name;
      fitBtn.title = fitBtn.ariaLabel = "Zoom to route";
      clearBtn.title = clearBtn.ariaLabel = "Clear GPX";
      clearBtn.hidden = false;
    } else if (state.pointScan) {
      kicker.textContent = "Area around " + (state.pointScan.typeLabel || "your place");
      routeNameEl.textContent = state.pointScan.name;
      routeStatsEl.innerHTML = '<div class="stat-chip"><b>' + state.pointScan.lat.toFixed(4) + ", " + state.pointScan.lon.toFixed(4) + '</b><span>center</span></div>';
      fitBtn.title = fitBtn.ariaLabel = "Zoom to area center";
      clearBtn.title = clearBtn.ariaLabel = "Clear area scan";
      clearBtn.hidden = false;
    }
    if (sortEl) sortEl.textContent = scanIsPoint() ? "Sorted by distance to center" : "Sorted by distance to route";
  }

  function clearRoute() {
    var hadGpx = !!state.gpx;
    gpxLayerGroup.clearLayers();
    state.gpx = null;
    state.osmPlaces = [];
    state.places = [];
    state.selectedId = null;
    state.loading = false;
    state.scanSeq++;
    if (state.pointScan && !hadGpx) {
      /* Clearing an address/place area scan (no GPX loaded). */
      state.pointScan = null;
    } else if (state.pointScan) {
      /* Clearing the GPX falls back to the last address/place scan, if there is one. */
      state.pointScan.override = false;
      CATEGORIES.forEach(function (c) { overlayGroups[c.id].clearLayers(); });
      updatePanelHead();
      setWorkspaceVisible(true);
      fetchOverlaysForCurrentGPX();
      map.setView([state.pointScan.lat, state.pointScan.lon], 12);
      return;
    }
    CATEGORIES.forEach(function (c) { overlayGroups[c.id].clearLayers(); });
    setWorkspaceVisible(false);
    document.getElementById("btn-clear-route").hidden = false;
    if (window.TK_USER_PLACES) window.TK_USER_PLACES.onAreaCleared();
    combinePlaces();
    refreshRadio();
    setTimeout(function () {
      map.invalidateSize();
      map.setView([38.5, -106.8], 6);
    }, 30);
  }

  /* Public hooks used by js/user-places.js */
  window.TK_APP = {
    map: map,
    hasGPX: function () { return !!state.gpx; },
    hasScan: function () { return !!currentScanSource(); },
    pointScan: function () { return state.pointScan; },
    scanIsPoint: scanIsPoint,
    scanAround: function (place, opts) {
      opts = opts || {};
      state.pointScan = {
        id: place.id, lat: place.lat, lon: place.lon, name: place.name,
        typeLabel: place.typeLabel || "your place",
        override: !!state.gpx
      };
      state.listFilter = "all";
      CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = true; });
      setWorkspaceVisible(true);
      updatePanelHead();
      if (opts.fly !== false) map.setView([place.lat, place.lon], Math.max(map.getZoom() > 11 ? map.getZoom() : 12, 12));
      fetchOverlaysForCurrentGPX();
    },
    clearPointScan: function () {
      state.pointScan = null;
      if (state.gpx) { updatePanelHead(); fetchOverlaysForCurrentGPX(); return; }
      clearRoute();
    },
    /* Called when the scanned place is removed. */
    dropPointScanIf: function (id) {
      if (state.pointScan && state.pointScan.id === id) {
        state.pointScan = null;
        if (state.gpx) { updatePanelHead(); fetchOverlaysForCurrentGPX(); }
        else clearRoute();
      }
    },
    showPanelForPlaces: function () {
      /* Keep the welcome card, but let the side panel show "Your Pins & Places". */
      if (!currentScanSource()) {
        areaPanel.hidden = false;
        mobileDrawerBtn.hidden = false;
        setTimeout(function () { map.invalidateSize(); }, 30);
      }
    },
    hidePanelIfIdle: function () {
      if (pinsOnlyMode()) return;
      if (!currentScanSource()) {
        areaPanel.hidden = true;
        mobileDrawerBtn.hidden = true;
        areaPanel.classList.remove("open");
      }
    },
    refreshPanelHead: updatePanelHead,
    refreshRadio: refreshRadio,
    pinsOnlyMode: pinsOnlyMode
  };

  // Event wiring
  function openFilePicker() {
    fileInput.value = "";
    fileInput.click();
  }
  document.getElementById("btn-upload-header").addEventListener("click", openFilePicker);
  document.getElementById("btn-upload-welcome").addEventListener("click", openFilePicker);
  document.getElementById("btn-sample-header").addEventListener("click", loadSampleGPX);
  document.getElementById("btn-sample-welcome").addEventListener("click", loadSampleGPX);
  document.getElementById("btn-fit-route").addEventListener("click", fitToRoute);
  document.getElementById("btn-clear-route").addEventListener("click", clearRoute);
  document.getElementById("btn-overlays-all").addEventListener("click", function () { setAllOverlays(true); });
  document.getElementById("btn-overlays-none").addEventListener("click", function () { setAllOverlays(false); });

  fileInput.addEventListener("change", function () {
    if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  searchInput.addEventListener("input", function () {
    state.search = searchInput.value;
    renderPlaceList();
  });

  mobileDrawerBtn.addEventListener("click", function () {
    var open = areaPanel.classList.toggle("open");
    mobileDrawerBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.getElementById("btn-close-panel").addEventListener("click", function () {
    areaPanel.classList.remove("open");
    mobileDrawerBtn.setAttribute("aria-expanded", "false");
  });

  // Full-page drag and drop
  var dragDepth = 0;
  window.addEventListener("dragenter", function (e) {
    if (!e.dataTransfer || e.dataTransfer.types.indexOf("Files") < 0) return;
    e.preventDefault();
    dragDepth++;
    dropScrim.hidden = false;
    welcomeDrop.classList.add("drag-over");
  });
  window.addEventListener("dragover", function (e) {
    if (!e.dataTransfer || e.dataTransfer.types.indexOf("Files") < 0) return;
    e.preventDefault();
  });
  window.addEventListener("dragleave", function (e) {
    if (!e.dataTransfer || e.dataTransfer.types.indexOf("Files") < 0) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropScrim.hidden = true;
      welcomeDrop.classList.remove("drag-over");
    }
  });
  window.addEventListener("drop", function (e) {
    e.preventDefault();
    dragDepth = 0;
    dropScrim.hidden = true;
    welcomeDrop.classList.remove("drag-over");
    var files = e.dataTransfer && e.dataTransfer.files;
    if (files && files[0]) handleFile(files[0]);
  });
})();
