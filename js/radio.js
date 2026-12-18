/* TK Adventure Co. — Ham & NOAA Radio overlay data.
   Reads the saved radio snapshot in data/radio/ (NOAA Weather Radio transmitters from weather.gov,
   ham/GMRS repeaters from Hearham.com) and returns every station within 50 miles of any reference
   point: the GPX route, the scanned address, and user-added addresses, pins, and trailheads. */
(function () {
  "use strict";
  var RADIUS_MI = 50;
  var TILE = 5;
  var nwrPromise = null;
  var metaPromise = null;
  var tileCache = {};

  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("Could not load " + url + " (" + r.status + ")");
      return r.json();
    });
  }
  function loadNwr() {
    if (!nwrPromise) nwrPromise = getJSON("data/radio/nwr.json").then(function (j) { return j.items || []; })
      .catch(function (e) { nwrPromise = null; throw e; });
    return nwrPromise;
  }
  function loadMeta() {
    if (!metaPromise) metaPromise = getJSON("data/radio/meta.json").catch(function (e) { metaPromise = null; throw e; });
    return metaPromise;
  }
  function loadTile(key) {
    if (!tileCache[key]) {
      tileCache[key] = getJSON("data/radio/rep/" + key + ".json").then(function (j) { return j.items || []; })
        .catch(function () { tileCache[key] = null; return []; });
    }
    return tileCache[key];
  }
  function tileKey(lat, lon) {
    return (Math.floor(lat / TILE) * TILE) + "_" + (Math.floor(lon / TILE) * TILE);
  }

  function haversine(lat1, lon1, lat2, lon2) {
    if (window.TK_GPX) return window.TK_GPX.haversineMiles(lat1, lon1, lat2, lon2);
    var R = 3958.8, toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function nearest(lat, lon, refs) {
    var best = Infinity, label = "";
    for (var i = 0; i < refs.length; i++) {
      var r = refs[i];
      // quick bounding reject (~50 mi is < 0.75 deg lat, < 1.6 deg lon in the US)
      if (Math.abs(r.lat - lat) > 0.8) continue;
      var d = haversine(lat, lon, r.lat, r.lon);
      if (d < best) { best = d; label = r.label || ""; }
    }
    return { d: best, label: label };
  }

  function fmtFreq(f) {
    var n = parseFloat(f);
    if (!isFinite(n)) return "";
    return n.toFixed(3).replace(/0$/, "") + " MHz";
  }
  function fmtOffset(off) {
    if (off === null || off === undefined || off === "") return "";
    var n = parseFloat(off);
    if (!isFinite(n)) return String(off);
    if (n === 0) return "Simplex / no offset";
    return (n > 0 ? "+" : "\u2212") + Math.abs(n) + " MHz";
  }

  function findNearby(refs) {
    refs = (refs || []).filter(function (r) { return isFinite(r.lat) && isFinite(r.lon); });
    if (!refs.length) return Promise.resolve([]);

    // repeater tiles covering each reference +/- 50 miles
    return Promise.all([loadNwr(), loadMeta()]).then(function (res) {
      var nwr = res[0], meta = res[1];
      var available = {};
      (meta.tiles || []).forEach(function (t) { available[t] = true; });
      var keys = {};
      refs.forEach(function (r) {
        var dLat = 0.75;
        var dLon = Math.min(3, 0.75 / Math.max(0.2, Math.cos(r.lat * Math.PI / 180)));
        var la0 = Math.floor((r.lat - dLat) / TILE) * TILE, la1 = Math.floor((r.lat + dLat) / TILE) * TILE;
        var lo0 = Math.floor((r.lon - dLon) / TILE) * TILE, lo1 = Math.floor((r.lon + dLon) / TILE) * TILE;
        for (var la = la0; la <= la1; la += TILE) {
          for (var lo = lo0; lo <= lo1; lo += TILE) {
            var k = la + "_" + lo;
            if (available[k]) keys[k] = true;
          }
        }
      });
      return Promise.all(Object.keys(keys).map(loadTile)).then(function (lists) {
        var out = [];
        nwr.forEach(function (s) {
          if (!isFinite(s.lat) || !isFinite(s.lon)) return;
          var n = nearest(s.lat, s.lon, refs);
          if (n.d > RADIUS_MI) return;
          var name = s.site || s.loc || s.call;
          var details = [];
          if (s.call) details.push("Call sign " + s.call);
          if (s.freq) details.push(fmtFreq(s.freq));
          if (s.watts) details.push(s.watts + " W");
          if (s.status && s.status !== "NORMAL") details.push("Status: " + s.status);
          out.push({
            id: "radio:nwr:" + s.call + ":" + s.lat + ":" + s.lon,
            category: "radio",
            radioKind: "noaa",
            subtype: "NOAA Weather Radio",
            name: name + (s.call ? " (" + s.call + ")" : ""),
            lat: s.lat, lon: s.lon,
            lines: [],
            distanceMi: n.d,
            nearestLabel: n.label,
            hours: "", phone: "", website: "",
            address: [s.loc && s.loc !== name ? s.loc : "", s.st].filter(Boolean).join(", "),
            details: details,
            radioRows: [
              ["Call sign", s.call || ""],
              ["Frequency", fmtFreq(s.freq)],
              ["Location", [s.loc, s.st].filter(Boolean).join(", ")],
              ["Power", s.watts ? s.watts + " W" : ""],
              ["Status", s.status || ""]
            ].filter(function (r) { return r[1]; })
          });
        });
        var seen = {};
        lists.forEach(function (list) {
          list.forEach(function (s) {
            if (!isFinite(s.lat) || !isFinite(s.lon)) return;
            var key = s.id != null ? String(s.id) : s.call + s.freq + s.lat;
            if (seen[key]) return;
            seen[key] = true;
            var n = nearest(s.lat, s.lon, refs);
            if (n.d > RADIUS_MI) return;
            var gmrs = s.svc === "gmrs";
            var details = [];
            if (s.freq != null) details.push(fmtFreq(s.freq));
            var off = fmtOffset(s.off);
            if (off) details.push("Offset " + off);
            if (s.tone) details.push("Tone " + s.tone);
            if (s.mode) details.push(s.mode);
            if (s.up === 0) details.push("Listed offline");
            out.push({
              id: "radio:rep:" + key,
              category: "radio",
              radioKind: gmrs ? "gmrs" : "ham",
              subtype: gmrs ? "GMRS Repeater" : "Ham Repeater",
              name: (s.call || "Repeater") + (s.freq != null ? " \u00b7 " + fmtFreq(s.freq) : ""),
              lat: s.lat, lon: s.lon,
              lines: [],
              distanceMi: n.d,
              nearestLabel: n.label,
              hours: "", phone: "", website: "",
              address: s.city || "",
              details: details,
              radioRows: [
                ["Call sign", s.call || ""],
                ["Frequency", s.freq != null ? fmtFreq(s.freq) : ""],
                ["Offset", off],
                ["Tone", s.tone ? s.tone + (/^\d/.test(String(s.tone)) ? " Hz" : "") : ""],
                ["Mode", s.mode || ""],
                ["Network", s.net ? s.net + (s.node ? " node " + s.node : "") : ""],
                ["Location", s.city || ""],
                ["Access", s.restr || ""],
                ["Status", s.up === 0 ? "Listed offline" : ""]
              ].filter(function (r) { return r[1]; })
            });
          });
        });
        out.sort(function (a, b) { return a.distanceMi - b.distanceMi; });
        return out;
      });
    });
  }

  window.TK_RADIO = { RADIUS_MI: RADIUS_MI, findNearby: findNearby };
})();
