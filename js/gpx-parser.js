/* Pure client-side GPX parser: supports <trk>, <rte>, and <wpt>,
   route statistics (distance, elevation gain/min/max), bounding box, and point-to-route distance. */
(function () {
  "use strict";

  var EARTH_RADIUS_MI = 3958.7613;
  var METERS_TO_FEET = 3.28084;

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineMiles(lat1, lon1, lat2, lon2) {
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * EARTH_RADIUS_MI * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function textOf(parent, tag) {
    if (!parent) return "";
    var els = parent.getElementsByTagName(tag);
    if (!els || !els.length) return "";
    return String(els[0].textContent || "").trim();
  }

  function parsePoint(el) {
    var lat = parseFloat(el.getAttribute("lat"));
    var lon = parseFloat(el.getAttribute("lon"));
    if (!isFinite(lat) || !isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    var eleStr = textOf(el, "ele");
    var ele = eleStr !== "" ? parseFloat(eleStr) : null;
    if (ele !== null && !isFinite(ele)) ele = null;
    return { lat: lat, lon: lon, ele: ele };
  }

  function parseGPX(xmlText, fallbackName) {
    if (!xmlText || !String(xmlText).trim()) {
      throw new Error("The GPX file is empty.");
    }
    var parser = new DOMParser();
    var doc = parser.parseFromString(String(xmlText), "application/xml");
    var parseErr = doc.getElementsByTagName("parsererror");
    if (parseErr && parseErr.length) {
      throw new Error("Could not parse this file as valid GPX XML.");
    }

    var meta = doc.getElementsByTagName("metadata")[0] || null;
    var docName = textOf(meta, "name");
    var docDesc = textOf(meta, "desc");

    var tracks = [];
    var trkEls = doc.getElementsByTagName("trk");
    for (var i = 0; i < trkEls.length; i++) {
      var trkEl = trkEls[i];
      var trkName = textOf(trkEl, "name");
      var segEls = trkEl.getElementsByTagName("trkseg");
      var segments = [];
      for (var s = 0; s < segEls.length; s++) {
        var ptEls = segEls[s].getElementsByTagName("trkpt");
        var pts = [];
        for (var p = 0; p < ptEls.length; p++) {
          var pt = parsePoint(ptEls[p]);
          if (pt) pts.push(pt);
        }
        if (pts.length) segments.push(pts);
      }
      if (segments.length) {
        tracks.push({ name: trkName, segments: segments });
      }
    }

    var routes = [];
    var rteEls = doc.getElementsByTagName("rte");
    for (var r = 0; r < rteEls.length; r++) {
      var rteEl = rteEls[r];
      var rteName = textOf(rteEl, "name");
      var rptEls = rteEl.getElementsByTagName("rtept");
      var rpts = [];
      for (var rp = 0; rp < rptEls.length; rp++) {
        var rpt = parsePoint(rptEls[rp]);
        if (rpt) rpts.push(rpt);
      }
      if (rpts.length) {
        routes.push({ name: rteName, points: rpts });
      }
    }

    var waypoints = [];
    var wptEls = doc.getElementsByTagName("wpt");
    for (var w = 0; w < wptEls.length; w++) {
      var wptEl = wptEls[w];
      var wpt = parsePoint(wptEl);
      if (wpt) {
        waypoints.push({
          lat: wpt.lat,
          lon: wpt.lon,
          ele: wpt.ele,
          name: textOf(wptEl, "name") || "Waypoint " + (w + 1),
          desc: textOf(wptEl, "desc") || textOf(wptEl, "cmt") || "",
          sym: textOf(wptEl, "sym") || ""
        });
      }
    }

    var allLines = [];
    tracks.forEach(function (t) {
      t.segments.forEach(function (seg) { allLines.push(seg); });
    });
    routes.forEach(function (rt) {
      allLines.push(rt.points);
    });

    if (!allLines.length && !waypoints.length) {
      throw new Error("No tracks, routes, or waypoints were found in this GPX file.");
    }

    var totalMiles = 0;
    var eleGainM = 0;
    var eleMinM = Infinity;
    var eleMaxM = -Infinity;
    var hasElevation = false;
    var totalPoints = 0;

    var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    function expandBounds(pt) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lon < minLon) minLon = pt.lon;
      if (pt.lon > maxLon) maxLon = pt.lon;
    }

    var flatPoints = [];
    allLines.forEach(function (line) {
      var lastEle = null;
      for (var k = 0; k < line.length; k++) {
        var pt = line[k];
        expandBounds(pt);
        flatPoints.push(pt);
        totalPoints++;
        if (k > 0) {
          totalMiles += haversineMiles(line[k - 1].lat, line[k - 1].lon, pt.lat, pt.lon);
        }
        if (pt.ele !== null) {
          hasElevation = true;
          if (pt.ele < eleMinM) eleMinM = pt.ele;
          if (pt.ele > eleMaxM) eleMaxM = pt.ele;
          if (lastEle === null) {
            lastEle = pt.ele;
          } else {
            var diff = pt.ele - lastEle;
            if (Math.abs(diff) >= 3) {
              if (diff > 0) eleGainM += diff;
              lastEle = pt.ele;
            }
          }
        }
      }
    });

    waypoints.forEach(function (wp) {
      expandBounds(wp);
      if (!flatPoints.length) flatPoints.push(wp);
      if (wp.ele !== null && !hasElevation) {
        hasElevation = true;
        if (wp.ele < eleMinM) eleMinM = wp.ele;
        if (wp.ele > eleMaxM) eleMaxM = wp.ele;
      }
    });

    // Downsample route points to <= 250 for fast point-to-route distance calculations
    var sampledPoints = [];
    if (flatPoints.length <= 250) {
      sampledPoints = flatPoints;
    } else {
      var step = Math.max(1, Math.floor(flatPoints.length / 250));
      for (var idx = 0; idx < flatPoints.length; idx += step) {
        sampledPoints.push(flatPoints[idx]);
      }
      if (sampledPoints[sampledPoints.length - 1] !== flatPoints[flatPoints.length - 1]) {
        sampledPoints.push(flatPoints[flatPoints.length - 1]);
      }
    }

    var cleanFallback = String(fallbackName || "").replace(/\.gpx$/i, "").replace(/[-_]+/g, " ").trim();
    var name =
      docName ||
      (tracks[0] && tracks[0].name) ||
      (routes[0] && routes[0].name) ||
      cleanFallback ||
      "Uploaded GPX Route";

    var firstLine = allLines[0] || null;
    var startPoint = firstLine ? firstLine[0] : waypoints[0] || null;
    var lastLine = allLines.length ? allLines[allLines.length - 1] : null;
    var endPoint = lastLine ? lastLine[lastLine.length - 1] : null;

    return {
      name: name,
      desc: docDesc,
      tracks: tracks,
      routes: routes,
      lines: allLines,
      waypoints: waypoints,
      sampledPoints: sampledPoints,
      startPoint: startPoint,
      endPoint: endPoint,
      bounds: { south: minLat, west: minLon, north: maxLat, east: maxLon },
      stats: {
        distanceMi: totalMiles,
        hasElevation: hasElevation,
        elevationGainFt: hasElevation ? Math.round(eleGainM * METERS_TO_FEET) : null,
        elevationMinFt: hasElevation && isFinite(eleMinM) ? Math.round(eleMinM * METERS_TO_FEET) : null,
        elevationMaxFt: hasElevation && isFinite(eleMaxM) ? Math.round(eleMaxM * METERS_TO_FEET) : null,
        waypointCount: waypoints.length,
        trackCount: tracks.length + routes.length,
        pointCount: totalPoints
      }
    };
  }

  function distanceToRouteMiles(lat, lon, sampledPoints) {
    if (!sampledPoints || !sampledPoints.length) return 0;
    var minD = Infinity;
    for (var i = 0; i < sampledPoints.length; i++) {
      var d = haversineMiles(lat, lon, sampledPoints[i].lat, sampledPoints[i].lon);
      if (d < minD) minD = d;
    }
    return isFinite(minD) ? minD : 0;
  }

  window.TK_GPX = {
    parse: parseGPX,
    haversineMiles: haversineMiles,
    distanceToRouteMiles: distanceToRouteMiles
  };
})();
