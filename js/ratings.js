/* Optional Google Places (New) restaurant ratings.
   Loads the Maps JavaScript API only when GOOGLE_MAPS_KEY in js/config.js is non-empty.
   One Place.searchNearby call per destination; 7-day localStorage cache; silent OSM fallback. */
window.TT_RATINGS = (function () {
  "use strict";
  var CACHE_KEY = "trailtrip.google.rest.v1";
  var TTL = 1000 * 60 * 60 * 24 * 7;
  var scriptState = "idle";
  var scriptWaiters = [];
  var mem = {};
  try {
    var raw = localStorage.getItem(CACHE_KEY);
    if (raw) mem = JSON.parse(raw) || {};
  } catch (e) { mem = {}; }

  function mapsKey() {
    var k = "";
    if (window.TT_CONFIG && TT_CONFIG.GOOGLE_MAPS_KEY != null) k = String(TT_CONFIG.GOOGLE_MAPS_KEY);
    else if (typeof GOOGLE_MAPS_KEY === "string") k = GOOGLE_MAPS_KEY;
    return k.trim();
  }
  function enabled() { return !!mapsKey(); }
  function save() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }
  function cacheKey(lat, lon) {
    return Number(lat).toFixed(3) + "," + Number(lon).toFixed(3);
  }
  function loadScript() {
    if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
    if (scriptState === "loaded") return Promise.resolve();
    if (scriptState === "loading") {
      return new Promise(function (resolve, reject) { scriptWaiters.push({ resolve: resolve, reject: reject }); });
    }
    scriptState = "loading";
    return new Promise(function (resolve, reject) {
      scriptWaiters.push({ resolve: resolve, reject: reject });
      var s = document.createElement("script");
      s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(mapsKey()) +
        "&v=weekly&libraries=places&loading=async";
      s.async = true;
      s.defer = true;
      s.onload = function () {
        scriptState = "loaded";
        scriptWaiters.splice(0).forEach(function (w) { w.resolve(); });
      };
      s.onerror = function () {
        scriptState = "error";
        var err = new Error("Maps JavaScript API failed to load");
        scriptWaiters.splice(0).forEach(function (w) { w.reject(err); });
      };
      document.head.appendChild(s);
    });
  }

  function toRecord(place, i) {
    var loc = place.location;
    var lat = loc && (loc.lat instanceof Function ? loc.lat() : loc.lat);
    var lon = loc && (loc.lng instanceof Function ? loc.lng() : (loc.lng != null ? loc.lng : loc.lon));
    var name = place.displayName;
    if (name && typeof name === "object") name = name.text || name;
    return {
      id: "g-r-" + i + "-" + String(name || "place").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40),
      name: name || "Restaurant",
      kind: "Restaurant",
      note: "",
      lat: lat,
      lon: lon,
      rating: place.rating,
      ratingCount: place.userRatingCount,
      ratingSource: "Google",
      ratingChecked: "December 4, 2026",
      url: place.googleMapsURI || "",
      featured: false,
      attribution: "Google"
    };
  }

  function searchNearby(lat, lon, radiusMi) {
    var meters = 25000;
    if (window.TT_RADIUS && TT_RADIUS.meters) {
      meters = Math.min(50000, TT_RADIUS.meters(Math.min(25, Number(radiusMi) || 25)));
    }
    return loadScript().then(function () {
      return google.maps.importLibrary("places");
    }).then(function (lib) {
      var Place = lib.Place;
      var request = {
        fields: ["displayName", "rating", "userRatingCount", "location", "googleMapsURI"],
        locationRestriction: {
          center: { lat: Number(lat), lng: Number(lon) },
          radius: meters
        },
        includedPrimaryTypes: ["restaurant"],
        maxResultCount: 20
      };
      return Place.searchNearby(request);
    }).then(function (res) {
      var places = (res && res.places) || [];
      return places.map(toRecord).filter(function (r) {
        return r.name && r.lat != null && r.lon != null && r.rating != null && Number(r.rating) >= 3.5;
      });
    });
  }

  function lookup(lat, lon, radiusMi, opts) {
    opts = opts || {};
    if (!enabled()) return Promise.resolve(null);
    var k = cacheKey(lat, lon);
    if (!opts.fresh && mem[k] && mem[k].expires > Date.now()) {
      return Promise.resolve({ restaurants: mem[k].data, attribution: true, cached: true });
    }
    return searchNearby(lat, lon, radiusMi).then(function (list) {
      mem[k] = { data: list, expires: Date.now() + TTL };
      save();
      return { restaurants: list, attribution: true, cached: false };
    }).catch(function () {
      return null;
    });
  }

  return { enabled: enabled, lookup: lookup, mapsKey: mapsKey };
})();
