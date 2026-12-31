/* TK Adventure Co. — export currently shown pins as a waypoints-only GPX file.
   Symbols follow Garmin / Gaia / CalTopo / onX conventions so the file imports cleanly. */
(function () {
  "use strict";

  function xmlEscape(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function slug(s) {
    return String(s || "area")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "area";
  }

  function todayStamp() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function categoryMeta(p) {
    var cat = p.category || "mustsee";
    var sub = p.subtype || "";
    if (p.privateCampSpot) return { type: "Campground", sym: "Campground" };
    if (cat === "camp") {
      if (p.campKind === "rv" || /rv/i.test(sub)) return { type: "RV Park", sym: "RV Park" };
      if (p.campKind === "dispersed" || /dispersed|backcountry/i.test(sub)) return { type: "Campground", sym: "Campground" };
      return { type: "Campground", sym: "Campground" };
    }
    if (cat === "hiking") return { type: "Trailhead", sym: "Trailhead" };
    if (cat === "ohv") {
      if (p.ohvKind === "trail" || p.placeKind === "boh" || /trail/i.test(sub)) return { type: "ATV Trail", sym: "Trailhead" };
      return { type: "ATV Area", sym: "ATV" };
    }
    if (cat === "fuel") return { type: "Gas Station", sym: "Gas Station" };
    if (cat === "poi") {
      if (p.poiKind === "repair" || /repair|mechanic/i.test(sub)) return { type: "Car Repair", sym: "Car" };
      return { type: "Restaurant", sym: "Restaurant" };
    }
    if (cat === "emergency") {
      if (/hospital|clinic|medical/i.test(sub)) return { type: "Medical Facility", sym: "Medical Facility" };
      if (/police/i.test(sub)) return { type: "Police", sym: "Police Station" };
      return { type: "Emergency", sym: "Medical Facility" };
    }
    if (cat === "mustsee") {
      if (p.mustseeKind === "peak" || /peak|summit/i.test(sub)) return { type: "Summit", sym: "Summit" };
      return { type: "Scenic Area", sym: "Scenic Area" };
    }
    if (cat === "radio") return { type: "Radio", sym: "Information" };
    if (cat === "club") return { type: "Club Event", sym: "Flag, Blue" };
    return { type: sub || "Waypoint", sym: "Waypoint" };
  }

  function descFor(p) {
    var lines = [];
    var meta = categoryMeta(p);
    lines.push((p.category || "place") + (p.subtype ? " · " + p.subtype : ""));
    if (p.difficultyLabel || p.difficulty) lines.push("Difficulty: " + (p.difficultyLabel || p.difficulty));
    if (p.address) lines.push("Address: " + p.address);
    if (p.phone) lines.push("Phone: " + p.phone);
    if (p.website) lines.push("Website: " + p.website);
    if (p.description) lines.push(p.description);
    if (p.city || p.state) lines.push([p.city, p.state].filter(Boolean).join(", "));
    lines.push("Symbol: " + meta.sym);
    return lines.join("\n");
  }

  function placesForExport(opts) {
    opts = opts || {};
    var places = [];
    if (opts.favoritesOnly && window.TK_FAVORITES && TK_FAVORITES.list) {
      var favs = TK_FAVORITES.list();
      if (opts.savedAreaId && TK_FAVORITES.favoritesInArea) favs = TK_FAVORITES.favoritesInArea(opts.savedAreaId);
      places = favs.map(function (r) {
        var snap = r.snapshot || {};
        return {
          id: r.item_key || r.id,
          name: r.name,
          lat: Number(r.lat),
          lon: Number(r.lon),
          category: r.category || snap.category,
          subtype: snap.subtype || r.category,
          address: snap.address || "",
          phone: snap.phone || "",
          website: snap.website || "",
          difficulty: snap.difficulty || "",
          difficultyLabel: snap.difficultyLabel || "",
          description: snap.description || "",
          city: r.city || snap.city,
          state: r.state || snap.state,
          poiKind: snap.poiKind,
          campKind: snap.campKind,
          ohvKind: snap.ohvKind,
          mustseeKind: snap.mustseeKind
        };
      });
    } else if (window.TK_APP && TK_APP.getVisiblePlaces) {
      places = TK_APP.getVisiblePlaces();
    }
    if (!opts.favoritesOnly && window.TK_CAMP_SPOTS && TK_CAMP_SPOTS.exportPlaces) {
      places = (places || []).concat(TK_CAMP_SPOTS.exportPlaces());
    }
    return (places || []).filter(function (p) {
      return p && isFinite(Number(p.lat)) && isFinite(Number(p.lon)) && p.name;
    });
  }

  function tripXmlEscape(s) {
    // XML 1.0 cannot contain most control characters or unpaired surrogates.
    var clean = Array.from(String(s == null ? "" : s)).filter(function (ch) {
      var n = ch.codePointAt(0);
      return n === 9 || n === 10 || n === 13 ||
        (n >= 32 && n <= 0xD7FF) || (n >= 0xE000 && n <= 0xFFFD) ||
        (n >= 0x10000 && n <= 0x10FFFF);
    }).join("");
    return xmlEscape(clean);
  }

  function tripGpxFilename(name) {
    var safe = String(name || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\.gpx\s*$/i, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "");
    if (!safe) safe = "trip";
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safe)) safe = "trip-" + safe;
    return safe + ".gpx";
  }

  function tripPoint(tag, p, i) {
    var meta = categoryMeta(p);
    var desc = p.categoryLabel || p.category || "Stop";
    if (p.note) desc += " - " + p.note;
    return [
      '  <' + tag + ' lat="' + Number(p.lat).toFixed(6) + '" lon="' + Number(p.lon).toFixed(6) + '">',
      "    <name>" + tripXmlEscape((i + 1) + ". " + (p.name || "Stop")) + "</name>",
      "    <desc>" + tripXmlEscape(desc) + "</desc>",
      "    <sym>" + tripXmlEscape(meta.sym) + "</sym>",
      "    <type>" + tripXmlEscape(meta.type) + "</type>",
      "  </" + tag + ">"
    ].join("\n");
  }

  function buildGpx(places, areaName, opts) {
    var trip = !!(opts && opts.trip);
    var now = new Date().toISOString();
    var parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8"?>');
    parts.push('<gpx version="1.1" creator="TK Adventure Co." xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">');
    parts.push("  <metadata>");
    parts.push("    <name>" + (trip ? tripXmlEscape(areaName) : xmlEscape(areaName)) + "</name>");
    parts.push("    <desc>" + (trip ? "Trip waypoints and route exported from TK Adventure Co. Route shows straight-line connections between stops." : "Waypoints exported from TK Adventure Co. No tracks or map tiles.") + "</desc>");
    parts.push("    <time>" + xmlEscape(now) + "</time>");
    parts.push("  </metadata>");
    places.forEach(function (p, i) {
      var meta = categoryMeta(p);
      if (trip) {
        parts.push(tripPoint("wpt", p, i));
        return;
      }
      parts.push('  <wpt lat="' + Number(p.lat).toFixed(6) + '" lon="' + Number(p.lon).toFixed(6) + '">');
      parts.push("    <name>" + xmlEscape(p.name) + "</name>");
      parts.push("    <desc>" + xmlEscape(descFor(p)) + "</desc>");
      parts.push("    <sym>" + xmlEscape(meta.sym) + "</sym>");
      parts.push("    <type>" + xmlEscape(meta.type) + "</type>");
      parts.push("  </wpt>");
    });
    if (trip) {
      parts.push("  <rte>");
      parts.push("    <name>" + tripXmlEscape(areaName) + "</name>");
      var routeDesc = "Stops in trip order (straight-line connections, not driving directions).";
      if (opts.notes) routeDesc += "\n" + opts.notes;
      parts.push("    <desc>" + tripXmlEscape(routeDesc) + "</desc>");
      places.forEach(function (p, i) {
        parts.push(tripPoint("rtept", p, i).split("\n").map(function (line) { return "  " + line; }).join("\n"));
      });
      parts.push("  </rte>");
    }
    parts.push("</gpx>");
    return parts.join("\n") + "\n";
  }

  function download(filename, text) {
    var blob = new Blob([text], { type: "application/gpx+xml" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 500);
  }

  function areaName() {
    if (window.TK_OFFLINE && TK_OFFLINE.coveringCurrentView) {
      var rec = TK_OFFLINE.coveringCurrentView();
      if (rec && rec.name) return rec.name;
    }
    if (window.TK_APP && TK_APP.pointScan && TK_APP.pointScan() && TK_APP.pointScan().name) {
      return TK_APP.pointScan().name;
    }
    var map = window.TK_APP && TK_APP.map;
    if (map && map.getCenter) {
      var c = map.getCenter();
      return "Near " + c.lat.toFixed(2) + ", " + (c.lng != null ? c.lng : c.lon).toFixed(2);
    }
    return "TK Adventure area";
  }

  function exportNow(opts) {
    opts = opts || {};
    var name = opts.name || areaName();
    var places = placesForExport(opts);
    if (!places.length) {
      alert("No pins are showing for the current filters.");
      return null;
    }
    var xml = buildGpx(places, name);
    var filename = slug(name) + "-" + todayStamp() + ".gpx";
    download(filename, xml);
    return { filename: filename, xml: xml, count: places.length };
  }

  function openDialog(opts) {
    opts = opts || {};
    var existing = document.getElementById("gpx-export-dialog");
    if (existing) existing.remove();
    var wrap = document.createElement("div");
    wrap.id = "gpx-export-dialog";
    wrap.className = "offline-dialog";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "gpx-export-title");
    var card = document.createElement("div");
    card.className = "offline-dialog-card";
    wrap.appendChild(card);
    var title = document.createElement("h2");
    title.id = "gpx-export-title";
    title.textContent = "Export pins (GPX)";
    card.appendChild(title);
    var visible = placesForExport({ favoritesOnly: false });
    var p = document.createElement("p");
    p.className = "offline-note";
    p.textContent = "Downloads waypoints only — no tracks and no map tiles — for pins currently shown with the active overlay filters. Your private camp spots are included when you are signed in. The file imports into onX, Gaia GPS, Garmin, and CalTopo.";
    card.appendChild(p);
    var count = document.createElement("p");
    count.className = "offline-estimate";
    count.id = "gpx-export-count";
    count.textContent = visible.length + " pin" + (visible.length === 1 ? "" : "s") + " will be exported.";
    card.appendChild(count);
    var favWrap = document.createElement("label");
    favWrap.className = "gpx-export-fav";
    var fav = document.createElement("input");
    fav.type = "checkbox";
    fav.id = "gpx-export-favorites";
    favWrap.appendChild(fav);
    favWrap.appendChild(document.createTextNode(" Export my favorites / saved area instead"));
    if (!(window.TK_FAVORITES && TK_FAVORITES.signedIn && TK_FAVORITES.signedIn())) {
      fav.disabled = true;
      favWrap.title = "Sign in to export favorites";
    }
    card.appendChild(favWrap);
    var btns = document.createElement("div");
    btns.className = "offline-dialog-btns";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn alt sm";
    cancel.textContent = "Cancel";
    var go = document.createElement("button");
    go.type = "button";
    go.className = "btn sm gold";
    go.id = "btn-gpx-export-download";
    go.textContent = "Download GPX";
    btns.appendChild(cancel);
    btns.appendChild(go);
    card.appendChild(btns);
    document.body.appendChild(wrap);
    cancel.addEventListener("click", function () { wrap.remove(); });
    wrap.addEventListener("mousedown", function (e) { if (e.target === wrap) wrap.remove(); });
    fav.addEventListener("change", function () {
      var list = placesForExport({ favoritesOnly: fav.checked, savedAreaId: opts.savedAreaId });
      count.textContent = list.length + " pin" + (list.length === 1 ? "" : "s") + " will be exported.";
    });
    go.addEventListener("click", function () {
      var result = exportNow({
        name: opts.name || areaName(),
        favoritesOnly: fav.checked,
        savedAreaId: opts.savedAreaId
      });
      if (result) wrap.remove();
    });
  }

  window.TK_GPX_EXPORT = {
    buildGpx: buildGpx,
    tripGpxFilename: tripGpxFilename,
    exportNow: exportNow,
    openDialog: openDialog,
    placesForExport: placesForExport,
    categoryMeta: categoryMeta
  };
})();
