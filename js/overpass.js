/* Live OpenStreetMap Overpass lookup for destinations without a curated pack.
   Small per-section queries, multiple global mirrors, retry with backoff,
   nearest-first radius widening, and a 12-hour localStorage cache.
   Do not use regional mirrors (for example overpass.osm.ch is Switzerland-only);
   an empty 200 from a regional instance would look like "no places" in the US. */
window.TT_OVERPASS = (function () {
  "use strict";
  var ENDPOINTS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter"
  ];
  var CACHE_KEY = "trailtrip.osm.v2";
  var MIN_INTERVAL = 400;
  var lastAt = 0;
  var mem = {};
  try {
    var raw = localStorage.getItem(CACHE_KEY);
    if (raw) mem = JSON.parse(raw) || {};
  } catch (e) { mem = {}; }

  function save() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }
  function around(meters, lat, lon) { return "(around:" + meters + "," + lat + "," + lon + ")"; }
  function metersOf(mi) {
    if (window.TT_RADIUS && TT_RADIUS.meters) return TT_RADIUS.meters(mi);
    return Math.round(Number(mi) * 1609.344);
  }
  function cacheKey(section, lat, lon, mi) {
    return section + ":" + Number(lat).toFixed(2) + "," + Number(lon).toFixed(2) + ":" + Math.round(mi);
  }
  function centerOf(el) {
    if (el.lat != null) return { lat: el.lat, lon: el.lon };
    if (el.center) return { lat: el.center.lat, lon: el.center.lon };
    return null;
  }
  function tags(el) { return el.tags || {}; }
  function osmUrl(el) { return "https://www.openstreetmap.org/" + el.type + "/" + el.id; }
  function waitTurn() {
    var wait = Math.max(0, MIN_INTERVAL - (Date.now() - lastAt));
    return new Promise(function (resolve) { setTimeout(resolve, wait); }).then(function () { lastAt = Date.now(); });
  }

  function fetchOnce(url, body, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 10000);
    var opts = {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: "data=" + encodeURIComponent(body)
    };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error("Overpass HTTP " + r.status);
      return r.text();
    }).then(function (text) {
      if (!text || /^\s*</.test(text) || /runtime error|504 Gateway|502 Bad/i.test(text)) {
        throw new Error("Overpass error page");
      }
      var json = JSON.parse(text);
      if (!json || !Array.isArray(json.elements)) throw new Error("Overpass bad JSON");
      if (json.remark && /error/i.test(json.remark)) throw new Error(json.remark);
      return json;
    }).finally(function () { clearTimeout(timer); });
  }

  var preferred = null;
  function endpointList() {
    var urls = ENDPOINTS.slice();
    if (preferred) urls = [preferred].concat(urls.filter(function (u) { return u !== preferred; }));
    return urls.slice(0, 3);
  }
  function fetchAny(body, ms) {
    var errors = 0;
    var empty = 0;
    var urls = endpointList();
    function next(i) {
      if (i >= urls.length) {
        if (empty) return Promise.resolve({ elements: [] });
        return Promise.reject(new Error("All Overpass endpoints failed"));
      }
      return waitTurn().then(function () { return fetchOnce(urls[i], body, ms); }).then(function (json) {
        if (json.elements && json.elements.length) {
          preferred = urls[i];
          return json;
        }
        empty += 1;
        return next(i + 1);
      }).catch(function () {
        errors += 1;
        return next(i + 1);
      });
    }
    return next(0);
  }

  function bboxOf(meters, lat, lon) {
    var mi = meters / 1609.344, dLat = mi / 69.0, dLon = mi / (69.0 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    return "[bbox:" + [(lat - dLat).toFixed(4), (lon - dLon).toFixed(4), (lat + dLat).toFixed(4), (lon + dLon).toFixed(4)].join(",") + "]";
  }
  function ql(filters, meters, lat, lon, limit, useBbox) {
    var a = useBbox ? "" : around(meters, lat, lon);
    var inner = filters.map(function (f) { return f + a + ";"; }).join("");
    return "[out:json][timeout:" + (useBbox ? 25 : 12) + "]" + (useBbox ? bboxOf(meters, lat, lon) : "") + ";(" + inner + ");out center tags" + (limit === 0 ? "" : " " + (limit || 24)) + ";";
  }

  var SECTIONS = {
    restaurants: {
      steps: [10, 25, 50], cap: 50, limit: 30,
      filters: ['nwr["amenity"="restaurant"]["name"]']
    },
    breweries: {
      steps: [15, 35, 50], cap: 50, limit: 12,
      filters: [
        'nwr["craft"="brewery"]["name"]',
        'nwr["microbrewery"="yes"]["name"]',
        'nwr["amenity"="pub"]["brewery"="yes"]["name"]'
      ]
    },
    lodging: {
      steps: [15, 35, 50], cap: 50, limit: 16,
      filters: ['nwr["tourism"~"hotel|motel|guest_house|chalet|camp_site|hostel"]["name"]']
    },
    /* Ask for the area types only and pick off-road places by sport or name in mapper (a server-side
       name regex made this lookup time out on busy Overpass servers). */
    offroad: {
      steps: [50], cap: 75, limit: 0, clientFilter: true,
      filters: [
        'nwr["leisure"~"^(park|sports_centre|nature_reserve)$"]["name"]',
        'nwr["leisure"="track"]["sport"]["name"]',
        'nwr["landuse"="recreation_ground"]["name"]',
        'nwr["boundary"="protected_area"]["name"]',
        'nwr["sport"~"^(motocross|atv|4x4|offroad|off_road)$"]["name"]',
        'nwr["motor_vehicle"="designated"]["leisure"]["name"]'
      ]
    },
    stateParks: {
      steps: [25, 50], cap: 75, limit: 20,
      filters: [
        'nwr["protection_title"~"State Park|State Recreation Area|State Forest",i]["name"]',
        'nwr["boundary"="protected_area"]["name"~"State Park|State Recreation Area|State Forest",i]',
        'nwr["leisure"="nature_reserve"]["name"~"State Park",i]',
        'nwr["leisure"="park"]["name"~"State Park",i]'
      ]
    },
    nationalParks: {
      steps: [25, 50], cap: 75, limit: 20,
      filters: [
        'nwr["boundary"="national_park"]["name"]',
        'nwr["boundary"="protected_area"]["name"~"National Park|National Monument|National Recreation Area|National Forest|National Grassland|National Seashore|National Lakeshore|National Preserve",i]',
        'nwr["leisure"="nature_reserve"]["name"~"National Park|National Forest|National Monument|National Recreation Area",i]'
      ]
    },
    lakes: {
      steps: [15, 35, 50], cap: 75, limit: 24,
      filters: [
        'nwr["natural"="water"]["water"~"lake|reservoir"]["name"]',
        'nwr["leisure"="fishing"]["name"]'
      ]
    },
    hiking: {
      steps: [15, 35, 50], cap: 75, limit: 24,
      filters: [
        'relation["route"="hiking"]["name"]',
        'nwr["route"="hiking"]["name"]',
        'way["highway"="path"]["name"]["sac_scale"]'
      ]
    },
    trails: {
      steps: [15, 35, 50], cap: 75, limit: 30,
      filters: [
        'way["highway"="track"]["4wd_only"="yes"]["name"]',
        'way["highway"="track"]["4wd"~"yes|designated"]["name"]',
        'relation["route"="hiking"]["name"]'
      ]
    }
  };

  function stepList(def, maxMi) {
    var cap = Math.min(def.cap || maxMi, maxMi);
    var out = [];
    (def.steps || [10, 25, 50]).forEach(function (s) {
      if (s <= cap + 0.05) out.push(s);
    });
    if (!out.length || out[out.length - 1] < cap - 0.5) out.push(cap);
    return out;
  }

  function namedEls(els) {
    return (els || []).filter(function (el) {
      var t = tags(el);
      return (t.name || t.ref) && centerOf(el);
    });
  }

  function restRec(el) {
    var t = tags(el), c = centerOf(el);
    return {
      id: "osm-r-" + el.id, name: t.name || "Unnamed restaurant",
      kind: t.cuisine ? String(t.cuisine).replace(/_/g, " ") : "Restaurant",
      note: t["addr:street"] ? t["addr:street"] + (t["addr:housenumber"] ? " " + t["addr:housenumber"] : "") : "Listed in OpenStreetMap",
      lat: c.lat, lon: c.lon, rating: null, ratingSource: "unrated (OpenStreetMap)",
      ratingChecked: "December 4, 2026", url: t.website || t["contact:website"] || "", featured: false,
      source: "OpenStreetMap", sourceUrl: osmUrl(el)
    };
  }
  function brewRec(el) {
    var t = tags(el), c = centerOf(el);
    return {
      id: "osm-b-" + el.id, name: t.name || "Unnamed brewery", town: t["addr:city"] || "",
      note: "Listed as a brewery in OpenStreetMap", lat: c.lat, lon: c.lon,
      rating: null, ratingSource: "unrated (OpenStreetMap)", ratingChecked: "December 4, 2026",
      url: t.website || t["contact:website"] || "", source: "OpenStreetMap", sourceUrl: osmUrl(el)
    };
  }
  function stayRec(el) {
    var t = tags(el), c = centerOf(el);
    var typ = t.tourism || "lodging";
    return {
      id: "osm-s-" + el.id, name: t.name || "Unnamed stay", area: t["addr:city"] || typ.replace(/_/g, " "),
      price: "", tags: [typ.replace(/_/g, " ")], w: { offroad: 1, hiking: 1, fishing: 1, scenic: 1, photo: 1 },
      ext: typ === "camp_site", lat: c.lat, lon: c.lon, url: t.website || t["contact:website"] || "",
      source: "OpenStreetMap", sourceUrl: osmUrl(el)
    };
  }
  function placeRec(prefix, el, kind, note) {
    var t = tags(el), c = centerOf(el);
    return {
      id: prefix + el.id, name: t.name || t.ref || "Unnamed place", kind: kind || "",
      note: note || t.description || "Listed in OpenStreetMap",
      lat: c.lat, lon: c.lon, url: t.website || t["contact:website"] || "",
      source: "OpenStreetMap", sourceUrl: osmUrl(el), checked: "December 4, 2026"
    };
  }
  function trailRec(el) {
    var t = tags(el), c = centerOf(el);
    var hike = t.route === "hiking" || !!t.sac_scale;
    var pts = null;
    if (el.type === "way" && Array.isArray(el.geometry) && el.geometry.length > 1) {
      pts = el.geometry.map(function (g) { return [g.lat, g.lon]; });
    }
    return {
      id: "osm-t-" + el.id, headline: true, name: t.name || t.ref || (hike ? "Hiking route" : "4x4 track"),
      lat: c.lat, lon: c.lon, elev: t.ele ? t.ele + " m" : "",
      diff: t.sac_scale || t.tracktype || (hike ? "Hiking" : "4x4 track"),
      season: "", earned: false, noCell: false, badge: null,
      note: hike ? "Hiking route from OpenStreetMap" : "4x4 or track from OpenStreetMap",
      blurb: (t.description || "Mapped in OpenStreetMap. Verify access, closures, and difficulty before you go.") + " Approximate geometry.",
      months: [1, 12], act: hike ? "hiking" : "offroad",
      source: "OpenStreetMap", sourceUrl: osmUrl(el), pts: pts
    };
  }

  var OFF_NAME_RE = /ATV|OHV|ORV|Off[- ]?Road|Offroad|Off-Highway|Motocross|\bMX\b|4x4|UTV|Dirt Bike|Riding Area|SVRA/i;
  var OFF_AREA_RE = /OHV|ORV|Off-Highway|Riding Area|SVRA/i;
  function offParkMatch(el) {
    var t = tags(el), s = (t.sport || "").toLowerCase(), n = t.name || "";
    if (t.highway && !t.leisure && !/motocross|atv|4x4|offroad|off_road/.test(s)) return false;
    if (/bmx|karting|motor$/.test(s) && !/motocross|atv|4x4|offroad/.test(s)) return false;
    if (/motocross|atv|4x4|offroad|off_road/.test(s)) return true;
    if (t.leisure === "track" && /dirt/.test(s)) return true;
    if (/^(yes|designated)$/.test(t.ohv || "") || /^(yes|designated)$/.test(t.atv || "")) return true;
    if (t.leisure === "nature_reserve" || t.boundary === "protected_area") return OFF_AREA_RE.test(n);
    if (t.leisure === "park" || t.leisure === "sports_centre" || t.landuse === "recreation_ground") return OFF_NAME_RE.test(n);
    return false;
  }

  var MAPPERS = {
    restaurants: function (els) { return namedEls(els).slice(0, 24).map(restRec); },
    breweries: function (els) { return namedEls(els).slice(0, 8).map(brewRec); },
    lodging: function (els) { return namedEls(els).slice(0, 10).map(stayRec); },
    offroad: function (els) { return namedEls(els).filter(offParkMatch).slice(0, 16).map(function (el) { return placeRec("osm-ohv-", el, "Off-road area", "Off-road or ATV area listed in OpenStreetMap."); }); },
    stateParks: function (els) { return namedEls(els).slice(0, 16).map(function (el) { return placeRec("osm-sp-", el, "State park", "State park or state recreation area listed in OpenStreetMap."); }); },
    nationalParks: function (els) { return namedEls(els).slice(0, 16).map(function (el) { return placeRec("osm-np-", el, "National park or forest", "National park, monument, recreation area, or forest listed in OpenStreetMap."); }); },
    lakes: function (els) { return namedEls(els).slice(0, 16).map(function (el) { return placeRec("osm-lk-", el, "Lake or fishing spot", "Lake, reservoir, or fishing site listed in OpenStreetMap."); }); },
    hiking: function (els) { return namedEls(els).slice(0, 16).map(function (el) { return placeRec("osm-hk-", el, "Hiking area", "Hiking route or path listed in OpenStreetMap."); }); },
    trails: function (els) { return namedEls(els).slice(0, 40).map(trailRec); }
  };

  var WIKI_SECTIONS = { offroad: 1, stateParks: 1, nationalParks: 1, lakes: 1, hiking: 1 };

  function withinFilter(items, lat, lon, radiusMi) {
    return (items || []).filter(function (rec) {
      if (rec.lat == null || rec.lon == null) return false;
      if (window.TT_PACKS && TT_PACKS.distMi) return TT_PACKS.distMi({ lat: lat, lon: lon }, rec) <= radiusMi + 0.05;
      return true;
    });
  }

  function loadSection(name, lat, lon, radiusMi, opts) {
    var def = SECTIONS[name];
    if (!def) return Promise.resolve({ items: [], error: false, source: "" });
    var steps = stepList(def, radiusMi);
    function atStep(i) {
      var mi = steps[i];
      var k = cacheKey(name, lat, lon, mi);
      if (!opts.fresh && mem[k] && mem[k].expires > Date.now()) {
        var cached = withinFilter(mem[k].data, lat, lon, radiusMi);
        if (cached.length || i === steps.length - 1) {
          return Promise.resolve({ items: cached, error: false, source: "OpenStreetMap", radiusMi: mi, cached: true });
        }
        return atStep(i + 1);
      }
      var body = ql(def.filters, metersOf(mi), lat, lon, def.limit, def.clientFilter);
      return fetchAny(body, def.clientFilter ? 28000 : 0).then(function (json) {
        var items = withinFilter((MAPPERS[name] || function () { return []; })(json.elements || []), lat, lon, radiusMi);
        mem[k] = { data: items, expires: Date.now() + 1000 * 60 * 60 * 12 };
        save();
        if (items.length || i === steps.length - 1) {
          return { items: items, error: false, source: "OpenStreetMap", radiusMi: mi };
        }
        return atStep(i + 1);
      });
    }
    var osm = Promise.race([
      atStep(0).catch(function () {
        return { items: [], error: true, source: "OpenStreetMap", radiusMi: radiusMi };
      }),
      new Promise(function (resolve) {
        setTimeout(function () {
          resolve({ items: [], error: true, source: "OpenStreetMap", radiusMi: radiusMi });
        }, def.clientFilter ? 75000 : 16000);
      })
    ]);
    return osm.then(function (res) {
      if (res.items && res.items.length) return res;
      if (!WIKI_SECTIONS[name] || !window.TT_WIKI || !TT_WIKI.lookupAll) return res;
      return TT_WIKI.lookupAll(lat, lon, radiusMi, { fresh: opts.fresh }).then(function (buckets) {
        var items = withinFilter((buckets && buckets[name]) || [], lat, lon, radiusMi);
        if (items && items.length) return { items: items, error: false, source: items[0].source || "Wikipedia", radiusMi: radiusMi };
        return res;
      }).catch(function () { return res; });
    });
  }

  function emptyCatalog() {
    return {
      curated: false,
      sourceLabel: "OpenStreetMap",
      sourceNote: "Places near this destination come from OpenStreetMap. Coverage varies, listings are unrated, and they are not recommendations.",
      checked: "December 4, 2026",
      trailsTitle: "Trails nearby",
      badgeProgram: null,
      packId: null,
      TRAILS: [], HEADLINE: [], RESTAURANTS: [], BREWERIES: [], LODGING: [], ITEMS: [],
      QUICKSTOPS: [], CAMPS: [], COMMENTS: {}, trailsGeo: {},
      OFFROAD: [], STATE_PARKS: [], NATIONAL_PARKS: [], LAKES: [], HIKING_AREAS: [],
      sectionError: {}, sectionSource: {}
    };
  }

  var ORDER = ["restaurants", "breweries", "lodging", "offroad", "stateParks", "nationalParks", "lakes", "hiking", "trails"];
  var FIELD = {
    restaurants: "RESTAURANTS",
    breweries: "BREWERIES",
    lodging: "LODGING",
    offroad: "OFFROAD",
    stateParks: "STATE_PARKS",
    nationalParks: "NATIONAL_PARKS",
    lakes: "LAKES",
    hiking: "HIKING_AREAS",
    trails: "TRAILS"
  };

  function load(lat, lon, radiusMi, opts) {
    opts = opts || {};
    var mi = (radiusMi != null ? Number(radiusMi) : ((window.TT_RADIUS && TT_RADIUS.SEARCH_MI) || 50));
    var cat = emptyCatalog();
    var i = 0;
    var startedAt = Date.now();
    var wikiAll = null;
    function getWikiAll() {
      if (!window.TT_WIKI || !TT_WIKI.lookupAll) return Promise.resolve({});
      if (!wikiAll) wikiAll = TT_WIKI.lookupAll(lat, lon, mi, { fresh: opts.fresh }).catch(function () { return {}; });
      return wikiAll;
    }
    function applySection(name, res) {
      var field = FIELD[name];
      cat[field] = res.items || [];
      cat.sectionSource[name] = res.source || "";
      if (res.error) cat.sectionError[name] = true;
      if (name === "trails") cat.HEADLINE = cat.TRAILS.slice();
      if (name === "lodging") {
        cat.CAMPS = cat.LODGING.filter(function (s) { return /camp/i.test((s.area || "") + " " + s.name); }).map(function (s) {
          return { id: String(s.id).replace("osm-s-", "osm-c-"), type: "camp", name: s.name, note: "Camp site listed in OpenStreetMap", lat: s.lat, lon: s.lon, source: s.source, sourceUrl: s.sourceUrl };
        });
      }
      cat.ITEMS = [];
      (cat.TRAILS || []).forEach(function (tr) {
        cat.ITEMS.push({ id: "item-" + tr.id, act: tr.act, title: tr.name, desc: tr.note, lat: tr.lat, lon: tr.lon, months: [1, 12], trail: tr.id, url: tr.sourceUrl, source: "OpenStreetMap" });
      });
      if (opts.onSection) {
        try { opts.onSection(name, res, cat); } catch (e) { console.error(e); }
      }
    }
    function fromWiki(name, osmError) {
      if (!WIKI_SECTIONS[name]) return Promise.resolve({ items: [], error: !!osmError, source: "OpenStreetMap", radiusMi: mi });
      return getWikiAll().then(function (buckets) {
        var items = withinFilter((buckets && buckets[name]) || [], lat, lon, mi);
        if (items && items.length) return { items: items, error: false, source: items[0].source || "Wikipedia", radiusMi: mi };
        return { items: [], error: !!osmError, source: "Wikipedia", radiusMi: mi };
      }).catch(function () {
        return { items: [], error: !!osmError, source: "OpenStreetMap", radiusMi: mi };
      });
    }
    function wikiOnly(name) { return fromWiki(name, true); }
    var order = (opts.only && opts.only.length) ? ORDER.filter(function (n) { return opts.only.indexOf(n) >= 0; }) : ORDER.slice();
    function worker() {
      if (opts.shouldAbort && opts.shouldAbort()) return Promise.resolve();
      if (i >= order.length) return Promise.resolve();
      var name = order[i++];
      if (opts.want && !opts.want(name)) return worker();
      var job = (Date.now() - startedAt > 40000) ? wikiOnly(name) : loadSection(name, lat, lon, mi, opts);
      return job.then(function (res) {
        if (opts.shouldAbort && opts.shouldAbort()) return;
        if (WIKI_SECTIONS[name] && !(res.items && res.items.length)) {
          return fromWiki(name, res.error).then(function (wikiRes) {
            if (opts.shouldAbort && opts.shouldAbort()) return;
            applySection(name, (wikiRes.items && wikiRes.items.length) ? wikiRes : res);
            return worker();
          });
        }
        applySection(name, res);
        return worker();
      });
    }
    return Promise.all([worker(), worker()]).then(function () { return cat; });
  }

  return { load: load, loadSection: loadSection, emptyCatalog: emptyCatalog, FIELD: FIELD };
})();
