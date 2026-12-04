/* Wikipedia geosearch and Wikidata around-query fallback for parks, lakes, and named outdoor places.
   Keyless, CORS-enabled. Wikipedia geosearch is capped at 10 km; Wikidata covers the full radius. */
window.TT_WIKI = (function () {
  "use strict";
  var CACHE_KEY = "trailtrip.wiki.v1";
  var TTL = 1000 * 60 * 60 * 12;
  var mem = {};
  try {
    var raw = localStorage.getItem(CACHE_KEY);
    if (raw) mem = JSON.parse(raw) || {};
  } catch (e) { mem = {}; }

  function save() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }
  function keyFor(kind, lat, lon, mi) {
    return kind + ":" + Number(lat).toFixed(2) + "," + Number(lon).toFixed(2) + ":" + Math.round(mi || 50);
  }
  function parsePoint(wkt) {
    var m = /Point\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i.exec(String(wkt || ""));
    if (!m) return null;
    return { lon: Number(m[1]), lat: Number(m[2]) };
  }
  function wikiUrl(title) {
    return "https://en.wikipedia.org/wiki/" + encodeURIComponent(String(title).replace(/ /g, "_"));
  }
  function fetchTimeout(url, opts, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 8000);
    opts = opts || {};
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).finally(function () { clearTimeout(timer); });
  }

  var TYPE_IDS = {
    nationalParks: ["Q46124", "Q893191", "Q18669875", "Q612741", "Q15243209", "Q3491290"],
    stateParks: ["Q46169"],
    lakes: ["Q23397", "Q131681"],
    hiking: ["Q11634", "Q500362"],
    offroad: []
  };

  function classifyName(name, typeLabel) {
    var n = (name || "") + " " + (typeLabel || "");
    if (/\b(ATV|OHV|ORV|off-?road|motocross|jeep park|4x4 park)\b/i.test(n)) return "offroad";
    if (/national (park|monument|recreation area|forest|grassland|seashore|lakeshore|preserve|historical park)\b/i.test(n)) return "nationalParks";
    if (/state (park|recreation area|forest|natural area)\b/i.test(n)) return "stateParks";
    if (/\b(lake|reservoir)\b/i.test(n)) return "lakes";
    if (/\b(trail|hiking|wilderness|falls|overlook|nature reserve)\b/i.test(n)) return "hiking";
    return "";
  }

  function rec(id, name, lat, lon, source, url, note) {
    return {
      id: id,
      name: name,
      note: note || "",
      lat: lat,
      lon: lon,
      url: url || "",
      source: source,
      sourceUrl: url || "",
      rating: null,
      checked: "December 4, 2026"
    };
  }

  function geosearch(lat, lon) {
    var radius = 10000;
    var url = "https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=" +
      encodeURIComponent(lat + "|" + lon) + "&gsradius=" + radius + "&gslimit=20&format=json&origin=*";
    return fetchTimeout(url, {}, 12000).then(function (r) {
      if (!r.ok) throw new Error("Wikipedia HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      return ((j.query && j.query.geosearch) || []).map(function (g) {
        return rec("wiki-" + g.pageid, g.title, g.lat, g.lon, "Wikipedia", wikiUrl(g.title), "Named place from Wikipedia geosearch (within about 6 miles).");
      });
    });
  }

  function sparql(lat, lon, radiusMi, kinds) {
    var km = Math.max(8, Math.min(120, Math.round((Number(radiusMi) || 50) * 1.609344)));
    var ids = [];
    kinds.forEach(function (k) { (TYPE_IDS[k] || []).forEach(function (id) { ids.push(id); }); });
    /* Always allow park/lake types so one query can be reused. */
    ["Q46124", "Q893191", "Q18669875", "Q612741", "Q46169", "Q23397", "Q131681"].forEach(function (id) {
      if (ids.indexOf(id) < 0) ids.push(id);
    });
    var values = ids.map(function (id) { return "wd:" + id; }).join(" ");
    var query = "SELECT ?item ?itemLabel ?coord ?typeLabel ?wikipedia WHERE {\n" +
      "  SERVICE wikibase:around {\n" +
      "    ?item wdt:P625 ?coord .\n" +
      "    bd:serviceParam wikibase:center \"Point(" + lon + " " + lat + ")\"^^geo:wktLiteral .\n" +
      "    bd:serviceParam wikibase:radius \"" + km + "\" .\n" +
      "  }\n" +
      "  ?item wdt:P31 ?type .\n" +
      "  VALUES ?type { " + values + " }\n" +
      "  OPTIONAL { ?wikipedia schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }\n" +
      "  SERVICE wikibase:label { bd:serviceParam wikibase:language \"en\". }\n" +
      "}\nLIMIT 40";
    var url = "https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query);
    return fetchTimeout(url, {
      headers: { "Accept": "application/sparql-results+json" }
    }, 12000).then(function (r) {
      if (!r.ok) throw new Error("Wikidata HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      var rows = (j.results && j.results.bindings) || [];
      return rows.map(function (b) {
        var pt = parsePoint(b.coord && b.coord.value);
        if (!pt) return null;
        var name = (b.itemLabel && b.itemLabel.value) || "";
        if (!name || /^Q\d+$/.test(name)) return null;
        var typeLabel = (b.typeLabel && b.typeLabel.value) || "";
        var itemUrl = (b.wikipedia && b.wikipedia.value) || (b.item && b.item.value) || "";
        var qid = ((b.item && b.item.value) || "").split("/").pop();
        return rec("wd-" + qid, name, pt.lat, pt.lon, "Wikidata", itemUrl, typeLabel ? typeLabel + " listed in Wikidata." : "Listed in Wikidata.");
      }).filter(Boolean);
    });
  }

  function lookup(kind, lat, lon, radiusMi, opts) {
    opts = opts || {};
    var k = keyFor(kind, lat, lon, radiusMi);
    if (!opts.fresh && mem[k] && mem[k].expires > Date.now()) return Promise.resolve(mem[k].data);
    var kinds = [kind];
    return Promise.all([
      sparql(lat, lon, radiusMi, kinds).catch(function () { return []; }),
      geosearch(lat, lon).catch(function () { return []; })
    ]).then(function (pair) {
      var seen = {};
      var out = [];
      pair[0].concat(pair[1]).forEach(function (item) {
        var cls = classifyName(item.name, item.note);
        if (kind === "lakes" && cls !== "lakes" && !/\b(lake|reservoir|fishing)\b/i.test(item.name + " " + item.note)) return;
        if (kind === "stateParks" && cls !== "stateParks" && !/state (park|recreation area|forest)/i.test(item.name)) return;
        if (kind === "nationalParks" && cls !== "nationalParks" && !/national (park|monument|recreation area|forest|grassland|preserve)/i.test(item.name)) return;
        if (kind === "offroad" && cls !== "offroad") return;
        if (kind === "hiking") {
          if (cls === "stateParks" || cls === "nationalParks" || cls === "lakes" || cls === "offroad") return;
          if (cls !== "hiking" && !/\b(trail|falls|wilderness|hike|overlook)\b/i.test(item.name)) return;
        }
        var sk = item.name.toLowerCase() + ":" + Number(item.lat).toFixed(3) + "," + Number(item.lon).toFixed(3);
        if (seen[sk]) return;
        seen[sk] = 1;
        if (window.TT_PACKS && TT_PACKS.distMi && TT_PACKS.distMi({ lat: lat, lon: lon }, item) > (Number(radiusMi) || 50) + 0.05) return;
        out.push(item);
      });
      mem[k] = { data: out, expires: Date.now() + TTL };
      save();
      return out;
    });
  }

  function lookupAll(lat, lon, radiusMi, opts) {
    opts = opts || {};
    var k = keyFor("all", lat, lon, radiusMi);
    if (!opts.fresh && mem[k] && mem[k].expires > Date.now()) return Promise.resolve(mem[k].data);
    var kinds = ["nationalParks", "stateParks", "lakes", "hiking", "offroad"];
    return Promise.all([
      /* Parks and lakes only — hiking/trail types make a 50-mile around-query too heavy. */
      sparql(lat, lon, radiusMi, ["nationalParks", "stateParks", "lakes"]).catch(function () { return []; }),
      geosearch(lat, lon).catch(function () { return []; })
    ]).then(function (pair) {
      var buckets = { nationalParks: [], stateParks: [], lakes: [], hiking: [], offroad: [] };
      var seen = {};
      pair[0].concat(pair[1]).forEach(function (item) {
        var cls = classifyName(item.name, item.note);
        if (!cls) {
          if (/\b(trail|falls|wilderness|hike|overlook)\b/i.test(item.name)) cls = "hiking";
          else return;
        }
        var sk = item.name.toLowerCase() + ":" + Number(item.lat).toFixed(3) + "," + Number(item.lon).toFixed(3);
        if (seen[sk]) return;
        seen[sk] = 1;
        if (window.TT_PACKS && TT_PACKS.distMi && TT_PACKS.distMi({ lat: lat, lon: lon }, item) > (Number(radiusMi) || 50) + 0.05) return;
        if (!buckets[cls]) return;
        buckets[cls].push(item);
      });
      kinds.forEach(function (kind) {
        buckets[kind].sort(function (a, b) {
          var da = (window.TT_PACKS && TT_PACKS.distMi) ? TT_PACKS.distMi({ lat: lat, lon: lon }, a) : 0;
          var db = (window.TT_PACKS && TT_PACKS.distMi) ? TT_PACKS.distMi({ lat: lat, lon: lon }, b) : 0;
          return da - db;
        });
        buckets[kind] = buckets[kind].slice(0, 16);
      });
      mem[k] = { data: buckets, expires: Date.now() + TTL };
      save();
      return buckets;
    });
  }

  return { lookup: lookup, lookupAll: lookupAll, classifyName: classifyName };
})();
