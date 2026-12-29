/* TK Adventure Co. — official OHV / off-road park logos.
   Manifest: data/park-logos.json, keyed by OSM id and normalized park name.
   Paths stay relative so the site works under /tk-adventures/ and at domain root. */
(function () {
  "use strict";

  var DATA_URL = "data/park-logos.json";
  var cachePromise = null;
  var byOsm = {};
  var byName = {};
  var byCatalog = {};
  var ready = false;

  function normName(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(the|a|an|inc|llc)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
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
    var m = id.match(/^(?:ohv:)?(node|way|relation)[:/](\d+)$/i);
    if (m) add(m[1].toLowerCase() + "/" + m[2]);
    m = id.match(/^ohv:osm-([nwr])(\d+)$/i);
    if (m) {
      var t = m[1].toLowerCase() === "n" ? "node" : m[1].toLowerCase() === "w" ? "way" : "relation";
      add(t + "/" + m[2]);
    }
    m = id.match(/^osm-([nwr])(\d+)$/i);
    if (m) {
      var t2 = m[1].toLowerCase() === "n" ? "node" : m[1].toLowerCase() === "w" ? "way" : "relation";
      add(t2 + "/" + m[2]);
    }
    return keys;
  }

  function lookup(place) {
    if (!place || !ready) return null;
    var keys = osmKeysFromPlace(place);
    for (var i = 0; i < keys.length; i++) {
      if (byOsm[keys[i]]) return byOsm[keys[i]];
    }
    var id = String(place.id || "");
    var catalogId = id.indexOf("ohv:") === 0 ? id.slice(4) : id;
    if (catalogId && byCatalog[catalogId]) return byCatalog[catalogId];
    if (place.catalogId && byCatalog[place.catalogId]) return byCatalog[place.catalogId];
    var n = normName(place.name);
    if (n && byName[n]) return byName[n];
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
        if (!r.ok) throw new Error("park logos HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        byOsm = (json && json.byOsmKey) || {};
        byName = (json && json.byName) || {};
        byCatalog = (json && json.byCatalogId) || {};
        ready = true;
        return json;
      })
      .catch(function () {
        byOsm = {};
        byName = {};
        byCatalog = {};
        ready = true;
        return { byOsmKey: {}, byName: {} };
      });
    return cachePromise;
  }

  window.TK_PARK_LOGOS = {
    load: load,
    lookup: lookup,
    logoUrl: logoUrl,
    logoTone: logoTone,
    normName: normName
  };

  load();
})();
