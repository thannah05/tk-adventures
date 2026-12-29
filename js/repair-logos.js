/* TK Adventure Co. — official repair-shop, dealership, and chain logos.
   Manifest: data/repair-logos.json.
   Match order: OSM id (independent shops), brand:wikidata, brand, normalized
   name, then name keywords. Paths stay relative so the site works under
   /tk-adventures/ and at domain root. */
(function () {
  "use strict";

  var DATA_URL = "data/repair-logos.json";
  var cachePromise = null;
  var byWikidata = {};
  var byBrand = {};
  var byName = {};
  var byOsm = {};
  var keywords = [];
  var ready = false;

  function normName(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(the|inc|llc|co|company|corp|corporation)\b/g, " ")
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

  function osmKeysFromPlace(p) {
    var keys = [];
    if (!p) return keys;
    function add(k) {
      k = String(k || "").trim();
      if (!k) return;
      keys.push(k);
      keys.push(k.replace(":", "/"));
      keys.push(k.replace("/", ":"));
    }
    add(p.osmKey);
    add(p.osmId);
    var id = String(p.id || "");
    var m = id.match(/^(?:poi:)?(node|way|relation)[:/](\d+)$/i);
    if (m) add(m[1].toLowerCase() + "/" + m[2]);
    m = id.match(/^(?:poi:)?osm-([nwr])(\d+)$/i);
    if (m) {
      var t = m[1].toLowerCase() === "n" ? "node" : m[1].toLowerCase() === "w" ? "way" : "relation";
      add(t + "/" + m[2]);
    }
    return keys;
  }

  function keywordHit(text) {
    var n = " " + normName(text) + " ";
    if (n === "  ") return null;
    for (var i = 0; i < keywords.length; i++) {
      var kw = keywords[i] && keywords[i].k;
      if (!kw) continue;
      if (n.indexOf(" " + kw + " ") !== -1) {
        var qid = keywords[i].qid;
        if (qid && byWikidata[qid]) return byWikidata[qid];
      }
    }
    return null;
  }

  function lookup(place) {
    if (!place || !ready) return null;
    var tags = tagsOf(place);
    var osmKeys = osmKeysFromPlace(place);
    for (var i = 0; i < osmKeys.length; i++) {
      if (byOsm[osmKeys[i]]) return byOsm[osmKeys[i]];
    }
    var qid = brandWikidataOf(place);
    if (qid && byWikidata[qid]) return byWikidata[qid];
    var brand = String(place.brand || tags.brand || "").trim().toLowerCase();
    if (brand && byBrand[brand]) return byBrand[brand];
    var brandNorm = normName(place.brand || tags.brand);
    if (brandNorm && byName[brandNorm]) return byName[brandNorm];
    var nameNorm = normName(place.name || tags.name);
    if (nameNorm && byName[nameNorm]) return byName[nameNorm];
    var fromBrand = keywordHit(place.brand || tags.brand);
    if (fromBrand) return fromBrand;
    var fromName = keywordHit(place.name || tags.name);
    if (fromName) return fromName;
    var fromOp = keywordHit(place.operator || tags.operator);
    if (fromOp) return fromOp;
    return null;
  }

  function logoUrl(place) {
    var rec = lookup(place);
    return rec && rec.path ? rec.path : "";
  }

  function logoTone(place) {
    var rec = lookup(place);
    return rec && rec.tone === "light" ? "light" : "dark";
  }

  function load() {
    if (cachePromise) return cachePromise;
    cachePromise = fetch(DATA_URL, { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("repair logos HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        byWikidata = (json && json.byWikidata) || {};
        byBrand = (json && json.byBrand) || {};
        byName = (json && json.byName) || {};
        byOsm = (json && json.byOsm) || {};
        keywords = (json && json.keywords) || [];
        ready = true;
        return json;
      })
      .catch(function () {
        byWikidata = {};
        byBrand = {};
        byName = {};
        byOsm = {};
        keywords = [];
        ready = true;
        return { byWikidata: {}, byBrand: {}, byName: {}, byOsm: {}, keywords: [] };
      });
    return cachePromise;
  }

  window.TK_REPAIR_LOGOS = {
    load: load,
    lookup: lookup,
    logoUrl: logoUrl,
    logoTone: logoTone,
    normName: normName
  };

  load();
})();
