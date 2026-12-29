/* TK Adventure Co. — baseline 1-10 off-road trail difficulty.
   Public-land trails are in scope. Trails inside dedicated OHV parks stay
   unrated, except the Hidden Falls Adventure Park trial list.
   Estimates are labeled in the UI. Mapping: docs/trail-difficulty.md */
(function () {
  "use strict";

  var HF_URL = "data/hidden-falls-trails.json";
  var PARK_RADIUS_MI = 1.25;
  var DEDICATED_KINDS = {
    "Motocross Park": true,
    "ATV / UTV Park": true,
    "Off-Road Park": true,
    "SVRA": true
  };

  /* Published Jeep Badge of Honor ranges for the sourced trails in data/boh-trails.json.
     Sources: metalcloak.com Badge of Honor list and wikijeeps.com Badge of Honor list.
     The estimate uses the top of the published range. */
  var BOH_PUBLISHED = {
    "boh:engineer-pass-co": { range: "5-6", estimate: 6 },
    "boh:imogene-pass-co": { range: "4-6", estimate: 6 },
    "boh:black-bear-pass-co": { range: "4-6", estimate: 6 },
    "boh:ophir-pass-co": { range: "3-4", estimate: 4 },
    "boh:poughkeepsie-gulch-co": { range: "5-7", estimate: 7 },
    "boh:hells-revenge-ut": { range: "3-6", estimate: 6 },
    "boh:poison-spider-ut": { range: "4-6", estimate: 6 },
    "boh:rubicon-trail-ca": { range: "1-10", estimate: 10 },
    "boh:schnebly-hill-az": { range: "2-5", estimate: 5 }
  };

  var HF_ESTIMATE = { 1: 2, 2: 4, 3: 6, 4: 8, 5: 10 };

  var parks = [];
  var hfData = null;
  var hfPromise = null;
  var parksPromise = null;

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

  function ohvKindOf(p) {
    if (!p) return null;
    if (p.ohvKind) return p.ohvKind;
    if (window.TK_OVERLAYS && window.TK_OVERLAYS.classifyOhvKind) {
      return window.TK_OVERLAYS.classifyOhvKind(p);
    }
    return null;
  }

  function isDedicatedPark(p) {
    if (!p) return false;
    var kind = String(p.kind || p.subtype || "");
    var name = String(p.name || "");
    if (DEDICATED_KINDS[kind]) return true;
    if (/\b((ohv|orv|off[- ]road|offroad|motocross)\s+park)\b/i.test(name)) return true;
    var tags = p.tags || {};
    if (tags.leisure === "offroad_park") return true;
    return false;
  }

  function pointInPoly(lat, lon, poly) {
    if (!poly || poly.length < 3) return false;
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var yi = poly[i][0], xi = poly[i][1];
      var yj = poly[j][0], xj = poly[j][1];
      if (((yi > lat) !== (yj > lat)) &&
          (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-15) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function insideHiddenFalls(lat, lon) {
    return !!(hfData && hfData.park && pointInPoly(lat, lon, hfData.park.polygon));
  }

  function nearestDedicatedPark(lat, lon) {
    var best = null;
    for (var i = 0; i < parks.length; i++) {
      var p = parks[i];
      if (!isDedicatedPark(p)) continue;
      var d = havMiles(lat, lon, p.lat, p.lon);
      if (!best || d < best.distanceMi) best = { park: p, distanceMi: d };
    }
    return best;
  }

  function isTrailPlace(p) {
    if (!p) return false;
    if (p.placeKind === "hfap") return true;
    if (p.placeKind === "boh") return true;
    if (p.category !== "ohv") return false;
    return ohvKindOf(p) === "trail";
  }

  function isParkPlace(p) {
    if (!p || p.category !== "ohv") return false;
    if (p.placeKind === "hfap" || p.placeKind === "boh") return false;
    return ohvKindOf(p) !== "trail";
  }

  function parkStatus(p) {
    if (!p || !isFinite(p.lat) || !isFinite(p.lon)) {
      return { inPark: false, reason: "" };
    }
    if (p.placeKind === "hfap") {
      return { inPark: true, exception: true, reason: "Hidden Falls Adventure Park trial" };
    }
    if (insideHiddenFalls(p.lat, p.lon) && p.placeKind !== "hfap") {
      return { inPark: true, reason: "Inside Hidden Falls Adventure Park" };
    }
    if (isDedicatedPark(p) && ohvKindOf(p) !== "trail" && p.placeKind !== "boh") {
      return { inPark: true, reason: "Dedicated OHV park" };
    }
    var near = nearestDedicatedPark(p.lat, p.lon);
    if (near && near.distanceMi <= PARK_RADIUS_MI) {
      return {
        inPark: true,
        reason: "Within " + PARK_RADIUS_MI + " mi of " + near.park.name,
        parkName: near.park.name
      };
    }
    return { inPark: false, reason: "" };
  }

  function inScope(p) {
    if (!isTrailPlace(p)) return false;
    if (p.placeKind === "hfap") return true;
    return !parkStatus(p).inPark;
  }

  function clamp(n) {
    n = Math.round(n);
    if (n < 1) return 1;
    if (n > 10) return 10;
    return n;
  }

  function tagsOf(p) {
    return (p && p.tags && typeof p.tags === "object") ? p.tags : {};
  }

  function estimateTrail(p) {
    if (!p) return null;
    if (p.placeKind === "hfap") {
      if (p.estimate == null) {
        return {
          score: null,
          label: "Not rated",
          basis: p.officialRating ? ("Official park rating " + p.officialRating + "; no 1-10 estimate because the official grade is unknown.") : "Official park rating unknown.",
          officialRating: p.officialRating || "unknown"
        };
      }
      return {
        score: p.estimate,
        label: "Est. " + p.estimate + "/10",
        basis: "Mapped from the official Hidden Falls diamond rating (" + (p.officialRating || "unknown") + ").",
        officialRating: p.officialRating || ""
      };
    }

    var published = BOH_PUBLISHED[p.id];
    if (published) {
      return {
        score: published.estimate,
        label: "Est. " + published.estimate + "/10",
        basis: "Jeep Badge of Honor published range " + published.range + ". Estimate uses the top of that range.",
        publishedRange: published.range
      };
    }

    var tags = tagsOf(p);
    var score = 3;
    var reasons = ["Starts at 3 for a public-land trail with no harder tag."];
    var name = String(p.name || "");
    var kind = String(p.subtype || p.kind || "");
    var desc = String(p.description || "");
    var blob = (name + " " + kind + " " + desc).toLowerCase();

    if (tags["4wd_only"] === "yes" || /\b4x4\b|\b4wd\b/i.test(name)) {
      score += 2;
      reasons.push("4WD / 4x4 access (+2).");
    }
    var track = String(tags.tracktype || "").toLowerCase();
    if (track === "grade2") { score += 1; reasons.push("OSM tracktype grade2 (+1)."); }
    else if (track === "grade3") { score += 2; reasons.push("OSM tracktype grade3 (+2)."); }
    else if (track === "grade4") { score += 3; reasons.push("OSM tracktype grade4 (+3)."); }
    else if (track === "grade5") { score += 4; reasons.push("OSM tracktype grade5 (+4)."); }

    var smooth = String(tags.smoothness || "").toLowerCase();
    if (/^(bad|very_bad)$/.test(smooth)) { score += 1; reasons.push("OSM smoothness " + smooth + " (+1)."); }
    else if (/^(horrible|very_horrible|impassable)$/.test(smooth)) { score += 2; reasons.push("OSM smoothness " + smooth + " (+2)."); }

    var surface = String(tags.surface || "").toLowerCase();
    if (/rock|stone|boulder/.test(surface)) { score += 1; reasons.push("Rocky surface (+1)."); }
    else if (/mud|sand/.test(surface)) { score += 1; reasons.push("Mud or sand surface (+1)."); }

    var sac = String(tags.sac_scale || "").toLowerCase();
    if (sac === "mountain_hiking") { score += 1; reasons.push("sac_scale mountain_hiking (+1)."); }
    else if (sac === "demanding_mountain_hiking") { score += 2; reasons.push("sac_scale demanding (+2)."); }
    else if (/alpine/.test(sac)) { score += 3; reasons.push("sac_scale alpine (+3)."); }

    var mtb = String(tags["mtb:scale"] || tags.difficulty || "").toLowerCase();
    if (/^[1-2]$/.test(mtb) || mtb === "easy") { score += 1; reasons.push("Difficulty tag " + mtb + " (+1)."); }
    else if (/^[3-4]$/.test(mtb) || /moderate|intermediate/.test(mtb)) { score += 2; reasons.push("Difficulty tag " + mtb + " (+2)."); }
    else if (/^[5-6]$/.test(mtb) || /difficult|hard|extreme/.test(mtb)) { score += 3; reasons.push("Difficulty tag " + mtb + " (+3)."); }

    if (/\b(pass|gulch)\b/.test(blob)) { score += 2; reasons.push("Name or notes mention a pass or gulch (+2)."); }
    else if (/\b(rim|slickrock|ledge)\b/.test(blob)) { score += 2; reasons.push("Name or notes mention rim, slickrock, or ledge (+2)."); }
    if (/rock crawl|shelf road|black diamond|extreme/.test(blob)) { score += 2; reasons.push("Notes describe a rock crawl or extreme obstacle (+2)."); }
    if (/\btrailhead\b/.test(blob) && score === 3) {
      reasons.push("Trailhead pin: score stays at the public-land baseline unless other tags apply.");
    }
    if (kind === "ORV Trail System" || /forest|blm|usfs|bureau of land/i.test(String(p.operator || "") + " " + String(p.source || ""))) {
      reasons.push("Public-land / agency trail listing.");
    }

    score = clamp(score);
    return {
      score: score,
      label: "Est. " + score + "/10",
      basis: reasons.join(" ")
    };
  }

  function describe(p) {
    if (!p) return { show: false };
    if (p.placeKind === "hfap" || inScope(p)) {
      var est = estimateTrail(p);
      return {
        show: true,
        inScope: true,
        notRated: !est || est.score == null,
        estimate: est,
        status: parkStatus(p)
      };
    }
    if (isTrailPlace(p) && parkStatus(p).inPark) {
      return {
        show: true,
        inScope: false,
        notRated: true,
        estimate: { score: null, label: "Not rated", basis: parkStatus(p).reason || "Inside an OHV park." },
        status: parkStatus(p)
      };
    }
    return { show: false };
  }

  function hfPlace(trail, park) {
    var lat = trail.lat;
    var lon = trail.lon;
    if ((!isFinite(lat) || !isFinite(lon)) && park) {
      lat = park.lat;
      lon = park.lon;
    }
    return {
      id: trail.id,
      category: "ohv",
      ohvKind: "trail",
      placeKind: "hfap",
      subtype: "Hidden Falls trail",
      name: trail.name,
      lat: lat,
      lon: lon,
      lines: trail.lines || [],
      state: "TX",
      city: "Marble Falls",
      address: "Hidden Falls Adventure Park, Marble Falls, TX",
      website: trail.source_url || "",
      description: trail.notes || "",
      source: trail.geometry_source === "OpenStreetMap"
        ? "OpenStreetMap geometry; official Hidden Falls trail map rating"
        : "Official Hidden Falls trail map; geometry not in OpenStreetMap",
      officialRating: trail.official_rating,
      officialLevel: trail.official_level,
      estimate: trail.estimate,
      lengthMi: trail.length_mi,
      details: [
        trail.official_rating || "Official rating unknown",
        trail.length_mi != null ? (trail.length_mi + " mi") : "Length unknown"
      ],
      distanceMi: 0,
      fromCatalog: true,
      unmapped: !(trail.lines && trail.lines.length)
    };
  }

  function loadHiddenFalls() {
    if (hfPromise) return hfPromise;
    hfPromise = fetch(HF_URL, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("Hidden Falls trails HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        hfData = json || {};
        var park = hfData.park || {};
        var places = [];
        (hfData.trails || []).concat(hfData.osm_only || []).forEach(function (t) {
          places.push(hfPlace(t, park));
        });
        hfData.places = places;
        return hfData;
      })
      .catch(function (err) {
        hfPromise = null;
        throw err;
      });
    return hfPromise;
  }

  function loadParks() {
    if (parksPromise) return parksPromise;
    if (window.TK_OHV && window.TK_OHV.loadAll) {
      parksPromise = window.TK_OHV.loadAll().then(function (list) {
        parks = list || [];
        return parks;
      });
      return parksPromise;
    }
    parksPromise = Promise.resolve(parks);
    return parksPromise;
  }

  function ready() {
    return Promise.all([loadParks(), loadHiddenFalls().catch(function () { return null; })]);
  }

  window.TK_TRAIL_DIFFICULTY = {
    ready: ready,
    loadHiddenFalls: loadHiddenFalls,
    hiddenFalls: function () { return hfData; },
    inScope: inScope,
    isTrailPlace: isTrailPlace,
    isParkPlace: isParkPlace,
    parkStatus: parkStatus,
    estimate: estimateTrail,
    describe: describe,
    PARK_RADIUS_MI: PARK_RADIUS_MI
  };
})();
