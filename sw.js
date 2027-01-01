/* TK Adventure Co. service worker.
   Precaches the app shell with a versioned cache. Saved-area tiles live in a
   separate cache filled by the page. Scope follows this file's folder so the
   same worker works at /tk-adventures/ and at the custom-domain root. */
"use strict";

var CACHE_VERSION = "tk-shell-v26";
var SHELL_CACHE = CACHE_VERSION;
var TILE_CACHE = "tk-offline-tiles-v1";
var RUNTIME_CACHE = "tk-runtime-v1";

var SHELL_PATHS = [
  "./",
  "./index.html",
  "./404.html",
  "./privacy.html",
  "./terms.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./css/account.css",
  "./css/offline.css",
  "./css/legal.css",
  "./css/near-me.css",
  "./css/event-planner.css",
  "./css/private-camp-spots.css",
  "./css/map-controls.css",
  "./css/trip-builder.css",
  "./css/vehicle-difficulty-filters.css",
  "./js/config.js",
  "./js/auth.js",
  "./js/account.js",
  "./js/gpx-parser.js",
  "./js/map-cells.js",
  "./js/outdoor-places.js",
  "./js/custom-places.js",
  "./js/area-overlays.js",
  "./js/radio.js",
  "./js/ohv-parks.js",
  "./js/park-logos.js",
  "./js/restaurant-logos.js",
  "./js/repair-logos.js",
  "./js/boh-trails.js",
  "./js/trail-difficulty.js",
  "./js/status.js",
  "./js/item-modal.js",
  "./js/trail-ratings.js",
  "./js/club-events-overlay.js",
  "./js/map-engine.js",
  "./js/app.js",
  "./js/near-me.js",
  "./js/user-places.js",
  "./js/saved-areas.js",
  "./js/private-camp-spots.js",
  "./js/favorites.js",
  "./js/club-events.js",
  "./js/event-planner.js",
  "./js/master-admin.js",
  "./js/place-suggestions.js",
  "./js/master-premium.js",
  "./js/pwa.js",
  "./js/offline-areas.js",
  "./js/gpx-export.js",
  "./js/map-controls.js",
  "./js/trip-builder.js",
  "./js/vehicle-difficulty-filters.js",
  "./js/conditions-weather.js",
  "./css/conditions-weather.css",
  "./js/first-visit-tour.js",
  "./css/first-visit-tour.css",
  "./js/sunlight-mode.js",
  "./css/sunlight-mode.css",
  "./js/visitor-stats.js",
  "./assets/favicon.ico",
  "./assets/favicon-32.png",
  "./assets/apple-touch-icon.png",
  "./assets/tk-adventure-co-wordmark-white.png",
  "./assets/tk-adventure-co-wordmark-black.png",
  "./assets/og-tk-adventure-co.jpg",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/maskable-192.png",
  "./assets/icons/maskable-512.png",
  "./data/ohv-parks.json",
  "./data/park-logos.json",
  "./data/restaurant-logos.json",
  "./data/repair-logos.json",
  "./data/status.json",
  "./data/boh-trails.json",
  "./data/hidden-falls-trails.json",
  "./data/radio/meta.json",
  "./data/radio/nwr.json",
  "./samples/alpine-loop-sample.gpx"
];

var SHELL_REMOTE = [
  "https://unpkg.com/maplibre-gl@5.1.0/dist/maplibre-gl.css",
  "https://unpkg.com/maplibre-gl@5.1.0/dist/maplibre-gl.js",
  "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Outfit:wght@400;500;600;700&display=swap"
];

function scopeUrl(path) {
  return new URL(path, self.registration.scope).href;
}

function isShellRequest(url) {
  var scope = self.registration.scope;
  if (url.href.indexOf(scope) === 0) {
    var path = url.pathname.slice(new URL(scope).pathname.length);
    if (!path || path === "index.html" || path === "404.html" || path === "privacy.html" || path === "terms.html") return true;
    if (/^(css|js|assets|data|samples)\//.test(path)) return true;
    if (path === "manifest.webmanifest") return true;
  }
  return false;
}

function isOfflineTileHost(url) {
  return /(^|\.)tiles\.openfreemap\.org$/i.test(url.hostname) ||
    url.hostname === "basemap.nationalmap.gov";
}

function isOnlineOnlyHost(url) {
  return url.hostname === "tile.openstreetmap.org" ||
    url.hostname === "server.arcgisonline.com" ||
    url.hostname === "s3.amazonaws.com" ||
    /(^|\.)arcgisonline\.com$/i.test(url.hostname);
}

function isFontOrCdn(url) {
  return url.hostname === "unpkg.com" ||
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com";
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      var local = SHELL_PATHS.map(function (p) { return scopeUrl(p); });
      return cache.addAll(local).then(function () {
        return Promise.all(SHELL_REMOTE.map(function (href) {
          return fetch(href, { mode: "cors", credentials: "omit" }).then(function (res) {
            if (res && res.ok) return cache.put(href, res);
          }).catch(function () { /* CDN miss is retried at runtime */ });
        }));
      }).then(function () {
        return cache.match(scopeUrl("./")).then(function () {}) ;
      }).then(function () {
        return fetch(SHELL_REMOTE[2], { mode: "cors", credentials: "omit" }).then(function (res) {
          if (!res || !res.ok) return;
          return res.text().then(function (css) {
            cache.put(SHELL_REMOTE[2], new Response(css, { headers: { "Content-Type": "text/css" } }));
            var urls = css.match(/https:\/\/fonts\.gstatic\.com\/[^)\"']+/g) || [];
            return Promise.all(urls.map(function (fontUrl) {
              return fetch(fontUrl, { mode: "cors", credentials: "omit" }).then(function (fres) {
                if (fres && fres.ok) return cache.put(fontUrl, fres);
              }).catch(function () {});
            }));
          });
        }).catch(function () {});
      });
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key === SHELL_CACHE || key === TILE_CACHE || key === RUNTIME_CACHE) return null;
        if (key.indexOf("tk-shell-") === 0 || key.indexOf("tk-runtime-") === 0) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (data.type === "CACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      caches.open(TILE_CACHE).then(function (cache) {
        return Promise.all(data.urls.map(function (href) {
          return cache.match(href).then(function (hit) {
            if (hit) return;
            return fetch(href, { mode: "cors", credentials: "omit" }).then(function (res) {
              if (res && (res.ok || res.type === "opaque")) return cache.put(href, res);
            }).catch(function () {});
          });
        }));
      })
    );
  }
});

function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request, { ignoreSearch: false }).then(function (hit) {
      if (hit) return hit;
      return fetch(request).then(function (res) {
        if (res && res.ok) cache.put(request, res.clone());
        return res;
      });
    });
  });
}

function networkFirst(request, cacheName) {
  return fetch(request).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      caches.open(cacheName).then(function (cache) { cache.put(request, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(request).then(function (hit) {
      return hit || caches.match(scopeUrl("./index.html"));
    });
  });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req, SHELL_CACHE));
    return;
  }

  if (isOnlineOnlyHost(url)) {
    event.respondWith(fetch(req).catch(function () {
      return new Response("", { status: 504, statusText: "Online-only map layer" });
    }));
    return;
  }

  if (isOfflineTileHost(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(function (cache) {
        return cache.match(req).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) {
            return res;
          }).catch(function () {
            return new Response("", { status: 504, statusText: "Tile not saved offline" });
          });
        });
      })
    );
    return;
  }

  if (isFontOrCdn(url) || isShellRequest(url)) {
    event.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return cacheFirst(req, isShellRequest(url) ? SHELL_CACHE : RUNTIME_CACHE);
      }).catch(function () {
        return caches.match(req);
      })
    );
  }
});
