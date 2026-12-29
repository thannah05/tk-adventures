/* TK Adventure Co. — master-curated custom map places from Supabase.
   Loaded per 0.25° cell alongside the outdoor-places cache, but never stored in
   that 3-day IndexedDB cache, so a newly added pin shows on the next cell load. */
(function () {
  "use strict";

  var CFG = window.TT_CONFIG || {};
  var BASE = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var RPC = BASE ? BASE + "/rest/v1/rpc/custom_places_for_cells" : "";
  var memory = {};
  var inflight = {};

  var KINDS = {
    campground: { category: "camp", campKind: "camp", subtype: "Campground" },
    dispersed: { category: "camp", campKind: "dispersed", subtype: "Dispersed camping" },
    rv: { category: "camp", campKind: "rv", subtype: "RV park" },
    ohv_park: { category: "ohv", ohvKind: "park", subtype: "Off-Road Park" },
    ohv_trail: { category: "ohv", ohvKind: "trail", subtype: "Off-road trail" },
    boh: { category: "ohv", ohvKind: "trail", placeKind: "boh", subtype: "Jeep Badge of Honor" },
    emergency: { category: "emergency", subtype: "Emergency services" },
    mustsee: { category: "mustsee", subtype: "Must-see site" },
    hiking: { category: "hiking", subtype: "Hiking trail" },
    hazard: { category: "emergency", subtype: "Trail hazard / closure" },
    other: { category: "mustsee", subtype: "Other" }
  };

  function cellKey(x, y) { return x + ":" + y; }

  function toPlace(row, sampledPoints) {
    var meta = KINDS[row.kind] || {};
    var lat = Number(row.lat), lon = Number(row.lon);
    var distMi = 0;
    if (window.TK_GPX && sampledPoints && sampledPoints.length) {
      distMi = window.TK_GPX.distanceToRouteMiles(lat, lon, sampledPoints);
    }
    return {
      id: "custom:" + row.id,
      customPlaceId: row.id,
      isCustomPlace: true,
      customKind: row.kind || null,
      category: row.category || meta.category || "mustsee",
      campKind: row.camp_kind || meta.campKind || null,
      ohvKind: row.ohv_kind || meta.ohvKind || null,
      placeKind: row.place_kind || meta.placeKind || null,
      subtype: row.subtype || meta.subtype || "",
      name: row.name,
      lat: lat,
      lon: lon,
      lines: [],
      distanceMi: distMi,
      hours: "",
      phone: "",
      website: row.url || "",
      address: "",
      description: row.description || "",
      details: ["Added by TK Adventure Co."],
      specs: [],
      media: {},
      osmUrl: ""
    };
  }

  function fetchBatch(cells, signal) {
    if (!RPC || !KEY) return Promise.resolve({});
    var opts = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "apikey": KEY,
        "Authorization": "Bearer " + KEY
      },
      body: JSON.stringify({
        p_x: cells.map(function (c) { return c.x; }),
        p_y: cells.map(function (c) { return c.y; })
      })
    };
    if (signal) opts.signal = signal;
    return fetch(RPC, opts).then(function (r) {
      if (r.status === 404) return { cells: {} };
      if (!r.ok) throw new Error("custom-places HTTP " + r.status);
      return r.json();
    }).then(function (json) {
      return (json && json.cells) || {};
    }).catch(function (err) {
      if (err && err.name === "AbortError") throw err;
      return {};
    });
  }

  function loadForCells(cells, opts) {
    opts = opts || {};
    var wanted = [];
    var seen = {};
    (cells || []).forEach(function (c) {
      if (!c) return;
      var k = cellKey(c.x, c.y);
      if (seen[k]) return;
      seen[k] = true;
      wanted.push({ x: c.x, y: c.y });
    });
    if (!wanted.length || !RPC || !KEY) return Promise.resolve([]);

    var missing = wanted.filter(function (c) { return !memory[cellKey(c.x, c.y)]; });
    var ready = Promise.resolve();
    if (missing.length) {
      var batchKey = missing.map(function (c) { return cellKey(c.x, c.y); }).join("|");
      if (!inflight[batchKey]) {
        inflight[batchKey] = fetchBatch(missing, opts.signal).then(function (cellsMap) {
          missing.forEach(function (c) {
            var k = cellKey(c.x, c.y);
            memory[k] = Array.isArray(cellsMap[k]) ? cellsMap[k] : [];
          });
          delete inflight[batchKey];
        }, function (err) {
          delete inflight[batchKey];
          throw err;
        });
      }
      ready = inflight[batchKey];
    }

    return ready.then(function () {
      var rows = [];
      wanted.forEach(function (c) {
        var list = memory[cellKey(c.x, c.y)] || [];
        for (var i = 0; i < list.length; i++) rows.push(list[i]);
      });
      return rows.map(function (row) { return toPlace(row, opts.sampledPoints); });
    });
  }

  function invalidate() {
    memory = {};
    inflight = {};
  }

  window.TK_CUSTOM_PLACES = {
    KINDS: KINDS,
    loadForCells: loadForCells,
    toPlace: toPlace,
    invalidate: invalidate
  };

  window.addEventListener("tk:custom-places-changed", invalidate);
})();
