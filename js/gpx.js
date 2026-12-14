/* GPX 1.1 builder. Runs fully in the browser. All coordinates are approximate sample data. */
window.TT_GPX = (function () {
  var SAFETY = "Sample route, approximate coordinates, not for navigation. Verify roads, closures and conditions before you go.";

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  }
  function num(n) { return Number(n).toFixed(5); }

  function distKm(a, b) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  /* Approximate track between ordered points: interpolated with a gentle deterministic wiggle. */
  function trackThrough(points) {
    var out = [];
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i], b = points[i + 1];
      var km = distKm(a, b);
      var steps = Math.max(4, Math.min(40, Math.ceil(km / 0.8)));
      var dx = b.lon - a.lon, dy = b.lat - a.lat;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var px = -dy / len, py = dx / len;
      var amp = Math.min(0.006, len * 0.06);
      for (var s = 0; s < steps; s++) {
        var t = s / steps;
        var w = Math.sin(t * Math.PI) * Math.sin(t * 9 + i * 1.7) * amp;
        out.push({ lat: a.lat + dy * t + py * w, lon: a.lon + dx * t + px * w });
      }
    }
    if (points.length) out.push({ lat: points[points.length - 1].lat, lon: points[points.length - 1].lon });
    return out;
  }

  function trackKm(pts) {
    var k = 0;
    for (var i = 1; i < pts.length; i++) k += distKm(pts[i - 1], pts[i]);
    return k;
  }

  /* spec: { name, desc, wpts:[{lat,lon,name,desc,sym,type}], routes:[{name,desc,pts:[{lat,lon,name}]}], tracks:[{name,desc,pts:[{lat,lon}]}] } */
  function build(spec) {
    var x = [];
    x.push('<?xml version="1.0" encoding="UTF-8"?>');
    x.push('<gpx version="1.1" creator="TK Adventure Co. Beta (sample data)" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">');
    x.push("  <metadata>");
    x.push("    <name>" + esc(spec.name) + "</name>");
    x.push("    <desc>" + esc((spec.desc ? spec.desc + " " : "") + SAFETY) + "</desc>");
    x.push("    <time>" + new Date().toISOString() + "</time>");
    x.push("  </metadata>");
    (spec.wpts || []).forEach(function (w) {
      x.push('  <wpt lat="' + num(w.lat) + '" lon="' + num(w.lon) + '">');
      x.push("    <name>" + esc(w.name) + "</name>");
      if (w.desc) x.push("    <desc>" + esc(w.desc) + "</desc>");
      if (w.sym) x.push("    <sym>" + esc(w.sym) + "</sym>");
      if (w.type) x.push("    <type>" + esc(w.type) + "</type>");
      x.push("  </wpt>");
    });
    (spec.routes || []).forEach(function (r) {
      x.push("  <rte>");
      x.push("    <name>" + esc(r.name) + "</name>");
      if (r.desc) x.push("    <desc>" + esc(r.desc) + "</desc>");
      r.pts.forEach(function (p) {
        x.push('    <rtept lat="' + num(p.lat) + '" lon="' + num(p.lon) + '">' + (p.name ? "<name>" + esc(p.name) + "</name>" : "") + "</rtept>");
      });
      x.push("  </rte>");
    });
    (spec.tracks || []).forEach(function (t) {
      x.push("  <trk>");
      x.push("    <name>" + esc(t.name) + "</name>");
      if (t.desc) x.push("    <desc>" + esc(t.desc) + "</desc>");
      /* t.segs (optional): several separate segments, e.g. pieces of a trail that do not connect. */
      (t.segs || [t.pts || []]).forEach(function (seg) {
        x.push("    <trkseg>");
        seg.forEach(function (p) { x.push('      <trkpt lat="' + num(p.lat) + '" lon="' + num(p.lon) + '"/>'); });
        x.push("    </trkseg>");
      });
      x.push("  </trk>");
    });
    x.push("</gpx>");
    return x.join("\n") + "\n";
  }

  return { build: build, trackThrough: trackThrough, trackKm: trackKm, distKm: distKm, SAFETY: SAFETY };
})();
