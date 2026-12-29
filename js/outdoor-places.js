/* TK Adventure Co. — pre-loaded US outdoor places from Supabase.
   Camp, hiking, OHV, emergency, and must-see come from public.outdoor_places
   via outdoor_places_for_cells. Fuel / restaurants / repair stay on map-cells. */
(function () {
  "use strict";

  var CFG = window.TT_CONFIG || {};
  var RPC = String(CFG.OUTDOOR_PLACES_RPC || "").trim();
  var KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var MAX_BATCH = 16;
  var TTL_MS = 3 * 24 * 60 * 60 * 1000;
  var DB_NAME = "tk_outdoor_places_v1";
  var STORE = "cells";
  var OUTDOOR_CATS = { camp: true, hiking: true, ohv: true, emergency: true, mustsee: true };

  var memory = {};
  var dbPromise = null;
  var dbFailed = false;
  var stats = { networkCalls: 0, cacheHits: 0, lastSource: null, placeCount: 0 };

  function cellKey(x, y) { return x + ":" + y; }

  function isFresh(rec) {
    if (!rec || !rec.stored_at) return false;
    return (Date.now() - rec.stored_at) < TTL_MS;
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
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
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
          r.onerror = function () { left--; if (!left) resolve(out); };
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

  function abortError() {
    var ab = new Error("Request canceled");
    ab.name = "AbortError";
    return ab;
  }

  function fetchBatch(cells, signal) {
    if (!RPC || !KEY) return Promise.reject(new Error("outdoor places RPC is not configured"));
    stats.networkCalls++;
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
      if (!r.ok) throw new Error("outdoor-places HTTP " + r.status);
      return r.json();
    }).then(function (json) {
      if (!json || !json.cells || typeof json.cells !== "object") {
        throw new Error("outdoor-places returned unexpected JSON");
      }
      if (!json.place_count) throw new Error("outdoor places have not been imported yet");
      stats.placeCount = json.place_count;
      return json;
    });
  }

  function loadCells(cells, opts) {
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
    if (!wanted.length) {
      return Promise.resolve({ places: [], fromCache: true, source: "outdoor-preload" });
    }

    var keys = wanted.map(function (c) { return cellKey(c.x, c.y); });
    var local = {};
    keys.forEach(function (k) {
      if (memory[k] && isFresh(memory[k])) {
        local[k] = memory[k];
        stats.cacheHits++;
      }
    });
    var missingKeys = keys.filter(function (k) { return !local[k]; });
    var stale = {};

    return idbGetMany(missingKeys).then(function (fromDb) {
      Object.keys(fromDb).forEach(function (k) {
        memory[k] = fromDb[k];
        if (isFresh(fromDb[k])) {
          local[k] = fromDb[k];
          stats.cacheHits++;
        } else if (fromDb[k] && Array.isArray(fromDb[k].places)) {
          stale[k] = fromDb[k];
        }
      });
      var need = wanted.filter(function (c) { return !local[cellKey(c.x, c.y)]; });
      if (!need.length) {
        stats.lastSource = "outdoor-cache";
        return assemble(wanted, local, true);
      }
      var offline = typeof navigator !== "undefined" && navigator.onLine === false;
      if (offline) {
        need.forEach(function (c) {
          var k = cellKey(c.x, c.y);
          if (stale[k]) local[k] = stale[k];
        });
        stats.lastSource = "outdoor-cache";
        return assemble(wanted, local, true);
      }
      return fetchMissing(need, local, wanted, opts).catch(function (err) {
        if (opts.signal && opts.signal.aborted) throw err;
        need.forEach(function (c) {
          var k = cellKey(c.x, c.y);
          if (!local[k] && stale[k]) local[k] = stale[k];
        });
        var stillMissing = wanted.filter(function (c) { return !local[cellKey(c.x, c.y)]; });
        if (!stillMissing.length) {
          stats.lastSource = "outdoor-cache";
          return assemble(wanted, local, true);
        }
        throw err;
      });
    });
  }

  function fetchMissing(need, local, wanted, opts) {
    var i = 0;
    function next() {
      if (opts.signal && opts.signal.aborted) return Promise.reject(abortError());
      if (i >= need.length) {
        stats.lastSource = "outdoor-preload";
        return assemble(wanted, local, false);
      }
      var batch = need.slice(i, i + MAX_BATCH);
      i += MAX_BATCH;
      return fetchBatch(batch, opts.signal).then(function (json) {
        var writes = [];
        batch.forEach(function (c) {
          var k = cellKey(c.x, c.y);
          var payload = json.cells[k] || {};
          var rec = {
            key: k,
            x: c.x,
            y: c.y,
            places: Array.isArray(payload.places) ? payload.places : [],
            stored_at: Date.now(),
            fetched_at: payload.fetched_at || json.imported_at || null
          };
          local[k] = rec;
          writes.push(idbPut(rec));
        });
        if (opts.onProgress) opts.onProgress(assemble(wanted, local, false));
        return Promise.all(writes).then(next);
      });
    }
    return next();
  }

  function assemble(wanted, local, fromCache) {
    var places = [];
    wanted.forEach(function (c) {
      var rec = local[cellKey(c.x, c.y)];
      if (rec && Array.isArray(rec.places)) {
        for (var i = 0; i < rec.places.length; i++) places.push(rec.places[i]);
      }
    });
    return { places: places, fromCache: fromCache, source: "outdoor-preload" };
  }

  function isOutdoorPlace(el) {
    if (!el) return false;
    if (el.cat && OUTDOOR_CATS[el.cat]) return true;
    var t = el.tags || {};
    if (/^(camp_site|caravan_site|alpine_hut|wilderness_hut)$/.test(t.tourism || "")) return true;
    if (t.highway === "trailhead" || t.information === "trailhead") return true;
    if ((t.highway === "path" || t.highway === "footway") && t.name) return true;
    if (t.leisure === "offroad_park") return true;
    if (/^(hospital|clinic|police|fire_station|ranger_station)$/.test(t.amenity || "")) return true;
    if (/^(viewpoint|attraction|museum)$/.test(t.tourism || "")) return true;
    if (t.waterway === "waterfall") return true;
    if (/^(hot_spring|arch|cave_entrance|peak|volcano)$/.test(t.natural || "")) return true;
    if (/^(monument|memorial|ruins|mine|ghost_town|castle)$/.test(t.historic || "")) return true;
    return false;
  }

  function amenityPlaces(places) {
    return (places || []).filter(function (el) { return !isOutdoorPlace(el); });
  }

  window.TK_OUTDOOR_PLACES = {
    loadCells: loadCells,
    amenityPlaces: amenityPlaces,
    isOutdoorPlace: isOutdoorPlace,
    stats: stats
  };
})();
