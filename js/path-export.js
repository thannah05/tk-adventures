/* Route paths for GPX and KMZ exports.
   - Road legs between stops (camp or lodging to a trailhead, between trails, back to camp) come from free,
     no-key routing services: the public OSRM demo server, then the FOSSGIS Valhalla server.
   - Trail and road lines come from stored OpenStreetMap geometry, or are fetched from Overpass (out geom)
     for OpenStreetMap ways and relations picked in search results.
   - Only when routing fails does a leg fall back to a straight line, and that leg is named and described as one.
   Also builds KML and KMZ versions of the same export. */
window.TT_PATH = (function () {
  "use strict";
  var legCache = {}, geomCache = {};
  var OVERPASS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter"];

  function distKm(a, b) { return window.TT_GPX.distKm(a, b); }
  function key(a, b) { return [a.lat.toFixed(5), a.lon.toFixed(5), b.lat.toFixed(5), b.lon.toFixed(5)].join(","); }
  function ll(p) { return { lat: p.lat, lon: p.lon }; }

  function fetchJson(url, opts, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 15000);
    opts = opts || {}; if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }, function (e) { clearTimeout(t); throw e; });
  }

  function osrm(a, b) {
    var url = "https://router.project-osrm.org/route/v1/driving/" + a.lon.toFixed(6) + "," + a.lat.toFixed(6) + ";" + b.lon.toFixed(6) + "," + b.lat.toFixed(6) + "?overview=full&geometries=geojson&steps=false";
    return fetchJson(url, {}, 15000).then(function (j) {
      if (j.code !== "Ok" || !j.routes || !j.routes[0]) throw new Error("OSRM " + j.code);
      var pts = j.routes[0].geometry.coordinates.map(function (c) { return { lat: c[1], lon: c[0] }; });
      if (pts.length < 2) throw new Error("OSRM empty");
      return { pts: pts, src: "OSRM" };
    });
  }
  function nothing() { return null; }
  function plen(pts) { var k = 0; for (var i = 1; i < pts.length; i++) k += distKm(pts[i - 1], pts[i]); return k; }
  function byLen(x, y) { return plen(x.pts) - plen(y.pts); }
  function decodePolyline6(str) {
    var pts = [], i = 0, lat = 0, lon = 0;
    while (i < str.length) {
      var shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += (result & 1) ? ~(result >> 1) : (result >> 1);
      shift = 0; result = 0;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lon += (result & 1) ? ~(result >> 1) : (result >> 1);
      pts.push({ lat: lat / 1e6, lon: lon / 1e6 });
    }
    return pts;
  }
  function valhalla(a, b, costing) {
    var body = { locations: [{ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }], costing: costing || "auto" };
    var url = "https://valhalla1.openstreetmap.de/route?json=" + encodeURIComponent(JSON.stringify(body));
    return fetchJson(url, {}, 15000).then(function (j) {
      var legs = j.trip && j.trip.legs;
      if (!legs || !legs.length) throw new Error("Valhalla empty");
      var pts = [];
      legs.forEach(function (l) { decodePolyline6(l.shape).forEach(function (p) { if (!pts.length || distKm(pts[pts.length - 1], p) > 0.0005) pts.push(p); }); });
      if (pts.length < 2) throw new Error("Valhalla empty");
      return { pts: pts, src: "Valhalla " + (costing || "auto") };
    });
  }

  /* Road route from a to b. Resolves { pts, routed, src, note }. */
  function leg(a, b) {
    a = ll(a); b = ll(b);
    var k = key(a, b);
    if (legCache[k]) return legCache[k];
    var p;
    if (distKm(a, b) < 0.03) p = Promise.resolve({ pts: [a, b], routed: true, src: "same spot", note: "" });
    else p = Promise.all([osrm(a, b).catch(nothing), valhalla(a, b, "auto").catch(nothing), valhalla(a, b, "bicycle").catch(nothing)])
      .then(function (rs) {
        /* Take the shortest road route. The bicycle profile may use tracks and paths that the car profiles skip,
           which matters on back roads between trail ends; it is only used when it is clearly shorter. */
        /* A router snaps each end to the nearest road it can use. Some routers snap a stop on a rough
           4WD road to a highway miles away, so prefer routes that actually reach both ends. */
        function snapGap(r) { return distKm(a, r.pts[0]) + distKm(b, r.pts[r.pts.length - 1]); }
        function reaches(r) { return distKm(a, r.pts[0]) <= 0.5 && distKm(b, r.pts[r.pts.length - 1]) <= 0.5; }
        var good = rs.filter(function (r) { return r && reaches(r); });
        if (!good.length) {
          var any = rs.filter(Boolean);
          if (!any.length) throw new Error("no route");
          var minGap = Math.min.apply(null, any.map(snapGap));
          good = any.filter(function (r) { return snapGap(r) <= minGap + 0.2; });
        }
        var car = good.filter(function (r) { return r.src.indexOf("bicycle") < 0; }).sort(byLen)[0] || null, bike = good.filter(function (r) { return r.src.indexOf("bicycle") >= 0; })[0] || null, best = car;
        if (bike && (!car || plen(bike.pts) < 0.75 * plen(car.pts))) best = bike;
        if (!best) throw new Error("no route");
        var pts = best.pts.slice();
        /* Tie the route ends to the exact stop coordinates when the snapped road point is close. */
        if (distKm(a, pts[0]) > 0.0005 && distKm(a, pts[0]) < 0.5) pts.unshift(a);
        if (distKm(b, pts[pts.length - 1]) > 0.0005 && distKm(b, pts[pts.length - 1]) < 0.5) pts.push(b);
        return { pts: pts, routed: true, src: best.src, note: "" };
      })
      .catch(function () {
        return { pts: [a, b], routed: false, src: "none", note: "Straight line: road routing was unavailable when this file was made." };
      });
    legCache[k] = p;
    return p;
  }

  /* ---- OpenStreetMap geometry for search results ---- */
  function overpass(q) {
    var i = 0;
    function next() {
      if (i >= OVERPASS.length) return Promise.reject(new Error("Overpass unavailable"));
      var url = OVERPASS[i++];
      return fetchJson(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: "data=" + encodeURIComponent(q) }, 30000)
        .then(function (j) { if (!j || !Array.isArray(j.elements)) throw new Error("bad"); return j; }).catch(next);
    }
    return next();
  }
  /* Retry the mirror list a couple of times: public Overpass servers are often busy. */
  function overpassRetry(q) {
    return overpass(q).catch(function () { return new Promise(function (r) { setTimeout(r, 2000); }).then(function () { return overpass(q); }); })
      .catch(function () { return new Promise(function (r) { setTimeout(r, 4000); }).then(function () { return overpass(q); }); });
  }
  function escRe(s) { return String(s).replace(/[\\^$.|?*+()\[\]{}"]/g, "\\$&"); }

  function stitch(segs) {
    segs = segs.filter(function (s) { return s && s.length > 1; }).map(function (s) { return s.slice(); });
    var paths = [];
    while (segs.length) {
      var cur = segs.shift(), grew = true;
      while (grew) {
        grew = false;
        for (var i = 0; i < segs.length; i++) {
          var s = segs[i], head = cur[0], tail = cur[cur.length - 1];
          var near = function (x, y) { return distKm(x, y) < 0.005; };
          if (near(tail, s[0])) cur = cur.concat(s.slice(1));
          else if (near(tail, s[s.length - 1])) cur = cur.concat(s.slice(0, -1).reverse());
          else if (near(head, s[s.length - 1])) cur = s.slice(0, -1).concat(cur);
          else if (near(head, s[0])) cur = s.slice(1).reverse().concat(cur);
          else continue;
          segs.splice(i, 1); grew = true; break;
        }
      }
      paths.push(cur);
    }
    return paths;
  }

  /* it: search result with id like "w123" / "r456". Resolves array of paths (each [{lat,lon}]) or null. */
  function osmPaths(it) {
    var m = /^([wrn])(\d+)$/.exec(it.id || "");
    if (!m || m[1] === "n") return Promise.resolve(null);
    if (geomCache[it.id]) return geomCache[it.id];
    var type = m[1] === "w" ? "way" : "relation", id = m[2];
    var q = "[out:json][timeout:25];" + type + "(" + id + ");out geom tags;";
    if (type === "way" && it.name && !it.unnamed) {
      q = "[out:json][timeout:25];way(" + id + ");out geom tags;way(around:20000," + it.lat.toFixed(5) + "," + it.lon.toFixed(5) + ')["name"="' + String(it.name).replace(/["\\]/g, "\\$&") + '"];out geom tags;';
    }
    var p = overpassRetry(q).then(function (j) {
      var segs = [], first = null;
      j.elements.forEach(function (e) {
        if (e.type === "way" && e.geometry) {
          if (String(e.id) === id) first = e;
          segs.push(e.geometry.filter(Boolean).map(function (g) { return { lat: g.lat, lon: g.lon }; }));
        } else if (e.type === "relation" && e.members) {
          e.members.forEach(function (mm) {
            if (mm.type === "way" && mm.geometry && (!mm.role || !/^(alternative|approach|excursion|connection)$/.test(mm.role)))
              segs.push(mm.geometry.filter(Boolean).map(function (g) { return { lat: g.lat, lon: g.lon }; }));
          });
        }
      });
      if (type === "way" && first && first.tags && first.tags.highway) {
        /* Keep only same-name ways of the same kind, to avoid joining unrelated roads. */
        var hw = first.tags.highway;
        segs = j.elements.filter(function (e) { return e.type === "way" && e.geometry && (String(e.id) === id || (e.tags && e.tags.highway === hw)); })
          .map(function (e) { return e.geometry.filter(Boolean).map(function (g) { return { lat: g.lat, lon: g.lon }; }); });
      }
      var paths = stitch(segs);
      return paths.length ? paths : null;
    }).catch(function () { return null; });
    geomCache[it.id] = p;
    return p;
  }

  /* Order paths into a chain starting nearest to `from`. Returns flat list of pieces: { path } */
  function chain(paths, from) {
    var left = paths.map(function (p) { return p.slice(); }), out = [], cur = from;
    while (left.length) {
      var bi = 0, brev = false, bd = Infinity;
      left.forEach(function (p, i) {
        var d0 = distKm(cur, p[0]), d1 = distKm(cur, p[p.length - 1]);
        if (d0 < bd) { bd = d0; bi = i; brev = false; }
        if (d1 < bd) { bd = d1; bi = i; brev = true; }
      });
      var p = left.splice(bi, 1)[0];
      if (brev) p.reverse();
      out.push(p); cur = p[p.length - 1];
    }
    return out;
  }

  function pathKm(pts) { var k = 0; for (var i = 1; i < pts.length; i++) k += distKm(pts[i - 1], pts[i]); return k; }


  /* ---- stored trail lines (same geometry the map draws) ---- */
  function norm(s) { return String(s || "").toLowerCase().replace(/&/g, " and ").replace(/\bn things\b/g, " and things ").replace(/[^a-z0-9]+/g, " ").trim(); }
  function geoPts(key) {
    var g = key && window.TT_TRAIL_GEO && TT_TRAIL_GEO[key];
    return g && g.pts && g.pts.length > 1 ? g.pts.map(function (p) { return { lat: p[0], lon: p[1] }; }) : null;
  }
  /* it: planner stop { id, trail, title }. Returns [{lat,lon}] or null. */
  function storedLine(it) {
    if (!it) return null;
    var ids = [it.trail, it.id].filter(Boolean).map(String);
    var i, pts;
    for (i = 0; i < ids.length; i++) {
      var t = window.TT_TRAILS && TT_TRAILS[ids[i]];
      if (t && t.pts && t.pts.length > 1) return t.pts.map(function (p) { return Array.isArray(p) ? { lat: p[0], lon: p[1] } : { lat: p.lat, lon: p.lon }; });
      pts = geoPts(ids[i]); if (pts) return pts;
    }
    var list = window.TT_TRAIL_GUIDE && TT_TRAIL_GUIDE.list;
    if (!list) return null;
    var title = norm(it.title || it.name);
    for (i = 0; i < list.length; i++) {
      var g = list[i];
      if (ids.indexOf(g.id) >= 0 || (title && norm(g.name) === title)) { pts = geoPts(g.geo); if (pts) return pts; }
    }
    return null;
  }
  function isTrailStop(it) {
    if (!it) return false;
    if (it.trail || it.kind === "trail") return true;
    return /^(offroad|hiking)$/.test(it.act || "");
  }
  /* Look up a named trail or road line in OpenStreetMap near a point. Resolves paths or null. */
  function namedPaths(name, lat, lon) {
    if (!name) return Promise.resolve(null);
    var k = "n|" + name + "|" + lat.toFixed(3) + "," + lon.toFixed(3);
    if (geomCache[k]) return geomCache[k];
    var n = String(name).replace(/["\\]/g, "\\$&");
    var at = "(around:6000," + lat.toFixed(5) + "," + lon.toFixed(5) + ")";
    var q = "[out:json][timeout:25];(way" + at + '["name"="' + n + '"];relation' + at + '["name"="' + n + '"]["type"~"route|multipolygon"];);out geom tags;';
    var p = overpassRetry(q).then(function (j) {
      var segs = [], rel = [];
      j.elements.forEach(function (e) {
        if (e.type === "relation" && e.members) e.members.forEach(function (mm) { if (mm.type === "way" && mm.geometry) rel.push(mm.geometry.filter(Boolean).map(function (g) { return { lat: g.lat, lon: g.lon }; })); });
        else if (e.type === "way" && e.geometry) segs.push(e.geometry.filter(Boolean).map(function (g) { return { lat: g.lat, lon: g.lon }; }));
      });
      var use = rel.length ? rel : segs;
      var paths = stitch(use);
      return paths.length ? paths : null;
    }).catch(function () { return null; });
    geomCache[k] = p;
    return p;
  }

  /* ---- KML / KMZ ---- */
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function coord(p) { return Number(p.lon).toFixed(6) + "," + Number(p.lat).toFixed(6) + ",0"; }
  function kml(spec) {
    var x = ['<?xml version="1.0" encoding="UTF-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'];
    x.push("<name>" + esc(spec.name) + "</name>");
    x.push("<description>" + esc((spec.desc ? spec.desc + " " : "") + window.TT_GPX.SAFETY) + "</description>");
    x.push('<Style id="trail"><LineStyle><color>ff2a6fd6</color><width>4</width></LineStyle></Style>');
    x.push('<Style id="road"><LineStyle><color>ffd68a2a</color><width>4</width></LineStyle></Style>');
    x.push('<Style id="straight"><LineStyle><color>ff888888</color><width>3</width></LineStyle></Style>');
    (spec.wpts || []).forEach(function (w) {
      x.push("<Placemark><name>" + esc(w.name) + "</name>" + (w.desc ? "<description>" + esc(w.desc) + "</description>" : "") +
        "<Point><coordinates>" + coord(w) + "</coordinates></Point></Placemark>");
    });
    function line(t, kind) {
      if (!t.pts || t.pts.length < 2) return;
      var style = /straight/i.test(t.name || "") ? "straight" : kind;
      x.push("<Placemark><name>" + esc(t.name) + "</name>" + (t.desc ? "<description>" + esc(t.desc) + "</description>" : "") +
        "<styleUrl>#" + style + "</styleUrl><LineString><tessellate>1</tessellate><coordinates>" +
        t.pts.map(coord).join(" ") + "</coordinates></LineString></Placemark>");
    }
    (spec.tracks || []).forEach(function (t) {
      if (t.segs) t.segs.forEach(function (s) { line({ name: t.name, desc: t.desc, pts: s }, "trail"); });
      else line(t, "trail");
    });
    /* Routes are lists of stops; the tracks above carry the road and trail path, so routes are not drawn again. */
    x.push("</Document></kml>");
    return x.join("\n") + "\n";
  }
  var CRC = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { var c = 0xffffffff; for (var i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  /* KMZ = zip with one stored (uncompressed) doc.kml. */
  function kmzBlob(kmlText) {
    var enc = new TextEncoder(), data = enc.encode(kmlText), name = enc.encode("doc.kml"), crc = crc32(data);
    var lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x5c21, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    var cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true); cd.setUint16(14, 0x5c21, true); cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true); cd.setUint16(28, name.length, true);
    cd.setUint32(42, 0, true);
    var cdOff = 30 + name.length + data.length;
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
    end.setUint32(12, 46 + name.length, true); end.setUint32(16, cdOff, true);
    return new Blob([lh.buffer, name, data, cd.buffer, name, end.buffer], { type: "application/vnd.google-earth.kmz" });
  }

  /* Summary sentence for status lines. */
  function summary(stats) {
    var s = "Tracks follow roads and trails";
    if (stats && stats.straight) s += "; " + stats.straight + " leg" + (stats.straight === 1 ? " is a straight line because road routing was unavailable" : "s are straight lines because road routing was unavailable");
    return s + ".";
  }

  return { storedLine: storedLine, isTrailStop: isTrailStop, namedPaths: namedPaths, leg: leg, osmPaths: osmPaths, chain: chain, stitch: stitch, pathKm: pathKm, kml: kml, kmzBlob: kmzBlob, summary: summary, distKm: distKm };
})();
