/* Typical weather for a trip date: average of the same calendar window (date ±3 days) in the last 3 complete years,
   from the free keyless Open-Meteo historical archive. Not a 30-year normal. Cached in localStorage. */
window.TT_WXH = (function () {
  "use strict";
  var KEY = "tt_trip_date", CACHE = "tt_wxh_v1:", TTL = 14 * 864e5, SPAN = 3;
  var dest = null, seq = 0;
  function $(id) { return document.getElementById(id); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null; }
  function fmt(d) { return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function stat(a, b, c) { return '<div class="wxh-stat"><b>' + a + "</b><span>" + b + "</span><small>" + c + "</small></div>"; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function years() { var y = new Date().getFullYear(); return [y - 3, y - 2, y - 1]; }
  function windowFor(trip, year) {
    var a = new Date(year, trip.getMonth(), trip.getDate(), 12); /* Feb 29 rolls to Mar 1 in non-leap years */
    var s = new Date(a.getTime()); s.setDate(s.getDate() - SPAN);
    var e = new Date(a.getTime()); e.setDate(e.getDate() + SPAN);
    return { start: s, end: e };
  }
  function fetchYear(lat, lon, w) {
    var url = "https://archive-api.open-meteo.com/v1/archive?latitude=" + lat.toFixed(3) + "&longitude=" + lon.toFixed(3) +
      "&start_date=" + iso(w.start) + "&end_date=" + iso(w.end) +
      "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=auto";
    return fetch(url).then(function (r) { if (!r.ok) throw new Error("archive " + r.status); return r.json(); }).then(function (j) {
      var d = j.daily || {}; if (!d.time || !d.time.length) throw new Error("no data");
      var hi = [], lo = [], pr = [], sn = [];
      d.time.forEach(function (_, i) {
        if (d.temperature_2m_max[i] != null) hi.push(d.temperature_2m_max[i]);
        if (d.temperature_2m_min[i] != null) lo.push(d.temperature_2m_min[i]);
        if (d.precipitation_sum[i] != null) pr.push(d.precipitation_sum[i]);
        if (d.snowfall_sum && d.snowfall_sum[i] != null) sn.push(d.snowfall_sum[i]); /* snowfall in inches */
      });
      return { year: w.start.getFullYear() === w.end.getFullYear() ? w.end.getFullYear() : w.end.getFullYear(), from: iso(w.start), to: iso(w.end),
        days: d.time.length, hi: avg(hi), lo: avg(lo), wet: pr.filter(function (x) { return x >= 0.01; }).length, precip: pr.reduce(function (x, y) { return x + y; }, 0),
        snowDays: sn.filter(function (x) { return x >= 0.1; }).length, snow: sn.reduce(function (x, y) { return x + y; }, 0) };
    });
  }
  function compute(lat, lon, trip) {
    var ck = CACHE + lat.toFixed(2) + "," + lon.toFixed(2) + "|" + pad(trip.getMonth() + 1) + "-" + pad(trip.getDate()) + "|" + years().join("-");
    try { var c = JSON.parse(localStorage.getItem(ck) || "null"); if (c && Date.now() - c.t < TTL) return Promise.resolve(c.v); } catch (e) {}
    return Promise.all(years().map(function (y) { return fetchYear(lat, lon, windowFor(trip, y)); })).then(function (rows) {
      var v = { rows: rows };
      try { localStorage.setItem(ck, JSON.stringify({ t: Date.now(), v: v })); } catch (e) {}
      return v;
    });
  }

  function render(trip, v) {
    var rows = v.rows, n = rows.reduce(function (a, r) { return a + r.days; }, 0);
    var hi = avg(rows.map(function (r) { return r.hi; })), lo = avg(rows.map(function (r) { return r.lo; }));
    var wet = rows.reduce(function (a, r) { return a + r.wet; }, 0), wetAvg = wet / rows.length;
    var pct = Math.round(wet / n * 100);
    var precip = avg(rows.map(function (r) { return r.precip; })), snowDays = rows.reduce(function (a, r) { return a + r.snowDays; }, 0) / rows.length;
    var snow = avg(rows.map(function (r) { return r.snow; }));
    var ys = rows.map(function (r) { return r.year; });
    var w = windowFor(trip, ys[0]);
    var daysAhead = Math.round((trip - new Date()) / 864e5);
    var near = daysAhead <= 6;
    var h = '<div class="wxh-head"><div><h2 id="wxh-title">Typical weather for this time of year</h2>' +
      '<p class="wx-intro">3-year average of what actually happened near ' + esc(dest.label) + " on " + fmt(w.start) + "–" + fmt(w.end) + " in " + ys.join(", ") +
      " (your trip date " + fmt(trip) + " ±" + SPAN + " days). Observed data from the Open-Meteo archive, not a 30-year normal and not a forecast.</p></div>" +
      '<span class="wxh-badge">3-year average · ' + ys.join(", ") + "</span></div>" +
      '<div class="wxh-grid">' +
      stat("High", Math.round(hi) + "°F", "average daily high") + stat("Low", Math.round(lo) + "°F", "average daily low") +
      stat("Precipitation", pct + "%", "of days had rain or snow (about " + wetAvg.toFixed(1) + " of " + (2 * SPAN + 1) + " days), avg " + precip.toFixed(2) + " in total") +
      (snow >= 0.1 ? stat("Snow", snow.toFixed(1) + " in", "avg snowfall in the window, snow on about " + snowDays.toFixed(1) + " days") : stat("Snow", "None", "no measurable snow in these windows")) +
      "</div>" +
      '<table class="wxh-table"><thead><tr><th>Year</th><th>Window</th><th>High</th><th>Low</th><th>Wet days</th><th>Snow</th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + r.year + "</td><td>" + fmt(parse(r.from)) + "–" + fmt(parse(r.to)) + "</td><td>" + Math.round(r.hi) + "°F</td><td>" + Math.round(r.lo) + "°F</td><td>" + r.wet + " of " + r.days + "</td><td>" + (r.snow >= 0.1 ? r.snow.toFixed(1) + " in" : "none") + "</td></tr>"; }).join("") +
      "</tbody></table>" +
      '<p class="wx-foot">' + (near ? "This date is inside the 7-day forecast window, so the National Weather Service outlook above is the better guide; this is the usual pattern for comparison. " : "This date is beyond the 7-day National Weather Service forecast, so past years are the best guide. ") +
      "Mountain weather swings widely from year to year.</p>";
    $("wx-typical").innerHTML = h; $("wx-typical").hidden = false;
  }
  function msg(text) { var el = $("wx-typical"); el.innerHTML = '<p class="wx-foot">' + esc(text) + "</p>"; el.hidden = false; }

  function update() {
    var el = $("wx-typical"); if (!el) return;
    var trip = parse(($("trip-date") || {}).value);
    if (!trip || !dest) { el.hidden = true; el.innerHTML = ""; return; }
    var my = ++seq;
    msg("Looking up weather history for " + dest.label + "…");
    compute(dest.lat, dest.lon, trip).then(function (v) { if (my === seq) render(trip, v); },
      function () { if (my === seq) msg("Couldn't load weather history right now. Try again in a moment."); });
  }
  function start(lat, lon, label) { dest = { lat: lat, lon: lon, label: label || "this destination" }; update(); }

  function init() {
    var inp = $("trip-date"); if (!inp) return;
    var saved = ""; try { saved = localStorage.getItem(KEY) || ""; } catch (e) {}
    if (saved && parse(saved) && parse(saved) >= new Date(new Date().setHours(0, 0, 0, 0) - 864e5)) inp.value = saved;
    inp.min = iso(new Date());
    if (inp.value && dest) update();
    inp.addEventListener("change", function () { try { localStorage.setItem(KEY, inp.value); } catch (e) {} update(); });
    var clr = $("trip-date-clear");
    if (clr) clr.addEventListener("click", function () { inp.value = ""; try { localStorage.removeItem(KEY); } catch (e) {} update(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  return { start: start, update: update };
})();
