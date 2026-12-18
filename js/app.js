/* TK Adventure Co. — Interactive GPX & Live Area Map Controller */
(function () {
  "use strict";

  var CATEGORIES = window.TK_OVERLAYS.CATEGORIES;
  var CAT_MAP = window.TK_OVERLAYS.CAT_MAP;
  var POI_SUB = window.TK_OVERLAYS.POI_SUB || {};

  var BUFFER_MI = 20;
  var MIN_LIVE_ZOOM = 8;
  var PAN_DEBOUNCE_MS = 600;
  var DEFAULT_EXPLORE_CENTER = [38.0228, -107.6714]; // Ouray / San Juan Mountains, CO
  var DEFAULT_EXPLORE_ZOOM = 11;

  var state = {
    gpx: null,
    places: [],
    activeOverlays: {},
    listFilter: "all",
    search: "",
    selectedId: null,
    loading: false,
    error: null,
    pointScan: null,
    liveMode: false,
    liveCenter: null,
    lastLoadedCenter: null,
    panAbort: null,
    panTimer: null,
    suppressMoveUntil: 0,
    scanSeq: 0,
    osmPlaces: [],
    radioPlaces: [],
    radioSeq: 0,
    ohvCatalog: [],
    ohvPlaces: [],
    ohvAllById: {},
    fetchedOsmCats: {},
    lazyAbort: null,
    clubEvents: []
  };

  var OHV_NEARBY_MI = 100;
  var OSM_CATS = window.TK_OVERLAYS.OSM_CATEGORIES || ["camp", "hiking", "ohv", "fuel", "poi", "emergency", "mustsee"];

  function activeOsmCategories() {
    return OSM_CATS.filter(function (id) { return !!state.activeOverlays[id]; });
  }

  function missingActiveOsmCategories() {
    return activeOsmCategories().filter(function (id) { return !state.fetchedOsmCats[id]; });
  }

  /* ---------- Ham & NOAA Radio (within 50 mi of route, scanned center, live pan center, and user places) ---------- */
  function userPlacesList() {
    return window.TK_USER_PLACES ? window.TK_USER_PLACES.list() : [];
  }
  function radioRefs() {
    var refs = [];
    if (state.gpx && state.gpx.sampledPoints) {
      state.gpx.sampledPoints.forEach(function (p) { refs.push({ lat: p.lat, lon: p.lon, label: "route" }); });
    }
    if (state.pointScan && !state.gpx) {
      refs.push({ lat: state.pointScan.lat, lon: state.pointScan.lon, label: state.pointScan.name });
    }
    if (state.liveCenter) {
      refs.push({ lat: state.liveCenter.lat, lon: state.liveCenter.lon, label: "map area" });
    }
    userPlacesList().forEach(function (p) { refs.push({ lat: p.lat, lon: p.lon, label: p.name }); });
    return refs;
  }
  function pinsOnlyMode() {
    return !currentScanSource() && !state.liveMode && userPlacesList().length > 0;
  }
  function ohvRefs() {
    var refs = radioRefs();
    if (!refs.length && map) {
      var c = map.getCenter();
      if (c) refs.push({ lat: c.lat, lon: c.lng, label: "map center" });
    }
    return refs;
  }

  function rebuildOhvPlaces() {
    if (!window.TK_OHV || !state.ohvCatalog.length) {
      state.ohvPlaces = state.osmPlaces.filter(function (p) { return p.category === "ohv"; });
      return;
    }
    var refs = ohvRefs();
    var withDist = window.TK_OHV.withDistances(state.ohvCatalog, refs);
    var liveOsmOhv = state.osmPlaces.filter(function (p) { return p.category === "ohv"; });
    var merged = window.TK_OHV.dedupMerge(withDist, liveOsmOhv);
    merged.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
    state.ohvAllById = {};
    merged.forEach(function (p) { state.ohvAllById[p.id] = p; });
    // Nearby list (within 100 mi of active center/route/pins) for the side panel
    state.ohvPlaces = merged.filter(function (p) { return p.distanceMi <= OHV_NEARBY_MI; });
  }

  function combinePlaces() {
    rebuildOhvPlaces();
    var nonOhvOsm = state.osmPlaces.filter(function (p) { return p.category !== "ohv"; });
    // V2 Phase 5: public club events are nationwide (not tied to the 20-mile scan radius)
    state.places = nonOhvOsm.concat(state.ohvPlaces, state.radioPlaces, state.clubEvents);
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
  var livePillEl = document.getElementById("live-pill");
  var livePillTextEl = document.getElementById("live-pill-text");
  var livePillRetryBtn = document.getElementById("live-pill-retry");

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
  var trailLineGroup = L.layerGroup().addTo(map);
  var overlayGroups = {};

  function createOverlayGroup(cat) {
    if (typeof L.markerClusterGroup === "function") {
      return L.markerClusterGroup({
        chunkedLoading: true,
        maxClusterRadius: cat.id === "ohv" ? 54 : 46,
        spiderfyOnMaxZoom: true,
        showCoverageOnHover: false,
        disableClusteringAtZoom: 15,
        iconCreateFunction: function (cluster) {
          var count = cluster.getChildCount();
          var cls = "tk-cluster" + (count >= 50 ? " lg" : "");
          var sz = count >= 50 ? 40 : 34;
          return L.divIcon({
            html: '<div class="' + cls + '" style="--cat-color:' + cat.color + '">' + count + '</div>',
            className: "tk-cluster-wrap",
            iconSize: [sz, sz]
          });
        }
      }).addTo(map);
    }
    return L.layerGroup().addTo(map);
  }

  CATEGORIES.forEach(function (c) {
    overlayGroups[c.id] = createOverlayGroup(c);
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
    if (mi < 0.1) return (scanIsPoint() || state.liveCenter) ? "At center" : "On route";
    if (mi < 10) return mi.toFixed(1) + " mi";
    return Math.round(mi) + " mi";
  }

  /* ---------- Live Status Pill ---------- */
  function setLivePill(mode, text, showRetry) {
    if (!livePillEl) return;
    if (!mode) {
      livePillEl.hidden = true;
      return;
    }
    livePillEl.hidden = false;
    livePillEl.setAttribute("data-state", mode);
    livePillTextEl.textContent = text;
    if (livePillRetryBtn) livePillRetryBtn.hidden = !showRetry;
  }

  if (livePillRetryBtn) {
    livePillRetryBtn.addEventListener("click", function () {
      var c = map.getCenter();
      fetchOverlaysForLiveCenter(c.lat, c.lng, { force: true });
    });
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

  /* ---------- Styling helpers for POI & Radio ---------- */
  var RADIO_COLORS = { noaa: "#0e7490", ham: "#4338ca", gmrs: "#a16207" };
  var RADIO_BG = { noaa: "#cffafe", ham: "#e0e7ff", gmrs: "#fef3c7" };
  var RADIO_ICONS = {
    noaa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3z"/><path d="M3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>',
    ham: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V10"/><circle cx="12" cy="8" r="1.8"/><path d="M8.8 4.8a4.5 4.5 0 0 0 0 6.4"/><path d="M15.2 4.8a4.5 4.5 0 0 1 0 6.4"/></svg>',
    gmrs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="8" width="10" height="13" rx="2"/><path d="M12 8V3"/><path d="M10 12h4"/></svg>'
  };

  function placeVisual(p) {
    var cat = CAT_MAP[p.category] || CAT_MAP.mustsee;
    if (p.category === "club") {
      var cc = p.clubColor || cat.color;
      return { color: cc, bg: cat.bg, icon: cat.icon, badge: "Club Event · " + (p.clubName || "Club") };
    }
    if (p.category === "radio") {
      return {
        color: RADIO_COLORS[p.radioKind] || cat.color,
        bg: RADIO_BG[p.radioKind] || cat.bg,
        icon: RADIO_ICONS[p.radioKind] || cat.icon,
        badge: p.subtype
      };
    }
    if (p.category === "poi" && p.poiKind && POI_SUB[p.poiKind]) {
      var sub = POI_SUB[p.poiKind];
      return {
        color: sub.color,
        bg: sub.bg,
        icon: sub.icon,
        badge: sub.label + (p.subtype && p.subtype !== sub.label ? " · " + p.subtype : "")
      };
    }
    return {
      color: cat.color,
      bg: cat.bg,
      icon: cat.icon,
      badge: p.subtype === "Trailhead" ? "▲ Trailhead" : cat.shortLabel + " · " + p.subtype
    };
  }

  function radioDistText(p) {
    var d = p.distanceMi < 10 ? p.distanceMi.toFixed(1) : String(Math.round(p.distanceMi));
    var near = p.nearestLabel && p.nearestLabel !== "route" ? p.nearestLabel : (p.nearestLabel === "route" ? "route" : "your places");
    return d + " mi from " + near;
  }

  function buildModalItem(p) {
    var vis = placeVisual(p);
    var distText = p.category === "radio"
      ? radioDistText(p)
      : formatDist(p.distanceMi) + ((scanIsPoint() || state.liveCenter) ? " from center" : " from route");

    return {
      id: p.id,
      name: p.name,
      category: p.category,
      poiKind: p.poiKind || null,
      subtype: p.subtype,
      badgeText: vis.badge,
      accentColor: vis.color,
      accentBg: vis.bg,
      accentIcon: vis.icon,
      lat: p.lat,
      lon: p.lon,
      distanceText: distText,
      hours: p.hours || "",
      phone: p.phone || "",
      website: p.website || "",
      address: p.address || "",
      description: p.description || "",
      operator: p.operator || "",
      vehicles: p.vehicles || [],
      fee: p.fee || "",
      access: p.access || "",
      source: p.source || "",
      specs: p.specs || [],
      radioRows: p.radioRows || [],
      photoUrl: p.photoUrl || "",
      photoCredit: p.photoCredit || "",
      photoCreditUrl: p.photoCreditUrl || "",
      state: p.state || "",
      stateName: p.stateName || "",
      city: p.city || "",
      region: p.region || "",
      media: p.media || {
        image: p.image || "",
        wikimedia_commons: p.wikimedia_commons || "",
        wikipedia: p.wikipedia || "",
        wikidata: p.wikidata || ""
      },
      isClubEvent: p.category === "club",
      clubId: p.clubId || "",
      clubName: p.clubName || "",
      clubLogoUrl: p.clubLogoUrl || "",
      clubInitials: p.clubInitials || "",
      clubColor: p.clubColor || "",
      vehicleFocus: p.vehicleFocus || "",
      contactLink: p.contactLink || "",
      eventDate: p.eventDate || "",
      endDate: p.endDate || "",
      dateText: p.dateText || "",
      startTime: p.startTime || "",
      startTimeText: p.startTimeText || "",
      meetingPoint: p.meetingPoint || "",
      destination: p.destination || "",
      trail: p.trail || "",
      difficulty: p.difficulty || "",
      difficultyLabel: p.difficultyLabel || ""
    };
  }

  /* V2 Phase 5: club-colored circular logo pin (logo image, or club initials when no logo / load fails) */
  function clubPinHtml(p) {
    var color = /^#[0-9a-fA-F]{6}$/.test(String(p.clubColor || "")) ? p.clubColor : "#2563eb";
    var initials = esc(p.clubInitials || "TK");
    var logo = p.clubLogoUrl && /^(https?:|data:image\/)/i.test(p.clubLogoUrl)
      ? '<img class="tk-club-logo" src="' + esc(p.clubLogoUrl) + '" alt="" draggable="false" onerror="this.parentNode.classList.add(&quot;no-logo&quot;);this.remove();" />'
      : "";
    return '<div class="tk-club-pin' + (logo ? "" : " no-logo") + '" style="--club-color:' + color + '" data-club-event="' + esc(p.eventId || "") + '">' +
      '<span class="tk-club-initials" aria-hidden="true">' + initials + '</span>' + logo +
    '</div>';
  }

  // Render GPX on Map
  function drawGPX(gpx) {
    gpxLayerGroup.clearLayers();
    gpx.lines.forEach(function (line) {
      var latlngs = line.map(function (pt) { return [pt.lat, pt.lon]; });
      L.polyline(latlngs, {
        color: "#ffffff",
        weight: 7,
        opacity: 0.9,
        lineJoin: "round",
        lineCap: "round"
      }).addTo(gpxLayerGroup);
      L.polyline(latlngs, {
        color: "#c8102e",
        weight: 4,
        opacity: 0.98,
        lineJoin: "round",
        lineCap: "round"
      }).addTo(gpxLayerGroup);
    });

    if (gpx.startPoint) {
      var sMk = L.marker([gpx.startPoint.lat, gpx.startPoint.lon], {
        icon: L.divIcon({
          className: "",
          html: '<div class="tk-end-pin start" title="Start">S</div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        }),
        zIndexOffset: 600
      }).addTo(gpxLayerGroup);
      sMk.on("click", function () {
        if (window.TK_ITEM_MODAL) {
          window.TK_ITEM_MODAL.open({
            id: "gpx:start",
            name: "Route Start — " + gpx.name,
            category: "hiking",
            subtype: "GPX Route Start",
            badgeText: "GPX Route · Start",
            accentColor: "#15803d",
            accentBg: "#dcfce7",
            accentIcon: CAT_MAP.hiking.icon,
            lat: gpx.startPoint.lat,
            lon: gpx.startPoint.lon,
            distanceText: "0 mi"
          });
        }
      });
    }

    if (gpx.endPoint && gpx.lines.length) {
      var sameAsStart = gpx.startPoint &&
        window.TK_GPX.haversineMiles(gpx.startPoint.lat, gpx.startPoint.lon, gpx.endPoint.lat, gpx.endPoint.lon) < 0.08;
      if (!sameAsStart) {
        var eMk = L.marker([gpx.endPoint.lat, gpx.endPoint.lon], {
          icon: L.divIcon({
            className: "",
            html: '<div class="tk-end-pin end" title="End">E</div>',
            iconSize: [22, 22],
            iconAnchor: [11, 11]
          }),
          zIndexOffset: 600
        }).addTo(gpxLayerGroup);
        eMk.on("click", function () {
          if (window.TK_ITEM_MODAL) {
            window.TK_ITEM_MODAL.open({
              id: "gpx:end",
              name: "Route End — " + gpx.name,
              category: "hiking",
              subtype: "GPX Route End",
              badgeText: "GPX Route · End",
              accentColor: "#c8102e",
              accentBg: "#fee2e2",
              accentIcon: CAT_MAP.hiking.icon,
              lat: gpx.endPoint.lat,
              lon: gpx.endPoint.lon
            });
          }
        });
      }
    }

    gpx.waypoints.forEach(function (wp, idx) {
      var wMk = L.marker([wp.lat, wp.lon], {
        icon: L.divIcon({
          className: "",
          html: '<div class="tk-wpt-pin"></div>',
          iconSize: [14, 14],
          iconAnchor: [7, 7]
        }),
        zIndexOffset: 500
      }).addTo(gpxLayerGroup);
      wMk.on("click", function () {
        if (window.TK_ITEM_MODAL) {
          window.TK_ITEM_MODAL.open({
            id: "gpx:wpt:" + idx,
            name: wp.name || "GPX Waypoint",
            category: "mustsee",
            subtype: "GPX Waypoint",
            badgeText: "GPX Waypoint",
            accentColor: "#171717",
            accentBg: "#f3f4f6",
            accentIcon: CAT_MAP.mustsee.icon,
            lat: wp.lat,
            lon: wp.lon,
            description: wp.desc || ""
          });
        }
      });
    });

    fitToRoute();
  }

  function fitToRoute() {
    if (scanIsPoint() && !state.gpx) {
      state.suppressMoveUntil = Date.now() + 900;
      map.setView([state.pointScan.lat, state.pointScan.lon], 12);
      return;
    }
    if (!state.gpx) {
      if (state.liveCenter) {
        state.suppressMoveUntil = Date.now() + 900;
        map.setView([state.liveCenter.lat, state.liveCenter.lon], Math.max(map.getZoom(), 11));
      }
      return;
    }
    state.suppressMoveUntil = Date.now() + 900;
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

  // Render 7-category Overlay Tile Bar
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
          '<span class="ov-count">' + ((state.loading && cat.id !== "club") ? "&hellip;" : counts[cat.id]) + '</span>' +
        '</div>' +
        '<span class="ov-label">' + esc(cat.label) + '</span>';

      btn.addEventListener("click", function () {
        toggleOverlay(cat.id);
      });
      overlayTilesEl.appendChild(btn);
    });
  }

  function fetchMissingOsmCategories(catsToFetch) {
    var missing = (catsToFetch || []).filter(function (id) {
      return OSM_CATS.indexOf(id) >= 0 && !state.fetchedOsmCats[id];
    });
    if (!missing.length) return;
    var hasSource = currentScanSource() || state.lastLoadedCenter;
    if (!hasSource) return;

    if (state.lazyAbort) {
      try { state.lazyAbort.abort(); } catch (e) {}
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    state.lazyAbort = ctrl;
    var seq = state.scanSeq;
    setLivePill("loading", "Loading " + missing.map(function (id) { return (CAT_MAP[id] && CAT_MAP[id].shortLabel) || id; }).join(", ") + "…", false);

    var req;
    if (state.liveCenter && !currentScanSource()) {
      req = window.TK_OVERLAYS.fetchForCenter(state.liveCenter.lat, state.liveCenter.lon, {
        radiusMi: 23,
        categories: missing,
        signal: ctrl ? ctrl.signal : undefined
      });
    } else if (currentScanSource()) {
      req = window.TK_OVERLAYS.fetchForGPX(currentScanSource(), {
        radiusMi: scanIsPoint() ? 23 : 14,
        categories: missing,
        signal: ctrl ? ctrl.signal : undefined
      });
    } else if (state.lastLoadedCenter) {
      req = window.TK_OVERLAYS.fetchForCenter(state.lastLoadedCenter.lat, state.lastLoadedCenter.lon, {
        radiusMi: 23,
        categories: missing,
        signal: ctrl ? ctrl.signal : undefined
      });
    } else {
      return;
    }

    req.then(function (result) {
      if (seq !== state.scanSeq) return;
      missing.forEach(function (c) { state.fetchedOsmCats[c] = true; });
      // Replace any old entries for these categories and append fresh ones
      var freshSet = {};
      missing.forEach(function (c) { freshSet[c] = true; });
      state.osmPlaces = state.osmPlaces.filter(function (p) { return !freshSet[p.category]; }).concat(result.places);
      combinePlaces();
      setLivePill("live", "Live · updates past 20 mi", false);
      drawPlaceOverlays();
      renderOverlayTiles();
      renderFilterPills();
      renderPlaceList();
    }).catch(function (err) {
      if (window.TK_OVERLAYS.isAbortError(err) || seq !== state.scanSeq) return;
      setLivePill("live", "Live · updates past 20 mi", false);
      console.warn("Lazy overlay load failed:", err);
    });
  }

  function toggleOverlay(catId) {
    state.activeOverlays[catId] = !state.activeOverlays[catId];
    syncOverlayLayers();
    renderOverlayTiles();
    renderPlaceList();
    if (state.activeOverlays[catId] && !state.loading) {
      fetchMissingOsmCategories([catId]);
    }
  }

  function setAllOverlays(on) {
    CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = on; });
    syncOverlayLayers();
    renderOverlayTiles();
    renderPlaceList();
    if (on && !state.loading) {
      fetchMissingOsmCategories(missingActiveOsmCategories());
    }
  }

  function syncOverlayLayers() {
    CATEGORIES.forEach(function (c) {
      var grp = overlayGroups[c.id];
      var shouldShow = !!state.activeOverlays[c.id];
      if (shouldShow && !map.hasLayer(grp)) grp.addTo(map);
      if (!shouldShow && map.hasLayer(grp)) map.removeLayer(grp);
    });
    var showTrails = !!state.activeOverlays.hiking;
    if (showTrails && !map.hasLayer(trailLineGroup)) trailLineGroup.addTo(map);
    if (!showTrails && map.hasLayer(trailLineGroup)) map.removeLayer(trailLineGroup);
  }

  function makeMarkerForPlace(p) {
    var vis = placeVisual(p);
    var extraCls = "";
    if (p.category === "radio") extraCls = " radio-" + p.radioKind;
    else if (p.category === "poi" && p.poiKind) extraCls = " poi-" + p.poiKind;
    else if (p.category === "ohv") extraCls = " ohv-pin";

    var marker;
    if (p.category === "club") {
      marker = L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: "tk-club-pin-wrap",
          html: clubPinHtml(p),
          iconSize: [42, 42],
          iconAnchor: [21, 21]
        }),
        title: (p.clubName ? p.clubName + " · " : "") + p.name,
        zIndexOffset: 400
      });
    } else {
      marker = L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: "",
          html: '<div class="tk-pin' + extraCls + '" style="--cat-color:' + vis.color + '">' + vis.icon + '</div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        }),
        title: p.name
      });
    }

    marker.on("click", function () {
      selectPlace(p.id, false);
    });
    return marker;
  }

  function drawPlaceOverlays() {
    CATEGORIES.forEach(function (c) { overlayGroups[c.id].clearLayers(); });
    trailLineGroup.clearLayers();
    markersById = {};
    trailsById = {};

    // Render all non-OHV places in state.places
    state.places.forEach(function (p) {
      if (p.category === "ohv") return;
      var vis = placeVisual(p);
      var grp = overlayGroups[p.category];

      if (p.category === "hiking" && p.lines && p.lines.length) {
        var trailLayers = [];
        p.lines.forEach(function (seg) {
          var pl = L.polyline(seg, {
            color: vis.color,
            weight: 3,
            opacity: 0.85,
            dashArray: "6 5"
          });
          pl.on("click", function () { selectPlace(p.id, false); });
          pl.addTo(trailLineGroup);
          trailLayers.push(pl);
        });
        trailsById[p.id] = trailLayers;
      }

      var marker = makeMarkerForPlace(p);
      grp.addLayer(marker);
      markersById[p.id] = marker;
    });

    // Render ALL nationwide verified OHV parks + merged live OSM OHV parks into clustered OHV layer
    var ohvIds = Object.keys(state.ohvAllById);
    if (ohvIds.length) {
      var ohvMarkers = [];
      for (var i = 0; i < ohvIds.length; i++) {
        var op = state.ohvAllById[ohvIds[i]];
        var om = makeMarkerForPlace(op);
        markersById[op.id] = om;
        ohvMarkers.push(om);
      }
      if (typeof overlayGroups.ohv.addLayers === "function") {
        overlayGroups.ohv.addLayers(ohvMarkers);
      } else {
        ohvMarkers.forEach(function (m) { overlayGroups.ohv.addLayer(m); });
      }
    }

    syncOverlayLayers();
  }

  /* V2 Phase 5: redraw only the Club Events layer (used when the route is cleared and
     the other overlay groups are emptied). */
  function drawClubEventMarkers() {
    var grp = overlayGroups.club;
    if (!grp) return;
    grp.clearLayers();
    state.clubEvents.forEach(function (p) {
      var m = makeMarkerForPlace(p);
      markersById[p.id] = m;
      grp.addLayer(m);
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
        if (state.listFilter !== "all" && !state.activeOverlays[state.listFilter]) {
          state.activeOverlays[state.listFilter] = true;
          syncOverlayLayers();
          renderOverlayTiles();
          if (!state.loading) fetchMissingOsmCategories([state.listFilter]);
        }
        renderFilterPills();
        renderPlaceList();
      });
    });
  }

  function matchesQuery(p, q) {
    var hay = (
      p.name + " " + p.subtype + " " + (p.poiKind || "") + " " + p.address + " " +
      (p.state || "") + " " + (p.stateName || "") + " " + (p.operator || "") + " " +
      (p.details || []).join(" ") + " " + (p.radioRows || []).map(function (r) { return r[1]; }).join(" ")
    ).toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function visiblePlaces() {
    var q = state.search.trim().toLowerCase();
    var pool = state.places;
    // When searching (or filtering specifically to OHV with a query), include all nationwide OHV parks
    if (q && (state.listFilter === "all" || state.listFilter === "ohv") && state.activeOverlays.ohv) {
      var seen = {};
      var expanded = [];
      state.places.forEach(function (p) { seen[p.id] = true; expanded.push(p); });
      Object.keys(state.ohvAllById).forEach(function (id) {
        if (!seen[id]) expanded.push(state.ohvAllById[id]);
      });
      pool = expanded;
    }
    var filtered = pool.filter(function (p) {
      if (state.listFilter !== "all" && p.category !== state.listFilter) return false;
      if (state.listFilter === "all" && !state.activeOverlays[p.category]) return false;
      if (q && !matchesQuery(p, q)) return false;
      return true;
    });
    if (q) {
      filtered.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
    }
    return filtered;
  }

  // Throttled photo preloading: at most 2 lookups in flight, small gap between starts,
  // and each place is only preloaded once per page load.
  var photoPreloadQueue = [];
  var photoPreloadActive = 0;
  var photoPreloaded = {};
  var photoPreloadLastStart = 0;

  function schedulePhotoPreload(p) {
    if (!p || p.category === "radio" || p.category === "club" || !window.TK_ITEM_MODAL || !window.TK_ITEM_MODAL.preload) return;
    if (photoPreloaded[p.id]) return;
    if (photoPreloadQueue.length >= 6) return;
    photoPreloaded[p.id] = true;
    photoPreloadQueue.push(p);
    pumpPhotoPreload();
  }

  function pumpPhotoPreload() {
    if (photoPreloadActive >= 2 || !photoPreloadQueue.length) return;
    var wait = Math.max(0, 250 - (Date.now() - photoPreloadLastStart));
    if (wait > 0) {
      setTimeout(pumpPhotoPreload, wait);
      return;
    }
    var p = photoPreloadQueue.shift();
    photoPreloadActive++;
    photoPreloadLastStart = Date.now();
    var item;
    try { item = buildModalItem(p); } catch (e) { item = null; }
    Promise.resolve(item ? window.TK_ITEM_MODAL.preload(item) : null)
      .catch(function () { return null; })
      .then(function () {
        photoPreloadActive--;
        pumpPhotoPreload();
      });
    pumpPhotoPreload();
  }

  function renderPlaceList() {
    var list = visiblePlaces();
    var total = state.places.length;
    listSummaryEl.textContent = list.length + (list.length === 1 ? " place" : " places") + " shown";
    mobileDrawerLabel.textContent = "Area Guide (" + total + ")";

    if (state.loading && !list.length) {
      placeListEl.innerHTML = '<li class="place-empty">Scanning the area&hellip;</li>';
      return;
    }
    if (!list.length) {
      placeListEl.innerHTML = '<li class="place-empty">No places match the current overlay toggles or search.</li>';
      return;
    }

    var frag = document.createDocumentFragment();
    list.forEach(function (p) {
      var vis = placeVisual(p);
      var li = document.createElement("li");
      li.className = "place-card" + (state.selectedId === p.id ? " active" : "");
      li.setAttribute("data-place-id", p.id);
      li.style.setProperty("--cat-color", vis.color);
      li.style.setProperty("--cat-bg", vis.bg);

      var metaLines = [];
      var tagsHtml;
      if (p.category === "club") {
        tagsHtml = '<div class="pc-tags club-tags">' + (p.details || []).map(function (d, i) {
          return '<span class="pc-tag' + (i === 1 && p.difficulty ? " club-diff diff-" + esc(p.difficulty) : "") + '">' + esc(d) + '</span>';
        }).join("") + '</div>';
      } else if (p.category === "radio") {
        tagsHtml = '<div class="radio-rows">' + p.radioRows.map(function (r) { return '<div><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>'; }).join("") +
          '<div><span>Distance</span><b>' + esc(radioDistText(p)) + '</b></div></div>';
      } else {
        if (p.hours) metaLines.push("<div>Hours: " + esc(p.hours) + "</div>");
        if (p.address) metaLines.push("<div>" + esc(p.address) + "</div>");

        tagsHtml = p.details.length
          ? '<div class="pc-tags">' + p.details.map(function (d) { return '<span class="pc-tag">' + esc(d) + '</span>'; }).join("") + '</div>'
          : "";
      }

      var badgeCls = "pc-badge";
      if (p.subtype === "Trailhead") badgeCls += " trailhead";
      if (p.category === "radio") badgeCls += " radio-" + p.radioKind;
      if (p.category === "poi" && p.poiKind) badgeCls += " poi-" + p.poiKind;
      if (p.category === "ohv") badgeCls += " ohv-badge";
      if (p.category === "club") badgeCls += " club-badge";

      var links = [
        '<a href="' + googleMapsUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google Maps</a>',
        '<a href="' + appleMapsUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple Maps</a>'
      ];
      if (p.phone) links.push('<a href="tel:' + esc(p.phone) + '">' + esc(p.phone) + '</a>');
      if (p.website) links.push('<a href="' + esc(p.website) + '" target="_blank" rel="noopener">Website</a>');

      li.innerHTML =
        '<div class="pc-top">' +
          '<span class="' + badgeCls + '">' + esc(vis.badge) + '</span>' +
          '<span class="pc-dist">' + (p.category === "club" && p.clubLogoUrl
            ? '<img class="pc-club-logo" src="' + esc(p.clubLogoUrl) + '" alt="" onerror="this.remove();" />'
            : "") + esc(p.category === "club" ? (p.startTimeText || "") : p.category === "radio" ? (p.distanceMi < 10 ? p.distanceMi.toFixed(1) : String(Math.round(p.distanceMi))) + " mi" : formatDist(p.distanceMi)) + '</span>' +
        '</div>' +
        '<h3 class="pc-name">' + esc(p.name) + '</h3>' +
        (metaLines.length ? '<div class="pc-meta">' + metaLines.join("") + '</div>' : "") +
        tagsHtml +
        '<div class="pc-links">' + links.join("") + '</div>';

      li.addEventListener("click", function (e) {
        if (e.target && e.target.closest("a")) return;
        selectPlace(p.id, true);
      });
      if (p.category !== "radio" && p.category !== "club") {
        // Warm the photo cache/image shortly after hover or keyboard focus so the popup opens ready
        var warm = function () {
          if (li._tkWarmTimer) return;
          li._tkWarmTimer = setTimeout(function () {
            li._tkWarmTimer = null;
            schedulePhotoPreload(p);
          }, 140);
        };
        var cancelWarm = function () {
          if (li._tkWarmTimer) { clearTimeout(li._tkWarmTimer); li._tkWarmTimer = null; }
        };
        li.addEventListener("pointerenter", warm);
        li.addEventListener("pointerleave", cancelWarm);
        li.addEventListener("focusin", warm);
      }
      frag.appendChild(li);
    });

    placeListEl.innerHTML = "";
    placeListEl.appendChild(frag);
  }

  function selectPlace(id, panMap) {
    state.selectedId = id;
    var place = state.ohvAllById[id] || null;
    if (!place) {
      for (var i = 0; i < state.places.length; i++) {
        if (state.places[i].id === id) { place = state.places[i]; break; }
      }
    }
    if (!place) return;

    placeListEl.querySelectorAll(".place-card").forEach(function (card) {
      var match = card.getAttribute("data-place-id") === id;
      card.classList.toggle("active", match);
      if (match && !panMap) {
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });

    Object.keys(markersById).forEach(function (k) {
      var el = markersById[k].getElement();
      if (el) {
        var pin = el.querySelector(".tk-pin, .tk-club-pin");
        if (pin) pin.classList.toggle("selected", k === id);
      }
    });

    if (panMap) {
      if (!state.activeOverlays[place.category]) {
        state.activeOverlays[place.category] = true;
        syncOverlayLayers();
        renderOverlayTiles();
      }
      state.suppressMoveUntil = Date.now() + 900;
      var targetMarker = markersById[id];
      var grp = overlayGroups[place.category];
      if (targetMarker && grp && typeof grp.zoomToShowLayer === "function" && map.hasLayer(grp)) {
        grp.zoomToShowLayer(targetMarker, function () {
          map.setView([place.lat, place.lon], Math.max(map.getZoom(), 12), { animate: true });
        });
      } else {
        map.setView([place.lat, place.lon], Math.max(map.getZoom(), 12), { animate: true });
      }
      areaPanel.classList.remove("open");
      mobileDrawerBtn.setAttribute("aria-expanded", "false");
    }

    if (window.TK_ITEM_MODAL) {
      window.TK_ITEM_MODAL.open(buildModalItem(place));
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

  function abortInFlightPan() {
    if (state.panAbort) {
      try { state.panAbort.abort(); } catch (e) {}
      state.panAbort = null;
    }
  }

  function fetchOverlaysForCurrentGPX() {
    var source = currentScanSource();
    if (!source) return;
    abortInFlightPan();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    state.panAbort = ctrl;

    var seq = ++state.scanSeq;
    state.loading = true;
    state.error = null;
    state.liveCenter = null;
    state.osmPlaces = [];
    combinePlaces();
    state.selectedId = null;
    if (window.TK_ITEM_MODAL) window.TK_ITEM_MODAL.close();
    refreshRadio();

    setLivePill("loading", "Updating area…", false);
    setStatus("loading", "<span>Loading camp sites, trails, fuel, restaurants, repair shops, emergency &amp; must-see sites&hellip;</span>");
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();

    var reqCats = activeOsmCategories();
    state.fetchedOsmCats = {};
    var radiusMi = scanIsPoint() ? 23 : 14;
    window.TK_OVERLAYS.fetchForGPX(source, { radiusMi: radiusMi, categories: reqCats, signal: ctrl ? ctrl.signal : undefined })
      .then(function (result) {
        if (seq !== state.scanSeq) return;
        state.loading = false;
        state.osmPlaces = result.places;
        reqCats.forEach(function (c) { state.fetchedOsmCats[c] = true; });
        state.lastLoadedCenter = { lat: result.bbox.centerLat, lon: result.bbox.centerLon };
        combinePlaces();
        if (result.bbox.clipped) {
          setStatus("", "<span>Showing area highlights around the route center (long route capped for speed).</span>");
        } else {
          setStatus("", "");
        }
        setLivePill("live", "Live · updates past 20 mi", false);
        drawPlaceOverlays();
        renderOverlayTiles();
        renderFilterPills();
        renderPlaceList();
      })
      .catch(function (err) {
        if (window.TK_OVERLAYS.isAbortError(err) || seq !== state.scanSeq) return;
        state.loading = false;
        state.error = (err && err.message) || "Could not load area overlays.";
        setLivePill("err", "Area update failed", true);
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

  /* ---------- Interactive Live Panning with 20-Mile Buffer ---------- */
  function fetchOverlaysForLiveCenter(lat, lon, opts) {
    opts = opts || {};
    abortInFlightPan();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    state.panAbort = ctrl;

    var seq = ++state.scanSeq;
    state.liveMode = true;
    state.liveCenter = { lat: lat, lon: lon };
    state.loading = true;
    state.error = null;
    state.selectedId = null;

    setWorkspaceVisible(true);
    updatePanelHead();
    setLivePill("loading", "Updating area…", false);
    setStatus("loading", "<span>Updating overlays for this area (23 mi scan · 20 mi buffer)&hellip;</span>");
    refreshRadio();
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();

    var reqCats = activeOsmCategories();
    state.fetchedOsmCats = {};
    window.TK_OVERLAYS.fetchForCenter(lat, lon, { radiusMi: 23, categories: reqCats, signal: ctrl ? ctrl.signal : undefined })
      .then(function (result) {
        if (seq !== state.scanSeq) return;
        state.loading = false;
        state.osmPlaces = result.places;
        reqCats.forEach(function (c) { state.fetchedOsmCats[c] = true; });
        state.lastLoadedCenter = { lat: lat, lon: lon };
        combinePlaces();
        setStatus("", "");
        setLivePill("live", "Live · updates past 20 mi", false);
        drawPlaceOverlays();
        renderOverlayTiles();
        renderFilterPills();
        renderPlaceList();
      })
      .catch(function (err) {
        if (window.TK_OVERLAYS.isAbortError(err) || seq !== state.scanSeq) return;
        state.loading = false;
        state.error = (err && err.message) || "Could not load overlays for this area.";
        setLivePill("err", "Area update failed", true);
        setStatus(
          "err",
          '<span>' + esc(state.error) + '</span><button type="button" class="btn alt sm" id="btn-retry-live">Retry</button>'
        );
        var retryBtn = document.getElementById("btn-retry-live");
        if (retryBtn) {
          retryBtn.addEventListener("click", function () {
            var c = map.getCenter();
            fetchOverlaysForLiveCenter(c.lat, c.lng, { force: true });
          });
        }
        renderOverlayTiles();
        renderPlaceList();
      });
  }

  function enterLiveMap(opts) {
    opts = opts || {};
    state.liveMode = true;
    setWorkspaceVisible(true);
    updatePanelHead();
    if (opts.zoomIn && map.getZoom() < MIN_LIVE_ZOOM) {
      map.setView(DEFAULT_EXPLORE_CENTER, DEFAULT_EXPLORE_ZOOM, { animate: true });
      return;
    }
    if (map.getZoom() < MIN_LIVE_ZOOM) {
      setLivePill("zoom", "Zoom in to auto-update", false);
    } else if (!state.lastLoadedCenter) {
      var c = map.getCenter();
      fetchOverlaysForLiveCenter(c.lat, c.lng);
    } else {
      setLivePill("live", "Live · updates past 20 mi", false);
    }
  }

  function handleMapMoveEnd() {
    // If welcome card is still visible and user zoomed in >= 8, auto-dismiss and go live
    if (!welcomeCard.hidden) {
      if (map.getZoom() >= MIN_LIVE_ZOOM) {
        enterLiveMap();
      }
      return;
    }

    if (Date.now() < state.suppressMoveUntil) {
      if (map.getZoom() >= MIN_LIVE_ZOOM && state.lastLoadedCenter && !state.loading) {
        setLivePill("live", "Live · updates past 20 mi", false);
      }
      return;
    }

    var zoom = map.getZoom();
    if (zoom < MIN_LIVE_ZOOM) {
      setLivePill("zoom", "Zoom in to auto-update", false);
      return;
    }

    var c = map.getCenter();
    if (state.lastLoadedCenter) {
      var distMi = window.TK_GPX.haversineMiles(
        state.lastLoadedCenter.lat, state.lastLoadedCenter.lon,
        c.lat, c.lng
      );
      if (distMi <= BUFFER_MI) {
        if (!state.loading) {
          var rounded = Math.round(distMi);
          setLivePill("live", rounded >= 1 ? ("Live · " + rounded + "/20 mi buffer") : "Live · updates past 20 mi", false);
        }
        return;
      }
    }

    // Moved beyond the 20-mile buffer (or first load at zoom >= 8) -> auto-refresh!
    fetchOverlaysForLiveCenter(c.lat, c.lng);
  }

  map.on("dragstart", function () {
    if (!welcomeCard.hidden) {
      state.liveMode = true;
      setWorkspaceVisible(true);
      updatePanelHead();
      if (map.getZoom() < MIN_LIVE_ZOOM) {
        setLivePill("zoom", "Zoom in to auto-update", false);
      }
    }
  });

  map.on("moveend", function () {
    clearTimeout(state.panTimer);
    state.panTimer = setTimeout(handleMapMoveEnd, PAN_DEBOUNCE_MS);
  });

  function loadGPXText(xmlText, fileName) {
    try {
      var parsed = window.TK_GPX.parse(xmlText, fileName);
      state.gpx = parsed;
      state.liveMode = true;
      state.liveCenter = null;
      if (state.pointScan) state.pointScan.override = false;
      updatePanelHead();
      state.listFilter = "all";
      state.search = "";
      searchInput.value = "";
      CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = true; });

      setWorkspaceVisible(true);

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
    if (!on) {
      areaPanel.classList.remove("open");
      setLivePill(null);
    }
    setTimeout(function () { map.invalidateSize(); }, 30);
  }

  function updatePanelHead() {
    var kicker = document.getElementById("route-kicker");
    var fitBtn = document.getElementById("btn-fit-route");
    var clearBtn = document.getElementById("btn-clear-route");
    var sortEl = document.querySelector(".list-sort");

    if (state.liveCenter && state.gpx) {
      kicker.textContent = "Live Map Area (GPX kept on map)";
      routeNameEl.textContent = state.gpx.name;
      fitBtn.title = fitBtn.ariaLabel = "Zoom to route";
      clearBtn.title = clearBtn.ariaLabel = "Clear GPX";
      clearBtn.hidden = false;
    } else if (state.liveCenter) {
      kicker.textContent = "Live Interactive Map";
      routeNameEl.textContent = "Current Map Area";
      routeStatsEl.innerHTML =
        '<div class="stat-chip"><b>' + state.liveCenter.lat.toFixed(3) + ", " + state.liveCenter.lon.toFixed(3) + '</b><span>center</span></div>' +
        '<div class="stat-chip"><b>20 mi</b><span>pan buffer</span></div>';
      fitBtn.title = fitBtn.ariaLabel = "Recenter scanned area";
      clearBtn.title = clearBtn.ariaLabel = "Return to welcome";
      clearBtn.hidden = false;
    } else if (state.gpx && scanIsPoint()) {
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
    } else if (state.liveMode) {
      kicker.textContent = "Live Interactive Map";
      routeNameEl.textContent = "Pan & zoom to explore";
      routeStatsEl.innerHTML = '<div class="stat-chip"><b>20 mi</b><span>auto-update buffer</span></div>';
      fitBtn.title = fitBtn.ariaLabel = "Zoom to default region";
      clearBtn.title = clearBtn.ariaLabel = "Return to welcome";
      clearBtn.hidden = false;
    }

    if (sortEl) {
      sortEl.textContent = (scanIsPoint() || state.liveCenter || !state.gpx)
        ? "Sorted by distance to center"
        : "Sorted by distance to route";
    }
  }

  function clearRoute() {
    var hadGpx = !!state.gpx;
    abortInFlightPan();
    if (window.TK_ITEM_MODAL) window.TK_ITEM_MODAL.close();
    gpxLayerGroup.clearLayers();
    state.gpx = null;
    state.osmPlaces = [];
    state.places = [];
    state.selectedId = null;
    state.loading = false;
    state.liveMode = false;
    state.liveCenter = null;
    state.lastLoadedCenter = null;
    state.scanSeq++;

    if (state.pointScan && !hadGpx) {
      state.pointScan = null;
    } else if (state.pointScan) {
      state.pointScan.override = false;
      CATEGORIES.forEach(function (c) { overlayGroups[c.id].clearLayers(); });
      updatePanelHead();
      setWorkspaceVisible(true);
      fetchOverlaysForCurrentGPX();
      state.suppressMoveUntil = Date.now() + 900;
      map.setView([state.pointScan.lat, state.pointScan.lon], 12);
      return;
    }

    CATEGORIES.forEach(function (c) { overlayGroups[c.id].clearLayers(); });
    setWorkspaceVisible(false);
    document.getElementById("btn-clear-route").hidden = false;
    if (window.TK_USER_PLACES) window.TK_USER_PLACES.onAreaCleared();
    combinePlaces();
    refreshRadio();
    drawClubEventMarkers(); // V2 Phase 5: club runs stay on the map after clearing
    setTimeout(function () {
      map.invalidateSize();
      state.suppressMoveUntil = Date.now() + 900;
      map.setView([38.5, -106.8], 6);
    }, 30);
  }

  /* Public hooks used by js/user-places.js */
  /* V2 Phase 2: open a saved favorite. Uses the live place when it is loaded
     (keeps distance, visuals), otherwise the stored snapshot. */
  function showFavorite(fav, snapshotItem) {
    var key = String((fav && fav.item_key) || "");
    var live = state.ohvAllById[key] || null;
    if (!live) {
      for (var i = 0; i < state.places.length; i++) {
        if (state.places[i].id === key) { live = state.places[i]; break; }
      }
    }
    var lat = Number(fav.lat), lon = Number(fav.lon);
    setWorkspaceVisible(true);
    if (live && live.category && state.activeOverlays[live.category] === false) {
      state.activeOverlays[live.category] = true;
      syncOverlayLayers();
      renderOverlayTiles();
    }
    state.suppressMoveUntil = Date.now() + 900;
    map.setView([lat, lon], Math.max(map.getZoom(), 13), { animate: true });
    areaPanel.classList.remove("open");
    mobileDrawerBtn.setAttribute("aria-expanded", "false");
    if (!window.TK_ITEM_MODAL) return;
    var item;
    if (live) {
      item = buildModalItem(live);
    } else {
      item = snapshotItem || {};
      if (!item.accentColor) {
        var vis = placeVisual({ category: CAT_MAP[item.category] ? item.category : "mustsee", poiKind: item.poiKind, subtype: item.subtype });
        item.accentColor = vis.color; item.accentBg = vis.bg; item.accentIcon = vis.icon;
        if (!item.badgeText) item.badgeText = vis.badge;
      }
    }
    item.item_key = key;
    window.TK_ITEM_MODAL.open(item);
  }

  window.TK_APP = {
    map: map,
    showFavorite: showFavorite,
    hasGPX: function () { return !!state.gpx; },
    hasScan: function () { return !!currentScanSource() || state.liveMode; },
    isLiveMode: function () { return state.liveMode; },
    pointScan: function () { return state.pointScan; },
    scanIsPoint: scanIsPoint,
    scanAround: function (place, opts) {
      opts = opts || {};
      state.liveMode = true;
      state.liveCenter = null;
      state.pointScan = {
        id: place.id, lat: place.lat, lon: place.lon, name: place.name,
        typeLabel: place.typeLabel || "your place",
        override: !!state.gpx
      };
      state.listFilter = "all";
      CATEGORIES.forEach(function (c) { state.activeOverlays[c.id] = true; });
      setWorkspaceVisible(true);
      updatePanelHead();
      if (opts.fly !== false) {
        state.suppressMoveUntil = Date.now() + 900;
        map.setView([place.lat, place.lon], Math.max(map.getZoom() > 11 ? map.getZoom() : 12, 12));
      }
      fetchOverlaysForCurrentGPX();
    },
    clearPointScan: function () {
      state.pointScan = null;
      if (state.gpx) { updatePanelHead(); fetchOverlaysForCurrentGPX(); return; }
      clearRoute();
    },
    dropPointScanIf: function (id) {
      if (state.pointScan && state.pointScan.id === id) {
        state.pointScan = null;
        if (state.gpx) { updatePanelHead(); fetchOverlaysForCurrentGPX(); }
        else clearRoute();
      }
    },
    showPanelForPlaces: function () {
      if (!currentScanSource() && !state.liveMode) {
        areaPanel.hidden = false;
        mobileDrawerBtn.hidden = false;
        setTimeout(function () { map.invalidateSize(); }, 30);
      }
    },
    hidePanelIfIdle: function () {
      if (pinsOnlyMode() || state.liveMode) return;
      if (!currentScanSource()) {
        areaPanel.hidden = true;
        mobileDrawerBtn.hidden = true;
        areaPanel.classList.remove("open");
      }
    },
    openUserPlaceModal: function (info) {
      if (window.TK_ITEM_MODAL) window.TK_ITEM_MODAL.open(info);
    },
    closeItemModal: function () {
      if (window.TK_ITEM_MODAL) window.TK_ITEM_MODAL.close();
    },
    refreshPanelHead: updatePanelHead,
    refreshRadio: refreshRadio,
    pinsOnlyMode: pinsOnlyMode,
    getLiveState: function () {
      return {
        liveMode: state.liveMode,
        lastLoadedCenter: state.lastLoadedCenter,
        loading: state.loading,
        scanSeq: state.scanSeq,
        placeCount: state.places.length
      };
    }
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
  document.getElementById("btn-explore-welcome").addEventListener("click", function () {
    enterLiveMap({ zoomIn: true });
  });
  document.getElementById("btn-close-welcome").addEventListener("click", function () {
    enterLiveMap({ zoomIn: true });
  });
  document.getElementById("btn-fit-route").addEventListener("click", fitToRoute);
  document.getElementById("btn-clear-route").addEventListener("click", clearRoute);
  document.getElementById("btn-overlays-all").addEventListener("click", function () { setAllOverlays(true); });
  document.getElementById("btn-overlays-none").addEventListener("click", function () { setAllOverlays(false); });

  fileInput.addEventListener("change", function () {
    if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  var searchTimer = null;
  searchInput.addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.search = searchInput.value;
      renderPlaceList();
    }, 120);
  });

  // V2 Phase 5: public Club Events overlay (nationwide, refreshed on tk:club-events-changed)
  function applyClubEvents() {
    var CE = window.TK_CLUB_EVENTS;
    state.clubEvents = CE ? CE.list() : [];
    combinePlaces();
    drawPlaceOverlays();
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();
  }
  if (window.TK_CLUB_EVENTS) {
    window.TK_CLUB_EVENTS.onChange(applyClubEvents);
    if (window.TK_CLUB_EVENTS.isLoaded()) applyClubEvents();
  }

  // Load nationwide verified U.S. OHV & Off-Road Parks immediately so pins are ready at any zoom
  if (window.TK_OHV) {
    window.TK_OHV.loadAll().then(function (parks) {
      state.ohvCatalog = parks;
      combinePlaces();
      drawPlaceOverlays();
      renderOverlayTiles();
      renderFilterPills();
      renderPlaceList();
    }).catch(function (err) {
      console.warn("OHV parks dataset unavailable:", err);
    });
  }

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
