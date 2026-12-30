/* Live OpenStreetMap area guide for all categories:
   camp, hiking, fuel, poi (restaurants & repair shops), emergency, mustsee, plus radio.
   Outdoor categories load from pre-loaded Supabase outdoor_places.
   Fuel / restaurants / repair stay on the 0.25° map-cells cache.
   Direct Overpass remains a silent fallback if those sources are unreachable.
   Car and motorcycle dealerships are also loaded from Overpass when the cached
   cells do not yet include shop=car / shop=motorcycle. */
(function () {
  "use strict";

  var ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter"
  ];

  var CACHE_PREFIX = "tk_gpx_area_v3:";
  var OSM_CATEGORIES = ["camp", "hiking", "ohv", "fuel", "poi", "emergency", "mustsee"];
  var preferredEndpoint = null;

  var CATEGORIES = [
    {
      id: "camp",
      label: "Camp sites",
      shortLabel: "Camp sites",
      color: "#15803d",
      bg: "#dcfce7",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18L12 4 3 20z"/><path d="M9.5 20l2.5-5 2.5 5"/></svg>'
    },
    {
      id: "hiking",
      label: "Hiking trails",
      shortLabel: "Hiking",
      color: "#d97706",
      bg: "#fef3c7",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="2"/><path d="M13 7l-3 5 3 3 1 6"/><path d="M10 12l-3 4-2 5"/><path d="M13 9l4 2 2-2"/></svg>'
    },
    {
      id: "ohv",
      label: "OHV & Off-Road",
      shortLabel: "OHV",
      color: "#9a3412",
      bg: "#ffedd5",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14l2-5h9l4 3h3v4h-2"/><path d="M7 16h8"/><circle cx="6.5" cy="17" r="2.5"/><circle cx="17.5" cy="17" r="2.5"/><path d="M9 9V6h4l2 3"/></svg>'
    },
    {
      id: "fuel",
      label: "Fuel stops",
      shortLabel: "Fuel",
      color: "#2563eb",
      bg: "#dbeafe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17"/><path d="M3 10h12"/><path d="M15 12h2a2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h0V9l-3-3"/><path d="M2 22h14"/></svg>'
    },
    {
      id: "poi",
      label: "Points of Interest",
      shortLabel: "POI",
      color: "#ea580c",
      bg: "#ffedd5",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>'
    },
    {
      id: "emergency",
      label: "Emergency services",
      shortLabel: "Emergency",
      color: "#dc2626",
      bg: "#fee2e2",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>'
    },
    {
      id: "mustsee",
      label: "Must-see sites",
      shortLabel: "Must-see",
      color: "#7c3aed",
      bg: "#ede9fe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'
    },
    {
      id: "radio",
      label: "Ham & NOAA Radio",
      shortLabel: "Ham / NOAA",
      color: "#0e7490",
      bg: "#cffafe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V9"/><circle cx="12" cy="7" r="2"/><path d="M8.5 3.5a5 5 0 0 0 0 7"/><path d="M15.5 3.5a5 5 0 0 1 0 7"/><path d="M5.5 1a9 9 0 0 0 0 12"/><path d="M18.5 1a9 9 0 0 1 0 12"/></svg>'
    },
    {
      /* V2 Phase 5: public club runs from Supabase (js/club-events-overlay.js), nationwide like OHV parks */
      id: "club",
      label: "Club Events",
      shortLabel: "Club Events",
      color: "#be185d",
      bg: "#fce7f3",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>'
    }
  ];

  var CAMP_SUB = {
    camp: {
      label: "Campground",
      color: "#15803d",
      bg: "#dcfce7",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18L12 4 3 20z"/><path d="M9.5 20l2.5-5 2.5 5"/></svg>'
    },
    dispersed: {
      label: "Dispersed camping",
      color: "#3f6212",
      bg: "#ecfccb",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l5 7h-3l4 6H6l4-6H7z"/><path d="M12 16v5"/></svg>'
    },
    rv: {
      label: "RV park",
      color: "#0f766e",
      bg: "#ccfbf1",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="8" width="15" height="8" rx="1.5"/><path d="M17.5 11h3.2L22 13.4V16h-4.5"/><path d="M6 8V6.5h5V8"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.2" cy="17.5" r="1.8"/></svg>'
    }
  };

  var OHV_TRAIL_VIS = {
    label: "Off-road trail",
    color: "#1e3a5f",
    bg: "#dbeafe",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21c1.7-3.4 1.7-5.4 0-8.2s-1.5-4.7.3-7.6"/><path d="M14.4 21c1.7-3.4 1.7-5.4 0-8.2s-1.5-4.7.3-7.6"/><path d="M17.2 4.1l3.1 1.6-3.1 1.6"/></svg>'
  };

  var BOH_VIS = {
    label: "Jeep Badge of Honor",
    color: "#b45309",
    bg: "#fef3c7",
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7.5 3.2v5.3c0 4.7-3.1 7.8-7.5 9.5-4.4-1.7-7.5-4.8-7.5-9.5V6.2z"/><polygon points="12 8.1 13.1 10.5 15.7 10.8 13.8 12.6 14.3 15.2 12 13.9 9.7 15.2 10.2 12.6 8.3 10.8 10.9 10.5"/></svg>'
  };

  var POI_SUB = {
    restaurant: {
      label: "Restaurant",
      color: "#ea580c",
      bg: "#ffedd5",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>'
    },
    repair: {
      label: "Repair Shop",
      color: "#334155",
      bg: "#e2e8f0",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>'
    }
  };

  var MUSTSEE_SUB = {
    peak: {
      label: "Peak",
      color: "#6d28d9",
      bg: "#ede9fe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18L14.2 6.4 11 12.6 8.6 9.2 3 20z"/><path d="M12.1 10.4L14.2 6.4l2.2 3.8-1.4-.6-1.1 1.1-1-.9z"/></svg>'
    },
    overlook: {
      label: "Overlook",
      color: "#7c3aed",
      bg: "#ede9fe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.6" cy="14.4" r="3.8"/><circle cx="17.4" cy="14.4" r="3.8"/><path d="M10.4 14.4h3.2"/><path d="M6.6 10.6V8A1.6 1.6 0 0 1 8.2 6.4H10"/><path d="M17.4 10.6V8A1.6 1.6 0 0 0 15.8 6.4H14"/></svg>'
    },
    waterfall: {
      label: "Waterfall",
      color: "#5b21b6",
      bg: "#ede9fe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s6.4 7.1 6.4 11.1A6.4 6.4 0 0 1 5.6 14.1C5.6 10.1 12 3 12 3z"/></svg>'
    }
  };

  var CAT_MAP = {};
  CATEGORIES.forEach(function (c) { CAT_MAP[c.id] = c; });

  function computeSearchBbox(bounds, radiusMi) {
    var centerLat = (bounds.south + bounds.north) / 2;
    var centerLon = (bounds.west + bounds.east) / 2;
    var cosLat = Math.max(0.25, Math.cos((centerLat * Math.PI) / 180));

    // Default buffer: ~26 miles for center/live pans so a 20-mile pan buffer uses loaded data smoothly;
    // for GPX routes, pad at least ~12 miles around the route bounds.
    var padLat = (radiusMi || 12) / 69.0;
    var padLon = padLat / cosLat;

    var south = bounds.south - padLat;
    var north = bounds.north + padLat;
    var west = bounds.west - padLon;
    var east = bounds.east + padLon;

    var maxSpanLat = 0.70; // ~58 mi tall max so Overpass stays responsive
    var maxSpanLon = 0.92 / cosLat;
    var clipped = false;

    if (north - south > maxSpanLat) {
      south = centerLat - maxSpanLat / 2;
      north = centerLat + maxSpanLat / 2;
      clipped = true;
    }
    if (east - west > maxSpanLon) {
      west = centerLon - maxSpanLon / 2;
      east = centerLon + maxSpanLon / 2;
      clipped = true;
    }

    return {
      south: Math.max(-89.9, south),
      west: Math.max(-179.9, west),
      north: Math.min(89.9, north),
      east: Math.min(179.9, east),
      centerLat: centerLat,
      centerLon: centerLon,
      clipped: clipped
    };
  }

  function bboxKey(b) {
    return [
      b.south.toFixed(2),
      b.west.toFixed(2),
      b.north.toFixed(2),
      b.east.toFixed(2)
    ].join(",");
  }

  function normalizeCategories(cats) {
    if (!Array.isArray(cats)) return OSM_CATEGORIES.slice();
    var seen = {};
    var out = [];
    cats.forEach(function (c) {
      if (OSM_CATEGORIES.indexOf(c) >= 0 && !seen[c]) {
        seen[c] = true;
        out.push(c);
      }
    });
    out.sort();
    return out;
  }

  function buildOverpassQuery(b, cats) {
    var box = b.south.toFixed(5) + "," + b.west.toFixed(5) + "," + b.north.toFixed(5) + "," + b.east.toFixed(5);
    var cLat = (b.south + b.north) / 2;
    var cLon = (b.west + b.east) / 2;
    var cosLat = Math.max(0.25, Math.cos((cLat * Math.PI) / 180));
    var inLat = Math.min((b.north - b.south) / 2, 10 / 69.0);
    var inLon = Math.min((b.east - b.west) / 2, (10 / 69.0) / cosLat);
    var innerBox = [
      (cLat - inLat).toFixed(5),
      (cLon - inLon).toFixed(5),
      (cLat + inLat).toFixed(5),
      (cLon + inLon).toFixed(5)
    ].join(",");

    var has = {};
    cats.forEach(function (c) { has[c] = true; });

    var clauses = [];
    if (has.camp) {
      clauses.push('  nw["tourism"~"^(camp_site|caravan_site|alpine_hut|wilderness_hut)$"](' + box + ');');
    }
    if (has.hiking) {
      clauses.push('  nw["highway"="trailhead"](' + box + ');');
      clauses.push('  node["information"="trailhead"](' + box + ');');
    }
    if (has.ohv) {
      clauses.push('  nw["leisure"="offroad_park"](' + box + ');');
      clauses.push('  nw["sport"~"^(motocross|atv|4x4|offroad|off_road)$"]["name"](' + box + ');');
      clauses.push('  nw["leisure"~"^(park|recreation_ground)$"]["name"~"OHV|ORV|Off.?Road|Offroad|SVRA|ATV Park",i](' + box + ');');
      clauses.push('  nw["tourism"]["name"~"OHV|ORV|Off.?Road|Offroad|SVRA",i](' + box + ');');
    }
    if (has.fuel) {
      clauses.push('  nw["amenity"="fuel"](' + box + ');');
    }
    if (has.poi) {
      clauses.push('  nw["amenity"~"^(restaurant|fast_food|cafe|pub|bar|diner|food_court)$"]["name"](' + box + ');');
      clauses.push('  nw["shop"~"^(car_repair|motorcycle_repair|bicycle_repair|tyres|car_parts|atv|car|motorcycle)$"](' + box + ');');
      clauses.push('  nw["amenity"="car_repair"](' + box + ');');
      clauses.push('  nw["craft"~"^(car_repair|mechanic)$"](' + box + ');');
      clauses.push('  nw["service:vehicle:repair"="yes"](' + box + ');');
    }
    if (has.emergency) {
      clauses.push('  nw["amenity"~"^(hospital|clinic|police|fire_station|ranger_station)$"](' + box + ');');
      clauses.push('  nw["healthcare"~"^(hospital|clinic|urgent_care)$"](' + box + ');');
      clauses.push('  nw["emergency"~"^(mountain_rescue|ambulance_station)$"](' + box + ');');
    }
    if (has.mustsee) {
      clauses.push('  nw["tourism"~"^(viewpoint|attraction|museum)$"](' + box + ');');
      clauses.push('  nw["waterway"="waterfall"](' + box + ');');
      clauses.push('  nw["natural"~"^(hot_spring|arch|cave_entrance)$"](' + box + ');');
      clauses.push('  node["natural"="peak"]["name"]["ele"](' + box + ');');
      clauses.push('  nw["natural"="volcano"]["name"](' + box + ');');
      clauses.push('  nw["historic"~"^(monument|memorial|ruins|mine|ghost_town|castle)$"]["name"](' + box + ');');
    }

    var lines = ["[out:json][timeout:14];", "("].concat(clauses, [");", "out center qt 260;"]);
    if (has.hiking) {
      lines.push('way["highway"~"^(path|footway)$"]["name"](' + innerBox + ');');
      lines.push("out geom qt 25;");
    }
    return lines.join("\n");
  }

  function isAbortError(err) {
    return !!(err && (err.name === "AbortError" || err.code === 20));
  }

  function fetchEndpoint(url, query, timeoutMs, externalSignal) {
    if (externalSignal && externalSignal.aborted) {
      var ab = new Error("Request canceled");
      ab.name = "AbortError";
      return Promise.reject(ab);
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timedOut = false;
    var onExternalAbort = function () { if (ctrl) ctrl.abort(); };
    if (externalSignal && ctrl) externalSignal.addEventListener("abort", onExternalAbort, { once: true });

    var timer = setTimeout(function () {
      timedOut = true;
      if (ctrl) ctrl.abort();
    }, timeoutMs || 24000);

    var opts = {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "Accept": "application/json, */*" },
      body: "data=" + encodeURIComponent(query)
    };
    if (ctrl) opts.signal = ctrl.signal;

    return fetch(url, opts)
      .then(function (r) {
        if (!r.ok) throw new Error("Overpass HTTP " + r.status);
        return r.text();
      })
      .then(function (txt) {
        if (!txt || /^\s*</.test(txt) || /runtime error|504 Gateway|502 Bad/i.test(txt)) {
          throw new Error("Overpass returned an error page");
        }
        var json = JSON.parse(txt);
        if (!json || !Array.isArray(json.elements)) {
          throw new Error("Overpass returned unexpected JSON");
        }
        if (json.remark && /error|timed out/i.test(json.remark) && !json.elements.length) {
          throw new Error(json.remark);
        }
        return json;
      })
      .catch(function (err) {
        if (timedOut) throw new Error("Overpass request timed out");
        throw err;
      })
      .finally(function () {
        clearTimeout(timer);
        if (externalSignal && ctrl) externalSignal.removeEventListener("abort", onExternalAbort);
      });
  }

  function raceTwoEndpoints(urlA, urlB, query, timeoutMs, externalSignal) {
    if (!urlB) {
      return fetchEndpoint(urlA, query, timeoutMs, externalSignal).then(function (json) {
        return { json: json, url: urlA };
      });
    }
    return new Promise(function (resolve, reject) {
      var ctrlA = typeof AbortController !== "undefined" ? new AbortController() : null;
      var ctrlB = typeof AbortController !== "undefined" ? new AbortController() : null;
      var settled = false;
      var failures = 0;
      var lastErr = null;

      var onExtAbort = function () {
        if (ctrlA) ctrlA.abort();
        if (ctrlB) ctrlB.abort();
      };
      if (externalSignal) {
        if (externalSignal.aborted) {
          var ab = new Error("Request canceled");
          ab.name = "AbortError";
          return reject(ab);
        }
        externalSignal.addEventListener("abort", onExtAbort, { once: true });
      }

      function cleanup() {
        if (externalSignal) externalSignal.removeEventListener("abort", onExtAbort);
      }

      function runOne(url, myCtrl, otherCtrl) {
        fetchEndpoint(url, query, timeoutMs, myCtrl ? myCtrl.signal : externalSignal)
          .then(function (json) {
            if (settled) return;
            settled = true;
            if (otherCtrl) { try { otherCtrl.abort(); } catch (e) {} }
            cleanup();
            resolve({ json: json, url: url });
          })
          .catch(function (err) {
            if (settled) return;
            if (externalSignal && externalSignal.aborted) {
              settled = true;
              cleanup();
              return reject(err);
            }
            lastErr = err;
            failures++;
            if (failures >= 2) {
              settled = true;
              cleanup();
              reject(lastErr);
            }
          });
      }

      runOne(urlA, ctrlA, ctrlB);
      runOne(urlB, ctrlB, ctrlA);
    });
  }

  function fetchWithFallback(query, externalSignal) {
    var urls = ENDPOINTS.slice();
    if (preferredEndpoint) {
      urls = [preferredEndpoint].concat(urls.filter(function (u) { return u !== preferredEndpoint; }));
    }
    var idx = 0;
    var lastErr = null;
    function nextPair() {
      if (externalSignal && externalSignal.aborted) {
        var ab = new Error("Request canceled");
        ab.name = "AbortError";
        return Promise.reject(ab);
      }
      if (idx >= urls.length) {
        return Promise.reject(lastErr || new Error("All OpenStreetMap Overpass servers are busy. Please retry."));
      }
      var urlA = urls[idx++];
      var urlB = idx < urls.length ? urls[idx++] : null;
      return raceTwoEndpoints(urlA, urlB, query, 16000, externalSignal)
        .then(function (win) {
          preferredEndpoint = win.url;
          return win.json;
        })
        .catch(function (err) {
          if (externalSignal && externalSignal.aborted) throw err;
          lastErr = err;
          return nextPair();
        });
    }
    return nextPair();
  }

  function classifyOhvKind(input) {
    input = input || {};
    var tags = input.tags || input;
    var kind = String(input.kind || input.subtype || "");
    var name = String(input.name || tags.name || "");
    var highway = String(input.highway || tags.highway || "");
    var information = String(input.information || tags.information || "");
    if (highway === "trailhead" || information === "trailhead" || /\btrailhead\b/i.test(name)) return "trail";
    if (/\b((ohv|orv|off[- ]road|offroad|motocross)\s+park)\b/i.test(name)) return "park";
    if (/^(Motocross Park|ATV \/ UTV Park|Off-Road Park|SVRA)$/.test(kind)) return "park";
    if (highway === "raceway") return "park";
    if (kind === "ORV Trail System") return "trail";
    if (/\b(trail system|trail complex|backcountry byway|back country byway|ohv trails|orv trails|motorcycle trails)\b/i.test(name)) return "trail";
    if (/\b(trail|route|byway)\b/i.test(name) && !/\b(park|motocross|raceway|speedway)\b/i.test(name)) return "trail";
    return "park";
  }

  function isOhvNamedTrailhead(t) {
    t = t || {};
    var name = String(t.name || "");
    return (t.highway === "trailhead" || t.information === "trailhead") &&
      name &&
      /\b(OHV|ORV|SVRA)\b|Off[- ]?Road|Offroad|\bATV\b|\b4x4\b/i.test(name) &&
      !/\b(repair|sales|rental|shop|store|dealer|school|hotel|motel)\b/i.test(name);
  }

  function classifyMustseeKind(input) {
    input = input || {};
    var tags = input.tags && typeof input.tags === "object" ? input.tags : input;
    var kind = String(input.mustseeKind || "").toLowerCase();
    if (kind === "peak" || kind === "overlook" || kind === "waterfall") return kind;

    var waterway = String(tags.waterway || input.waterway || "").toLowerCase();
    var natural = String(tags.natural || input.natural || "").toLowerCase();
    var tourism = String(tags.tourism || input.tourism || "").toLowerCase();
    var subtype = String(input.subtype || tags.subtype || "").toLowerCase();

    if (waterway === "waterfall" || subtype === "waterfall") return "waterfall";
    if (
      natural === "peak" ||
      natural === "volcano" ||
      subtype === "peak" ||
      subtype === "volcano"
    ) {
      return "peak";
    }
    if (tourism === "viewpoint" || subtype === "viewpoint" || subtype === "overlook") return "overlook";
    return null;
  }

  function classifyCampKind(t) {
    t = t || {};
    var tourism = t.tourism || "";
    var name = String(t.name || "");
    var campSite = String(t.camp_site || t.camp_type || "").toLowerCase();
    if (
      tourism === "caravan_site" ||
      /\b(rv|r\.v\.)\s*(park|resort|campground|village)\b/i.test(name) ||
      (tourism === "camp_site" && t.caravans === "yes" && t.tents === "no")
    ) {
      return "rv";
    }
    if (tourism === "alpine_hut" || tourism === "wilderness_hut") return "camp";
    if (
      t.backcountry === "yes" ||
      /dispersed/i.test(name) ||
      /^(basic|wild|dispersed|backcountry)$/.test(campSite) ||
      t.informal === "yes"
    ) {
      return "dispersed";
    }
    return "camp";
  }

  function titleCase(str) {
    return String(str || "")
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, function (m) { return m.toUpperCase(); });
  }

  function classifyElement(el) {
    var t = el.tags || {};

    // 5. Emergency services (check first so hospitals/ranger stations aren't misclassified)
    if (
      /^(hospital|clinic|police|fire_station|ranger_station)$/.test(t.amenity || "") ||
      /^(hospital|clinic|urgent_care)$/.test(t.healthcare || "") ||
      /^(mountain_rescue|ambulance_station)$/.test(t.emergency || "")
    ) {
      var eType = t.emergency || t.healthcare || t.amenity;
      return { category: "emergency", subtype: titleCase(eType) };
    }

    // 4b. Points of Interest: Repair shops (check before fuel so service stations with repair are caught cleanly unless primary amenity is fuel)
    var isRepair =
      /^(car_repair|motorcycle_repair|bicycle_repair|tyres|car_parts|atv|car|motorcycle)$/.test(t.shop || "") ||
      t.amenity === "car_repair" ||
      /^(car_repair|mechanic)$/.test(t.craft || "") ||
      (t["service:vehicle:repair"] === "yes" && t.amenity !== "fuel");

    if (isRepair) {
      var rSub = "Auto Repair";
      if (t.shop === "motorcycle_repair") rSub = "Motorcycle Repair";
      else if (t.shop === "bicycle_repair") rSub = "Bike Repair";
      else if (t.shop === "tyres") rSub = "Tire Shop";
      else if (t.shop === "car_parts") rSub = "Auto Parts";
      else if (t.shop === "atv") rSub = "ATV / Powersports";
      else if (t.shop === "car") rSub = "Car Dealership";
      else if (t.shop === "motorcycle") rSub = "Motorcycle Dealership";
      else if (t.craft === "mechanic") rSub = "Mechanic";
      return { category: "poi", poiKind: "repair", subtype: rSub };
    }

    // 2c. Live OHV / Off-Road Parks, plus OHV-named trailheads
    if (
      t.leisure === "offroad_park" ||
      isOhvNamedTrailhead(t) ||
      (/^(motocross|atv|4x4|offroad|off_road)$/.test((t.sport || "").toLowerCase()) && t.name) ||
      ((t.leisure === "park" || t.leisure === "recreation_ground" || t.tourism) &&
        t.name && /\b(OHV|ORV|SVRA)\b|Off[- ]?Road|Offroad|ATV Park/i.test(t.name) &&
        !/\b(repair|sales|rental|shop|store|dealer|school|hotel|motel)\b/i.test(t.name))
    ) {
      var oSub = (t.sport || "").toLowerCase() === "motocross" ? "Motocross Park"
        : (t.sport || "").toLowerCase() === "atv" ? "ATV / UTV Park"
        : /\bSVRA\b/i.test(t.name || "") ? "SVRA"
        : /\b(OHV|ORV)\b/i.test(t.name || "") ? "OHV Area"
        : "Off-Road Park";
      var ohvKind = classifyOhvKind({ name: t.name, subtype: oSub, tags: t });
      if (ohvKind === "trail" && oSub === "OHV Area") oSub = "Off-road trail";
      return { category: "ohv", subtype: oSub, ohvKind: ohvKind };
    }

    // 3. Fuel stops
    if (t.amenity === "fuel") {
      return { category: "fuel", subtype: t.brand ? t.brand + " Fuel" : "Gas Station" };
    }

    // 1. Camp sites
    if (/^(camp_site|caravan_site|alpine_hut|wilderness_hut)$/.test(t.tourism || "")) {
      var campKind = classifyCampKind(t);
      var cSub = campKind === "rv" ? "RV park"
        : campKind === "dispersed" ? "Dispersed camping"
        : t.tourism === "alpine_hut" || t.tourism === "wilderness_hut" ? "Backcountry Hut"
        : "Campground";
      return { category: "camp", subtype: cSub, campKind: campKind };
    }

    // 2. Hiking trails & trailheads
    if (
      t.highway === "trailhead" ||
      t.information === "trailhead" ||
      t.route === "hiking" ||
      ((t.highway === "path" || t.highway === "footway") && t.name)
    ) {
      if (t.footway === "sidewalk" || t.footway === "crossing") return null;
      var hSub = (t.highway === "trailhead" || t.information === "trailhead")
        ? "Trailhead"
        : t.route === "hiking" ? "Hiking Route" : "Hiking Trail";
      return { category: "hiking", subtype: hSub };
    }

    // 4a. Points of Interest: Restaurants
    if (/^(restaurant|fast_food|cafe|pub|bar|diner|food_court)$/.test(t.amenity || "")) {
      var fSub = t.cuisine
        ? titleCase(t.cuisine.split(";")[0]) + " " + (t.amenity === "cafe" ? "Cafe" : t.amenity === "bar" || t.amenity === "pub" ? titleCase(t.amenity) : "Restaurant")
        : titleCase(t.amenity);
      return { category: "poi", poiKind: "restaurant", subtype: fSub };
    }

    // 6. Must-see sites
    if (
      /^(viewpoint|attraction|museum)$/.test(t.tourism || "") ||
      t.waterway === "waterfall" ||
      /^(hot_spring|arch|cave_entrance|peak|volcano)$/.test(t.natural || "") ||
      /^(monument|memorial|ruins|mine|ghost_town|castle)$/.test(t.historic || "")
    ) {
      var mSub = t.waterway === "waterfall" ? "Waterfall"
        : t.natural ? titleCase(t.natural)
        : t.historic ? titleCase(t.historic)
        : titleCase(t.tourism);
      return { category: "mustsee", subtype: mSub, mustseeKind: classifyMustseeKind({ tags: t, subtype: mSub }) };
    }

    return null;
  }

  function extractCoordsAndGeometry(el) {
    var lines = [];
    if (el.type === "way" && Array.isArray(el.geometry) && el.geometry.length >= 2) {
      var seg = el.geometry.map(function (pt) { return [pt.lat, pt.lon]; });
      lines.push(seg);
    } else if (el.type === "relation" && Array.isArray(el.members)) {
      el.members.forEach(function (m) {
        if (m.type === "way" && Array.isArray(m.geometry) && m.geometry.length >= 2) {
          lines.push(m.geometry.map(function (pt) { return [pt.lat, pt.lon]; }));
        }
      });
    }

    var lat = null, lon = null;
    if (typeof el.lat === "number" && typeof el.lon === "number") {
      lat = el.lat;
      lon = el.lon;
    } else if (el.center && typeof el.center.lat === "number") {
      lat = el.center.lat;
      lon = el.center.lon;
    } else if (lines.length && lines[0].length) {
      var mid = lines[0][Math.floor(lines[0].length / 2)];
      lat = mid[0];
      lon = mid[1];
    }

    if (lat === null || lon === null) return null;
    return { lat: lat, lon: lon, lines: lines };
  }

  function normalizeWebsite(url) {
    if (!url) return "";
    var s = String(url).trim();
    if (!s) return "";
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    return s;
  }

  function formatEleFt(eleTag) {
    if (!eleTag) return "";
    var m = parseFloat(String(eleTag));
    if (!isFinite(m)) return "";
    return Math.round(m * 3.28084).toLocaleString() + " ft";
  }

  function formatAddress(t) {
    var street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    var cityState = [t["addr:city"], t["addr:state"]].filter(Boolean).join(", ");
    var tail = [cityState, t["addr:postcode"]].filter(Boolean).join(" ");
    return [street, tail].filter(Boolean).join(", ");
  }

  function extractRepairServices(t) {
    var list = [];
    if (t["service:vehicle:repair"] === "yes") list.push("General repair");
    if (t["service:vehicle:tyres"] === "yes" || t.shop === "tyres") list.push("Tires");
    if (t["service:vehicle:oil_change"] === "yes") list.push("Oil change");
    if (t["service:vehicle:brakes"] === "yes") list.push("Brakes");
    if (t["service:vehicle:electrical"] === "yes") list.push("Electrical");
    if (t["service:vehicle:diagnostics"] === "yes") list.push("Diagnostics");
    if (t["service:vehicle:towing"] === "yes") list.push("Towing");
    if (t["service:bicycle:repair"] === "yes" || t.shop === "bicycle_repair") list.push("Bicycle repair");
    if (t.shop === "motorcycle_repair") list.push("Motorcycle service");
    if (t.shop === "atv") list.push("ATV / UTV service");
    return list;
  }

  function processElements(elements, sampledRoutePoints) {
    var raw = [];
    var seenOsm = {};

    elements.forEach(function (el) {
      var key = el.type + "/" + el.id;
      if (seenOsm[key]) return;
      seenOsm[key] = true;

      var cls = classifyElement(el);
      if (!cls) return;

      var geo = extractCoordsAndGeometry(el);
      if (!geo) return;

      var t = el.tags || {};
      var name = String(t.name || t.brand || t.operator || "").trim();
      if (!name) {
        if (
          cls.category === "fuel" ||
          cls.category === "camp" ||
          cls.category === "emergency" ||
          cls.category === "mustsee" ||
          cls.poiKind === "repair"
        ) {
          name = cls.subtype;
        } else {
          return;
        }
      }

      var distMi = window.TK_GPX
        ? window.TK_GPX.distanceToRouteMiles(geo.lat, geo.lon, sampledRoutePoints)
        : 0;

      var details = [];
      var specs = [];

      if (cls.poiKind === "restaurant") {
        if (t.cuisine) {
          var cClean = t.cuisine.split(";").map(titleCase).join(", ");
          details.push(cClean);
          specs.push(["Cuisine", cClean]);
        }
        if (t.outdoor_seating === "yes") { details.push("Outdoor seating"); specs.push(["Seating", "Outdoor seating"]); }
        if (t.takeaway === "yes") details.push("Takeout");
        if (t.delivery === "yes") details.push("Delivery");
        if (t["diet:vegetarian"] === "yes") specs.push(["Diet", "Vegetarian options"]);
      } else if (cls.poiKind === "repair") {
        var rSvcs = extractRepairServices(t);
        if (rSvcs.length) {
          details.push(rSvcs.slice(0, 3).join(", "));
          specs.push(["Services", rSvcs.join(", ")]);
        }
        if (t.brand && t.brand !== name) specs.push(["Brand", t.brand]);
      }

      if (t.operator && t.operator !== name) {
        details.push("Operator: " + t.operator);
        specs.push(["Operator", t.operator]);
      }
      if (t.fee === "yes") { details.push("Fee required"); specs.push(["Fee", "Required"]); }
      else if (t.fee === "no") { details.push("Free"); specs.push(["Fee", "Free"]); }
      if (t.capacity) { details.push("Capacity: " + t.capacity); specs.push(["Capacity", String(t.capacity)]); }
      if (t.ele) {
        var ft = formatEleFt(t.ele);
        if (ft) { details.push("Elev. " + ft); specs.push(["Elevation", ft]); }
      }
      if (t.sac_scale) { details.push("Grade: " + titleCase(t.sac_scale)); specs.push(["Trail grade", titleCase(t.sac_scale)]); }
      if (t.surface) specs.push(["Surface", titleCase(t.surface)]);
      if (t.distance) specs.push(["Trail length", String(t.distance)]);
      if (t.drinking_water === "yes") { details.push("Water available"); specs.push(["Water", "Available"]); }
      if (t.toilets === "yes") { details.push("Restrooms"); specs.push(["Restrooms", "Available"]); }
      if (t.tents === "yes" && t.caravans === "yes") { details.push("Tents & RVs"); specs.push(["Camping", "Tents & RVs"]); }
      else if (t.tents === "yes") { details.push("Tent camping"); specs.push(["Camping", "Tents"]); }
      else if (t.caravans === "yes") { details.push("RV camping"); specs.push(["Camping", "RVs"]); }

      var addr = formatAddress(t);

      raw.push({
        id: cls.category + ":" + el.type + ":" + el.id,
        osmId: key,
        category: cls.category,
        poiKind: cls.poiKind || null,
        campKind: cls.campKind || null,
        ohvKind: cls.ohvKind || null,
        mustseeKind: cls.mustseeKind || null,
        subtype: cls.subtype,
        name: name,
        lat: geo.lat,
        lon: geo.lon,
        lines: cls.category === "hiking" ? geo.lines : [],
        distanceMi: distMi,
        hours: t.opening_hours || "",
        phone: t.phone || t["contact:phone"] || "",
        website: normalizeWebsite(t.website || t["contact:website"] || t.url || ""),
        address: addr,
        description: t.description || "",
        details: details,
        specs: specs,
        brand: t.brand || "",
        brandWikidata: t["brand:wikidata"] || "",
        wikidata: t.wikidata || "",
        media: {
          image: t.image || "",
          wikimedia_commons: t.wikimedia_commons || "",
          wikipedia: t.wikipedia || "",
          wikidata: t.wikidata || "",
          brandWikidata: t["brand:wikidata"] || "",
          photo: t.photo || ""
        },
        osmUrl: "https://www.openstreetmap.org/" + key,
        tags: t
      });
    });

    // Sort by distance from route/center first, preferring richer records
    raw.sort(function (a, b) {
      if (a.category === b.category && a.name.toLowerCase() === b.name.toLowerCase()) {
        return (b.lines.length - a.lines.length) || (a.distanceMi - b.distanceMi);
      }
      return a.distanceMi - b.distanceMi;
    });

    // Deduplicate nearby items with the same category + normalized name
    var deduped = [];
    var byCatName = {};
    raw.forEach(function (item) {
      var norm = item.category + "|" + item.name.toLowerCase().replace(/[^a-z0-9]/g, "");
      var existingList = byCatName[norm];
      if (existingList) {
        var dup = false;
        for (var i = 0; i < existingList.length; i++) {
          var prev = existingList[i];
          var d = window.TK_GPX.haversineMiles(prev.lat, prev.lon, item.lat, item.lon);
          var threshold = item.category === "hiking" ? 0.6 : 0.12;
          if (d < threshold) {
            if (item.category === "hiking" && item.lines.length) {
              prev.lines = prev.lines.concat(item.lines);
            }
            if (item.distanceMi < prev.distanceMi) prev.distanceMi = item.distanceMi;
            dup = true;
            break;
          }
        }
        if (dup) return;
        existingList.push(item);
      } else {
        byCatName[norm] = [item];
      }
      deduped.push(item);
    });

    // Cap per-category (and balance restaurants & repair shops inside POI so neither crowds out the other)
    var LIMITS = { camp: 60, hiking: 80, fuel: 45, emergency: 40, mustsee: 70 };
    var POI_LIMITS = { restaurant: 55, repair: 40 };
    var counts = {};
    var poiCounts = { restaurant: 0, repair: 0 };
    var capped = [];
    deduped.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
    deduped.forEach(function (item) {
      if (item.category === "poi") {
        var pk = item.poiKind || "restaurant";
        poiCounts[pk] = (poiCounts[pk] || 0) + 1;
        if (poiCounts[pk] <= (POI_LIMITS[pk] || 40)) {
          capped.push(item);
        }
        return;
      }
      counts[item.category] = (counts[item.category] || 0) + 1;
      if (counts[item.category] <= (LIMITS[item.category] || 60)) {
        capped.push(item);
      }
    });

    return capped;
  }

  function placesFromCellResult(result, sampledPoints) {
    var elements = (result && result.places) || [];
    return processElements(elements, sampledPoints);
  }

  function mergeCustomPlaces(places, cells, sampledPoints, signal) {
    if (!window.TK_CUSTOM_PLACES || !cells || !cells.length) {
      return Promise.resolve(places || []);
    }
    return window.TK_CUSTOM_PLACES.loadForCells(cells, {
      sampledPoints: sampledPoints,
      signal: signal
    }).then(function (custom) {
      if (!custom || !custom.length) return places || [];
      var seen = {};
      (places || []).forEach(function (p) { if (p && p.id) seen[p.id] = true; });
      var extra = custom.filter(function (p) { return p && p.id && !seen[p.id]; });
      return (places || []).concat(extra);
    }).catch(function (err) {
      if (isAbortError(err) || (signal && signal.aborted)) throw err;
      return places || [];
    });
  }

  function resultBbox(source, cells) {
    var b = source.bounds || {};
    var centerLat = source.sampledPoints && source.sampledPoints[0] ? source.sampledPoints[0].lat : ((b.south + b.north) / 2);
    var centerLon = source.sampledPoints && source.sampledPoints[0] ? source.sampledPoints[0].lon : ((b.west + b.east) / 2);
    return {
      south: b.south, west: b.west, north: b.north, east: b.east,
      centerLat: centerLat, centerLon: centerLon, clipped: false, cells: cells || []
    };
  }

  function dealerQuery(b) {
    var box = [b.south, b.west, b.north, b.east].map(function (v) {
      return Number(v).toFixed(4);
    }).join(",");
    return [
      "[out:json][timeout:18];",
      "(",
      '  nw["shop"="car"](' + box + ");",
      '  nw["shop"="motorcycle"](' + box + ");",
      ");",
      "out tags center;"
    ].join("\n");
  }

  function isDealershipElement(el) {
    var shop = ((el && el.tags) || {}).shop || "";
    return shop === "car" || shop === "motorcycle";
  }

  var dealerMemory = {};

  function loadDealerships(bbox, signal) {
    var key = bboxKey(bbox);
    if (dealerMemory[key]) return Promise.resolve(dealerMemory[key]);
    try {
      var cached = sessionStorage.getItem("tk_repair_dealers_v1:" + key);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.elements)) {
          dealerMemory[key] = parsed.elements;
          return Promise.resolve(parsed.elements);
        }
      }
    } catch (e) { /* ignore storage errors */ }

    return fetchWithFallback(dealerQuery(bbox), signal).then(function (json) {
      var els = (json.elements || []).filter(isDealershipElement);
      dealerMemory[key] = els;
      try {
        sessionStorage.setItem("tk_repair_dealers_v1:" + key, JSON.stringify({ elements: els, at: Date.now() }));
      } catch (e) { /* quota exceeded is fine */ }
      return els;
    }).catch(function (err) {
      if (isAbortError(err) || (signal && signal.aborted)) throw err;
      return [];
    });
  }

  function mergeDealerships(elements, dealers) {
    var out = (elements || []).slice();
    var seen = {};
    out.forEach(function (el) {
      if (el && el.type && el.id != null) seen[el.type + "/" + el.id] = true;
    });
    (dealers || []).forEach(function (el) {
      if (!el || !el.type || el.id == null) return;
      var key = el.type + "/" + el.id;
      if (seen[key]) return;
      seen[key] = true;
      out.push(el);
    });
    return out;
  }

  function overpassFallback(source, opts, bbox) {
    if (window.TK_MAP_CELLS && window.TK_MAP_CELLS.noteFallback) window.TK_MAP_CELLS.noteFallback();
    var cats = OSM_CATEGORIES.slice();
    var cacheKey = CACHE_PREFIX + bboxKey(bbox) + "|all";
    try {
      var cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.elements)) {
          return Promise.resolve({
            places: processElements(parsed.elements, source.sampledPoints),
            elements: parsed.elements,
            bbox: bbox,
            categories: cats,
            fromCache: true,
            fallback: true
          });
        }
      }
    } catch (e) { /* ignore storage errors */ }

    var query = buildOverpassQuery(bbox, cats);
    return fetchWithFallback(query, opts.signal).then(function (json) {
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ elements: json.elements, at: Date.now() }));
      } catch (e) { /* quota exceeded is fine */ }
      return {
        places: processElements(json.elements, source.sampledPoints),
        elements: json.elements,
        bbox: bbox,
        categories: cats,
        fromCache: false,
        fallback: true
      };
    });
  }

  function fetchForSource(source, opts) {
    opts = opts || {};
    var bbox = computeSearchBbox(source.bounds, opts.radiusMi);
    var cellsApi = window.TK_MAP_CELLS;
    var viewBounds = opts.bounds || source.bounds;
    var cells = [];
    if (cellsApi) {
      cells = cellsApi.cellsForBounds(viewBounds, {
        centerLat: bbox.centerLat,
        centerLon: bbox.centerLon,
        padDeg: opts.padDeg
      });
    }

    function emitProgress(partial) {
      if (!opts.onProgress) return;
      opts.onProgress({
        places: placesFromCellResult(partial, source.sampledPoints),
        elements: (partial && partial.places) || [],
        bbox: resultBbox(source, cells),
        categories: OSM_CATEGORIES.slice(),
        fromCache: !!partial.fromCache,
        partial: !!partial.partial
      });
    }

    if (cellsApi && cells.length) {
      var outdoorApi = window.TK_OUTDOOR_PLACES;
      var latestOutdoor = null;
      var latestAmenity = [];
      var outdoorReady = false;
      var amenityReady = false;

      function mergedElements() {
        var outdoorPlaces = (latestOutdoor && latestOutdoor.places && latestOutdoor.places.length)
          ? latestOutdoor.places
          : [];
        return outdoorPlaces.concat(latestAmenity);
      }

      function emitMerged(partial) {
        if (!opts.onProgress) return;
        var merged = mergedElements();
        mergeCustomPlaces(processElements(merged, source.sampledPoints), cells, source.sampledPoints, opts.signal).then(function (places) {
          opts.onProgress({
            places: places,
            elements: merged,
            bbox: resultBbox(source, cells),
            categories: OSM_CATEGORIES.slice(),
            fromCache: !!(latestOutdoor && latestOutdoor.fromCache),
            partial: !!partial,
            outdoorPreload: !!(latestOutdoor && latestOutdoor.places && latestOutdoor.places.length)
          });
        }).catch(function () { /* progress is best-effort */ });
      }

      var outdoorPromise = outdoorApi
        ? outdoorApi.loadCells(cells, {
            signal: opts.signal,
            onProgress: function (partial) {
              latestOutdoor = partial;
              outdoorReady = true;
              emitMerged(true);
            }
          }).then(function (result) {
            latestOutdoor = result;
            outdoorReady = true;
            emitMerged(!amenityReady);
            return result;
          }).catch(function (err) {
            if (isAbortError(err) || (opts.signal && opts.signal.aborted)) throw err;
            outdoorReady = true;
            return null;
          })
        : Promise.resolve(null);

      var cellsPromise = cellsApi.loadCells(cells, {
        signal: opts.signal,
        force: !!opts.force,
        onProgress: function (partial) {
          latestAmenity = outdoorApi
            ? outdoorApi.amenityPlaces((partial && partial.places) || [])
            : ((partial && partial.places) || []);
          if (!latestOutdoor || !latestOutdoor.places || !latestOutdoor.places.length) {
            latestOutdoor = {
              places: ((partial && partial.places) || []).filter(function (el) {
                return outdoorApi ? outdoorApi.isOutdoorPlace(el) : true;
              }),
              fromCache: !!(partial && partial.fromCache)
            };
          }
          amenityReady = !partial.partial;
          emitMerged(true);
        }
      }).then(function (result) {
        latestAmenity = outdoorApi
          ? outdoorApi.amenityPlaces((result && result.places) || [])
          : ((result && result.places) || []);
        if (!latestOutdoor || !latestOutdoor.places || !latestOutdoor.places.length) {
          latestOutdoor = {
            places: ((result && result.places) || []).filter(function (el) {
              return outdoorApi ? outdoorApi.isOutdoorPlace(el) : true;
            }),
            fromCache: !!(result && result.fromCache)
          };
        }
        amenityReady = true;
        emitMerged(!outdoorReady);
        return result;
      }).catch(function (err) {
        if (isAbortError(err) || (opts.signal && opts.signal.aborted)) throw err;
        return { error: err };
      });

      return Promise.all([outdoorPromise, cellsPromise]).then(function (pair) {
        var outdoor = pair[0];
        var cached = pair[1];
        function finish(payload) {
          return mergeCustomPlaces(payload.places, cells, source.sampledPoints, opts.signal).then(function (places) {
            payload.places = places;
            payload.cells = cells;
            return payload;
          });
        }
        if (cached && cached.error) {
          if (outdoor && outdoor.places && outdoor.places.length) {
            return overpassFallback(source, opts, bbox).then(function (fallback) {
              var amenity = outdoorApi.amenityPlaces(fallback.elements || []);
              var merged = (outdoor.places || []).concat(amenity);
              return finish({
                places: processElements(merged, source.sampledPoints),
                elements: merged,
                bbox: resultBbox(source, cells),
                categories: OSM_CATEGORIES.slice(),
                fromCache: !!outdoor.fromCache,
                cells: cells,
                outdoorPreload: true
              });
            }).catch(function () {
              return finish({
                places: placesFromCellResult(outdoor, source.sampledPoints),
                elements: outdoor.places || [],
                bbox: resultBbox(source, cells),
                categories: OSM_CATEGORIES.slice(),
                fromCache: !!outdoor.fromCache,
                cells: cells,
                outdoorPreload: true
              });
            });
          }
          throw cached.error;
        }
        var merged = mergedElements();
        return loadDealerships(bbox, opts.signal).then(function (dealers) {
          merged = mergeDealerships(merged, dealers);
          return finish({
            places: processElements(merged, source.sampledPoints),
            elements: merged,
            bbox: resultBbox(source, cells),
            categories: OSM_CATEGORIES.slice(),
            fromCache: !!(cached && cached.fromCache && outdoor && outdoor.fromCache),
            cells: cells,
            outdoorPreload: !!(outdoor && outdoor.places && outdoor.places.length)
          });
        });
      }).catch(function (err) {
        if (isAbortError(err) || (opts.signal && opts.signal.aborted)) throw err;
        return overpassFallback(source, opts, bbox).then(function (fallback) {
          return mergeCustomPlaces(fallback.places, cells, source.sampledPoints, opts.signal).then(function (places) {
            fallback.places = places;
            fallback.cells = cells;
            return fallback;
          });
        });
      });
    }

    if (cellsApi && !cells.length) {
      return Promise.resolve({
        places: [],
        elements: [],
        bbox: resultBbox(source, cells),
        categories: OSM_CATEGORIES.slice(),
        fromCache: true
      });
    }

    return overpassFallback(source, opts, bbox).then(function (fallback) {
      return mergeCustomPlaces(fallback.places, cells, source.sampledPoints, opts.signal).then(function (places) {
        fallback.places = places;
        fallback.cells = cells;
        return fallback;
      });
    });
  }

  function fetchAreaOverlays(gpxData, opts) {
    opts = opts || {};
    return fetchForSource(gpxData, {
      radiusMi: opts.radiusMi || 14,
      signal: opts.signal,
      categories: opts.categories,
      bounds: opts.bounds || gpxData.bounds,
      onProgress: opts.onProgress,
      force: opts.force
    });
  }

  function fetchForCenter(lat, lon, opts) {
    opts = opts || {};
    var bounds = opts.bounds || {
      south: lat - 0.18, north: lat + 0.18, west: lon - 0.22, east: lon + 0.22
    };
    var source = {
      bounds: bounds,
      sampledPoints: [{ lat: lat, lon: lon }]
    };
    return fetchForSource(source, {
      radiusMi: opts.radiusMi || 12,
      signal: opts.signal,
      categories: opts.categories,
      bounds: bounds,
      padDeg: opts.padDeg,
      onProgress: opts.onProgress,
      force: opts.force
    });
  }

  window.TK_OVERLAYS = {
    CATEGORIES: CATEGORIES,
    CAT_MAP: CAT_MAP,
    OSM_CATEGORIES: OSM_CATEGORIES,
    POI_SUB: POI_SUB,
    CAMP_SUB: CAMP_SUB,
    MUSTSEE_SUB: MUSTSEE_SUB,
    BOH_VIS: BOH_VIS,
    OHV_TRAIL_VIS: OHV_TRAIL_VIS,
    classifyCampKind: classifyCampKind,
    classifyOhvKind: classifyOhvKind,
    classifyMustseeKind: classifyMustseeKind,
    isAbortError: isAbortError,
    processElements: processElements,
    fetchForGPX: fetchAreaOverlays,
    fetchForCenter: fetchForCenter
  };
})();
