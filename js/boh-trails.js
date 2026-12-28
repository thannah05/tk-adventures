/* TK Adventure Co. — small sourced list of Jeep Badge of Honor trails.
   These stay in the OHV & Off-Road overlay. Coordinates come from public
   agency / GNIS sources listed in data/boh-trails.json. */
(function () {
  "use strict";

  var DATA_URL = "data/boh-trails.json";
  var STATE_NAMES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
    CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
    FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
    IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
    ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
    NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
    NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
    PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
    WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming"
  };

  var cachePromise = null;
  var allTrails = [];

  function havMiles(lat1, lon1, lat2, lon2) {
    if (window.TK_GPX && window.TK_GPX.haversineMiles) {
      return window.TK_GPX.haversineMiles(lat1, lon1, lat2, lon2);
    }
    var R = 3958.8;
    var r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r;
    var dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function toPlace(t) {
    var st = t.state || "";
    var loc = [];
    if (t.city) loc.push(t.city);
    if (st) loc.push(st);
    return {
      id: "boh:" + t.id,
      category: "ohv",
      placeKind: "boh",
      subtype: "Jeep Badge of Honor",
      name: t.name,
      lat: t.lat,
      lon: t.lon,
      state: st,
      stateName: STATE_NAMES[st] || st,
      city: t.city || "",
      address: loc.join(", "),
      website: t.sourceUrl || "",
      description: "Jeep Badge of Honor trail. Confirm current access, difficulty, and check-in rules in the official Badge of Honor app before you go.",
      source: t.source || "Public trail listing",
      details: ["Jeep Badge of Honor", t.city || "", st].filter(Boolean),
      distanceMi: 0,
      fromCatalog: true
    };
  }

  function loadAll() {
    if (cachePromise) return cachePromise;
    cachePromise = fetch(DATA_URL, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("Badge of Honor trails HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        var list = (json && Array.isArray(json.trails)) ? json.trails : [];
        allTrails = list.filter(function (t) {
          return t && !t.skip && isFinite(t.lat) && isFinite(t.lon) && t.name;
        }).map(toPlace);
        return allTrails;
      })
      .catch(function (err) {
        cachePromise = null;
        throw err;
      });
    return cachePromise;
  }

  function minDistToRefs(lat, lon, refs) {
    if (!refs || !refs.length) return 0;
    var best = Infinity;
    for (var i = 0; i < refs.length; i++) {
      var d = havMiles(lat, lon, refs[i].lat, refs[i].lon);
      if (d < best) best = d;
    }
    return best;
  }

  function withDistances(trails, refs) {
    return trails.map(function (p) {
      var copy = Object.assign({}, p);
      copy.distanceMi = refs && refs.length ? minDistToRefs(p.lat, p.lon, refs) : 0;
      return copy;
    });
  }

  window.TK_BOH = {
    loadAll: loadAll,
    getCached: function () { return allTrails; },
    withDistances: withDistances
  };
})();
