/* Live OpenStreetMap Overpass area guide for the 6 required categories:
   camp, hiking, fuel, food, emergency, mustsee.
   Includes multi-endpoint fallback, sessionStorage caching, deduplication, and trail geometry support. */
(function () {
  "use strict";

  var ENDPOINTS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter"
  ];

  var CACHE_PREFIX = "tk_gpx_area_v1:";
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
      id: "fuel",
      label: "Fuel stops",
      shortLabel: "Fuel",
      color: "#2563eb",
      bg: "#dbeafe",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17"/><path d="M3 10h12"/><path d="M15 12h2a2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h0V9l-3-3"/><path d="M2 22h14"/></svg>'
    },
    {
      id: "food",
      label: "Food stops",
      shortLabel: "Food",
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
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8"/><path d="M8 12h8"/></svg>'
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
    }
  ];

  var CAT_MAP = {};
  CATEGORIES.forEach(function (c) { CAT_MAP[c.id] = c; });

  function computeSearchBbox(bounds) {
    // Buffer ~6 miles (~0.087 deg lat) around the route; cap total span so Overpass stays fast
    var centerLat = (bounds.south + bounds.north) / 2;
    var centerLon = (bounds.west + bounds.east) / 2;
    var cosLat = Math.max(0.25, Math.cos((centerLat * Math.PI) / 180));

    var padLat = 0.085; // ~5.9 mi
    var padLon = padLat / cosLat;

    var south = bounds.south - padLat;
    var north = bounds.north + padLat;
    var west = bounds.west - padLon;
    var east = bounds.east + padLon;

    var maxSpanLat = 0.72; // ~50 mi tall max
    var maxSpanLon = 0.95 / cosLat;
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

  function buildOverpassQuery(b) {
    var box = b.south.toFixed(5) + "," + b.west.toFixed(5) + "," + b.north.toFixed(5) + "," + b.east.toFixed(5);
    return [
      "[out:json][timeout:20];",
      "(",
      // 1. Camp sites
      '  nwr["tourism"~"^(camp_site|caravan_site|alpine_hut|wilderness_hut)$"](' + box + ');',
      // 2. Hiking trailheads
      '  nwr["highway"="trailhead"](' + box + ');',
      '  node["information"="trailhead"](' + box + ');',
      // 3. Fuel stops
      '  nwr["amenity"="fuel"](' + box + ');',
      // 4. Food stops
      '  nwr["amenity"~"^(restaurant|cafe|fast_food|pub|bar|diner|food_court)$"]["name"](' + box + ');',
      '  nwr["shop"~"^(supermarket|convenience|grocery|general)$"]["name"](' + box + ');',
      // 5. Emergency services
      '  nwr["amenity"~"^(hospital|clinic|police|fire_station|ranger_station)$"](' + box + ');',
      '  nwr["healthcare"~"^(hospital|clinic|urgent_care)$"](' + box + ');',
      '  nwr["emergency"~"^(mountain_rescue|ambulance_station)$"](' + box + ');',
      // 6. Must-see sites
      '  nwr["tourism"~"^(viewpoint|attraction|museum)$"](' + box + ');',
      '  nwr["waterway"="waterfall"](' + box + ');',
      '  nwr["natural"~"^(hot_spring|arch|cave_entrance)$"](' + box + ');',
      '  node["natural"="peak"]["name"]["ele"](' + box + ');',
      '  nwr["historic"~"^(monument|memorial|ruins|mine|ghost_town|castle)$"]["name"](' + box + ');',
      ");",
      "out center qt;",
      // 2b. Named hiking trail ways with polyline geometry
      'way["highway"~"^(path|footway)$"]["name"](' + box + ');',
      "out geom qt 45;"
    ].join("\n");
  }

  function fetchEndpoint(url, query, timeoutMs) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 25000);
    var opts = {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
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
      .finally(function () { clearTimeout(timer); });
  }

  function fetchWithFallback(query) {
    var urls = ENDPOINTS.slice();
    if (preferredEndpoint) {
      urls = [preferredEndpoint].concat(urls.filter(function (u) { return u !== preferredEndpoint; }));
    }
    var idx = 0;
    var lastErr = null;
    function next() {
      if (idx >= urls.length) {
        return Promise.reject(lastErr || new Error("All OpenStreetMap Overpass servers are busy. Please retry."));
      }
      var url = urls[idx++];
      return fetchEndpoint(url, query, 25000).then(function (json) {
        preferredEndpoint = url;
        return json;
      }).catch(function (err) {
        lastErr = err;
        return next();
      });
    }
    return next();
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

    // 3. Fuel stops
    if (t.amenity === "fuel") {
      return { category: "fuel", subtype: t.brand ? t.brand + " Fuel" : "Gas Station" };
    }

    // 1. Camp sites
    if (/^(camp_site|caravan_site|alpine_hut|wilderness_hut)$/.test(t.tourism || "")) {
      var cSub = t.tourism === "caravan_site" ? "RV / Campground"
        : t.tourism === "alpine_hut" || t.tourism === "wilderness_hut" ? "Backcountry Hut"
        : t.backcountry === "yes" ? "Backcountry Camp" : "Campground";
      return { category: "camp", subtype: cSub };
    }

    // 2. Hiking trails & trailheads
    if (
      t.highway === "trailhead" ||
      t.information === "trailhead" ||
      t.route === "hiking" ||
      ((t.highway === "path" || t.highway === "footway") && t.name)
    ) {
      // Skip mundane city sidewalks/crosswalks
      if (t.footway === "sidewalk" || t.footway === "crossing") return null;
      var hSub = (t.highway === "trailhead" || t.information === "trailhead")
        ? "Trailhead"
        : t.route === "hiking" ? "Hiking Route" : "Hiking Trail";
      return { category: "hiking", subtype: hSub };
    }

    // 4. Food stops
    if (
      /^(restaurant|cafe|fast_food|pub|bar|diner|food_court)$/.test(t.amenity || "") ||
      /^(supermarket|convenience|grocery|general)$/.test(t.shop || "")
    ) {
      var fSub = t.cuisine
        ? titleCase(t.cuisine.split(";")[0])
        : titleCase(t.amenity || t.shop);
      return { category: "food", subtype: fSub };
    }

    // 6. Must-see sites
    if (
      /^(viewpoint|attraction|museum)$/.test(t.tourism || "") ||
      t.waterway === "waterfall" ||
      /^(hot_spring|arch|cave_entrance|peak)$/.test(t.natural || "") ||
      /^(monument|memorial|ruins|mine|ghost_town|castle)$/.test(t.historic || "")
    ) {
      var mSub = t.waterway === "waterfall" ? "Waterfall"
        : t.natural ? titleCase(t.natural)
        : t.historic ? titleCase(t.historic)
        : titleCase(t.tourism);
      return { category: "mustsee", subtype: mSub };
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
        if (cls.category === "fuel" || cls.category === "camp" || cls.category === "emergency" || cls.category === "mustsee") {
          name = cls.subtype;
        } else {
          return;
        }
      }

      var distMi = window.TK_GPX
        ? window.TK_GPX.distanceToRouteMiles(geo.lat, geo.lon, sampledRoutePoints)
        : 0;

      var details = [];
      if (t.operator && t.operator !== name) details.push("Operator: " + t.operator);
      if (t.fee === "yes") details.push("Fee required");
      else if (t.fee === "no") details.push("Free");
      if (t.ele) {
        var ft = formatEleFt(t.ele);
        if (ft) details.push("Elev. " + ft);
      }
      if (t.sac_scale) details.push("Grade: " + titleCase(t.sac_scale));
      if (t.drinking_water === "yes") details.push("Water available");
      if (t.toilets === "yes") details.push("Restrooms");
      if (t.tents === "yes" && t.caravans === "yes") details.push("Tents & RVs");
      else if (t.tents === "yes") details.push("Tent camping");
      else if (t.caravans === "yes") details.push("RV camping");

      var addr = [t["addr:housenumber"], t["addr:street"], t["addr:city"]].filter(Boolean).join(" ");

      raw.push({
        id: cls.category + ":" + el.type + ":" + el.id,
        osmId: key,
        category: cls.category,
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
        details: details,
        osmUrl: "https://www.openstreetmap.org/" + key
      });
    });

    // Sort by distance from route first, preferring richer records (with geometry/details)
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
            // Merge trail geometry into the kept hiking record so multi-segment trails render whole
            if (item.lines.length) {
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

    // Cap per-category to keep map & list snappy (nearest to route kept)
    var LIMITS = { camp: 60, hiking: 80, fuel: 40, food: 80, emergency: 40, mustsee: 70 };
    var counts = {};
    var capped = [];
    deduped.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
    deduped.forEach(function (item) {
      counts[item.category] = (counts[item.category] || 0) + 1;
      if (counts[item.category] <= (LIMITS[item.category] || 60)) {
        capped.push(item);
      }
    });

    return capped;
  }

  function fetchAreaOverlays(gpxData) {
    var bbox = computeSearchBbox(gpxData.bounds);
    var cacheKey = CACHE_PREFIX + bboxKey(bbox);

    try {
      var cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.elements)) {
          return Promise.resolve({
            places: processElements(parsed.elements, gpxData.sampledPoints),
            bbox: bbox,
            fromCache: true
          });
        }
      }
    } catch (e) { /* ignore storage errors */ }

    var query = buildOverpassQuery(bbox);
    return fetchWithFallback(query).then(function (json) {
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ elements: json.elements, at: Date.now() }));
      } catch (e) { /* quota exceeded is fine */ }
      return {
        places: processElements(json.elements, gpxData.sampledPoints),
        bbox: bbox,
        fromCache: false
      };
    });
  }

  window.TK_OVERLAYS = {
    CATEGORIES: CATEGORIES,
    CAT_MAP: CAT_MAP,
    fetchForGPX: fetchAreaOverlays
  };
})();
