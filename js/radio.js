/* Radio and emergency info for a point: NOAA Weather Radio transmitters, ham and GMRS repeaters.
   Reads static JSON in data/radio/ that a monthly GitHub Action refreshes (tools/fetch-radio.py).
   Sources: NOAA NWS NWR station listing (public domain) and Hearham.com's free repeater listing.
   RepeaterBook is not used: its API needs an approved token and its terms forbid bulk copies. */
window.TT_RADIO = (function () {
  "use strict";
  var BASE = "data/radio/";
  var NEAR = 100, WIDE = 200;
  var CAP = { ham: 25, gmrs: 10, nwr: 6 };
  var MIN = { ham: 6, gmrs: 1, nwr: 2 };
  var WX = { "162.550": "WX1", "162.400": "WX2", "162.475": "WX3", "162.425": "WX4", "162.450": "WX5", "162.500": "WX6", "162.525": "WX7" };
  var memo = {}, metaP = null, nwrP = null, tileP = {};

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function distMi(a, b) {
    var R = 3958.8, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r;
    var h = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) * Math.sin(dn / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function getJson(path) {
    return fetch(BASE + path, { cache: "default" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status + " for " + path); return r.json(); });
  }
  function meta() { return metaP || (metaP = getJson("meta.json").catch(function (e) { metaP = null; throw e; })); }
  function nwrAll() { return nwrP || (nwrP = getJson("nwr.json").then(function (j) { return j.items || []; }).catch(function (e) { nwrP = null; throw e; })); }
  function tile(k) { return tileP[k] || (tileP[k] = getJson("rep/" + k + ".json").then(function (j) { return j.items || []; }).catch(function (e) { delete tileP[k]; throw e; })); }
  function tilesFor(c, mi, m) {
    var size = m.tile || 5, have = {}, out = [];
    (m.tiles || []).forEach(function (k) { have[k] = 1; });
    var dLat = mi / 69, dLon = mi / (69 * Math.max(0.2, Math.cos(c.lat * Math.PI / 180)));
    for (var la = Math.floor((c.lat - dLat) / size) * size; la <= c.lat + dLat; la += size)
      for (var lo = Math.floor((c.lon - dLon) / size) * size; lo <= c.lon + dLon; lo += size) {
        var k = la + "_" + lo; if (have[k] && out.indexOf(k) < 0) out.push(k);
      }
    return out;
  }
  function pick(list, c, key) {
    var withD = list.map(function (x) { return { x: x, mi: distMi(c, x) }; }).sort(function (a, b) { return a.mi - b.mi; });
    var near = withD.filter(function (d) { return d.mi <= NEAR; });
    var within = NEAR;
    if (near.length < MIN[key]) { near = withD.filter(function (d) { return d.mi <= WIDE; }); within = WIDE; }
    return { items: near.slice(0, CAP[key]).map(function (d) { var o = Object.assign({}, d.x); o.mi = d.mi; return o; }), total: near.length, within: within };
  }
  function near(c) {
    var key = c.lat.toFixed(3) + "," + c.lon.toFixed(3);
    if (memo[key]) return memo[key];
    memo[key] = meta().then(function (m) {
      return Promise.all([nwrAll(), Promise.all(tilesFor(c, WIDE, m).map(tile))]).then(function (res) {
        var reps = [].concat.apply([], res[1]);
        return {
          meta: m,
          nwr: pick(res[0], c, "nwr"),
          ham: pick(reps.filter(function (r) { return r.svc !== "gmrs"; }), c, "ham"),
          gmrs: pick(reps.filter(function (r) { return r.svc === "gmrs"; }), c, "gmrs")
        };
      });
    }).catch(function (e) { delete memo[key]; throw e; });
    return memo[key];
  }

  function fmtMi(mi) { return mi < 10 ? mi.toFixed(1) + " mi" : Math.round(mi) + " mi"; }
  function fmtOff(o) { if (!o) return "simplex"; var s = Math.abs(o) >= 1 ? Math.abs(o).toFixed(1) : Math.abs(o).toFixed(3).replace(/0+$/, ""); return (o > 0 ? "+" : "−") + s + " MHz"; }
  function fmtTone(t) {
    if (!t) return "none listed";
    if (/^\d+(\.\d+)?$/.test(t)) return t + " Hz (CTCSS)";
    if (/^CC\d+/i.test(t)) return "Color code " + t.replace(/^CC/i, "");
    return t;
  }
  function repRow(r) {
    var tags = [];
    if (r.mode) tags.push(r.mode);
    if (!r.up) tags.push("status unconfirmed");
    if (r.restr) tags.push(r.restr.toLowerCase());
    if (r.net && r.net !== r.mode) tags.push(r.net + (r.node ? " node " + r.node : ""));
    var tone = r.tone || r.tsq;
    return '<li class="rad-row"><div class="rad-top"><b class="rad-freq">' + r.freq.toFixed(4).replace(/0$/, "") + ' MHz</b><span class="rad-call">' + esc(r.call || "—") + '</span><span class="act-dist">' + fmtMi(r.mi) + "</span></div>" +
      '<div class="rad-meta"><span>Offset ' + esc(fmtOff(r.off)) + '</span><span>Tone ' + esc(fmtTone(tone)) + (r.tsq && r.tone && r.tsq !== r.tone ? " (rx " + esc(r.tsq) + ")" : "") + "</span></div>" +
      '<div class="rad-sub">' + esc(r.city) + (tags.length ? " · " + esc(tags.join(" · ")) : "") + "</div></li>";
  }
  function nwrRow(n) {
    var bad = n.status && n.status !== "NORMAL";
    return '<li class="rad-row"><div class="rad-top"><b class="rad-freq">' + esc(n.freq) + ' MHz</b><span class="rad-call">' + esc(n.call) + (WX[n.freq] ? " · " + WX[n.freq] : "") + '</span><span class="act-dist">' + fmtMi(n.mi) + "</span></div>" +
      '<div class="rad-sub">' + esc(n.site + ", " + n.st) + (n.loc && n.loc !== n.site ? " (" + esc(n.loc) + ")" : "") + (n.watts ? " · " + esc(n.watts) + " W" : "") + " · NWS " + esc(n.wfo) + "</div>" +
      (bad ? '<div class="rad-warn">Status: ' + esc(n.status.toLowerCase()) + "</div>" : "") +
      (n.same && n.same.length ? '<details class="rad-same"><summary>SAME codes (' + n.same.length + " counties)</summary><p>" + n.counties.map(function (c, i) { return esc(c) + (n.same[i] ? " " + esc(n.same[i]) : ""); }).join(" · ") + "</p></details>" : "") + "</li>";
  }
  function list(res, rowFn, emptyText) {
    if (!res.items.length) return '<p class="empty">' + emptyText + " within " + WIDE + " mi.</p>";
    return '<ul class="rad-list">' + res.items.map(rowFn).join("") + "</ul>" +
      '<p class="act-mini">' + (res.total > res.items.length ? "Closest " + res.items.length + " of " + res.total : res.items.length + (res.items.length === 1 ? " listing" : " listings")) + " within " + res.within + " mi" + (res.within === WIDE ? " (widened from " + NEAR + " mi because few were closer)" : "") + ", closest first.</p>";
  }
  function licenseNote() {
    return '<p class="rad-license"><b>License required to transmit.</b> Ham repeaters need an FCC amateur radio license (Technician or higher), and GMRS repeaters need an FCC GMRS license plus the owner’s permission. Anyone can listen without a license. Tones and status are community-reported and change; confirm before you rely on one.</p>';
  }
  function html(r, place) {
    var m = r.meta || {}, src = m.sources || {};
    var h = '<div class="rad-grid">';
    h += '<div class="rad-col" data-fold="rad-nwr"' + (r.nwr.items.length ? ' data-fold-count="' + r.nwr.items.length + '"' : '') + '><h3>NOAA Weather Radio</h3><p class="act-note">Free 24/7 NWS forecasts and alerts on a weather-band receiver. Pick the strongest station; the WX channel number varies by radio, so tune by frequency.</p>' + list(r.nwr, nwrRow, "No NOAA Weather Radio transmitters listed") + "</div>";
    h += '<div class="rad-col" data-fold="rad-ham"' + (r.ham.items.length ? ' data-fold-count="' + r.ham.items.length + '"' : '') + '><h3>Ham repeaters</h3>' + list(r.ham, repRow, "No ham repeaters in the open listing") +
      '<p class="act-mini">Calling frequencies (simplex): 146.520 MHz (2 m) and 446.000 MHz (70 cm).</p></div>';
    h += '<div class="rad-col" data-fold="rad-gmrs"' + (r.gmrs.items.length ? ' data-fold-count="' + r.gmrs.items.length + '"' : '') + '><h3>GMRS repeaters</h3>' + list(r.gmrs, repRow, "No GMRS repeaters in the open listing") +
      '<p class="act-note">Few GMRS repeaters are in any open data set, and many owners keep tones private. Search the <a href="https://mygmrs.com/repeaters" target="_blank" rel="noopener">myGMRS.com repeater directory</a> (free account for tones) before you go. GMRS repeaters transmit on 462.550–462.725 MHz and listen 5 MHz higher; 462.675 MHz (channel 20) is a common travelers’ calling channel, but nobody is guaranteed to be monitoring.</p></div>';
    h += "</div>" + licenseNote();
    h += '<p class="act-foot">Weather radio: <a href="' + esc((src.nwr && src.nwr.url) || "https://www.weather.gov/nwr/station_listing") + '" target="_blank" rel="noopener">NOAA NWS station listing</a>. Repeaters: <a href="' + esc((src.repeaters && src.repeaters.url) || "https://hearham.com/repeaters") + '" target="_blank" rel="noopener">Hearham.com</a> (community-submitted). Refreshed monthly' + (m.updated ? "; last data change " + esc(m.updated) : "") + ". Straight-line distance from " + esc(place || "your search") + "; mountains block VHF/UHF signals, so a closer station is not always the one you will hear.</p>";
    return h;
  }
  function mount(el, c, place, opts) {
    if (!el) return;
    opts = opts || {};
    var key = c.lat.toFixed(3) + "," + c.lon.toFixed(3);
    if (el.getAttribute("data-rad-key") === key && el.getAttribute("data-rad-done")) return;
    el.setAttribute("data-rad-key", key); el.removeAttribute("data-rad-done");
    var head = opts.head || "";
    el.innerHTML = head + '<p class="act-loading">Loading weather radio and repeaters…</p>';
    near(c).then(function (r) {
      if (el.getAttribute("data-rad-key") !== key) return;
      el.innerHTML = head + html(r, place) + (opts.foot || "");
      el.setAttribute("data-rad-done", "1");
    }, function (e) {
      if (el.getAttribute("data-rad-key") !== key) return;
      el.innerHTML = head + '<p class="act-err">Could not load the radio listings (' + esc(e && e.message ? e.message : "network error") + '). <button type="button" class="text-link" data-rad-retry="1">Retry</button></p>' + licenseNote();
      el.removeAttribute("data-rad-key");
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-rad-retry]"); if (!b) return;
    var box = b.closest("[data-rad-box]"); if (box && box._rad) mount(box, box._rad.c, box._rad.place, box._rad.opts);
  });
  function mountBox(el, c, place, opts) { if (!el) return; el.setAttribute("data-rad-box", "1"); el._rad = { c: c, place: place, opts: opts }; mount(el, c, place, opts); }
  function safetyUrl(c, r) { return "safety.html?q=" + encodeURIComponent(c.lat.toFixed(4) + "," + c.lon.toFixed(4)) + "&r=" + (r || 50); }
  function emergencyNotes() {
    return '<ul class="safety-notes">' +
      "<li><b>Call 911</b> for any emergency. If a call will not connect, try texting 911; text-to-911 works only where the local 911 center supports it, so a call is always first choice.</li>" +
      "<li><b>Cell coverage is not guaranteed.</b> Canyons and high passes often have no signal even where carrier maps show coverage. Check the carrier-reported mobile map on the <a href=\"https://broadbandmap.fcc.gov/\" target=\"_blank\" rel=\"noopener\">FCC National Broadband Map</a>, and plan as if you will have none.</li>" +
      "<li><b>Carry a backup.</b> A satellite messenger or a phone with satellite SOS, a weather radio, and offline maps. Leave your route and return time with someone at home.</li>" +
      "<li><b>Know where you are.</b> Note mile markers, trail names and your GPS coordinates so dispatchers and search-and-rescue can find you. County sheriffs run most backcountry search and rescue.</li>" +
      "</ul>";
  }
  return { near: near, html: html, mount: mountBox, safetyUrl: safetyUrl, emergencyNotes: emergencyNotes, licenseNote: licenseNote, distMi: distMi };
})();
