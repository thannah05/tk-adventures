/* TK Adventure Co. — official restaurant brand logos.
   Manifest: data/restaurant-logos.json, keyed by brand:wikidata, brand, and normalized name.
   Paths stay relative so the site works under /tk-adventures/ and at domain root.
   Local restaurants without a curated match may resolve a Wikidata P154 logo
   lazily when the popup opens. That lookup is cached and never blocks the card. */
(function () {
  "use strict";

  var DATA_URL = "data/restaurant-logos.json";
  var STORE_KEY = "tk_restaurant_logo_v1";
  var HIT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
  var MISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;
  var cachePromise = null;
  var byWikidata = {};
  var byBrand = {};
  var byName = {};
  var ready = false;
  var remoteMem = {};
  var remoteInflight = {};

  function normName(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(the|restaurant|restaurants|cafe|grill|kitchen)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function qidOf(raw) {
    var m = String(raw || "").trim().toUpperCase().match(/\bQ\d+\b/);
    return m ? m[0] : "";
  }

  function tagsOf(place) {
    return place && place.tags && typeof place.tags === "object" ? place.tags : {};
  }

  function brandWikidataOf(place) {
    if (!place) return "";
    var tags = tagsOf(place);
    return qidOf(place.brandWikidata || (place.media && place.media.brandWikidata) || tags["brand:wikidata"] || "");
  }

  function placeWikidataOf(place) {
    if (!place) return "";
    var tags = tagsOf(place);
    return qidOf(place.wikidata || (place.media && place.media.wikidata) || tags.wikidata || "");
  }

  function lookup(place) {
    if (!place || !ready) return null;
    var tags = tagsOf(place);
    var qid = brandWikidataOf(place);
    if (qid && byWikidata[qid]) return byWikidata[qid];
    var brand = String(place.brand || tags.brand || "").trim().toLowerCase();
    if (brand && byBrand[brand]) return byBrand[brand];
    var brandNorm = normName(place.brand || tags.brand);
    if (brandNorm && byName[brandNorm]) return byName[brandNorm];
    var nameNorm = normName(place.name || tags.name);
    if (nameNorm && byName[nameNorm]) return byName[nameNorm];
    return null;
  }

  function logoUrl(place) {
    var rec = lookup(place);
    if (rec && rec.path) return rec.path;
    var remote = remoteCached(place);
    return remote && remote.url ? remote.url : "";
  }

  function logoTone(place) {
    var rec = lookup(place);
    if (rec) return rec.tone === "light" ? "light" : "dark";
    var remote = remoteCached(place);
    return remote && remote.tone === "light" ? "light" : "dark";
  }

  function storage() {
    try {
      if (typeof localStorage === "undefined" || !localStorage) return null;
      return localStorage;
    } catch (e) {
      return null;
    }
  }

  function readStore() {
    var st = storage();
    if (!st) return {};
    try {
      var raw = st.getItem(STORE_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function writeStore(obj) {
    var st = storage();
    if (!st) return;
    try {
      st.setItem(STORE_KEY, JSON.stringify(obj));
    } catch (e) { /* quota; memory cache still works */ }
  }

  function remoteKey(place) {
    return brandWikidataOf(place) || placeWikidataOf(place);
  }

  function remoteCached(place) {
    var key = remoteKey(place);
    if (!key) return null;
    if (remoteMem[key]) return remoteMem[key].url ? remoteMem[key] : null;
    var store = readStore();
    var ent = store[key];
    if (!ent || !ent.t) return null;
    var ttl = ent.url ? HIT_TTL_MS : MISS_TTL_MS;
    if (Date.now() - ent.t > ttl) return null;
    remoteMem[key] = ent;
    return ent.url ? ent : null;
  }

  function rememberRemote(key, rec) {
    remoteMem[key] = rec;
    var store = readStore();
    store[key] = rec;
    writeStore(store);
  }

  function commonsLogoUrl(filename) {
    return "https://commons.wikimedia.org/wiki/Special:FilePath/" +
      encodeURIComponent(String(filename || "").replace(/ /g, "_")) + "?width=256";
  }

  function isLogoFilename(filename) {
    return /\.(svg|png|webp|gif)$/i.test(String(filename || ""));
  }

  function fetchJson(url, timeoutMs) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 6500);
    return fetch(url, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .finally(function () { clearTimeout(timer); });
  }

  function resolveRemote(place) {
    if (!place) return Promise.resolve(null);
    return load().then(function () {
      if (lookup(place)) return null;
      return resolveRemoteAfterLoad(place);
    });
  }

  function resolveRemoteAfterLoad(place) {
    var key = remoteKey(place);
    if (!key) return Promise.resolve(null);
    var cached = remoteCached(place);
    if (cached) return Promise.resolve(cached);
    if (remoteMem[key] && !remoteMem[key].url) return Promise.resolve(null);
    if (remoteInflight[key]) return remoteInflight[key];

    var url = "https://www.wikidata.org/w/api.php?action=wbgetentities&ids=" +
      encodeURIComponent(key) + "&props=claims&format=json&origin=*";
    var p = fetchJson(url).then(function (json) {
      var ent = json && json.entities && json.entities[key];
      var claims = ent && ent.claims && ent.claims.P154;
      var filename = "";
      if (Array.isArray(claims)) {
        for (var i = 0; i < claims.length; i++) {
          var snak = claims[i] && claims[i].mainsnak;
          var val = snak && snak.datavalue && snak.datavalue.value;
          if (val && isLogoFilename(val)) {
            filename = String(val);
            break;
          }
        }
      }
      var rec = {
        t: Date.now(),
        url: filename ? commonsLogoUrl(filename) : "",
        tone: "light",
        file: filename
      };
      rememberRemote(key, rec);
      delete remoteInflight[key];
      return rec.url ? rec : null;
    }, function () {
      delete remoteInflight[key];
      return null;
    });
    remoteInflight[key] = p;
    return p;
  }

  function load() {
    if (cachePromise) return cachePromise;
    cachePromise = fetch(DATA_URL, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("restaurant logos HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        byWikidata = (json && json.byWikidata) || {};
        byBrand = (json && json.byBrand) || {};
        byName = (json && json.byName) || {};
        ready = true;
        return json;
      })
      .catch(function () {
        byWikidata = {};
        byBrand = {};
        byName = {};
        ready = true;
        return { byWikidata: {}, byBrand: {}, byName: {} };
      });
    return cachePromise;
  }

  window.TK_RESTAURANT_LOGOS = {
    load: load,
    lookup: lookup,
    logoUrl: logoUrl,
    logoTone: logoTone,
    resolveRemote: resolveRemote,
    normName: normName
  };

  load();
})();
