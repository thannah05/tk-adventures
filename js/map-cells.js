/* TK Adventure Co. — fixed 0.25° OSM grid-cell cache.
   Step 1: persist whole cells in IndexedDB (in-memory fallback).
   Step 2: load missing/stale cells from the Supabase map-cells Edge Function.
   Cells marked retry (deferred / upstream_unavailable) are never stored. */
(function () {
  "use strict";

  var GRID = 0.25;
  var X_MIN = -720, X_MAX = -261, Y_MIN = 72, Y_MAX = 287;
  var DB_NAME = "tk_map_cells_v1";
  var STORE = "cells";
  var TTL_MS = 21 * 24 * 60 * 60 * 1000; // 21 days, inside the 14–30 day window
  var MAX_BATCH = 16;
  var MAX_VIEW_CELLS = 36;
  var BUFFER_DEG = 0.12; // modest ~8 mile pad around the viewport / route
  var PREFETCH_RING = 1;
  var UPSTREAM_RETRY_MS = 20000;

  var CFG = window.TT_CONFIG || {};
  var ENDPOINT = String(CFG.MAP_CELLS_URL || "").trim();

  var memory = {};
  var dbPromise = null;
  var dbFailed = false;
  var inflight = {};
  var retryTimers = {};
  var retryQueue = {};
  var stats = {
    idbHits: 0,
    memoryHits: 0,
    networkCalls: 0,
    cellsFromNetwork: 0,
    fallbacks: 0,
    lastSource: null
  };

  function cellKey(x, y) { return x + ":" + y; }

  function lonLatToCell(lon, lat) {
    return { x: Math.floor(lon / GRID), y: Math.floor(lat / GRID) };
  }

  function isUsCell(x, y) {
    return x >= X_MIN && x <= X_MAX && y >= Y_MIN && y <= Y_MAX;
  }

  function isFresh(rec) {
    if (!rec || !rec.fetched_at) return false;
    var t = Date.parse(rec.fetched_at);
    if (!isFinite(t) && rec.stored_at) t = rec.stored_at;
    if (!isFinite(t)) return false;
    return (Date.now() - t) < TTL_MS;
  }

  function clonePlaces(places) {
    return Array.isArray(places) ? places.slice() : [];
  }

  function openDb() {
    if (dbFailed) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === "undefined") {
      dbFailed = true;
      return Promise.resolve(null);
    }
    dbPromise = new Promise(function (resolve) {
      var req;
      try { req = indexedDB.open(DB_NAME, 1); }
      catch (e) { dbFailed = true; resolve(null); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "key" });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbFailed = true; resolve(null); };
    });
    return dbPromise;
  }

  function idbGetMany(keys) {
    return openDb().then(function (db) {
      if (!db || !keys.length) return {};
      return new Promise(function (resolve) {
        var out = {};
        var tx;
        try { tx = db.transaction(STORE, "readonly"); }
        catch (e) { resolve({}); return; }
        var store = tx.objectStore(STORE);
        var left = keys.length;
        keys.forEach(function (k) {
          var r = store.get(k);
          r.onsuccess = function () {
            if (r.result) out[k] = r.result;
            left--;
            if (!left) resolve(out);
          };
          r.onerror = function () {
            left--;
            if (!left) resolve(out);
          };
        });
        tx.onerror = function () { resolve(out); };
      });
    });
  }

  function idbPut(rec) {
    memory[rec.key] = rec;
    return openDb().then(function (db) {
      if (!db) return;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(rec);
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
        } catch (e) { resolve(); }
      });
    });
  }

  function remember(key, x, y, places, fetchedAt) {
    var rec = {
      key: key,
      x: x,
      y: y,
      places: clonePlaces(places),
      fetched_at: fetchedAt || new Date().toISOString(),
      stored_at: Date.now()
    };
    memory[key] = rec;
    return idbPut(rec);
  }

  function padBounds(bounds, padDeg) {
    var pad = typeof padDeg === "number" ? padDeg : BUFFER_DEG;
    return {
      south: Math.max(-89.9, bounds.south - pad),
      north: Math.min(89.9, bounds.north + pad),
      west: Math.max(-179.9, bounds.west - pad),
      east: Math.min(179.9, bounds.east + pad)
    };
  }

  function cellsForBounds(bounds, opts) {
    opts = opts || {};
    if (!bounds) return [];
    var b = opts.pad === false ? bounds : padBounds(bounds, opts.padDeg);
    var x0 = Math.floor(b.west / GRID);
    var x1 = Math.floor(b.east / GRID);
    var y0 = Math.floor(b.south / GRID);
    var y1 = Math.floor(b.north / GRID);
    if (x1 < x0) { var tx = x0; x0 = x1; x1 = tx; }
    if (y1 < y0) { var ty = y0; y0 = y1; y1 = ty; }
    var cx = opts.centerLon != null ? opts.centerLon : (b.west + b.east) / 2;
    var cy = opts.centerLat != null ? opts.centerLat : (b.south + b.north) / 2;
    var cells = [];
    for (var x = x0; x <= x1; x++) {
      for (var y = y0; y <= y1; y++) {
        if (!isUsCell(x, y)) continue;
        var midLon = (x + 0.5) * GRID;
        var midLat = (y + 0.5) * GRID;
        var dx = midLon - cx;
        var dy = midLat - cy;
        cells.push({ x: x, y: y, key: cellKey(x, y), dist: dx * dx + dy * dy });
      }
    }
    cells.sort(function (a, b) { return a.dist - b.dist; });
    var cap = opts.maxCells || MAX_VIEW_CELLS;
    if (cells.length > cap) cells = cells.slice(0, cap);
    return cells.map(function (c) { return { x: c.x, y: c.y }; });
  }

  function neighborCells(cells) {
    var seen = {};
    var out = [];
    cells.forEach(function (c) { seen[cellKey(c.x, c.y)] = true; });
    cells.forEach(function (c) {
      for (var dx = -PREFETCH_RING; dx <= PREFETCH_RING; dx++) {
        for (var dy = -PREFETCH_RING; dy <= PREFETCH_RING; dy++) {
          if (!dx && !dy) continue;
          var x = c.x + dx, y = c.y + dy;
          var k = cellKey(x, y);
          if (seen[k] || !isUsCell(x, y)) continue;
          seen[k] = true;
          out.push({ x: x, y: y });
        }
      }
    });
    return out;
  }

  function abortError() {
    var ab = new Error("Request canceled");
    ab.name = "AbortError";
    return ab;
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) throw abortError();
  }

  function fetchBatch(cells, signal) {
    throwIfAborted(signal);
    if (!ENDPOINT) return Promise.reject(new Error("map-cells endpoint is not configured"));
    stats.networkCalls++;
    var opts = {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ cells: cells.map(function (c) { return { x: c.x, y: c.y }; }) })
    };
    if (signal) opts.signal = signal;
    return fetch(ENDPOINT, opts).then(function (r) {
      if (!r.ok) {
        var err = new Error("map-cells HTTP " + r.status);
        err.status = r.status;
        throw err;
      }
      return r.json();
    }).then(function (json) {
      if (!json || !json.cells || typeof json.cells !== "object") {
        throw new Error("map-cells returned unexpected JSON");
      }
      return json;
    });
  }

  function scheduleUpstreamRetry(cell) {
    var k = cellKey(cell.x, cell.y);
    retryQueue[k] = { x: cell.x, y: cell.y };
    if (retryTimers[k]) return;
    retryTimers[k] = setTimeout(function () {
      delete retryTimers[k];
      var pending = retryQueue[k];
      delete retryQueue[k];
      if (!pending) return;
      loadCells([pending], { background: true }).catch(function () { /* next pan retries */ });
    }, UPSTREAM_RETRY_MS);
  }

  function applyNetworkCell(cell, payload) {
    var k = cellKey(cell.x, cell.y);
    if (!payload) return { retry: true, error: "upstream_unavailable" };
    if (payload.retry || payload.error === "deferred" || payload.error === "upstream_unavailable") {
      return { retry: true, error: payload.error || "deferred", deferred: payload.error === "deferred" };
    }
    var recPlaces = Array.isArray(payload.places) ? payload.places : [];
    remember(k, cell.x, cell.y, recPlaces, payload.fetched_at);
    stats.cellsFromNetwork++;
    return {
      places: recPlaces,
      fetched_at: payload.fetched_at,
      stale: !!payload.stale,
      cached: !!payload.cached,
      fromNetwork: true
    };
  }

  function readLocal(cells) {
    var keys = cells.map(function (c) { return cellKey(c.x, c.y); });
    var local = {};
    var missingKeys = [];
    keys.forEach(function (k) {
      if (memory[k]) {
        local[k] = memory[k];
        stats.memoryHits++;
      } else {
        missingKeys.push(k);
      }
    });
    if (!missingKeys.length) return Promise.resolve(local);
    return idbGetMany(missingKeys).then(function (fromDb) {
      Object.keys(fromDb).forEach(function (k) {
        memory[k] = fromDb[k];
        local[k] = fromDb[k];
        stats.idbHits++;
      });
      return local;
    });
  }

  function concatPlaces(cellMap, cells) {
    var out = [];
    cells.forEach(function (c) {
      var rec = cellMap[cellKey(c.x, c.y)];
      if (rec && Array.isArray(rec.places)) {
        for (var i = 0; i < rec.places.length; i++) out.push(rec.places[i]);
      }
    });
    return out;
  }

  function loadCells(cells, opts) {
    opts = opts || {};
    var wanted = [];
    var seen = {};
    (cells || []).forEach(function (c) {
      if (!c || !isUsCell(c.x, c.y)) return;
      var k = cellKey(c.x, c.y);
      if (seen[k]) return;
      seen[k] = true;
      wanted.push({ x: c.x, y: c.y });
    });

    if (!wanted.length) {
      return Promise.resolve({ cells: {}, places: [], fromCache: true, neededNetwork: false });
    }

    return readLocal(wanted).then(function (local) {
      throwIfAborted(opts.signal);
      var assembled = {};
      var needFetch = [];
      var staleRefresh = [];
      wanted.forEach(function (c) {
        var k = cellKey(c.x, c.y);
        var rec = local[k];
        if (rec && Array.isArray(rec.places)) {
          assembled[k] = { places: rec.places, fetched_at: rec.fetched_at, fromCache: true, stale: !isFresh(rec) };
          if (!isFresh(rec) || opts.force) staleRefresh.push(c);
        } else {
          needFetch.push(c);
        }
      });

      if (opts.onProgress) {
        opts.onProgress({
          cells: assembled,
          places: concatPlaces(assembled, wanted),
          fromCache: true,
          partial: needFetch.length > 0
        });
      }

      var refreshList = needFetch.concat(staleRefresh.filter(function (c) {
        return needFetch.indexOf(c) < 0;
      }));

      if (!refreshList.length) {
        stats.lastSource = "cache";
        return { cells: assembled, places: concatPlaces(assembled, wanted), fromCache: true, neededNetwork: false };
      }

      var hadAllCached = needFetch.length === 0;
      return fetchMissing(refreshList, assembled, wanted, opts).then(function (result) {
        stats.lastSource = result.fromCache ? "cache" : "network";
        return result;
      }).catch(function (err) {
        if (opts.signal && opts.signal.aborted) throw err;
        if (hadAllCached) {
          stats.lastSource = "cache";
          return { cells: assembled, places: concatPlaces(assembled, wanted), fromCache: true, neededNetwork: false };
        }
        throw err;
      });
    });
  }

  function fetchMissing(queue, assembled, wanted, opts) {
    var deferred = [];
    var upstream = [];
    var deferredRounds = 0;
    var i = 0;

    function nextBatch() {
      throwIfAborted(opts.signal);
      if (i >= queue.length) {
        if (deferred.length) {
          deferredRounds++;
          if (deferredRounds > 8) {
            deferred.forEach(scheduleUpstreamRetry);
            deferred = [];
          } else {
            var again = deferred;
            deferred = [];
            queue = again;
            i = 0;
            return nextBatch();
          }
        }
        upstream.forEach(scheduleUpstreamRetry);
        if (opts.prefetch !== false && !opts.background) {
          prefetchNeighbors(wanted);
        }
        return {
          cells: assembled,
          places: concatPlaces(assembled, wanted),
          fromCache: false,
          neededNetwork: true
        };
      }
      var batch = queue.slice(i, i + MAX_BATCH);
      i += MAX_BATCH;
      var waitKey = batch.map(function (c) { return cellKey(c.x, c.y); }).sort().join("|");
      var pending = inflight[waitKey];
      if (!pending) {
        pending = fetchBatch(batch, opts.signal).then(function (json) {
          delete inflight[waitKey];
          return json;
        }, function (err) {
          delete inflight[waitKey];
          throw err;
        });
        inflight[waitKey] = pending;
      }
      return pending.then(function (json) {
        throwIfAborted(opts.signal);
        batch.forEach(function (c) {
          var k = cellKey(c.x, c.y);
          var applied = applyNetworkCell(c, json.cells[k]);
          if (applied.retry) {
            if (applied.deferred) deferred.push(c);
            else upstream.push(c);
            return;
          }
          assembled[k] = applied;
          if (applied.stale) {
            // Server already started a background refresh; keep showing current places.
          }
        });
        if (opts.onProgress) {
          opts.onProgress({
            cells: assembled,
            places: concatPlaces(assembled, wanted),
            fromCache: false,
            partial: i < queue.length || deferred.length > 0
          });
        }
        return nextBatch();
      });
    }

    return nextBatch();
  }

  function prefetchNeighbors(cells) {
    var extra = neighborCells(cells).filter(function (c) {
      var rec = memory[cellKey(c.x, c.y)];
      return !rec || !isFresh(rec);
    });
    if (!extra.length) return;
    loadCells(extra.slice(0, MAX_BATCH), { background: true, prefetch: false }).catch(function () {});
  }

  function viewportBoundsFromMap(map) {
    if (!map || typeof map.getBounds !== "function") return null;
    var b = map.getBounds();
    if (!b) return null;
    var south = typeof b.getSouth === "function" ? b.getSouth() : b.south;
    var west = typeof b.getWest === "function" ? b.getWest() : b.west;
    var north = typeof b.getNorth === "function" ? b.getNorth() : b.north;
    var east = typeof b.getEast === "function" ? b.getEast() : b.east;
    if (![south, west, north, east].every(isFinite)) return null;
    return { south: south, west: west, north: north, east: east };
  }

  function cellsForMap(map, opts) {
    opts = opts || {};
    var bounds = viewportBoundsFromMap(map);
    if (!bounds) return [];
    var c = map.getCenter ? map.getCenter() : null;
    return cellsForBounds(bounds, {
      centerLat: c ? c.lat : undefined,
      centerLon: c ? (c.lng != null ? c.lng : c.lon) : undefined,
      maxCells: opts.maxCells,
      padDeg: opts.padDeg
    });
  }

  function resetStats() {
    stats.idbHits = 0;
    stats.memoryHits = 0;
    stats.networkCalls = 0;
    stats.cellsFromNetwork = 0;
    stats.fallbacks = 0;
    stats.lastSource = null;
  }

  window.TK_MAP_CELLS = {
    GRID: GRID,
    TTL_MS: TTL_MS,
    cellKey: cellKey,
    lonLatToCell: lonLatToCell,
    isUsCell: isUsCell,
    padBounds: padBounds,
    cellsForBounds: cellsForBounds,
    cellsForMap: cellsForMap,
    neighborCells: neighborCells,
    viewportBoundsFromMap: viewportBoundsFromMap,
    loadCells: loadCells,
    prefetchNeighbors: prefetchNeighbors,
    stats: stats,
    resetStats: resetStats,
    noteFallback: function () { stats.fallbacks++; stats.lastSource = "overpass-fallback"; }
  };
})();
