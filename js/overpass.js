/* Live OpenStreetMap Overpass lookup for destinations without a curated pack.
   Polite rate limit and local cache. No star ratings are invented. */
window.TT_OVERPASS = (function () {
  "use strict";
  var ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.osm.ch/api/interpreter"
  ];
  var CACHE_KEY = "trailtrip.osm.v1";
  var MIN_INTERVAL = 5000;
  var lastAt = 0;
  var mem = {};
  try {
    var raw = localStorage.getItem(CACHE_KEY);
    if (raw) mem = JSON.parse(raw) || {};
  } catch (e) { mem = {}; }

  function save() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }
  function keyFor(lat, lon, mi) { return lat.toFixed(2) + "," + lon.toFixed(2) + ":" + Math.round(mi || 50); }
  function centerOf(el) {
    if (el.lat != null) return { lat: el.lat, lon: el.lon };
    if (el.center) return { lat: el.center.lat, lon: el.center.lon };
    return null;
  }
  function tags(el) { return el.tags || {}; }
  function named(el) { return !!(tags(el).name); }

  function around(meters, lat, lon) { return "(around:" + meters + "," + lat + "," + lon + ")"; }
  function queryBody(lat, lon, meters) {
    var a = around(meters, lat, lon);
    return '[out:json][timeout:30];(' +
      'nwr["amenity"="restaurant"]' + a + ';' +
      'nwr["amenity"="pub"]["brewery"="yes"]' + a + ';' +
      'nwr["craft"="brewery"]' + a + ';' +
      'nwr["microbrewery"="yes"]' + a + ';' +
      'nwr["tourism"~"hotel|motel|guest_house|chalet|camp_site|hostel|apartment"]' + a + ';' +
      'way["highway"="track"]["4wd_only"="yes"]' + a + ';' +
      'way["highway"="track"]["4wd"~"yes|designated"]' + a + ';' +
      'way["highway"="path"]["sac_scale"]' + a + ';' +
      'relation["route"="hiking"]' + a + ';' +
      'nwr["tourism"="attraction"]["name"]' + a + ';' +
      ');out center tags 80;';
  }

  function fetchOnce(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "Accept": "application/json" },
      body: "data=" + encodeURIComponent(body)
    }).then(function (r) {
      if (!r.ok) throw new Error("Overpass HTTP " + r.status);
      return r.json();
    });
  }

  function lightBody(lat, lon, meters) {
    var a = around(meters, lat, lon);
    return '[out:json][timeout:20];(' +
      'nwr["amenity"="restaurant"]' + a + ';' +
      'nwr["craft"="brewery"]' + a + ';' +
      'nwr["tourism"~"hotel|motel|camp_site"]' + a + ';' +
      'nwr["tourism"="attraction"]["name"]' + a + ';' +
      ');out center tags 50;';
  }
  function fetchAny(body) {
    var p = Promise.reject(new Error("no endpoint"));
    ENDPOINTS.forEach(function (url) {
      p = p.catch(function () { return fetchOnce(url, body); });
    });
    return p;
  }
  function run(lat, lon, radiusMi) {
    var mi = (radiusMi != null ? Number(radiusMi) : ((window.TT_RADIUS && TT_RADIUS.SEARCH_MI) || 50));
    var meters = (window.TT_RADIUS && TT_RADIUS.meters) ? TT_RADIUS.meters(mi) : Math.round(mi * 1609.344);
    var k = keyFor(lat, lon, mi);
    if (mem[k] && mem[k].expires > Date.now()) return Promise.resolve(mem[k].data);
    var wait = Math.max(0, MIN_INTERVAL - (Date.now() - lastAt));
    return new Promise(function (resolve) { setTimeout(resolve, wait); }).then(function () {
      lastAt = Date.now();
      return fetchAny(queryBody(lat, lon, meters)).catch(function () { return fetchAny(lightBody(lat, lon, meters)); });
    }).then(function (json) {
      var cat = buildCatalog(json, lat, lon, mi);
      mem[k] = { data: cat, expires: Date.now() + 1000 * 60 * 60 * 12 };
      save();
      return cat;
    });
  }

  function pickNamed(list, max) {
    var namedEls = list.filter(named);
    var rest = list.filter(function (e) { return !named(e); });
    return namedEls.concat(rest).slice(0, max);
  }

  function buildCatalog(json, lat, lon, radiusMi) {
    var els = (json && json.elements) || [];
    var rests = [], brews = [], stays = [], trails = [], acts = [];
    var seen = {};
    els.forEach(function (el) {
      var t = tags(el), c = centerOf(el);
      if (!c) return;
      var name = t.name || t.ref || "";
      var sk = (name || el.type + el.id) + ":" + c.lat.toFixed(3) + "," + c.lon.toFixed(3);
      if (seen[sk]) return;
      seen[sk] = 1;
      if (t.amenity === "restaurant") rests.push(el);
      else if (t.craft === "brewery" || t.microbrewery === "yes" || (t.amenity === "pub" && t.brewery === "yes")) brews.push(el);
      else if (t.tourism && /hotel|motel|guest_house|chalet|camp_site|hostel|apartment/.test(t.tourism)) stays.push(el);
      else if (t["4wd_only"] === "yes" || t["4wd"] || t.route === "hiking" || t.sac_scale || t.highway === "track") trails.push(el);
      else if (t.tourism === "attraction" && name) acts.push(el);
    });
    function restRec(el, i) {
      var t = tags(el), c = centerOf(el);
      return {
        id: "osm-r-" + el.id, name: t.name || "Unnamed restaurant", kind: t.cuisine ? String(t.cuisine).replace(/_/g, " ") : "Restaurant",
        note: [t.addr_street, t["addr:street"]].filter(Boolean).join(" ") || "Listed in OpenStreetMap",
        lat: c.lat, lon: c.lon, rating: null, ratingSource: "unrated (OpenStreetMap)", ratingChecked: "December 4, 2026",
        url: t.website || t["contact:website"] || "", featured: false
      };
    }
    function brewRec(el) {
      var t = tags(el), c = centerOf(el);
      return {
        id: "osm-b-" + el.id, name: t.name || "Unnamed brewery", town: t["addr:city"] || "",
        note: "Listed as a brewery in OpenStreetMap", lat: c.lat, lon: c.lon,
        rating: null, ratingSource: "unrated (OpenStreetMap)", ratingChecked: "December 4, 2026",
        url: t.website || ""
      };
    }
    function stayRec(el) {
      var t = tags(el), c = centerOf(el);
      var typ = t.tourism || "lodging";
      return {
        id: "osm-s-" + el.id, name: t.name || "Unnamed stay", area: t["addr:city"] || typ.replace(/_/g, " "),
        price: "", tags: [typ.replace(/_/g, " ")], w: { offroad: 1, hiking: 1, fishing: 1, scenic: 1, photo: 1 },
        ext: typ === "camp_site", lat: c.lat, lon: c.lon, url: t.website || "",
        source: "OpenStreetMap", sourceUrl: "https://www.openstreetmap.org/" + el.type + "/" + el.id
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
        source: "OpenStreetMap", sourceUrl: "https://www.openstreetmap.org/" + el.type + "/" + el.id,
        pts: pts
      };
    }
    var restaurants = pickNamed(rests, 24).map(restRec);
    var breweries = pickNamed(brews, 8).map(brewRec);
    var lodging = pickNamed(stays, 10).map(stayRec);
    var TRAILS = pickNamed(trails, 40).map(trailRec);
    var ITEMS = [];
    TRAILS.forEach(function (tr) {
      ITEMS.push({ id: "item-" + tr.id, act: tr.act, title: tr.name, desc: tr.note, lat: tr.lat, lon: tr.lon, months: [1, 12], trail: tr.id, url: tr.sourceUrl, source: "OpenStreetMap" });
    });
    pickNamed(acts, 8).forEach(function (el, i) {
      var t = tags(el), c = centerOf(el);
      if (!t.name) return;
      ITEMS.push({ id: "osm-a-" + el.id, act: "scenic", title: t.name, desc: t.description || "Attraction listed in OpenStreetMap.", lat: c.lat, lon: c.lon, months: [1, 12], source: "OpenStreetMap", url: t.website || "" });
    });
    var camps = lodging.filter(function (s) { return /camp/i.test(s.area + s.name); }).map(function (s) {
      return { id: s.id.replace("osm-s-", "osm-c-"), type: "camp", name: s.name, note: "Camp site listed in OpenStreetMap", lat: s.lat, lon: s.lon };
    });
    var radius = radiusMi != null ? Number(radiusMi) : 50;
    function within(rec) {
      if (rec.lat == null || rec.lon == null) return false;
      if (window.TT_PACKS && TT_PACKS.distMi) return TT_PACKS.distMi({ lat: lat, lon: lon }, rec) <= radius + 0.05;
      return true;
    }
    restaurants = restaurants.filter(within);
    breweries = breweries.filter(within);
    lodging = lodging.filter(within);
    TRAILS = TRAILS.filter(within);
    ITEMS = ITEMS.filter(within);
    camps = camps.filter(within);
    return {
      curated: false,
      sourceLabel: "OpenStreetMap",
      sourceNote: "Places near this destination come from OpenStreetMap. Coverage varies, listings are unrated, and they are not recommendations.",
      checked: "December 4, 2026",
      trailsTitle: "Trails nearby",
      TRAILS: TRAILS,
      HEADLINE: TRAILS,
      RESTAURANTS: restaurants,
      BREWERIES: breweries,
      LODGING: lodging,
      ITEMS: ITEMS,
      QUICKSTOPS: [],
      CAMPS: camps,
      COMMENTS: {},
      trailsGeo: {}
    };
  }

  return { load: run };
})();
