/* Shared National Weather Service fetch for the outlook and Current Weather card. */
window.TT_WEATHER = (function () {
  "use strict";
  var lat0 = 38.0228, lon0 = -107.6714, place0 = "Ouray";
  var tz = "America/Denver";
  var listeners = [];
  var cache = { status: "loading", error: null, days: [], current: null, updated: null, src: null, place: place0 };
  function pointsUrl() { return "https://api.weather.gov/points/" + lat0.toFixed(4) + "," + lon0.toFixed(4); }
  function nwsPage() { return "https://forecast.weather.gov/MapClick.php?lat=" + lat0.toFixed(4) + "&lon=" + lon0.toFixed(4); }

  function notify() { listeners.forEach(function (fn) { try { fn(cache); } catch (e) { /* ignore */ } }); }

  function wxFetch(url) {
    return fetch(url, { headers: { "Accept": "application/geo+json, application/ld+json, application/json" } }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function cToF(c) { return c == null ? null : Math.round(c * 9 / 5 + 32); }
  function msToMph(ms) { return ms == null ? null : Math.round(ms * 2.23694); }
  function iconSrc(url) {
    if (!url) return "";
    return url.replace(/,.*?(?=\?|$)/, "").replace("size=medium", "size=small");
  }
  function popVal(p) {
    if (!p || p.value == null) return null;
    return p.value;
  }
  function fmtTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try {
      return d.toLocaleString("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    } catch (e) {
      return d.toLocaleString();
    }
  }

  function parseDays(forecast) {
    var periods = (forecast.properties && forecast.properties.periods) || [];
    var days = [];
    var highs = {}, lows = {}, dayP = {}, nightP = {};
    periods.forEach(function (p) {
      var key = (p.startTime || "").slice(0, 10);
      if (!key) return;
      if (p.isDaytime) {
        highs[key] = p.temperature;
        dayP[key] = p;
      } else {
        lows[key] = p.temperature;
        nightP[key] = p;
      }
    });
    var keys = [];
    periods.forEach(function (p) {
      var key = (p.startTime || "").slice(0, 10);
      if (key && keys.indexOf(key) < 0) keys.push(key);
    });
    keys.slice(0, 7).forEach(function (key) {
      var day = dayP[key] || nightP[key];
      if (!day) return;
      days.push({
        date: key,
        name: day.name && day.isDaytime ? day.name : (dayP[key] ? dayP[key].name : day.name),
        high: highs[key] != null ? highs[key] : null,
        low: lows[key] != null ? lows[key] : null,
        unit: day.temperatureUnit || "F",
        short: day.shortForecast || "",
        detail: day.detailedForecast || "",
        pop: popVal(day.probabilityOfPrecipitation),
        wind: day.windSpeed || "",
        windDir: day.windDirection || "",
        icon: iconSrc(day.icon),
        isDaytime: !!day.isDaytime
      });
    });
    return { days: days, updated: forecast.properties && forecast.properties.updateTime };
  }

  function parseObs(obs) {
    var p = obs && obs.properties;
    if (!p) return null;
    var tempF = p.temperature && p.temperature.value != null ? cToF(p.temperature.value) : null;
    var wind = p.windSpeed && p.windSpeed.value != null ? msToMph(p.windSpeed.value) : null;
    var deg = p.windDirection && p.windDirection.value != null ? Math.round(p.windDirection.value) : null;
    var rh = p.relativeHumidity && p.relativeHumidity.value != null ? Math.round(p.relativeHumidity.value) : null;
    if (tempF == null && !p.textDescription) return null;
    return {
      tempF: tempF,
      text: p.textDescription || "Conditions unavailable",
      windMph: wind,
      windDeg: deg,
      humidity: rh,
      time: p.timestamp,
      station: (obs.id || "").split("/").pop(),
      source: "observation"
    };
  }

  function fromHourly(hourly) {
    var periods = (hourly && hourly.properties && hourly.properties.periods) || [];
    var p = periods[0];
    if (!p) return null;
    return {
      tempF: p.temperature,
      text: p.shortForecast || "Conditions unavailable",
      windMph: null,
      windText: (p.windDirection ? p.windDirection + " " : "") + (p.windSpeed || ""),
      humidity: null,
      time: p.startTime,
      source: "hourly"
    };
  }

  function load() {
    cache.status = "loading";
    notify();
    return wxFetch(pointsUrl()).then(function (pts) {
      if (pts && pts.properties && pts.properties.timeZone) tz = pts.properties.timeZone;

      var props = pts.properties || {};
      var forecastUrl = props.forecast;
      var hourlyUrl = props.forecastHourly;
      var stationsUrl = props.observationStations;
      if (!forecastUrl) throw new Error("No forecast URL");
      var jobs = [wxFetch(forecastUrl)];
      jobs.push(hourlyUrl ? wxFetch(hourlyUrl).catch(function () { return null; }) : Promise.resolve(null));
      jobs.push(stationsUrl ? wxFetch(stationsUrl).then(function (list) {
        var feats = list.features || [];
        if (!feats.length) return null;
        var sid = (feats[0].properties && feats[0].properties.stationIdentifier) || (feats[0].id || "").split("/").pop();
        if (!sid) return null;
        return wxFetch("https://api.weather.gov/stations/" + sid + "/observations/latest").catch(function () { return null; });
      }).catch(function () { return null; }) : Promise.resolve(null));
      return Promise.all(jobs);
    }).then(function (parts) {
      var parsed = parseDays(parts[0]);
      var current = parseObs(parts[2]) || fromHourly(parts[1]);
      if (!parsed.days.length) throw new Error("Empty forecast");
      cache = {
        status: "ok",
        error: null,
        days: parsed.days,
        current: current,
        updated: parsed.updated,
        src: nwsPage(), place: place0
      };
      notify();
    }).catch(function (err) {
      cache = { status: "error", error: String(err && err.message || err), days: [], current: null, updated: null, src: nwsPage(), place: place0 };
      notify();
    });
  }

  function onChange(fn) { listeners.push(fn); if (cache.status !== "loading") fn(cache); }
  function start(lat, lon, place) {
    if (lat != null && lon != null) { lat0 = Number(lat); lon0 = Number(lon); }
    if (place) place0 = place;
    load();
  }

  return {
    start: start,
    onChange: onChange,
    get: function () { return cache; },
    get page() { return nwsPage(); },
    fmtTime: fmtTime,
    place: function () { return place0; }
  };
})();
