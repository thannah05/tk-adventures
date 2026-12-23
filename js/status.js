/* TK Adventure Co. — read-only park and trail open/closed status.
   Loads data/status.json once. A failed load or a missing record never reports open. */
(function () {
  "use strict";

  var DATA_URL = "data/status.json";
  var WARN_STATUSES = { closed: true, "seasonal-closed": true, partial: true };
  var STATUS_LABEL = {
    open: "Open",
    closed: "Closed",
    "seasonal-closed": "Seasonal closed",
    partial: "Partial",
    unverified: "Status unverified"
  };
  var MATCH_MI = 20;

  var state = {
    loaded: false,
    failed: false,
    items: [],
    byId: {},
    byName: {}
  };
  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normName(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function havMiles(lat1, lon1, lat2, lon2) {
    if (window.TK_GPX && window.TK_GPX.haversineMiles) {
      return window.TK_GPX.haversineMiles(lat1, lon1, lat2, lon2);
    }
    var R = 3958.8;
    var r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r;
    var dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function idKeys(raw) {
    var s = String(raw || "").trim();
    if (!s) return [];
    var keys = [s];
    var m = s.match(/^(?:hiking|ohv|mustsee|camp|emergency|poi):(?:node|way|relation):(\d+)$/);
    if (m) {
      keys.push(s.split(":").slice(1).join("/"));
    }
    m = s.match(/^(node|way|relation)\/(\d+)$/);
    if (m) keys.push(m[1] + ":" + m[2]);
    if (s.indexOf("ohv:") === 0) keys.push(s.slice(4));
    if (s.indexOf("ptrail:") === 0) keys.push(s.slice(7));
    if (s.indexOf("guide:") === 0) keys.push(s.slice(6));
    if (s.indexOf("item:") === 0) keys.push(s.slice(5));
    if (s.indexOf("trail:") === 0) keys.push(s.slice(6));
    m = s.match(/^act:[^:]+:(.+)$/);
    if (m) keys.push(m[1]);
    if (s.indexOf("t-") === 0) keys.push(s.slice(2));
    if (s.indexOf("g-") === 0) keys.push(s.slice(2));
    m = s.match(/^pk-[^-]+-(.+)$/);
    if (m) keys.push(m[1]);
    return keys;
  }

  function indexItem(item) {
    if (!item || !item.id) return;
    var ids = [item.id].concat(item.aliases || []);
    ids.forEach(function (id) {
      idKeys(id).forEach(function (k) { state.byId[k] = item; });
    });
    var names = [item.name].concat(item.name_aliases || []);
    names.forEach(function (n) {
      var key = normName(n);
      if (key) state.byName[key] = item;
    });
  }

  function nearEnough(item, lat, lon) {
    if (item.lat == null || item.lon == null) return true;
    if (lat == null || lon == null || !isFinite(lat) || !isFinite(lon)) return true;
    return havMiles(item.lat, item.lon, lat, lon) <= MATCH_MI;
  }

  function lookup(query) {
    if (!state.loaded || state.failed || !query) return null;
    var ids = [];
    if (typeof query === "string") ids = idKeys(query);
    else {
      if (query.id) ids = ids.concat(idKeys(query.id));
      if (query.osmId) ids = ids.concat(idKeys(query.osmId));
      if (query.item_key) ids = ids.concat(idKeys(query.item_key));
    }
    for (var i = 0; i < ids.length; i++) {
      if (state.byId[ids[i]]) return state.byId[ids[i]];
    }
    var name = typeof query === "string" ? "" : (query.name || "");
    var lat = typeof query === "string" ? null : query.lat;
    var lon = typeof query === "string" ? null : query.lon;
    var n = normName(name);
    if (n && state.byName[n] && nearEnough(state.byName[n], lat, lon)) return state.byName[n];
    if (n) {
      for (var j = 0; j < state.items.length; j++) {
        var item = state.items[j];
        var names = [item.name].concat(item.name_aliases || []);
        for (var k = 0; k < names.length; k++) {
          var nn = normName(names[k]);
          if (nn && n.indexOf(nn) >= 0 && nearEnough(item, lat, lon)) return item;
        }
      }
    }
    return null;
  }

  function labelFor(status) {
    return STATUS_LABEL[status] || "Status unverified";
  }

  function datesText(item) {
    var start = item.effective_start;
    var end = item.effective_end;
    if (start && end) return start + " to " + end;
    if (start) return "from " + start;
    if (end) return "through " + end;
    if (item.effective_note) return item.effective_note;
    return "";
  }

  function badgeHtml(query) {
    var item = lookup(query);
    if (!item) return "";
    var status = item.status;
    if (status !== "open" && status !== "closed" && status !== "seasonal-closed" &&
        status !== "partial" && status !== "unverified") {
      status = "unverified";
    }
    var dates = datesText(item);
    var source = item.source_url
      ? '<a class="st-source" href="' + esc(item.source_url) + '" target="_blank" rel="noopener">Source</a>'
      : "";
    return '<div class="st-badge st-' + esc(status) + '" data-status="' + esc(status) + '">' +
      '<div class="st-top"><span class="st-label">' + esc(labelFor(status)) + "</span>" +
      (item.last_checked ? '<span class="st-checked">Checked ' + esc(item.last_checked) + "</span>" : "") +
      "</div>" +
      (item.reason ? '<div class="st-reason">' + esc(item.reason) + "</div>" : "") +
      (dates ? '<div class="st-dates">Effective: ' + esc(dates) + "</div>" : "") +
      (item.source_agency ? '<div class="st-agency">' + esc(item.source_agency) + (source ? " · " + source : "") + "</div>"
        : (source ? '<div class="st-agency">' + source + "</div>" : "")) +
      "</div>";
  }

  function warningHtml(query) {
    var item = lookup(query);
    if (!item || !WARN_STATUSES[item.status]) return "";
    var dates = datesText(item);
    return '<div class="st-warn" data-status="' + esc(item.status) + '" role="status">' +
      "<b>" + esc(labelFor(item.status)) + ".</b> " +
      esc(item.reason || "This stop has a current access restriction.") +
      (dates ? " Effective: " + esc(dates) + "." : "") +
      (item.last_checked ? " Checked " + esc(item.last_checked) + "." : "") +
      (item.source_url ? ' <a href="' + esc(item.source_url) + '" target="_blank" rel="noopener">Source</a>' : "") +
      "</div>";
  }

  function finish(failed) {
    state.loaded = true;
    state.failed = !!failed;
    readyResolve(state);
    try {
      window.dispatchEvent(new CustomEvent("tk:status-ready", { detail: { failed: state.failed } }));
    } catch (e) { /* ignore */ }
  }

  function load() {
    return fetch(DATA_URL, { headers: { Accept: "application/json" }, cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("status HTTP " + r.status);
        return r.json();
      })
      .then(function (json) {
        var items = json && Array.isArray(json.items) ? json.items : [];
        state.items = items;
        state.byId = {};
        state.byName = {};
        items.forEach(indexItem);
        if (json && json.aliases && typeof json.aliases === "object") {
          Object.keys(json.aliases).forEach(function (id) {
            var item = state.byId[id];
            if (!item) return;
            (json.aliases[id] || []).forEach(function (alias) {
              idKeys(alias).forEach(function (k) { state.byId[k] = item; });
            });
          });
        }
        finish(false);
        return state;
      })
      .catch(function () {
        state.items = [];
        state.byId = {};
        state.byName = {};
        finish(true);
        return state;
      });
  }

  window.TT_STATUS = {
    ready: ready,
    load: load,
    get: lookup,
    badgeHtml: badgeHtml,
    warningHtml: warningHtml,
    failed: function () { return state.failed; },
    loaded: function () { return state.loaded; }
  };

  load();
})();
