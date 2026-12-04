/* Pack registry: curated Ouray, Moab, Palo Duro, and Hot Springs catalogs, plus match-by-alias or distance. */
window.TT_PACKS = (function () {
  "use strict";
  var DEFAULT = { name: "Ouray", state: "CO", lat: 38.0228, lon: -107.6714, source: "pack", packId: "ouray", display: "Ouray, CO", radiusMi: 50 };

  function list() {
    return [window.TT_PACK_OURAY, window.TT_PACK_MOAB, window.TT_PACK_PALODURO, window.TT_PACK_HOTSPRINGS].filter(Boolean);
  }

  function attachGeo(pack) {
    if (!pack) return pack;
    if (pack.id === "ouray" && window.TT_TRAILS) pack.trailsGeo = window.TT_TRAILS;
    return pack;
  }

  function distMi(a, b) {
    var R = 3958.8;
    var dLat = (b.lat - a.lat) * Math.PI / 180;
    var dLon = (b.lon - a.lon) * Math.PI / 180;
    var la1 = a.lat * Math.PI / 180, la2 = b.lat * Math.PI / 180;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function normalize(s) {
    return String(s || "").toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  }

  function fromQuery(text) {
    var raw = window.TT_DEST && TT_DEST.normalizeQuery ? TT_DEST.normalizeQuery(text) : text;
    var q = normalize(raw);
    if (!q) return null;
    var packs = list();
    for (var i = 0; i < packs.length; i++) {
      var p = packs[i];
      var aliases = (p.aliases || []).concat([p.name, p.label, p.id, (p.name + " " + p.state), (p.name + ", " + p.state)]);
      for (var j = 0; j < aliases.length; j++) {
        var a = normalize(aliases[j]);
        if (!a) continue;
        if (q === a || q === a + " " + String(p.state).toLowerCase() || q.indexOf(a) === 0 && q.length <= a.length + 4) {
          return attachGeo(p);
        }
        if (a.indexOf(q) === 0 && q.length >= 4) return attachGeo(p);
      }
    }
    /* Landmark-style: "palo duro canyon", "canyon texas" handled by aliases. */
    return null;
  }

  function matchDest(dest) {
    if (!dest) return null;
    var byName = fromQuery((dest.name || "") + (dest.state ? ", " + dest.state : ""));
    if (byName) return byName;
    var packs = list();
    var best = null, bestMi = 1e9;
    for (var i = 0; i < packs.length; i++) {
      var p = packs[i];
      var mi = distMi(dest, p.center);
      var radius = (window.TT_RADIUS && TT_RADIUS.of(dest)) || 50;
      if (mi <= radius && mi < bestMi) { best = p; bestMi = mi; }
    }
    return attachGeo(best);
  }

  function destFromPack(pack, source) {
    return {
      name: pack.name,
      state: pack.state,
      lat: pack.center.lat,
      lon: pack.center.lon,
      source: source || "pack",
      packId: pack.id,
      display: pack.name + (pack.state ? ", " + pack.state : ""),
      radiusMi: (window.TT_RADIUS && TT_RADIUS.SEARCH_MI) || 50
    };
  }

  function suggest(text) {
    var q = normalize(text);
    if (!q || q.length < 1) return [];
    return list().filter(function (p) {
      return normalize(p.name).indexOf(q) >= 0 || (p.aliases || []).some(function (a) { return normalize(a).indexOf(q) >= 0; });
    }).map(function (p) { return destFromPack(p, "pack"); });
  }

  return {
    list: list,
    fromQuery: fromQuery,
    matchDest: matchDest,
    destFromPack: destFromPack,
    defaultDest: function () { return Object.assign({}, DEFAULT); },
    suggest: suggest,
    distMi: distMi,
    attachGeo: attachGeo
  };
})();
