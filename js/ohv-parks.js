/* TK Adventure Co. — Verified Nationwide U.S. OHV & Off-Road Parks Loader.
   Loads data/ohv-parks.json once, caches in memory, computes distances, and merges
   any additional live OSM Overpass OHV parks without duplicates. */
(function () {
  "use strict";

  var DATA_URL = "data/ohv-parks.json";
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
  var allParks = [];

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

  function normName(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function toPlace(p) {
    var st = p.state || "";
    var stFull = STATE_NAMES[st] || st;
    var locParts = [];
    if (p.city) locParts.push(p.city);
    else if (p.region) locParts.push(p.region);
    if (st) locParts.push(st);
    var address = locParts.join(", ");

    var details = [];
    if (st) details.push(st);
    if (p.vehicles && p.vehicles.length) details.push(p.vehicles.join(" · "));
    if (p.operator) details.push(p.operator);
    if (p.fee) {
      if (p.fee === "yes") details.push("Fee");
      else if (p.fee === "no") details.push("Free");
      else details.push("Fee: " + p.fee);
    }
    if (p.access && p.access !== "yes" && p.access !== "open") {
      details.push("Access: " + p.access);
    }

    var ohvKind = (window.TK_OVERLAYS && window.TK_OVERLAYS.classifyOhvKind)
      ? window.TK_OVERLAYS.classifyOhvKind({ name: p.name, kind: p.kind, subtype: p.kind })
      : "park";

    return {
      id: "ohv:" + p.id,
      category: "ohv",
      ohvKind: ohvKind,
      subtype: p.kind || "OHV Area",
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      state: st,
      stateName: stFull,
      city: p.city || "",
      region: p.region || "",
      operator: p.operator || "",
      vehicles: p.vehicles || [],
      address: address,
      phone: p.phone || "",
      website: p.website || "",
      fee: p.fee || "",
      access: p.access || "",
      description: p.description || "",
      wikipedia: p.wikipedia || "",
      wikidata: p.wikidata || "",
      image: p.image || "",
      wikimedia_commons: p.wikimedia_commons || "",
      photoUrl: p.photoUrl || "",
      photoCredit: p.photoCredit || "",
      photoCreditUrl: p.photoCreditUrl || "",
      source: p.source || "Verified OHV Dataset",
      details: details,
      distanceMi: 0,
      fromCatalog: true
    };
  }

  function loadAll() {
    if (cachePromise) return cachePromise;
    cachePromise = fetch(DATA_URL, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("OHV parks HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        var list = (json && Array.isArray(json.parks)) ? json.parks : [];
        allParks = list.map(toPlace);
        return allParks;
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

  function withDistances(parks, refs) {
    return parks.map(function (p) {
      var copy = Object.assign({}, p);
      copy.distanceMi = refs && refs.length ? minDistToRefs(p.lat, p.lon, refs) : 0;
      return copy;
    });
  }

  function dedupMerge(catalogParks, liveOsmOhv) {
    if (!liveOsmOhv || !liveOsmOhv.length) return catalogParks;
    var out = catalogParks.slice();
    for (var i = 0; i < liveOsmOhv.length; i++) {
      var item = liveOsmOhv[i];
      var n = normName(item.name);
      var dup = false;
      for (var j = 0; j < out.length; j++) {
        var c = out[j];
        var d = havMiles(c.lat, c.lon, item.lat, item.lon);
        if (d < 0.5 || (d < 3.0 && normName(c.name) === n)) {
          dup = true;
          break;
        }
      }
      if (!dup) out.push(item);
    }
    return out;
  }

  function getCached() {
    return allParks;
  }

  window.TK_OHV = {
    loadAll: loadAll,
    getCached: getCached,
    withDistances: withDistances,
    dedupMerge: dedupMerge,
    STATE_NAMES: STATE_NAMES
  };
})();
