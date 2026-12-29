/* TK Adventure Co. — MapLibre GL JS v5 Map Engine (Vector Street, USGS Topo, Esri Satellite, 3D Terrain, Native GeoJSON Clustering) */
(function () {
  "use strict";

  var OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
  var OPENFREEMAP_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

  var TERRAIN_SOURCE_ID = "tk-terrain-dem";
  var HILLSHADE_LAYER_ID = "tk-terrain-hillshade";
  var TRAILS_SOURCE_ID = "tk-trails";
  var TRAILS_LAYER_ID = "tk-trails-line";
  var OHV_TRAILS_SOURCE_ID = "tk-ohv-trails";
  var OHV_TRAILS_LAYER_ID = "tk-ohv-trails-line";
  var GPX_SOURCE_ID = "tk-gpx-lines";
  var GPX_CASING_ID = "tk-gpx-casing";
  var GPX_STROKE_ID = "tk-gpx-stroke";
  var SELECTED_SOURCE_ID = "tk-selected-point";
  var SELECTED_LAYER_ID = "tk-selected-ring";

  function emptyFC() {
    return { type: "FeatureCollection", features: [] };
  }

  function svgToWhiteIcon(svg) {
    return String(svg || "")
      .replace(/currentColor/g, "#ffffff")
      .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" ');
  }

  function rasterizePin(color, iconSvg) {
    var size = 64;
    var canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 28, 0, Math.PI * 2);
    ctx.fillStyle = color || "#334155";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        ctx.drawImage(img, 16, 16, 32, 32);
        resolve(ctx.getImageData(0, 0, size, size));
      };
      img.onerror = function () {
        resolve(ctx.getImageData(0, 0, size, size));
      };
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgToWhiteIcon(iconSvg));
    });
  }

  function osmFallbackStyle() {
    return {
      version: 8,
      name: "OSM Street Fallback",
      glyphs: OPENFREEMAP_GLYPHS,
      sources: {
        "osm-raster": {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          maxzoom: 19,
          attribution: "&copy; OpenStreetMap contributors"
        }
      },
      layers: [
        { id: "osm-raster-layer", type: "raster", source: "osm-raster" }
      ]
    };
  }

  function topoStyle() {
    return {
      version: 8,
      name: "USGS National Map Topo",
      glyphs: OPENFREEMAP_GLYPHS,
      sources: {
        "usgs-topo": {
          type: "raster",
          tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          maxzoom: 16,
          attribution: "USGS The National Map"
        }
      },
      layers: [
        { id: "usgs-topo-layer", type: "raster", source: "usgs-topo" }
      ]
    };
  }

  function satelliteStyle() {
    return {
      version: 8,
      name: "Esri World Imagery",
      glyphs: OPENFREEMAP_GLYPHS,
      sources: {
        "esri-imagery": {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          maxzoom: 18,
          attribution: "Tiles &copy; Esri"
        },
        "esri-labels": {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          maxzoom: 18
        }
      },
      layers: [
        { id: "esri-imagery-layer", type: "raster", source: "esri-imagery" },
        { id: "esri-labels-layer", type: "raster", source: "esri-labels", paint: { "raster-opacity": 0.92 } }
      ]
    };
  }

  function styleForBasemap(key, useFallbackStreet) {
    if (key === "topo") return topoStyle();
    if (key === "satellite") return satelliteStyle();
    return useFallbackStreet ? osmFallbackStyle() : OPENFREEMAP_STYLE;
  }

  function create(opts) {
    opts = opts || {};
    var categories = opts.categories || [];
    var geoCategories = categories.filter(function (c) { return c.id !== "club"; });
    var iconKinds = opts.iconKinds || {};
    var iconsReady = false;
    var iconWaiters = [];
    var onSelectPlace = opts.onSelectPlace || function () {};
    var onHoverPlace = opts.onHoverPlace || function () {};

    var activeBasemap = "street";
    var streetFallbackUsed = false;
    var styleReady = false;
    var terrain3D = false;

    var catData = {};
    var overlayVis = {};
    categories.forEach(function (c) {
      catData[c.id] = emptyFC();
      overlayVis[c.id] = true;
    });
    var trailsData = emptyFC();
    var ohvTrailsData = emptyFC();
    var gpxData = emptyFC();
    var selectedData = emptyFC();

    var gpxMarkers = [];
    var clubMarkers = {}; // id -> { marker, el, place }

    var initialCenter = opts.center || [-106.8, 38.5]; // [lon, lat]
    var initialZoom = typeof opts.zoom === "number" ? opts.zoom : 5.5;

    var map = new maplibregl.Map({
      container: opts.container || "map",
      style: styleForBasemap("street", false),
      center: initialCenter,
      zoom: initialZoom,
      pitch: 0,
      bearing: 0,
      maxPitch: 75,
      attributionControl: { compact: true }
    });

    map.addControl(new maplibregl.NavigationControl({
      visualizePitch: true,
      showCompass: true,
      showZoom: true
    }), "top-left");

    /* Compatibility helpers on the MapLibre Map instance so existing callers
       (favorites.js, user-places.js, club-events.js) work seamlessly while
       window.TK_APP.map remains a true maplibregl.Map instance. */
    map.invalidateSize = function () {
      map.resize();
      return map;
    };
    map.closePopup = function () {
      return map;
    };
    map.setView = function (latlng, zoom, viewOpts) {
      if (!latlng) return map;
      var lat = Array.isArray(latlng) ? Number(latlng[0]) : Number(latlng.lat);
      var lon = Array.isArray(latlng) ? Number(latlng[1]) : Number(latlng.lng != null ? latlng.lng : latlng.lon);
      if (!isFinite(lat) || !isFinite(lon)) return map;
      var z = typeof zoom === "number" && isFinite(zoom) ? zoom : map.getZoom();
      var animate = viewOpts && viewOpts.animate === true;
      if (animate) {
        map.easeTo({ center: [lon, lat], zoom: z, duration: 480 });
      } else {
        map.jumpTo({ center: [lon, lat], zoom: z });
      }
      return map;
    };
    map.containerPointToLatLng = function (pt) {
      var ll = map.unproject(pt);
      return { lat: ll.lat, lng: ll.lng };
    };

    function isPickMode() {
      var el = map.getContainer();
      if (!el) return false;
      return el.classList.contains("drop-cursor") || el.style.cursor === "crosshair";
    }

    function firstSymbolLayerId() {
      var st = map.getStyle();
      if (!st || !Array.isArray(st.layers)) return undefined;
      for (var i = 0; i < st.layers.length; i++) {
        if (st.layers[i].type === "symbol") return st.layers[i].id;
      }
      return undefined;
    }

    function applyTerrainToStyle() {
      if (!map.isStyleLoaded() && !styleReady) return;
      try {
        if (terrain3D) {
          if (!map.getSource(TERRAIN_SOURCE_ID)) {
            map.addSource(TERRAIN_SOURCE_ID, {
              type: "raster-dem",
              tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
              encoding: "terrarium",
              tileSize: 256,
              maxzoom: 15,
              attribution: "Elevation &copy; Mapzen / AWS"
            });
          }
          if ((activeBasemap === "topo" || activeBasemap === "street") && !map.getLayer(HILLSHADE_LAYER_ID)) {
            var beforeId = activeBasemap === "street" ? firstSymbolLayerId() : undefined;
            map.addLayer({
              id: HILLSHADE_LAYER_ID,
              type: "hillshade",
              source: TERRAIN_SOURCE_ID,
              paint: {
                "hillshade-exaggeration": activeBasemap === "topo" ? 0.32 : 0.28,
                "hillshade-shadow-color": "#1e293b",
                "hillshade-highlight-color": "#ffffff",
                "hillshade-accent-color": "#334155"
              }
            }, beforeId);
          }
          map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: 1.45 });
        } else {
          if (map.getTerrain()) map.setTerrain(null);
          if (map.getLayer(HILLSHADE_LAYER_ID)) map.removeLayer(HILLSHADE_LAYER_ID);
        }
      } catch (e) {
        console.warn("Terrain toggle error:", e);
      }
    }

    function ensureOverlaySourcesAndLayers() {
      // 1. Hiking trail dashed lines
      if (!map.getSource(TRAILS_SOURCE_ID)) {
        map.addSource(TRAILS_SOURCE_ID, { type: "geojson", data: trailsData });
      } else {
        map.getSource(TRAILS_SOURCE_ID).setData(trailsData);
      }
      if (!map.getLayer(TRAILS_LAYER_ID)) {
        map.addLayer({
          id: TRAILS_LAYER_ID,
          type: "line",
          source: TRAILS_SOURCE_ID,
          layout: {
            "line-join": "round",
            "line-cap": "round",
            "visibility": overlayVis.hiking ? "visible" : "none"
          },
          paint: {
            "line-color": "#d97706",
            "line-width": 3,
            "line-opacity": 0.85,
            "line-dasharray": [2, 1.6]
          }
        });
      }

      if (!map.getSource(OHV_TRAILS_SOURCE_ID)) {
        map.addSource(OHV_TRAILS_SOURCE_ID, { type: "geojson", data: ohvTrailsData });
      } else {
        map.getSource(OHV_TRAILS_SOURCE_ID).setData(ohvTrailsData);
      }
      if (!map.getLayer(OHV_TRAILS_LAYER_ID)) {
        map.addLayer({
          id: OHV_TRAILS_LAYER_ID,
          type: "line",
          source: OHV_TRAILS_SOURCE_ID,
          layout: {
            "line-join": "round",
            "line-cap": "round",
            "visibility": overlayVis.ohv === false ? "none" : "visible"
          },
          paint: {
            "line-color": [
              "match", ["get", "level"],
              1, "#16a34a",
              2, "#2563eb",
              3, "#2563eb",
              4, "#111827",
              5, "#111827",
              "#9a3412"
            ],
            "line-width": 3.2,
            "line-opacity": 0.9
          }
        });
      }

      // 2. GPX route casing + red stroke
      if (!map.getSource(GPX_SOURCE_ID)) {
        map.addSource(GPX_SOURCE_ID, { type: "geojson", data: gpxData });
      } else {
        map.getSource(GPX_SOURCE_ID).setData(gpxData);
      }
      if (!map.getLayer(GPX_CASING_ID)) {
        map.addLayer({
          id: GPX_CASING_ID,
          type: "line",
          source: GPX_SOURCE_ID,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.92 }
        });
      }
      if (!map.getLayer(GPX_STROKE_ID)) {
        map.addLayer({
          id: GPX_STROKE_ID,
          type: "line",
          source: GPX_SOURCE_ID,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#c8102e", "line-width": 4, "line-opacity": 0.98 }
        });
      }

      // 3. Clustered GeoJSON overlay sources & layers (8 non-club categories)
      geoCategories.forEach(function (cat) {
        var srcId = "tk-src-" + cat.id;
        var bgId = "tk-cluster-bg-" + cat.id;
        var lblId = "tk-cluster-lbl-" + cat.id;
        var ptId = "tk-point-" + cat.id;
        var vis = overlayVis[cat.id] ? "visible" : "none";

        if (!map.getSource(srcId)) {
          map.addSource(srcId, {
            type: "geojson",
            data: catData[cat.id] || emptyFC(),
            cluster: true,
            clusterMaxZoom: 11,
            clusterRadius: cat.id === "ohv" ? 50 : 46
          });
        } else {
          map.getSource(srcId).setData(catData[cat.id] || emptyFC());
        }

        if (!map.getLayer(bgId)) {
          map.addLayer({
            id: bgId,
            type: "circle",
            source: srcId,
            filter: ["has", "point_count"],
            layout: { visibility: vis },
            paint: {
              "circle-color": cat.color,
              "circle-radius": ["step", ["get", "point_count"], 17, 50, 21],
              "circle-stroke-width": 2.5,
              "circle-stroke-color": "#ffffff",
              "circle-pitch-alignment": "viewport"
            }
          });
        }

        if (!map.getLayer(lblId)) {
          map.addLayer({
            id: lblId,
            type: "symbol",
            source: srcId,
            filter: ["has", "point_count"],
            layout: {
              visibility: vis,
              "text-field": ["get", "point_count_abbreviated"],
              "text-font": ["Noto Sans Bold"],
              "text-size": ["step", ["get", "point_count"], 12, 50, 13],
              "text-allow-overlap": true
            },
            paint: {
              "text-color": "#ffffff"
            }
          });
        }

        if (!map.getLayer(ptId)) {
          map.addLayer({
            id: ptId,
            type: "symbol",
            source: srcId,
            filter: ["!", ["has", "point_count"]],
            layout: {
              visibility: vis,
              "icon-image": ["coalesce", ["get", "icon"], cat.id],
              "icon-size": 0.72,
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
              "icon-anchor": "center",
              "icon-pitch-alignment": "viewport"
            }
          });
        }
      });

      // 4. Selected-point highlight ring
      if (!map.getSource(SELECTED_SOURCE_ID)) {
        map.addSource(SELECTED_SOURCE_ID, { type: "geojson", data: selectedData });
      } else {
        map.getSource(SELECTED_SOURCE_ID).setData(selectedData);
      }
      if (!map.getLayer(SELECTED_LAYER_ID)) {
        map.addLayer({
          id: SELECTED_LAYER_ID,
          type: "circle",
          source: SELECTED_SOURCE_ID,
          paint: {
            "circle-color": "rgba(0,0,0,0)",
            "circle-opacity": 0,
            "circle-radius": 16.5,
            "circle-stroke-width": 3.2,
            "circle-stroke-color": "#c8102e",
            "circle-pitch-alignment": "viewport"
          }
        });
      }
    }

    function collectIconJobs() {
      var jobs = [];
      var seen = {};
      function add(id, color, icon) {
        if (!id || seen[id] || !icon) return;
        seen[id] = true;
        jobs.push({ id: id, color: color, icon: icon });
      }
      geoCategories.forEach(function (cat) {
        add(cat.id, cat.color, cat.icon);
      });
      Object.keys(iconKinds).forEach(function (id) {
        var kind = iconKinds[id] || {};
        add(id, kind.color, kind.icon);
      });
      return jobs;
    }

    function ensureMapIcons() {
      if (iconsReady) return Promise.resolve();
      var jobs = collectIconJobs();
      return Promise.all(jobs.map(function (job) {
        if (map.hasImage(job.id)) return Promise.resolve();
        return rasterizePin(job.color, job.icon).then(function (image) {
          if (!map.hasImage(job.id)) map.addImage(job.id, image, { pixelRatio: 2 });
        });
      })).then(function () {
        iconsReady = true;
        var waiters = iconWaiters.slice();
        iconWaiters = [];
        waiters.forEach(function (fn) { fn(); });
      });
    }

    function rehydrateStyle() {
      iconsReady = false;
      ensureMapIcons().then(function () {
        styleReady = true;
        applyTerrainToStyle();
        ensureOverlaySourcesAndLayers();
      }).catch(function (err) {
        console.warn("Map icon load error:", err);
        styleReady = true;
        applyTerrainToStyle();
        ensureOverlaySourcesAndLayers();
      });
    }

    map.on("style.load", rehydrateStyle);

    // Fallback to OSM raster if OpenFreeMap vector style fails before initial load
    map.on("error", function (e) {
      if (!styleReady && activeBasemap === "street" && !streetFallbackUsed) {
        var msg = e && e.error && String(e.error.message || e.error);
        if (msg && /openfreemap|Failed to fetch|NetworkError/i.test(msg)) {
          // OSM.org raster tiles forbid offline prefetch; keep the fallback online-only.
          if (typeof navigator !== "undefined" && navigator.onLine === false) return;
          streetFallbackUsed = true;
          map.setStyle(osmFallbackStyle(), { diff: false });
        }
      }
    });

    // Register layer click/hover listeners ONCE (MapLibre retains them across setStyle)
    geoCategories.forEach(function (cat) {
      var srcId = "tk-src-" + cat.id;
      var bgId = "tk-cluster-bg-" + cat.id;
      var ptId = "tk-point-" + cat.id;

      map.on("click", bgId, function (e) {
        if (isPickMode()) return;
        var feat = e.features && e.features[0];
        if (!feat) return;
        var clusterId = feat.properties && feat.properties.cluster_id;
        var src = map.getSource(srcId);
        if (!src || clusterId == null) return;
        var p = src.getClusterExpansionZoom(clusterId);
        if (p && typeof p.then === "function") {
          p.then(function (zoom) {
            map.easeTo({
              center: feat.geometry.coordinates,
              zoom: Math.min(Number(zoom) + 0.5, 16),
              duration: 420
            });
          }).catch(function () {});
        }
      });

      map.on("click", ptId, function (e) {
        if (isPickMode()) return;
        var feat = e.features && e.features[0];
        if (!feat || !feat.properties || !feat.properties.id) return;
        onSelectPlace(feat.properties.id);
      });

      map.on("mouseenter", bgId, function () {
        if (!isPickMode()) map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", bgId, function () {
        if (!isPickMode()) map.getCanvas().style.cursor = "";
      });
      map.on("mouseenter", ptId, function (e) {
        if (!isPickMode()) map.getCanvas().style.cursor = "pointer";
        var feat = e.features && e.features[0];
        if (feat && feat.properties && feat.properties.id) {
          onHoverPlace(feat.properties.id);
        }
      });
      map.on("mouseleave", ptId, function () {
        if (!isPickMode()) map.getCanvas().style.cursor = "";
      });
    });

    map.on("click", TRAILS_LAYER_ID, function (e) {
      if (isPickMode()) return;
      var feat = e.features && e.features[0];
      if (feat && feat.properties && feat.properties.id) {
        onSelectPlace(feat.properties.id);
      }
    });
    map.on("mouseenter", TRAILS_LAYER_ID, function () {
      if (!isPickMode()) map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", TRAILS_LAYER_ID, function () {
      if (!isPickMode()) map.getCanvas().style.cursor = "";
    });
    map.on("click", OHV_TRAILS_LAYER_ID, function (e) {
      if (isPickMode()) return;
      var feat = e.features && e.features[0];
      if (feat && feat.properties && feat.properties.id) {
        onSelectPlace(feat.properties.id);
      }
    });
    map.on("mouseenter", OHV_TRAILS_LAYER_ID, function () {
      if (!isPickMode()) map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", OHV_TRAILS_LAYER_ID, function () {
      if (!isPickMode()) map.getCanvas().style.cursor = "";
    });

    /* ---------- Public Engine API ---------- */
    function setBasemap(key) {
      if (key !== "street" && key !== "topo" && key !== "satellite") return;
      if (key === activeBasemap) return;
      activeBasemap = key;
      styleReady = false;
      iconsReady = false;
      map.setStyle(styleForBasemap(key, streetFallbackUsed), { diff: false });
    }

    function set3D(enabled, opts3d) {
      opts3d = opts3d || {};
      terrain3D = !!enabled;
      applyTerrainToStyle();
      if (!opts3d.silent) {
        if (terrain3D) {
          map.easeTo({ pitch: 58, duration: 650 });
        } else {
          map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
        }
      }
      return terrain3D;
    }

    function setCategoryFeatures(catId, features) {
      var fc = { type: "FeatureCollection", features: features || [] };
      catData[catId] = fc;
      var src = map.getSource("tk-src-" + catId);
      if (src && typeof src.setData === "function") {
        src.setData(fc);
      }
    }

    function setTrailFeatures(features) {
      trailsData = { type: "FeatureCollection", features: features || [] };
      var src = map.getSource(TRAILS_SOURCE_ID);
      if (src && typeof src.setData === "function") {
        src.setData(trailsData);
      }
    }

    function setOhvTrailFeatures(features) {
      ohvTrailsData = { type: "FeatureCollection", features: features || [] };
      var src = map.getSource(OHV_TRAILS_SOURCE_ID);
      if (src && typeof src.setData === "function") {
        src.setData(ohvTrailsData);
      }
    }

    function setGPXLines(features) {
      gpxData = { type: "FeatureCollection", features: features || [] };
      var src = map.getSource(GPX_SOURCE_ID);
      if (src && typeof src.setData === "function") {
        src.setData(gpxData);
      }
    }

    function clearGPX() {
      setGPXLines([]);
      gpxMarkers.forEach(function (m) { m.remove(); });
      gpxMarkers = [];
    }

    function addGPXMarker(lon, lat, html, mOpts, onClick) {
      mOpts = mOpts || {};
      var el = document.createElement("div");
      el.className = mOpts.className || "tk-gpx-marker-wrap";
      el.innerHTML = html;
      el.style.cursor = "pointer";
      if (onClick) {
        el.addEventListener("click", function (ev) {
          if (isPickMode()) return;
          ev.stopPropagation();
          onClick();
        });
      }
      var mk = new maplibregl.Marker({ element: el, anchor: mOpts.anchor || "center" })
        .setLngLat([lon, lat])
        .addTo(map);
      gpxMarkers.push(mk);
      return mk;
    }

    function clearClubMarkers() {
      Object.keys(clubMarkers).forEach(function (k) {
        clubMarkers[k].marker.remove();
      });
      clubMarkers = {};
    }

    function setClubEventMarkers(places, htmlFn, onClick) {
      var show = !!overlayVis.club;
      var nextIds = {};
      (places || []).forEach(function (p) {
        if (!isFinite(p.lat) || !isFinite(p.lon)) return;
        nextIds[p.id] = true;
        var html = htmlFn(p);
        var title = (p.clubName ? p.clubName + " · " : "") + p.name;
        var existing = clubMarkers[p.id];
        if (existing) {
          existing.place = p;
          existing.onClick = onClick;
          existing.marker.setLngLat([p.lon, p.lat]);
          if (existing.html !== html) {
            existing.el.innerHTML = html;
            existing.html = html;
          }
          existing.el.title = title;
          if (show && !existing.onMap) {
            existing.marker.addTo(map);
            existing.onMap = true;
          } else if (!show && existing.onMap) {
            existing.marker.remove();
            existing.onMap = false;
          }
          return;
        }
        var el = document.createElement("div");
        el.className = "tk-club-pin-wrap";
        el.innerHTML = html;
        el.title = title;
        el.style.cursor = "pointer";
        el.addEventListener("click", function (ev) {
          if (isPickMode()) return;
          ev.stopPropagation();
          var item = clubMarkers[p.id];
          if (item && item.onClick) item.onClick(item.place);
        });
        var mk = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([p.lon, p.lat]);
        if (show) mk.addTo(map);
        clubMarkers[p.id] = { marker: mk, el: el, place: p, html: html, onClick: onClick, onMap: show };
      });
      Object.keys(clubMarkers).forEach(function (k) {
        if (nextIds[k]) return;
        clubMarkers[k].marker.remove();
        delete clubMarkers[k];
      });
    }

    function setOverlayVisibility(catId, visible) {
      overlayVis[catId] = !!visible;
      if (catId === "club") {
        Object.keys(clubMarkers).forEach(function (k) {
          var item = clubMarkers[k];
          if (visible && !item.onMap) {
            item.marker.addTo(map);
            item.onMap = true;
          } else if (!visible && item.onMap) {
            item.marker.remove();
            item.onMap = false;
          }
        });
        return;
      }
      var val = visible ? "visible" : "none";
      ["tk-cluster-bg-" + catId, "tk-cluster-lbl-" + catId, "tk-point-" + catId].forEach(function (lid) {
        if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", val);
      });
      if (catId === "hiking" && map.getLayer(TRAILS_LAYER_ID)) {
        map.setLayoutProperty(TRAILS_LAYER_ID, "visibility", val);
      }
      if (catId === "ohv" && map.getLayer(OHV_TRAILS_LAYER_ID)) {
        map.setLayoutProperty(OHV_TRAILS_LAYER_ID, "visibility", val);
      }
    }

    function setSelectedPlace(place, color) {
      Object.keys(clubMarkers).forEach(function (k) {
        var pin = clubMarkers[k].el.querySelector(".tk-club-pin");
        if (pin) pin.classList.toggle("selected", !!(place && place.id === k));
      });
      if (place && place.category !== "club" && isFinite(place.lat) && isFinite(place.lon)) {
        selectedData = {
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            geometry: { type: "Point", coordinates: [place.lon, place.lat] },
            properties: { id: place.id, color: color || "#c8102e" }
          }]
        };
      } else {
        selectedData = emptyFC();
      }
      var src = map.getSource(SELECTED_SOURCE_ID);
      if (src && typeof src.setData === "function") {
        src.setData(selectedData);
      }
    }

    function clearAllOverlays() {
      geoCategories.forEach(function (c) { setCategoryFeatures(c.id, []); });
      setTrailFeatures([]);
      setOhvTrailFeatures([]);
      clearClubMarkers();
      setSelectedPlace(null);
    }

    return {
      map: map,
      setBasemap: setBasemap,
      getBasemap: function () { return activeBasemap; },
      set3D: set3D,
      is3D: function () { return terrain3D; },
      toggle3D: function () { return set3D(!terrain3D); },
      setCategoryFeatures: setCategoryFeatures,
      setTrailFeatures: setTrailFeatures,
      setOhvTrailFeatures: setOhvTrailFeatures,
      setGPXLines: setGPXLines,
      clearGPX: clearGPX,
      addGPXMarker: addGPXMarker,
      setClubEventMarkers: setClubEventMarkers,
      setOverlayVisibility: setOverlayVisibility,
      setSelectedPlace: setSelectedPlace,
      clearAllOverlays: clearAllOverlays,
      isPickMode: isPickMode
    };
  }

  window.TK_MAP_ENGINE = {
    create: create
  };
})();
