/* Destination search: coordinates, pin drops, and Nominatim geocoding.
   Nominatim usage: one request per second, cached, countrycodes=us, OSM attribution required.
   https://operations.osmfoundation.org/policies/nominatim/ */
window.TT_DEST = (function () {
  "use strict";
  var SEARCH = "https://nominatim.openstreetmap.org/search";
  var REVERSE = "https://nominatim.openstreetmap.org/reverse";
  var CACHE_KEY = "trailtrip.geo.v1";
  var MIN_INTERVAL = 1100;
  var queue = Promise.resolve();
  var lastAt = 0;
  var mem = {};

  var STATES = {
    alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
    colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
    hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
    kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
    massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
    missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH",
    "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC",
    "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA",
    "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN",
    texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA",
    "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "district of columbia": "DC"
  };
  var ABBR = {};
  Object.keys(STATES).forEach(function (n) { ABBR[STATES[n]] = n.replace(/\b\w/g, function (c) { return c.toUpperCase(); }); });

  function loadCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      if (obj && typeof obj === "object") mem = obj;
    } catch (e) { mem = {}; }
  }
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }
  loadCache();

  function validLatLon(lat, lon) {
    return isFinite(lat) && isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && !(lat === 0 && lon === 0);
  }

  function dmsToDec(d, m, s, hemi) {
    var v = Number(d) + Number(m || 0) / 60 + Number(s || 0) / 3600;
    var h = (hemi || "").toUpperCase();
    if (h === "S" || h === "W") v = -Math.abs(v);
    if (h === "N" || h === "E") v = Math.abs(v);
    return v;
  }

  /* Parse decimal, hemisphere suffixes, and DMS. Returns {lat, lon} or null. */
  function parseCoords(text) {
    if (!text) return null;
    var s = String(text).trim().replace(/\u00a0/g, " ");
    s = s.replace(/[′’]/g, "'").replace(/[″“”]/g, "\"");
    var dms = s.match(/^(\d{1,3})\s*(?:°|d)\s*(\d{1,2})\s*(?:'|m)\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|s)?\s*([NSns])\s*[,;/\s]+(\d{1,3})\s*(?:°|d)\s*(\d{1,2})\s*(?:'|m)\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|s)?\s*([EWew])\s*$/);
    if (dms) {
      var lat1 = dmsToDec(dms[1], dms[2], dms[3], dms[4]);
      var lon1 = dmsToDec(dms[5], dms[6], dms[7], dms[8]);
      return validLatLon(lat1, lon1) ? { lat: lat1, lon: lon1 } : { error: "Those coordinates are out of range." };
    }
    var dmsSp = s.match(/^(\d{1,3})\s+(\d{1,2})\s+(\d{1,2}(?:\.\d+)?)\s*([NSns])\s*[,;/\s]+(\d{1,3})\s+(\d{1,2})\s+(\d{1,2}(?:\.\d+)?)\s*([EWew])\s*$/);
    if (dmsSp) {
      var lat2 = dmsToDec(dmsSp[1], dmsSp[2], dmsSp[3], dmsSp[4]);
      var lon2 = dmsToDec(dmsSp[5], dmsSp[6], dmsSp[7], dmsSp[8]);
      return validLatLon(lat2, lon2) ? { lat: lat2, lon: lon2 } : { error: "Those coordinates are out of range." };
    }
    var pre = s.match(/^([NSns])\s*([+-]?\d{1,2}(?:\.\d+)?)\s*[,;/\s]+([EWew])\s*([+-]?\d{1,3}(?:\.\d+)?)\s*$/);
    if (pre) {
      var lat3 = dmsToDec(pre[2], 0, 0, pre[1]);
      var lon3 = dmsToDec(pre[4], 0, 0, pre[3]);
      return validLatLon(lat3, lon3) ? { lat: lat3, lon: lon3 } : { error: "Those coordinates are out of range." };
    }
    var dec = s.match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*(?:°)?\s*([NSns])?\s*[,;/\s]+([+-]?\d{1,3}(?:\.\d+)?)\s*(?:°)?\s*([EWew])?\s*$/);
    if (dec) {
      var lat = Number(dec[1]), lon = Number(dec[3]);
      if (dec[2]) lat = dmsToDec(Math.abs(lat), 0, 0, dec[2]);
      if (dec[4]) lon = dmsToDec(Math.abs(lon), 0, 0, dec[4]);
      return validLatLon(lat, lon) ? { lat: lat, lon: lon } : { error: "Those coordinates are out of range. Latitude must be between -90 and 90, longitude between -180 and 180." };
    }
    return null;
  }

  function normalizeQuery(text) {
    var s = String(text || "").trim().replace(/\s+/g, " ");
    if (!s) return "";
    var m = s.match(/^(.*?)[, ]+(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|[A-Za-z]{2})\s*$/i);
    if (m) {
      var city = m[1].trim().replace(/,$/, "");
      var st = m[2].trim();
      var code = st.length === 2 ? st.toUpperCase() : STATES[st.toLowerCase()];
      if (code && ABBR[code]) return city + ", " + code;
    }
    return s;
  }

  function enqueue(fn) {
    queue = queue.then(function () {
      var wait = Math.max(0, MIN_INTERVAL - (Date.now() - lastAt));
      return new Promise(function (resolve) { setTimeout(resolve, wait); }).then(function () {
        lastAt = Date.now();
        return fn();
      });
    });
    return queue;
  }

  function nominatim(url) {
    if (mem[url] && mem[url].expires > Date.now()) return Promise.resolve(mem[url].data);
    return enqueue(function () {
      if (mem[url] && mem[url].expires > Date.now()) return mem[url].data;
      return fetch(url, { headers: { "Accept": "application/json" } }).then(function (r) {
        if (!r.ok) throw new Error("Geocoding failed (" + r.status + ")");
        return r.json();
      }).then(function (data) {
        mem[url] = { data: data, expires: Date.now() + 1000 * 60 * 60 * 24 * 7 };
        saveCache();
        return data;
      });
    });
  }

  function stateOf(addr) {
    if (!addr) return "";
    if (addr.state_code) return String(addr.state_code).toUpperCase().slice(0, 2);
    if (addr.state && STATES[addr.state.toLowerCase()]) return STATES[addr.state.toLowerCase()];
    return addr.state || "";
  }

  function nameOf(hit) {
    var a = hit.address || {};
    return a.city || a.town || a.village || a.hamlet || a.municipality || a.county || hit.name || "Pinned location";
  }

  function fromHit(hit, source) {
    var lat = Number(hit.lat), lon = Number(hit.lon);
    if (!validLatLon(lat, lon)) return null;
    var a = hit.address || {};
    return {
      name: nameOf(hit),
      state: stateOf(a),
      lat: lat,
      lon: lon,
      source: source || "nominatim",
      display: displayName(nameOf(hit), stateOf(a), lat, lon),
      osmName: hit.display_name || ""
    };
  }

  function displayName(name, state, lat, lon) {
    if (name && state) return name + ", " + state;
    if (name) return name;
    return lat.toFixed(4) + ", " + lon.toFixed(4);
  }

  function exactSearch(query, limit) {
    var q = normalizeQuery(query);
    if (!q || q.length < 2) return Promise.resolve([]);
    var url = SEARCH + "?format=jsonv2&addressdetails=1&countrycodes=us&limit=" + (limit || 6) + "&q=" + encodeURIComponent(q);
    return nominatim(url).then(function (rows) {
      if (!Array.isArray(rows)) return [];
      var out = [], seen = {};
      rows.forEach(function (hit) {
        var d = fromHit(hit, "nominatim");
        if (!d) return;
        var k = d.lat.toFixed(3) + "," + d.lon.toFixed(3) + d.name;
        if (seen[k]) return;
        seen[k] = 1;
        d.label = hit.display_name || d.display;
        out.push(d);
      });
      return out;
    });
  }

  /* Near-miss spellings: when the place search finds nothing (for example "OARC" or "OARC AR"),
     try close spellings of the place name and keep results whose name is within one or two edits.
     Shared by every page, because every place search goes through search(). */
  var NEAR = { c: "kxs", k: "c", s: "cz", z: "s", i: "ye", y: "i", e: "ia", a: "eo", o: "au", u: "o", f: "v", v: "f", d: "t", t: "d" };
  var PLACE_TYPES = /^(city|town|village|hamlet|municipality|suburb|county|administrative|locality|isolated_dwelling|neighbourhood|quarter|borough)$/;
  function editDistance(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) d[i] = [i];
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[m][n];
  }
  function splitState(q) {
    var m = q.match(/^(.*),\s*([A-Z]{2})$/);
    return m ? { city: m[1].trim(), state: m[2] } : { city: q, state: "" };
  }
  function spellingVariants(city) {
    var c = city.toLowerCase(), out = [], seen = {};
    function add(v) { v = v.replace(/\s+/g, " ").trim(); if (v && v !== c && !seen[v]) { seen[v] = 1; out.push(v); } }
    var i, j, alts;
    /* likely letter confusions first (c/k, and so on) */
    for (i = c.length - 1; i >= 0; i--) { alts = NEAR[c.charAt(i)] || ""; for (j = 0; j < alts.length; j++) add(c.slice(0, i) + alts.charAt(j) + c.slice(i + 1)); }
    /* swapped neighbouring letters */
    for (i = 0; i < c.length - 1; i++) add(c.slice(0, i) + c.charAt(i + 1) + c.charAt(i) + c.slice(i + 2));
    /* one missing or extra letter */
    for (i = 0; i < c.length; i++) add(c.slice(0, i) + c.slice(i + 1));
    return out;
  }
  function fuzzySearch(query, limit) {
    var q = normalizeQuery(query);
    if (parseCoords(q)) return Promise.resolve([]);
    var parts = splitState(q), city = parts.city;
    if (!/^[A-Za-z][A-Za-z .'-]{2,}$/.test(city)) return Promise.resolve([]);
    var variants = spellingVariants(city).slice(0, 8);
    var maxEdits = city.replace(/\s/g, "").length >= 7 ? 2 : 1;
    var found = [], idx = 0;
    function next() {
      if (idx >= variants.length || found.length) return Promise.resolve(found);
      var v = variants[idx++];
      return exactSearch(v + (parts.state ? ", " + parts.state : ""), 8).then(function (hits) {
        hits.forEach(function (h) {
          if (parts.state && h.state && h.state !== parts.state) return;
          var dist = editDistance(city.toLowerCase(), String(h.name || "").toLowerCase());
          if (dist > maxEdits) return;
          h.fuzzy = true; h.typed = String(query).trim(); h.editDistance = dist;
          found.push(h);
        });
        found.sort(function (a, b) { return a.editDistance - b.editDistance; });
        return next();
      }, function () { return next(); });
    }
    return next().then(function (f) { return f.slice(0, limit || 5); });
  }
  function search(query, limit) {
    return exactSearch(query, limit).then(function (hits) {
      if (hits.length) return hits;
      return fuzzySearch(query, limit);
    });
  }

  function reverse(lat, lon, source) {
    var url = REVERSE + "?format=jsonv2&addressdetails=1&zoom=12&lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lon);
    return nominatim(url).then(function (hit) {
      if (hit && (hit.lat || (hit.address && hit.address))) {
        var d = fromHit(hit, source || "reverse");
        if (d) return d;
      }
      return {
        name: Number(lat).toFixed(4) + ", " + Number(lon).toFixed(4),
        state: "",
        lat: Number(lat),
        lon: Number(lon),
        source: source || "coords",
        display: Number(lat).toFixed(4) + ", " + Number(lon).toFixed(4)
      };
    }).catch(function () {
      return {
        name: Number(lat).toFixed(4) + ", " + Number(lon).toFixed(4),
        state: "",
        lat: Number(lat),
        lon: Number(lon),
        source: source || "coords",
        display: Number(lat).toFixed(4) + ", " + Number(lon).toFixed(4)
      };
    });
  }

  function fromCoords(text, source) {
    var p = parseCoords(text);
    if (!p) return Promise.resolve(null);
    if (p.error) return Promise.resolve({ error: p.error });
    return reverse(p.lat, p.lon, source || "coords");
  }

  return {
    parseCoords: parseCoords,
    normalizeQuery: normalizeQuery,
    validLatLon: validLatLon,
    search: search,
    reverse: reverse,
    fromCoords: fromCoords,
    displayName: displayName,
    STATES: STATES
  };
})();
