/* TK Adventure Co. — save a map area for offline trail use.
   Street tiles come from OpenFreeMap (offline downloads allowed within their
   published caps). Topo tiles come from USGS The National Map (public domain).
   Satellite, 3D terrain, and tile.openstreetmap.org stay online-only. */
(function () {
  "use strict";

  var DB_NAME = "tk_offline_areas_v1";
  var STORE = "areas";
  var TILE_CACHE = "tk-offline-tiles-v1";
  var STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
  var PLANET_URL = "https://tiles.openfreemap.org/planet";
  var USGS_TOPO = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}";
  var MAX_OFM_TILES = 3000;
  var MAX_OFM_BYTES = 50 * 1024 * 1024;
  var MAX_TOTAL_BYTES = 80 * 1024 * 1024;
  var MAX_ZOOM = 14;
  var MIN_ZOOM = 0;
  var CONCURRENCY = 4;
  var REFRESH_DAYS = 7;
  var MAX_AREAS = 8;
  var AVG_VECTOR = 18000;
  var AVG_TOPO = 22000;
  var AVG_NE = 80000;

  var areas = [];
  var dbPromise = null;
  var downloading = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function toast(msg) {
    var t = document.getElementById("toast");
    if (!t) { alert(msg); return; }
    t.hidden = false;
    t.textContent = msg;
    clearTimeout(toast._tid);
    toast._tid = setTimeout(function () { t.hidden = true; }, 4200);
  }

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
  }

  function formatDate(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (!isFinite(d.getTime())) d = new Date();
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function lon2tile(lon, z) {
    return Math.floor((lon + 180) / 360 * Math.pow(2, z));
  }
  function lat2tile(lat, z) {
    var r = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z));
  }

  function tilesForBounds(bounds, z0, z1) {
    var out = [];
    var max = Math.pow(2, z1);
    for (var z = z0; z <= z1; z++) {
      var n = Math.pow(2, z);
      var x0 = Math.max(0, lon2tile(bounds.west, z));
      var x1 = Math.min(n - 1, lon2tile(bounds.east, z));
      var y0 = Math.max(0, lat2tile(bounds.north, z));
      var y1 = Math.min(n - 1, lat2tile(bounds.south, z));
      if (x1 < x0) { var tx = x0; x0 = x1; x1 = tx; }
      if (y1 < y0) { var ty = y0; y0 = y1; y1 = ty; }
      for (var x = x0; x <= x1; x++) {
        for (var y = y0; y <= y1; y++) out.push({ z: z, x: x, y: y });
      }
    }
    return out;
  }

  function currentBounds() {
    var map = window.TK_APP && TK_APP.map;
    if (!map || !map.getBounds) return null;
    var b = map.getBounds();
    var padLon = Math.max(0.02, (b.getEast() - b.getWest()) * 0.08);
    var padLat = Math.max(0.02, (b.getNorth() - b.getSouth()) * 0.08);
    return {
      west: b.getWest() - padLon,
      south: b.getSouth() - padLat,
      east: b.getEast() + padLon,
      north: b.getNorth() + padLat
    };
  }

  function areaNameFromMap() {
    var map = window.TK_APP && TK_APP.map;
    var c = map && map.getCenter ? map.getCenter() : null;
    if (window.TK_APP && TK_APP.pointScan && TK_APP.pointScan()) {
      var p = TK_APP.pointScan();
      if (p && p.name) return String(p.name).slice(0, 80);
    }
    if (c) return ("Near " + c.lat.toFixed(2) + ", " + (c.lng != null ? c.lng : c.lon).toFixed(2));
    return "Saved area";
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      if (typeof indexedDB === "undefined") { resolve(null); return; }
      var req;
      try { req = indexedDB.open(DB_NAME, 1); }
      catch (e) { resolve(null); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
    });
    return dbPromise;
  }

  function idbAll() {
    return openDb().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(STORE, "readonly");
          var req = tx.objectStore(STORE).getAll();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { resolve([]); };
        } catch (e) { resolve([]); }
      });
    });
  }

  function idbPut(rec) {
    return openDb().then(function (db) {
      if (!db) return rec;
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(rec);
          tx.oncomplete = function () { resolve(rec); };
          tx.onerror = function () { reject(tx.error || new Error("Could not store offline area")); };
        } catch (e) { reject(e); }
      });
    });
  }

  function idbDelete(id) {
    return openDb().then(function (db) {
      if (!db) return;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).delete(id);
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
        } catch (e) { resolve(); }
      });
    });
  }

  function requestPersist() {
    if (navigator.storage && navigator.storage.persist) {
      return navigator.storage.persist().catch(function () { return false; });
    }
    return Promise.resolve(false);
  }

  function planDownload(bounds, maxZoom) {
    maxZoom = Math.max(8, Math.min(MAX_ZOOM, maxZoom || MAX_ZOOM));
    var vector = tilesForBounds(bounds, MIN_ZOOM, maxZoom);
    var ne = tilesForBounds(bounds, 0, 6);
    var topo = tilesForBounds(bounds, MIN_ZOOM, Math.min(maxZoom, 14));
    while ((vector.length + ne.length) > MAX_OFM_TILES && maxZoom > 10) {
      maxZoom -= 1;
      vector = tilesForBounds(bounds, MIN_ZOOM, maxZoom);
      topo = tilesForBounds(bounds, MIN_ZOOM, Math.min(maxZoom, 14));
    }
    var ofmTiles = vector.length + ne.length;
    var ofmBytes = vector.length * AVG_VECTOR + ne.length * AVG_NE;
    var topoBytes = topo.length * AVG_TOPO;
    return {
      bounds: bounds,
      maxZoom: maxZoom,
      vector: vector,
      ne: ne,
      topo: topo,
      ofmTiles: ofmTiles,
      ofmBytes: ofmBytes,
      topoBytes: topoBytes,
      estimateBytes: ofmBytes + topoBytes + 1.5 * 1024 * 1024,
      overCap: ofmTiles > MAX_OFM_TILES || ofmBytes > MAX_OFM_BYTES
    };
  }

  function fetchJson(url) {
    return fetch(url, { mode: "cors", credentials: "omit" }).then(function (r) {
      if (!r.ok) throw new Error("Could not load " + url);
      return r.json();
    });
  }

  function cachePut(cache, url, response) {
    return cache.put(url, response);
  }

  function downloadUrls(urls, onProgress) {
    var done = 0;
    var bytes = 0;
    var i = 0;
    var errors = 0;
    function next() {
      if (i >= urls.length) return Promise.resolve({ bytes: bytes, errors: errors, count: done });
      var batch = urls.slice(i, i + CONCURRENCY);
      i += CONCURRENCY;
      return Promise.all(batch.map(function (url) {
        return fetch(url, { mode: "cors", credentials: "omit" }).then(function (res) {
          if (!res.ok) { errors++; return null; }
          return res.arrayBuffer().then(function (buf) {
            bytes += buf.byteLength;
            done++;
            if (onProgress) onProgress({ done: done, total: urls.length, bytes: bytes });
            return caches.open(TILE_CACHE).then(function (cache) {
              return cachePut(cache, url, new Response(buf, {
                status: 200,
                headers: { "Content-Type": res.headers.get("Content-Type") || "application/octet-stream" }
              }));
            });
          });
        }).catch(function () { errors++; done++; if (onProgress) onProgress({ done: done, total: urls.length, bytes: bytes }); });
      })).then(function () {
        if (bytes > MAX_TOTAL_BYTES) throw new Error("This area is larger than the offline size cap. Zoom in and try again.");
        return next();
      });
    }
    return next();
  }

  function styleAssetUrls(tileTemplate) {
    var urls = [
      STYLE_URL,
      PLANET_URL,
      "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json",
      "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png",
      "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json",
      "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png"
    ];
    var fonts = ["Noto Sans Regular", "Noto Sans Bold", "Noto Sans Italic"];
    var ranges = ["0-255", "256-511", "512-767", "768-1023", "8192-8447"];
    fonts.forEach(function (font) {
      ranges.forEach(function (range) {
        urls.push("https://tiles.openfreemap.org/fonts/" + encodeURIComponent(font) + "/" + range + ".pbf");
      });
    });
    return urls;
  }

  function tileUrl(template, t) {
    return template.replace("{z}", t.z).replace("{x}", t.x).replace("{y}", t.y);
  }

  function cellsForBounds(bounds) {
    if (window.TK_MAP_CELLS && TK_MAP_CELLS.cellsForBounds) {
      return TK_MAP_CELLS.cellsForBounds(bounds, { pad: false, maxCells: 36 });
    }
    return [];
  }

  function radioTileKeys(bounds) {
    var TILE = 5;
    var keys = {};
    var la0 = Math.floor((bounds.south - 0.75) / TILE) * TILE;
    var la1 = Math.floor((bounds.north + 0.75) / TILE) * TILE;
    var lo0 = Math.floor((bounds.west - 1.2) / TILE) * TILE;
    var lo1 = Math.floor((bounds.east + 1.2) / TILE) * TILE;
    for (var la = la0; la <= la1; la += TILE) {
      for (var lo = lo0; lo <= lo1; lo += TILE) keys[la + "_" + lo] = true;
    }
    return Object.keys(keys);
  }

  function cacheLocalData(bounds) {
    var urls = [
      "./data/ohv-parks.json",
      "./data/park-logos.json",
      "./data/restaurant-logos.json",
      "./data/repair-logos.json",
      "./data/status.json",
      "./data/boh-trails.json",
      "./data/radio/meta.json",
      "./data/radio/nwr.json"
    ];
    radioTileKeys(bounds).forEach(function (k) {
      urls.push("./data/radio/rep/" + k + ".json");
    });
    return caches.open(TILE_CACHE).then(function (cache) {
      return Promise.all(urls.map(function (u) {
        var abs = new URL(u, location.href).href;
        return fetch(abs).then(function (res) {
          if (res && res.ok) return cache.put(abs, res);
        }).catch(function () {});
      }));
    });
  }

  function cacheParkLogos(bounds) {
    if (!window.TK_OHV || !TK_OHV.loadAll || !window.TK_PARK_LOGOS) return Promise.resolve();
    return TK_OHV.loadAll().then(function (parks) {
      var jobs = [];
      (parks || []).forEach(function (p) {
        if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return;
        if (p.lat < bounds.south || p.lat > bounds.north || p.lon < bounds.west || p.lon > bounds.east) return;
        var url = TK_PARK_LOGOS.logoUrl ? TK_PARK_LOGOS.logoUrl(p) : "";
        if (!url) return;
        jobs.push(new URL(url, location.href).href);
      });
      return caches.open(TILE_CACHE).then(function (cache) {
        return Promise.all(jobs.slice(0, 40).map(function (href) {
          return fetch(href).then(function (res) {
            if (res && res.ok) return cache.put(href, res);
          }).catch(function () {});
        }));
      });
    }).catch(function () {});
  }

  function loadOverlayData(bounds) {
    var cells = cellsForBounds(bounds);
    var jobs = [];
    if (window.TK_OUTDOOR_PLACES && cells.length) {
      jobs.push(TK_OUTDOOR_PLACES.loadCells(cells, {}));
    }
    if (window.TK_MAP_CELLS && cells.length) {
      jobs.push(TK_MAP_CELLS.loadCells(cells, { force: true, prefetch: false }));
    }
    if (window.TK_CUSTOM_PLACES && TK_CUSTOM_PLACES.loadForCells && cells.length) {
      jobs.push(TK_CUSTOM_PLACES.loadForCells(cells, {}).catch(function () { return []; }));
    }
    return Promise.all(jobs).then(function () { return cells; });
  }

  function snapshotPlaces() {
    if (window.TK_APP && TK_APP.getVisiblePlaces) {
      return (TK_APP.getAllPlaces ? TK_APP.getAllPlaces() : TK_APP.getVisiblePlaces()).map(function (p) {
        return {
          id: p.id, name: p.name, category: p.category, subtype: p.subtype,
          lat: p.lat, lon: p.lon, address: p.address, phone: p.phone, website: p.website,
          poiKind: p.poiKind, campKind: p.campKind, ohvKind: p.ohvKind, mustseeKind: p.mustseeKind,
          difficulty: p.difficulty, difficultyLabel: p.difficultyLabel, description: p.description
        };
      });
    }
    return [];
  }

  function saveArea(opts) {
    opts = opts || {};
    if (downloading) return Promise.reject(new Error("A download is already running."));
    var bounds = opts.bounds || currentBounds();
    if (!bounds) return Promise.reject(new Error("Open the live map and zoom into an area first."));
    var plan = planDownload(bounds, opts.maxZoom || MAX_ZOOM);
    if (plan.overCap) {
      return Promise.reject(new Error("This view is too large for one offline download. Zoom in so the Street tiles stay under 3,000 tiles and 50 MB."));
    }
    downloading = true;
    var name = opts.name || areaNameFromMap();
    var id = opts.id || ("off-" + Date.now().toString(36));
    var progress = opts.onProgress || function () {};

    return requestPersist().then(function () {
      progress({ phase: "style", done: 0, total: 1, bytes: 0 });
      return fetchJson(PLANET_URL);
    }).then(function (tilejson) {
      var template = (tilejson.tiles && tilejson.tiles[0]) || "";
      if (!template) throw new Error("OpenFreeMap tile list is unavailable.");
      var urls = styleAssetUrls(template);
      plan.vector.forEach(function (t) { urls.push(tileUrl(template, t)); });
      plan.ne.forEach(function (t) {
        urls.push("https://tiles.openfreemap.org/natural_earth/ne2sr/" + t.z + "/" + t.x + "/" + t.y + ".png");
      });
      plan.topo.forEach(function (t) { urls.push(tileUrl(USGS_TOPO, t)); });
      progress({ phase: "tiles", done: 0, total: urls.length, bytes: 0 });
      return downloadUrls(urls, function (p) {
        progress({ phase: "tiles", done: p.done, total: p.total, bytes: p.bytes });
      }).then(function (dl) {
        progress({ phase: "overlays", done: 0, total: 1, bytes: dl.bytes });
        return loadOverlayData(bounds).then(function () {
          return cacheLocalData(bounds);
        }).then(function () {
          return cacheParkLogos(bounds);
        }).then(function () {
          var rec = {
            id: id,
            name: name,
            savedAreaId: opts.savedAreaId || null,
            bounds: bounds,
            maxZoom: plan.maxZoom,
            savedAt: new Date().toISOString(),
            bytes: dl.bytes,
            tileCount: plan.ofmTiles + plan.topo.length,
            ofmTiles: plan.ofmTiles,
            places: snapshotPlaces(),
            campSpots: (window.TK_CAMP_SPOTS && TK_CAMP_SPOTS.snapshot) ? TK_CAMP_SPOTS.snapshot() : [],
            street: true,
            topo: true,
            satellite: false,
            terrain3d: false
          };
          return idbPut(rec).then(function () {
            return loadList().then(function () { return rec; });
          });
        });
      });
    }).then(function (rec) {
      downloading = false;
      updateBadge();
      return rec;
    }, function (err) {
      downloading = false;
      throw err;
    });
  }

  function loadList() {
    return idbAll().then(function (rows) {
      areas = (rows || []).slice().sort(function (a, b) {
        return String(b.savedAt || "").localeCompare(String(a.savedAt || ""));
      });
      paintSavedList();
      updateBadge();
      return areas.slice();
    });
  }

  function findCovering(lat, lon) {
    for (var i = 0; i < areas.length; i++) {
      var b = areas[i].bounds;
      if (!b) continue;
      if (lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east) return areas[i];
    }
    return null;
  }

  function coveringCurrentView() {
    var map = window.TK_APP && TK_APP.map;
    if (!map || !map.getCenter) return null;
    var c = map.getCenter();
    return findCovering(c.lat, c.lng != null ? c.lng : c.lon);
  }

  function deleteArea(id) {
    var rec = areas.filter(function (a) { return a.id === id; })[0];
    return idbDelete(id).then(function () {
      return loadList();
    }).then(function () {
      if (!areas.length) {
        return caches.delete(TILE_CACHE);
      }
      return rec;
    });
  }

  function refreshStale() {
    if (!navigator.onLine) return Promise.resolve();
    var cutoff = Date.now() - REFRESH_DAYS * 24 * 60 * 60 * 1000;
    var stale = areas.filter(function (a) {
      var t = Date.parse(a.savedAt);
      return isFinite(t) && t < cutoff;
    });
    if (!stale.length) return Promise.resolve();
    var chain = Promise.resolve();
    stale.forEach(function (a) {
      chain = chain.then(function () {
        return saveArea({ id: a.id, name: a.name, bounds: a.bounds, maxZoom: a.maxZoom, savedAreaId: a.savedAreaId });
      }).catch(function () {});
    });
    return chain;
  }

  function updateBadge() {
    var badge = document.getElementById("offline-badge");
    if (!badge) return;
    var rec = coveringCurrentView();
    var offline = !navigator.onLine;
    if (offline && rec) {
      badge.hidden = false;
      badge.textContent = "Offline - saved " + formatDate(rec.savedAt);
      badge.setAttribute("data-state", "offline");
    } else if (offline) {
      badge.hidden = false;
      badge.textContent = "Offline - this view is not saved";
      badge.setAttribute("data-state", "missing");
    } else if (rec) {
      badge.hidden = false;
      badge.textContent = "Saved offline · " + formatDate(rec.savedAt);
      badge.setAttribute("data-state", "saved");
    } else {
      badge.hidden = true;
    }
    document.body.classList.toggle("is-offline", offline);
  }

  function closeDialog() {
    var d = document.getElementById("offline-dialog");
    if (d) d.remove();
  }

  function openSaveDialog(opts) {
    opts = opts || {};
    closeDialog();
    var bounds = opts.bounds || currentBounds();
    if (!bounds) { toast("Open the live map first."); return; }
    var plan = planDownload(bounds, MAX_ZOOM);
    var wrap = el("div", "offline-dialog");
    wrap.id = "offline-dialog";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "offline-dialog-title");
    var card = el("div", "offline-dialog-card");
    wrap.appendChild(card);
    var title = el("h2", "", opts.refresh ? "Refresh offline area" : "Save for offline");
    title.id = "offline-dialog-title";
    card.appendChild(title);
    var nameLab = el("label", "", "Area name");
    var nameIn = el("input", "offline-name");
    nameIn.type = "text";
    nameIn.maxLength = 80;
    nameIn.value = opts.name || areaNameFromMap();
    nameLab.appendChild(nameIn);
    card.appendChild(nameLab);
    var estimate = el("p", "offline-estimate");
    estimate.id = "offline-estimate";
    estimate.textContent = plan.overCap
      ? "This view is too large. Zoom in so Street tiles stay under 3,000 tiles and 50 MB."
      : ("About " + formatBytes(plan.estimateBytes) + " · " + plan.ofmTiles + " Street tiles through zoom " + plan.maxZoom + " · Topo included · Satellite and 3D stay online-only.");
    card.appendChild(estimate);
    card.appendChild(el("p", "offline-note", "Street uses OpenFreeMap vector tiles. Topo uses USGS public-domain tiles. OpenStreetMap.org raster tiles are never bulk-downloaded. Installing the app helps keep this data from being cleared after about 7 days of non-use in Safari."));
    var prog = el("div", "offline-progress");
    prog.hidden = true;
    var bar = el("div", "offline-progress-bar");
    var fill = el("div", "offline-progress-fill");
    bar.appendChild(fill);
    var progText = el("p", "offline-progress-text", "");
    prog.appendChild(bar);
    prog.appendChild(progText);
    card.appendChild(prog);
    var status = el("p", "offline-status");
    status.setAttribute("role", "status");
    card.appendChild(status);
    var btns = el("div", "offline-dialog-btns");
    var cancel = el("button", "btn alt sm", "Cancel");
    cancel.type = "button";
    var go = el("button", "btn sm gold", opts.refresh ? "Refresh download" : "Download area");
    go.type = "button";
    go.id = "btn-offline-download";
    go.disabled = !!plan.overCap;
    btns.appendChild(cancel);
    btns.appendChild(go);
    card.appendChild(btns);
    document.body.appendChild(wrap);
    cancel.addEventListener("click", closeDialog);
    wrap.addEventListener("mousedown", function (e) { if (e.target === wrap && !downloading) closeDialog(); });
    go.addEventListener("click", function () {
      go.disabled = true;
      cancel.disabled = true;
      prog.hidden = false;
      saveArea({
        id: opts.id,
        name: nameIn.value.trim() || areaNameFromMap(),
        bounds: bounds,
        savedAreaId: opts.savedAreaId,
        onProgress: function (p) {
          var pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
          fill.style.width = pct + "%";
          progText.textContent = (p.phase === "overlays" ? "Saving places and trails… " : "Downloading map tiles… ") +
            p.done + " / " + p.total + " · " + formatBytes(p.bytes);
        }
      }).then(function (rec) {
        status.textContent = "Saved " + rec.name + " (" + formatBytes(rec.bytes) + ").";
        toast("Saved " + rec.name + " for offline use.");
        setTimeout(closeDialog, 700);
      }).catch(function (e) {
        go.disabled = false;
        cancel.disabled = false;
        status.textContent = e.message || "Could not save this area.";
        status.className = "offline-status err";
      });
    });
  }

  function paintSavedList() {
    var host = document.getElementById("offline-saved-list");
    if (!host) return;
    host.textContent = "";
    if (!areas.length) {
      host.appendChild(el("p", "offline-empty", "No areas saved for offline yet."));
      return;
    }
    areas.forEach(function (a) {
      var row = el("div", "offline-saved-row");
      var meta = el("div", "offline-saved-meta");
      meta.appendChild(el("b", "", a.name));
      meta.appendChild(el("span", "", formatDate(a.savedAt) + " · " + formatBytes(a.bytes) + " · z" + a.maxZoom));
      row.appendChild(meta);
      var tools = el("div", "offline-saved-tools");
      var open = el("button", "btn alt sm", "Show");
      open.type = "button";
      open.addEventListener("click", function () {
        var map = window.TK_APP && TK_APP.map;
        if (map && a.bounds) {
          map.fitBounds([[a.bounds.west, a.bounds.south], [a.bounds.east, a.bounds.north]], { padding: 40, duration: 500 });
        }
      });
      var refresh = el("button", "btn alt sm", "Refresh");
      refresh.type = "button";
      refresh.addEventListener("click", function () {
        openSaveDialog({ id: a.id, name: a.name, bounds: a.bounds, refresh: true, savedAreaId: a.savedAreaId });
      });
      var del = el("button", "btn alt sm danger", "Delete");
      del.type = "button";
      del.addEventListener("click", function () {
        if (!confirm("Delete the offline copy of " + a.name + "?")) return;
        deleteArea(a.id);
      });
      tools.appendChild(open);
      tools.appendChild(refresh);
      tools.appendChild(del);
      row.appendChild(tools);
      host.appendChild(row);
    });
  }

  function ensureUi() {
    if (document.getElementById("offline-actions")) return;
    var stage = document.querySelector(".map-stage");
    if (!stage) return;
    var bar = el("div", "offline-actions");
    bar.id = "offline-actions";
    var save = el("button", "btn sm gold", "Save for offline");
    save.type = "button";
    save.id = "btn-save-offline";
    save.addEventListener("click", function () { openSaveDialog(); });
    var exp = el("button", "btn sm", "Export pins (GPX)");
    exp.type = "button";
    exp.id = "btn-export-gpx";
    exp.addEventListener("click", function () {
      if (window.TK_GPX_EXPORT) TK_GPX_EXPORT.openDialog();
    });
    var manage = el("button", "btn alt sm", "Offline areas");
    manage.type = "button";
    manage.id = "btn-offline-areas";
    manage.addEventListener("click", function () {
      var panel = document.getElementById("offline-saved-panel");
      if (panel) panel.hidden = !panel.hidden;
    });
    bar.appendChild(save);
    bar.appendChild(exp);
    bar.appendChild(manage);
    stage.appendChild(bar);

    var badge = el("div", "offline-badge");
    badge.id = "offline-badge";
    badge.hidden = true;
    badge.setAttribute("role", "status");
    stage.appendChild(badge);

    var panel = el("div", "offline-saved-panel");
    panel.id = "offline-saved-panel";
    panel.hidden = true;
    panel.appendChild(el("h3", "", "Saved offline areas"));
    var list = el("div", "");
    list.id = "offline-saved-list";
    panel.appendChild(list);
    stage.appendChild(panel);

    var note = el("p", "offline-basemap-note", "Satellite and 3D need a connection. Street and Topo work offline after you save an area.");
    note.id = "offline-basemap-note";
    stage.appendChild(note);
  }

  function guardOnlineOnlyBasemaps() {
    document.querySelectorAll(".bm-btn[data-basemap='satellite'], #btn-3d-toggle").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        if (navigator.onLine) return;
        e.preventDefault();
        e.stopPropagation();
        toast("Satellite and 3D need a network connection. Street and Topo work offline.");
      }, true);
    });
  }

  function hookSavedAreaTools() {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("[data-offline-area]");
      if (!btn) return;
      var id = btn.getAttribute("data-offline-area");
      var name = btn.getAttribute("data-offline-name") || "Saved area";
      var lat = Number(btn.getAttribute("data-lat"));
      var lon = Number(btn.getAttribute("data-lon"));
      if (window.TK_APP && TK_APP.showSavedArea) {
        TK_APP.showSavedArea({ lat: lat, lon: lon, name: name }, []);
      }
      setTimeout(function () {
        openSaveDialog({ name: name, savedAreaId: id });
      }, 700);
    });
  }

  function start() {
    ensureUi();
    guardOnlineOnlyBasemaps();
    hookSavedAreaTools();
    loadList().then(function () {
      updateBadge();
      refreshStale();
    });
    window.addEventListener("online", updateBadge);
    window.addEventListener("offline", function () {
      updateBadge();
      if (window.TK_APP && TK_APP.getBasemap && TK_APP.getBasemap() === "satellite") {
        TK_APP.setBasemap("street");
      }
      if (window.TK_APP && TK_APP.is3D && TK_APP.is3D()) TK_APP.set3D(false);
    });
    var map = window.TK_APP && TK_APP.map;
    if (map && map.on) map.on("moveend", updateBadge);
  }

  window.TK_OFFLINE = {
    list: function () { return areas.slice(); },
    save: saveArea,
    remove: deleteArea,
    openSaveDialog: openSaveDialog,
    coveringCurrentView: coveringCurrentView,
    formatDate: formatDate,
    formatBytes: formatBytes,
    planDownload: planDownload,
    refreshStale: refreshStale,
    MAX_OFM_TILES: MAX_OFM_TILES,
    MAX_OFM_BYTES: MAX_OFM_BYTES,
    REFRESH_DAYS: REFRESH_DAYS
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
