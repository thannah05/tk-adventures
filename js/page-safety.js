/* Safety page: the Overland trip's safety step. Emergency services from OpenStreetMap (hospitals and ERs,
   police and sheriff, fire and ranger stations, nearest towns), plus NOAA Weather Radio and repeaters. */
(function () {
  "use strict";
  var A = window.TT_ACT, P = window.TT_ACT_PAGES, esc = A.esc;
  function phone(it) { var t = it.tags || {}; return t.phone || t["contact:phone"] || t["emergency:phone"] || ""; }
  function telLink(it) { var p = phone(it); return p ? { label: "Call " + p, url: "tel:" + p.replace(/[^0-9+]/g, "") } : null; }
  function links(it) { var l = P.commonLinks(it); var t = telLink(it); if (t) l.splice(1, 0, t); return l; }
  function q(ctx, filters, c, mi, limit) { return P.osmQuery(ctx, filters, c, mi, limit || 300, 50); }

  var hospitals = {
    key: "hospitals", label: "Hospitals and emergency rooms", limit: 6,
    note: "Hospitals mapped in OpenStreetMap, closest first. “Emergency room” shows only where OpenStreetMap tags one; small and rural hospitals may lack that tag, so call ahead if you are not in an emergency.",
    empty: "No hospitals are mapped in OpenStreetMap", loadingText: "Looking up hospitals in OpenStreetMap…",
    load: function (c, r, ctx) {
      return P.stepped(c, Math.max(r, 100), [25, 50], 3, function (mi) {
        return q(ctx, ['nwr["amenity"="hospital"]', 'nwr["healthcare"="hospital"]', 'nwr["amenity"="clinic"]["emergency"="yes"]'], c, mi).then(function (j) {
          return ctx.toItems(j.elements, c, function (t) {
            var er = t.emergency === "yes";
            if (t.amenity === "clinic") return "Clinic with emergency care";
            return er ? "Hospital with emergency room" : t.emergency === "no" ? "Hospital (no emergency room in OSM)" : "Hospital";
          }, { maxMi: mi });
        });
      });
    },
    info: function (it) { var t = it.tags || {}, o = []; if (phone(it)) o.push("Phone: " + phone(it)); if (t["addr:city"]) o.push(t["addr:city"]); if (t.beds) o.push(t.beds + " beds"); if (t.operator) o.push(t.operator); return o; },
    links: links
  };
  var police = {
    key: "police", label: "Police and sheriff", limit: 6,
    note: "Police departments, sheriff’s offices and state patrol posts mapped in OpenStreetMap. County sheriffs run most backcountry search and rescue. For an emergency, call 911.",
    empty: "No police or sheriff stations are mapped in OpenStreetMap", loadingText: "Looking up police and sheriff stations…",
    load: function (c, r, ctx) {
      return P.stepped(c, Math.max(r, 75), [25], 3, function (mi) {
        return q(ctx, ['nwr["amenity"="police"]'], c, mi).then(function (j) {
          return ctx.toItems(j.elements, c, function (t) {
            var n = (t.name || "") + " " + (t.operator || "");
            return /sheriff/i.test(n) ? "Sheriff’s office" : /state patrol|highway patrol|state police|trooper/i.test(n) ? "State patrol" : /ranger|park police/i.test(n) ? "Park or ranger police" : "Police";
          }, { maxMi: mi, keepUnnamed: true, unnamed: "Police station (no name in OSM)" });
        });
      });
    },
    info: function (it) { var o = []; if (phone(it)) o.push("Phone: " + phone(it)); if (it.tags["addr:city"]) o.push(it.tags["addr:city"]); return o; },
    links: links
  };
  var fire = {
    key: "fire", label: "Fire and ranger stations", limit: 6,
    note: "Fire stations and ranger stations mapped in OpenStreetMap. Many rural fire stations are volunteer-staffed and may be empty; ranger stations keep seasonal hours.",
    empty: "No fire or ranger stations are mapped in OpenStreetMap", loadingText: "Looking up fire and ranger stations…",
    load: function (c, r, ctx) {
      return P.stepped(c, Math.max(r, 50), [20], 4, function (mi) {
        return q(ctx, ['nwr["amenity"="fire_station"]', 'nwr["amenity"="ranger_station"]'], c, mi).then(function (j) {
          return ctx.toItems(j.elements, c, function (t) { return t.amenity === "ranger_station" ? "Ranger station" : "Fire station"; }, { maxMi: mi, keepUnnamed: true, unnamed: "Fire station (no name in OSM)" });
        });
      });
    },
    info: function (it) { var t = it.tags || {}, o = []; if (phone(it)) o.push("Phone: " + phone(it)); if (t.operator) o.push(t.operator); if (t.opening_hours) o.push("Hours: " + t.opening_hours); return o; },
    links: links
  };
  var towns = {
    key: "towns", label: "Nearest towns", limit: 6,
    note: "Cities and towns mapped in OpenStreetMap, closest first: the likeliest places for fuel, groceries, a pharmacy and cell signal.",
    empty: "No towns are mapped in OpenStreetMap", loadingText: "Looking up nearby towns…",
    load: function (c, r, ctx) {
      return P.stepped(c, Math.max(r, 100), [30, 60], 4, function (mi) {
        return q(ctx, ['node["place"~"^(city|town)$"]["name"]'], c, mi, 400).then(function (j) {
          return ctx.toItems(j.elements, c, function (t) { return t.place === "city" ? "City" : "Town"; }, { maxMi: mi });
        });
      });
    },
    info: function (it) { var t = it.tags || {}, o = []; if (t.population && /^\d+$/.test(t.population)) o.push("Population " + Number(t.population).toLocaleString("en-US") + " (OSM)"); if (t["is_in:state"] || t["is_in"]) o.push(t["is_in:state"] || t["is_in"]); return o; },
    links: function (it) { return [{ label: "Directions", url: A.dirUrl(it) }, { label: "OpenStreetMap", url: it.osm }]; }
  };

  function extra() {
    var box = document.getElementById("act-radio"), d = A.state.dest;
    if (!box) return;
    if (!d) { box.hidden = true; return; }
    box.hidden = false;
    var wx = "https://forecast.weather.gov/MapClick.php?lat=" + d.lat.toFixed(4) + "&lon=" + d.lon.toFixed(4);
    var head = '<div class="card-head"><h2>Weather radio and repeaters</h2><span class="act-mini">Near ' + esc(d.display) + "</span></div>" +
      '<p class="act-note"><a href="' + esc(wx) + '" target="_blank" rel="noopener">National Weather Service forecast for this spot</a> &middot; <a href="https://www.weather.gov/nwr/outages" target="_blank" rel="noopener">Weather radio outages</a></p>';
    if (window.TT_RADIO) TT_RADIO.mount(box, { lat: d.lat, lon: d.lon }, d.display, { head: head });
  }
  var notes = document.getElementById("safety-notes");
  if (notes && window.TT_RADIO) notes.innerHTML = '<div class="card-head"><h2>911, cell coverage and backups</h2></div>' + TT_RADIO.emergencyNotes();
  P.safety = {
    id: "safety", essParkLabel: "Parks and trails", curatedNote: "OpenStreetMap",
    startHint: "Search the area you are heading to, or open this page from the Overland page or the planner, to list the closest hospitals, police and sheriff, fire and ranger stations, towns, weather radio and repeaters.",
    groups: [hospitals, police, fire, towns],
    render: extra
  };
  A.start(P.safety);
})();
