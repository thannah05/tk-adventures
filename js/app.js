/* TK Adventure Co. — Interactive GPX & Live Area Map Controller */
(function () {
  "use strict";

  var CATEGORIES = window.TK_OVERLAYS.CATEGORIES;
  var CAT_MAP = window.TK_OVERLAYS.CAT_MAP;
  var POI_SUB = window.TK_OVERLAYS.POI_SUB || {};
  var CAMP_SUB = window.TK_OVERLAYS.CAMP_SUB || {};
  var MUSTSEE_SUB = window.TK_OVERLAYS.MUSTSEE_SUB || {};
  var BOH_VIS = window.TK_OVERLAYS.BOH_VIS || null;
  var OHV_TRAIL_VIS = window.TK_OVERLAYS.OHV_TRAIL_VIS || null;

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
    osmRawElements: [],
    loadedCellKeys: {},
    radioPlaces: [],
    radioSeq: 0,
    ohvCatalog: [],
    ohvPlaces: [],
    ohvAllById: {},
    bohCatalog: [],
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
    var refs = ohvRefs();
    var merged = [];
    if (window.TK_OHV && state.ohvCatalog.length) {
      var withDist = window.TK_OHV.withDistances(state.ohvCatalog, refs);
      var liveOsmOhv = state.osmPlaces.filter(function (p) { return p.category === "ohv"; });
      merged = window.TK_OHV.dedupMerge(withDist, liveOsmOhv);
    } else {
      merged = state.osmPlaces.filter(function (p) { return p.category === "ohv"; });
    }
    merged.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
    state.ohvAllById = {};
    merged.forEach(function (p) { state.ohvAllById[p.id] = p; });
    var bohNearby = [];
    if (window.TK_BOH && state.bohCatalog.length) {
      var bohWithDist = window.TK_BOH.withDistances(state.bohCatalog, refs);
      bohWithDist.forEach(function (p) { state.ohvAllById[p.id] = p; });
      bohNearby = bohWithDist.filter(function (p) { return p.distanceMi <= OHV_NEARBY_MI; });
    }
    // Nearby list (within 100 mi of active center/route/pins) for the side panel
    state.ohvPlaces = merged.filter(function (p) { return p.distanceMi <= OHV_NEARBY_MI; }).concat(bohNearby);
    var hf = window.TK_TRAIL_DIFFICULTY && window.TK_TRAIL_DIFFICULTY.hiddenFalls && window.TK_TRAIL_DIFFICULTY.hiddenFalls();
    if (hf && hf.places && hf.places.length) {
      var hfWithDist = hf.places.map(function (p) {
        var copy = Object.assign({}, p);
        copy.distanceMi = refs && refs.length ? minDistToRefs(p.lat, p.lon, refs) : 0;
        return copy;
      });
      hfWithDist.forEach(function (p) {
        if (p.lines && p.lines.length) state.ohvAllById[p.id] = p;
      });
      state.ohvPlaces = state.ohvPlaces.concat(hfWithDist.filter(function (p) {
        return p.lines && p.lines.length && p.distanceMi <= OHV_NEARBY_MI;
      }));
    }
    state.ohvPlaces.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
  }

  function minDistToRefs(lat, lon, refs) {
    if (!refs || !refs.length) return 0;
    var best = Infinity;
    for (var i = 0; i < refs.length; i++) {
      var d = window.TK_GPX && window.TK_GPX.haversineMiles
        ? window.TK_GPX.haversineMiles(lat, lon, refs[i].lat, refs[i].lon)
        : 0;
      if (d < best) best = d;
    }
    return best === Infinity ? 0 : best;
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

  /* ---------- Styling helpers for POI & Radio ---------- */
  var RADIO_COLORS = { noaa: "#0e7490", ham: "#4338ca", gmrs: "#a16207" };
  var RADIO_BG = { noaa: "#cffafe", ham: "#e0e7ff", gmrs: "#fef3c7" };
  var RADIO_ICONS = {
    noaa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3z"/><path d="M3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>',
    ham: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V10"/><circle cx="12" cy="8" r="1.8"/><path d="M8.8 4.8a4.5 4.5 0 0 0 0 6.4"/><path d="M15.2 4.8a4.5 4.5 0 0 1 0 6.4"/></svg>',
    gmrs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="8" width="10" height="13" rx="2"/><path d="M12 8V3"/><path d="M10 12h4"/></svg>'
  };

  function findPlaceById(id) {
    if (state.ohvAllById[id]) return state.ohvAllById[id];
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].id === id) return state.places[i];
    }
    return null;
  }

  // Initialize MapLibre GL JS v5 Engine (Vector Street, USGS Topo, Esri Satellite, 3D Terrain)
  var engine = window.TK_MAP_ENGINE.create({
    container: "map",
    center: [-106.8, 38.5],
    zoom: 5.5,
    categories: CATEGORIES,
    iconKinds: (function () {
      var kinds = {};
      Object.keys(CAMP_SUB).forEach(function (k) { kinds[k === "camp" ? "camp" : k] = CAMP_SUB[k]; });
      if (BOH_VIS) kinds.boh = BOH_VIS;
      if (OHV_TRAIL_VIS) kinds["ohv-trail"] = OHV_TRAIL_VIS;
      Object.keys(POI_SUB).forEach(function (k) { kinds[k] = POI_SUB[k]; });
      Object.keys(MUSTSEE_SUB).forEach(function (k) { kinds[k] = MUSTSEE_SUB[k]; });
      kinds.noaa = { color: "#0e7490", icon: RADIO_ICONS.noaa };
      kinds.ham = { color: "#4338ca", icon: RADIO_ICONS.ham };
      kinds.gmrs = { color: "#a16207", icon: RADIO_ICONS.gmrs };
      kinds.hazard = { color: "#b45309", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5"/><path d="M12 18h.01"/></svg>' };
      kinds.other = { color: "#57534e", icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/></svg>' };
      return kinds;
    })(),
    onSelectPlace: function (id) { selectPlace(id, false); },
    onHoverPlace: function (id) {
      var p = findPlaceById(id);
      if (p) schedulePhotoPreload(p);
    }
  });
  var map = engine.map;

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
  function syncBasemapButtons(key) {
    document.querySelectorAll(".bm-btn[data-basemap]").forEach(function (b) {
      var on = b.getAttribute("data-basemap") === key;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  document.querySelectorAll(".bm-btn[data-basemap]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var key = btn.getAttribute("data-basemap");
      if (!key || key === engine.getBasemap()) return;
      engine.setBasemap(key);
      syncBasemapButtons(key);
    });
  });

  // 3D Terrain toggle
  var btn3dToggle = document.getElementById("btn-3d-toggle");
  function sync3dButton(on) {
    if (!btn3dToggle) return;
    btn3dToggle.classList.toggle("on", !!on);
    btn3dToggle.setAttribute("aria-pressed", on ? "true" : "false");
  }
  if (btn3dToggle) {
    btn3dToggle.addEventListener("click", function () {
      var on = engine.toggle3D();
      sync3dButton(on);
    });
  }

  function campKindOf(p) {
    if (!p) return "camp";
    if (p.campKind === "rv" || p.campKind === "dispersed" || p.campKind === "camp") return p.campKind;
    if (window.TK_OVERLAYS && window.TK_OVERLAYS.classifyCampKind) {
      return window.TK_OVERLAYS.classifyCampKind({
        tourism: p.tourism || "",
        name: p.name || "",
        backcountry: p.backcountry,
        caravans: p.caravans,
        tents: p.tents,
        camp_site: p.camp_site,
        camp_type: p.camp_type,
        informal: p.informal
      });
    }
    if (/rv park/i.test(p.subtype || "") || /rv\s*(park|resort)/i.test(p.name || "")) return "rv";
    if (/dispersed|backcountry camp/i.test((p.subtype || "") + " " + (p.name || ""))) return "dispersed";
    return "camp";
  }

  function placeVisual(p) {
    var cat = CAT_MAP[p.category] || CAT_MAP.mustsee;
    if (p.category === "club") {
      var cc = p.clubColor || cat.color;
      return { color: cc, bg: cat.bg, icon: cat.icon, iconId: "club", badge: "Club Event · " + (p.clubName || "Club") };
    }
    if (p.placeKind === "boh" && BOH_VIS) {
      return { color: BOH_VIS.color, bg: BOH_VIS.bg, icon: BOH_VIS.icon, iconId: "boh", badge: "OHV · Jeep Badge of Honor" };
    }
    if (p.customKind === "hazard") {
      return {
        color: "#b45309", bg: "#fef3c7", iconId: "hazard",
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5"/><path d="M12 18h.01"/></svg>',
        badge: "Trail hazard / closure"
      };
    }
    if (p.customKind === "other") {
      return {
        color: "#57534e", bg: "#f5f5f4", iconId: "other",
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/></svg>',
        badge: "Other"
      };
    }
    if (p.category === "ohv" && OHV_TRAIL_VIS) {
      var ohvKind = p.ohvKind;
      if (!ohvKind && window.TK_OVERLAYS && window.TK_OVERLAYS.classifyOhvKind) {
        ohvKind = window.TK_OVERLAYS.classifyOhvKind(p);
      }
      if (ohvKind === "trail") {
        return {
          color: OHV_TRAIL_VIS.color,
          bg: OHV_TRAIL_VIS.bg,
          icon: OHV_TRAIL_VIS.icon,
          iconId: "ohv-trail",
          badge: "Off-road trail" + (p.subtype ? " · " + p.subtype : "")
        };
      }
    }
    if (p.category === "radio") {
      return {
        color: RADIO_COLORS[p.radioKind] || cat.color,
        bg: RADIO_BG[p.radioKind] || cat.bg,
        icon: RADIO_ICONS[p.radioKind] || cat.icon,
        iconId: p.radioKind || "radio",
        badge: p.subtype
      };
    }
    if (p.category === "poi" && p.poiKind && POI_SUB[p.poiKind]) {
      var sub = POI_SUB[p.poiKind];
      return {
        color: sub.color,
        bg: sub.bg,
        icon: sub.icon,
        iconId: p.poiKind,
        badge: sub.label + (p.subtype && p.subtype !== sub.label ? " · " + p.subtype : "")
      };
    }
    if (p.category === "camp") {
      var kind = campKindOf(p);
      var campVis = CAMP_SUB[kind] || CAMP_SUB.camp || cat;
      return {
        color: campVis.color || cat.color,
        bg: campVis.bg || cat.bg,
        icon: campVis.icon || cat.icon,
        iconId: kind === "camp" ? "camp" : kind,
        badge: campVis.label || cat.shortLabel
      };
    }
    if (p.category === "mustsee") {
      var mustseeKind = p.mustseeKind;
      if (!mustseeKind && window.TK_OVERLAYS && window.TK_OVERLAYS.classifyMustseeKind) {
        mustseeKind = window.TK_OVERLAYS.classifyMustseeKind(p);
      }
      if (mustseeKind && MUSTSEE_SUB[mustseeKind]) {
        var mustVis = MUSTSEE_SUB[mustseeKind];
        return {
          color: mustVis.color || cat.color,
          bg: mustVis.bg || cat.bg,
          icon: mustVis.icon || cat.icon,
          iconId: mustseeKind,
          badge: cat.shortLabel + " · " + (p.subtype || mustVis.label)
        };
      }
    }
    return {
      color: cat.color,
      bg: cat.bg,
      icon: cat.icon,
      iconId: cat.id,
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
      campKind: p.campKind || (p.category === "camp" ? campKindOf(p) : null),
      ohvKind: p.ohvKind || (p.category === "ohv" && window.TK_OVERLAYS && window.TK_OVERLAYS.classifyOhvKind ? window.TK_OVERLAYS.classifyOhvKind(p) : null),
      mustseeKind: p.mustseeKind || (p.category === "mustsee" && window.TK_OVERLAYS && window.TK_OVERLAYS.classifyMustseeKind ? window.TK_OVERLAYS.classifyMustseeKind(p) : null),
      placeKind: p.placeKind || null,
      officialRating: p.officialRating || "",
      officialLevel: p.officialLevel || null,
      estimate: p.estimate == null ? null : p.estimate,
      tags: p.tags || null,
      customKind: p.customKind || null,
      subtype: p.subtype,
      badgeText: vis.badge,
      accentColor: vis.color,
      accentBg: vis.bg,
      accentIcon: vis.icon,
      parkLogoUrl: (p.category === "ohv" && window.TK_PARK_LOGOS && p.placeKind !== "boh" && p.ohvKind !== "trail")
        ? (window.TK_PARK_LOGOS.logoUrl(p) || "")
        : "",
      parkLogoTone: (p.category === "ohv" && window.TK_PARK_LOGOS && p.placeKind !== "boh" && p.ohvKind !== "trail")
        ? (window.TK_PARK_LOGOS.logoTone(p) || "dark")
        : "",
      restaurantLogoUrl: (p.category === "poi" && p.poiKind === "restaurant" && window.TK_RESTAURANT_LOGOS)
        ? (window.TK_RESTAURANT_LOGOS.logoUrl(p) || "")
        : "",
      restaurantLogoTone: (p.category === "poi" && p.poiKind === "restaurant" && window.TK_RESTAURANT_LOGOS)
        ? (window.TK_RESTAURANT_LOGOS.logoTone(p) || "dark")
        : "",
      repairLogoUrl: (p.category === "poi" && p.poiKind === "repair" && window.TK_REPAIR_LOGOS)
        ? (window.TK_REPAIR_LOGOS.logoUrl(p) || "")
        : "",
      repairLogoTone: (p.category === "poi" && p.poiKind === "repair" && window.TK_REPAIR_LOGOS)
        ? (window.TK_REPAIR_LOGOS.logoTone(p) || "dark")
        : "",
      brand: p.brand || "",
      brandWikidata: p.brandWikidata || "",
      wikidata: p.wikidata || (p.media && p.media.wikidata) || "",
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
        wikidata: p.wikidata || "",
        brandWikidata: p.brandWikidata || "",
        photo: p.photo || ""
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

  // Render GPX on MapLibre Map
  function drawGPX(gpx) {
    engine.clearGPX();
    var lineFeatures = gpx.lines.map(function (line, i) {
      return {
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: line.map(function (pt) { return [pt.lon, pt.lat]; })
        },
        properties: { idx: i }
      };
    });
    engine.setGPXLines(lineFeatures);

    if (gpx.startPoint) {
      engine.addGPXMarker(
        gpx.startPoint.lon,
        gpx.startPoint.lat,
        '<div class="tk-end-pin start" title="Start">S</div>',
        { anchor: "center" },
        function () {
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
        }
      );
    }

    if (gpx.endPoint && gpx.lines.length) {
      var sameAsStart = gpx.startPoint &&
        window.TK_GPX.haversineMiles(gpx.startPoint.lat, gpx.startPoint.lon, gpx.endPoint.lat, gpx.endPoint.lon) < 0.08;
      if (!sameAsStart) {
        engine.addGPXMarker(
          gpx.endPoint.lon,
          gpx.endPoint.lat,
          '<div class="tk-end-pin end" title="End">E</div>',
          { anchor: "center" },
          function () {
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
          }
        );
      }
    }

    gpx.waypoints.forEach(function (wp, idx) {
      engine.addGPXMarker(
        wp.lon,
        wp.lat,
        '<div class="tk-wpt-pin"></div>',
        { anchor: "center" },
        function () {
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
        }
      );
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
    map.fitBounds([[b.west, b.south], [b.east, b.north]], {
      padding: { top: 40, bottom: 130, left: 40, right: 40 },
      maxZoom: 14,
      duration: 500
    });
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
    renderIconLegend();
  }

  function renderIconLegend() {
    var host = document.getElementById("overlay-legend");
    if (!host) return;
    var items = [
      { id: "emergency", label: "Emergency", vis: { color: CAT_MAP.emergency.color, icon: CAT_MAP.emergency.icon } },
      { id: "ohv", label: "OHV park", vis: { color: CAT_MAP.ohv.color, icon: CAT_MAP.ohv.icon } },
      { id: "ohv-trail", label: "Off-road trail", vis: OHV_TRAIL_VIS },
      { id: "camp", label: "Campground", vis: CAMP_SUB.camp },
      { id: "dispersed", label: "Dispersed camping", vis: CAMP_SUB.dispersed },
      { id: "rv", label: "RV park", vis: CAMP_SUB.rv },
      { id: "boh", label: "Badge of Honor", vis: BOH_VIS },
      { id: "restaurant", label: "Restaurant", vis: POI_SUB.restaurant },
      { id: "repair", label: "Repair Shop", vis: POI_SUB.repair },
      { id: "peak", label: "Peak", vis: MUSTSEE_SUB.peak },
      { id: "overlook", label: "Overlook", vis: MUSTSEE_SUB.overlook },
      { id: "waterfall", label: "Waterfall", vis: MUSTSEE_SUB.waterfall }
    ];
    host.innerHTML = items.map(function (item) {
      if (!item.vis) return "";
      return '<span class="ov-legend-item" style="--c:' + item.vis.color + '">' +
        '<span class="ov-legend-ico" aria-hidden="true">' + item.vis.icon + '</span>' +
        esc(item.label) +
      '</span>';
    }).join("");
  }

  function markAllOsmCatsFetched() {
    OSM_CATS.forEach(function (id) { state.fetchedOsmCats[id] = true; });
  }

  function rememberLoadedCells(result) {
    var cells = (result && result.bbox && result.bbox.cells) || (result && result.cells) || [];
    cells.forEach(function (c) {
      if (c && isFinite(c.x) && isFinite(c.y)) state.loadedCellKeys[c.x + ":" + c.y] = true;
    });
  }

  function applyOsmPlaces(result, sampledPoints) {
    if (result && Array.isArray(result.elements)) state.osmRawElements = result.elements;
    if (result && Array.isArray(result.places)) {
      state.osmPlaces = result.places;
    } else if (state.osmRawElements.length && window.TK_OVERLAYS.processElements) {
      state.osmPlaces = window.TK_OVERLAYS.processElements(state.osmRawElements, sampledPoints || []);
    }
    markAllOsmCatsFetched();
    rememberLoadedCells(result);
    combinePlaces();
  }

  function viewportBounds() {
    var b = map.getBounds();
    return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
  }

  function viewportCells() {
    if (!window.TK_MAP_CELLS) return [];
    return window.TK_MAP_CELLS.cellsForMap(map);
  }

  function viewportCellsCovered() {
    var cells = viewportCells();
    if (!cells.length) return false;
    for (var i = 0; i < cells.length; i++) {
      if (!state.loadedCellKeys[cells[i].x + ":" + cells[i].y]) return false;
    }
    return true;
  }

  function resortOsmPlaces(lat, lon) {
    if (!state.osmRawElements.length || !window.TK_OVERLAYS.processElements) return;
    state.osmPlaces = window.TK_OVERLAYS.processElements(state.osmRawElements, [{ lat: lat, lon: lon }]);
    combinePlaces();
    drawPlaceOverlays();
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();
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
      engine.setOverlayVisibility(c.id, !!state.activeOverlays[c.id]);
    });
  }

  function placeToGeoFeature(p) {
    var vis = placeVisual(p);
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: {
        id: p.id,
        name: p.name || "",
        category: p.category,
        color: vis.color,
        icon: vis.iconId || p.category
      }
    };
  }

  function drawPlaceOverlays() {
    var buckets = {};
    CATEGORIES.forEach(function (c) {
      if (c.id !== "club") buckets[c.id] = [];
    });
    var trailFeatures = [];

    // Collect all non-OHV, non-Club places in state.places into GeoJSON buckets
    state.places.forEach(function (p) {
      if (p.category === "ohv" || p.category === "club") return;
      if (!isFinite(p.lat) || !isFinite(p.lon)) return;
      if (window.TK_VD_FILTERS && !window.TK_VD_FILTERS.matches(p)) return;
      if (buckets[p.category]) {
        buckets[p.category].push(placeToGeoFeature(p));
      }
      if (p.category === "hiking" && p.lines && p.lines.length) {
        p.lines.forEach(function (seg) {
          if (seg && seg.length >= 2) {
            trailFeatures.push({
              type: "Feature",
              geometry: {
                type: "LineString",
                coordinates: seg.map(function (pt) { return [pt[1], pt[0]]; })
              },
              properties: { id: p.id, name: p.name || "" }
            });
          }
        });
      }
    });

    // Collect ALL nationwide verified OHV parks + merged live OSM OHV parks into clustered OHV source
    var ohvIds = Object.keys(state.ohvAllById);
    for (var i = 0; i < ohvIds.length; i++) {
      var op = state.ohvAllById[ohvIds[i]];
      if (op && isFinite(op.lat) && isFinite(op.lon) && (!window.TK_VD_FILTERS || window.TK_VD_FILTERS.matches(op))) {
        buckets.ohv.push(placeToGeoFeature(op));
      }
    }

    Object.keys(buckets).forEach(function (catId) {
      engine.setCategoryFeatures(catId, buckets[catId]);
    });
    engine.setTrailFeatures(trailFeatures);
    var ohvTrailFeatures = [];
    if (state.activeOverlays.ohv !== false) {
      Object.keys(state.ohvAllById).forEach(function (id) {
        var p = state.ohvAllById[id];
        if (!p || p.placeKind !== "hfap" || !p.lines || !p.lines.length) return;
        p.lines.forEach(function (seg) {
          if (seg && seg.length >= 2) {
            ohvTrailFeatures.push({
              type: "Feature",
              geometry: {
                type: "LineString",
                coordinates: seg.map(function (pt) { return [pt[1], pt[0]]; })
              },
              properties: { id: p.id, name: p.name || "", level: p.officialLevel || 0 }
            });
          }
        });
      });
    }
    if (engine.setOhvTrailFeatures) engine.setOhvTrailFeatures(ohvTrailFeatures);
    drawClubEventMarkers();
    if (window.TK_TRAIL_RATINGS && window.TK_TRAIL_RATINGS.refreshListBadges) {
      window.TK_TRAIL_RATINGS.refreshListBadges();
    }
  }

  /* V2 Phase 5: redraw Club Events HTML logo/initials markers */
  function drawClubEventMarkers() {
    engine.setClubEventMarkers(state.clubEvents, clubPinHtml, function (p) {
      selectPlace(p.id, false);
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
      if (window.TK_VD_FILTERS && !window.TK_VD_FILTERS.matches(p)) return false;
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

      var parkLogo = "";
      var parkLogoTone = "dark";
      if (p.category === "ohv" && window.TK_PARK_LOGOS) {
        var ohvKindForLogo = p.ohvKind;
        if (!ohvKindForLogo && window.TK_OVERLAYS && window.TK_OVERLAYS.classifyOhvKind) {
          ohvKindForLogo = window.TK_OVERLAYS.classifyOhvKind(p);
        }
        if (ohvKindForLogo !== "trail" && p.placeKind !== "boh") {
          parkLogo = window.TK_PARK_LOGOS.logoUrl(p) || "";
          if (parkLogo) parkLogoTone = window.TK_PARK_LOGOS.logoTone(p) || "dark";
        }
      } else if (p.category === "poi" && p.poiKind === "restaurant" && window.TK_RESTAURANT_LOGOS) {
        parkLogo = window.TK_RESTAURANT_LOGOS.logoUrl(p) || "";
        if (parkLogo) parkLogoTone = window.TK_RESTAURANT_LOGOS.logoTone(p) || "dark";
      } else if (p.category === "poi" && p.poiKind === "repair" && window.TK_REPAIR_LOGOS) {
        parkLogo = window.TK_REPAIR_LOGOS.logoUrl(p) || "";
        if (parkLogo) parkLogoTone = window.TK_REPAIR_LOGOS.logoTone(p) || "dark";
      }
      var logoToneCls = parkLogo && parkLogoTone === "light" ? " logo-on-light" : "";
      var badgeIconHtml = parkLogo
        ? '<img class="pc-park-logo' + logoToneCls + '" src="' + esc(parkLogo) + '" alt="" onerror="this.parentNode.innerHTML=this.parentNode.getAttribute(\'data-fallback-ico\')||\'\';" />'
        : vis.icon;

      var links = [
        '<a href="' + googleMapsUrl(p.lat, p.lon) + '" target="_blank" rel="noopener">Google Maps</a>',
        '<a href="' + appleMapsUrl(p.lat, p.lon, p.name) + '" target="_blank" rel="noopener">Apple Maps</a>'
      ];
      if (p.phone) links.push('<a href="tel:' + esc(p.phone) + '">' + esc(p.phone) + '</a>');
      if (p.website) links.push('<a href="' + esc(p.website) + '" target="_blank" rel="noopener">Website</a>');

      li.innerHTML =
        '<div class="pc-top">' +
          '<span class="' + badgeCls + (parkLogo ? " has-park-logo" : "") + '"><span class="pc-badge-ico' + (parkLogo ? " pc-badge-logo" + logoToneCls : "") + '" aria-hidden="true" data-fallback-ico="' + esc(vis.icon) + '">' + badgeIconHtml + '</span>' + esc(vis.badge) + '</span>' +
          '<span class="pc-dist">' + (p.category === "club" && p.clubLogoUrl
            ? '<img class="pc-club-logo" src="' + esc(p.clubLogoUrl) + '" alt="" onerror="this.remove();" />'
            : "") + esc(p.category === "club" ? (p.startTimeText || "") : p.category === "radio" ? (p.distanceMi < 10 ? p.distanceMi.toFixed(1) : String(Math.round(p.distanceMi))) + " mi" : formatDist(p.distanceMi)) + '</span>' +
        '</div>' +
        '<h3 class="pc-name">' + esc(p.name) + '</h3>' +
        (window.TT_STATUS ? window.TT_STATUS.badgeHtml(p) : "") +
        (window.TK_TRAIL_RATINGS && window.TK_TRAIL_RATINGS.listBadgeHtml ? window.TK_TRAIL_RATINGS.listBadgeHtml(p) : "") +
        (window.TK_VD_FILTERS && window.TK_VD_FILTERS.unknownBadgeHtml ? window.TK_VD_FILTERS.unknownBadgeHtml(p) : "") +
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

    engine.setSelectedPlace(place, placeVisual(place).color);

    if (panMap) {
      if (!state.activeOverlays[place.category]) {
        state.activeOverlays[place.category] = true;
        syncOverlayLayers();
        renderOverlayTiles();
      }
      state.suppressMoveUntil = Date.now() + 900;
      map.setView([place.lat, place.lon], Math.max(map.getZoom(), 12.5), { animate: true });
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
    state.loading = !state.osmPlaces.length;
    state.error = null;
    state.liveCenter = null;
    state.selectedId = null;
    if (window.TK_ITEM_MODAL) window.TK_ITEM_MODAL.close();
    refreshRadio();

    setLivePill("loading", "Updating area…", false);
    setStatus("loading", "<span>Loading camp sites, trails, fuel, restaurants, repair shops, emergency &amp; must-see sites&hellip;</span>");
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();

    var radiusMi = scanIsPoint() ? 23 : 14;
    window.TK_OVERLAYS.fetchForGPX(source, {
      radiusMi: radiusMi,
      signal: ctrl ? ctrl.signal : undefined,
      onProgress: function (partial) {
        if (seq !== state.scanSeq) return;
        applyOsmPlaces(partial, source.sampledPoints);
        state.loading = false;
        drawPlaceOverlays();
        renderOverlayTiles();
        renderFilterPills();
        renderPlaceList();
      }
    })
      .then(function (result) {
        if (seq !== state.scanSeq) return;
        state.loading = false;
        applyOsmPlaces(result, source.sampledPoints);
        state.lastLoadedCenter = { lat: result.bbox.centerLat, lon: result.bbox.centerLon };
        if (result.bbox.clipped) {
          setStatus("", "<span>Showing area highlights around the route center (long route capped for speed).</span>");
        } else {
          setStatus("", "");
        }
        setLivePill("live", "Live · cached cells", false);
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

  /* ---------- Interactive Live Panning with grid-cell cache ---------- */
  function fetchOverlaysForLiveCenter(lat, lon, opts) {
    opts = opts || {};
    abortInFlightPan();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    state.panAbort = ctrl;

    var seq = ++state.scanSeq;
    state.liveMode = true;
    state.liveCenter = { lat: lat, lon: lon };
    state.loading = !state.osmPlaces.length;
    state.error = null;
    state.selectedId = null;

    setWorkspaceVisible(true);
    updatePanelHead();
    setLivePill("loading", "Updating area…", false);
    setStatus("loading", "<span>Updating overlays for this area&hellip;</span>");
    refreshRadio();
    renderOverlayTiles();
    renderFilterPills();
    renderPlaceList();

    var bounds = viewportBounds();
    window.TK_OVERLAYS.fetchForCenter(lat, lon, {
      bounds: bounds,
      signal: ctrl ? ctrl.signal : undefined,
      force: !!opts.force,
      onProgress: function (partial) {
        if (seq !== state.scanSeq) return;
        applyOsmPlaces(partial, [{ lat: lat, lon: lon }]);
        state.loading = false;
        drawPlaceOverlays();
        renderOverlayTiles();
        renderFilterPills();
        renderPlaceList();
      }
    })
      .then(function (result) {
        if (seq !== state.scanSeq) return;
        state.loading = false;
        applyOsmPlaces(result, [{ lat: lat, lon: lon }]);
        viewportCells().forEach(function (cell) {
          state.loadedCellKeys[cell.x + ":" + cell.y] = true;
        });
        state.lastLoadedCenter = { lat: lat, lon: lon };
        setStatus("", "");
        setLivePill("live", "Live · cached cells", false);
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
      setLivePill("live", "Live · cached cells", false);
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
        setLivePill("live", "Live · cached cells", false);
      }
      return;
    }

    var zoom = map.getZoom();
    if (zoom < MIN_LIVE_ZOOM) {
      setLivePill("zoom", "Zoom in to auto-update", false);
      return;
    }

    var c = map.getCenter();
    if (currentScanSource() && state.lastLoadedCenter && !state.liveCenter) {
      var distMi = window.TK_GPX.haversineMiles(
        state.lastLoadedCenter.lat, state.lastLoadedCenter.lon,
        c.lat, c.lng
      );
      if (distMi <= BUFFER_MI) {
        if (!state.loading) setLivePill("live", "Live · cached cells", false);
        return;
      }
    }

    if (viewportCellsCovered()) {
      if (!state.loading) {
        state.liveCenter = { lat: c.lat, lon: c.lng };
        state.lastLoadedCenter = { lat: c.lat, lon: c.lng };
        resortOsmPlaces(c.lat, c.lng);
        if (window.TK_MAP_CELLS) window.TK_MAP_CELLS.prefetchNeighbors(viewportCells());
        setLivePill("live", "Live · cached cells", false);
      }
      return;
    }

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
        '<div class="stat-chip"><b>0.25°</b><span>grid cells</span></div>';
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
      routeStatsEl.innerHTML = '<div class="stat-chip"><b>0.25°</b><span>cached grid cells</span></div>';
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
    engine.clearGPX();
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
      engine.clearAllOverlays();
      updatePanelHead();
      setWorkspaceVisible(true);
      fetchOverlaysForCurrentGPX();
      state.suppressMoveUntil = Date.now() + 900;
      map.setView([state.pointScan.lat, state.pointScan.lon], 12);
      return;
    }

    engine.clearAllOverlays();
    setWorkspaceVisible(false);
    document.getElementById("btn-clear-route").hidden = false;
    if (window.TK_USER_PLACES) window.TK_USER_PLACES.onAreaCleared();
    combinePlaces();
    refreshRadio();
    drawPlaceOverlays(); // Keep nationwide OHV parks & Club Events intact after clearing GPX
    setTimeout(function () {
      map.invalidateSize();
      state.suppressMoveUntil = Date.now() + 900;
      map.setView([38.5, -106.8], 5.5);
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
      var vis = placeVisual({
        category: CAT_MAP[item.category] ? item.category : "mustsee",
        poiKind: item.poiKind,
        campKind: item.campKind,
        ohvKind: item.ohvKind,
        mustseeKind: item.mustseeKind,
        placeKind: item.placeKind,
        subtype: item.subtype,
        name: item.name
      });
      item.accentColor = vis.color; item.accentBg = vis.bg; item.accentIcon = vis.icon;
      if (!item.badgeText) item.badgeText = vis.badge;
    }
    item.item_key = key;
    window.TK_ITEM_MODAL.open(item);
  }

  window.TK_APP = {
    map: map,
    engine: engine,
    setBasemap: function (key) { engine.setBasemap(key); syncBasemapButtons(key); },
    getBasemap: function () { return engine.getBasemap(); },
    set3D: function (on, opts3d) { var res = engine.set3D(on, opts3d); sync3dButton(res); return res; },
    is3D: function () { return engine.is3D(); },
    showFavorite: showFavorite,
    showSavedArea: function (area, favs) {
      favs = favs || [];
      setWorkspaceVisible(true);
      state.suppressMoveUntil = Date.now() + 900;
      if (favs.length === 1) {
        map.setView([Number(favs[0].lat), Number(favs[0].lon)], Math.max(map.getZoom(), 12), { animate: true });
      } else if (favs.length > 1) {
        var west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
        favs.forEach(function (f) {
          var lat = Number(f.lat), lon = Number(f.lon);
          if (!isFinite(lat) || !isFinite(lon)) return;
          if (lon < west) west = lon;
          if (lon > east) east = lon;
          if (lat < south) south = lat;
          if (lat > north) north = lat;
        });
        if (isFinite(west) && isFinite(south)) {
          map.fitBounds([[west, south], [east, north]], {
            padding: { top: 48, bottom: 80, left: 40, right: 40 },
            maxZoom: 12,
            duration: 600
          });
        }
      } else if (area && isFinite(Number(area.lat)) && isFinite(Number(area.lon))) {
        map.setView([Number(area.lat), Number(area.lon)], Math.max(map.getZoom(), 11), { animate: true });
      }
      areaPanel.classList.remove("open");
      mobileDrawerBtn.setAttribute("aria-expanded", "false");
    },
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
    refreshOverlays: function () {
      if (window.TK_CUSTOM_PLACES) window.TK_CUSTOM_PLACES.invalidate();
      if (currentScanSource()) fetchOverlaysForCurrentGPX();
    },
    pinsOnlyMode: pinsOnlyMode,
    getLiveState: function () {
      return {
        liveMode: state.liveMode,
        lastLoadedCenter: state.lastLoadedCenter,
        loading: state.loading,
        scanSeq: state.scanSeq,
        placeCount: state.places.length,
        loadedCellKeys: Object.keys(state.loadedCellKeys),
        cellStats: window.TK_MAP_CELLS ? window.TK_MAP_CELLS.stats : null
      };
    },
    getVisiblePlaces: function () { return visiblePlaces().slice(); },
    applyFilters: function () { drawPlaceOverlays(); renderFilterPills(); renderPlaceList(); },
    getAllPlaces: function () { return state.places.slice(); },
    getActiveOverlays: function () {
      var out = {};
      Object.keys(state.activeOverlays).forEach(function (k) { out[k] = !!state.activeOverlays[k]; });
      return out;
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
  window.addEventListener("tk:custom-places-changed", function () {
    if (window.TK_APP && window.TK_APP.refreshOverlays) window.TK_APP.refreshOverlays();
  });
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

  if (window.TT_STATUS && window.TT_STATUS.ready) {
    window.TT_STATUS.ready.then(function () { renderPlaceList(); });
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

  if (window.TK_PARK_LOGOS && window.TK_PARK_LOGOS.load) {
    window.TK_PARK_LOGOS.load().then(function () { renderPlaceList(); });
  }

  if (window.TK_RESTAURANT_LOGOS && window.TK_RESTAURANT_LOGOS.load) {
    window.TK_RESTAURANT_LOGOS.load().then(function () { renderPlaceList(); });
  }

  if (window.TK_REPAIR_LOGOS && window.TK_REPAIR_LOGOS.load) {
    window.TK_REPAIR_LOGOS.load().then(function () { renderPlaceList(); });
  }

  if (window.TK_TRAIL_DIFFICULTY && window.TK_TRAIL_DIFFICULTY.loadHiddenFalls) {
    window.TK_TRAIL_DIFFICULTY.loadHiddenFalls().then(function () {
      combinePlaces();
      drawPlaceOverlays();
      renderPlaceList();
    }).catch(function (err) {
      console.warn("Hidden Falls trails unavailable:", err);
    });
  }

  if (window.TK_BOH) {
    window.TK_BOH.loadAll().then(function (trails) {
      state.bohCatalog = trails;
      combinePlaces();
      drawPlaceOverlays();
      renderOverlayTiles();
      renderFilterPills();
      renderPlaceList();
    }).catch(function (err) {
      console.warn("Badge of Honor trails unavailable:", err);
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
