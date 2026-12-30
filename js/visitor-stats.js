/* TK Adventure Co. privacy-friendly visitor counter.
   Counts daily aggregate page views and a few events in Supabase. No cookies,
   no IP storage, no fingerprints. A random ID stays in localStorage and is
   never sent; it only decides the once-per-day "new visitor" flag.
   Honors Do Not Track and Global Privacy Control by counting nothing.
   Master-only stats render in the Account panel. */
(function () {
  "use strict";

  var CFG = window.TT_CONFIG || {};
  var SUPA_URL = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var SUPA_KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var VID_KEY = "tk_vid";
  var DAY_KEY = "tk_vid_day";
  var EVENTS = { signup: 1, saved_area: 1, rating: 1, offline_save: 1, gpx_export: 1 };
  var EVENT_LABELS = {
    signup: "Sign-ups",
    saved_area: "Saved areas",
    rating: "Ratings submitted",
    offline_save: "Offline saves",
    gpx_export: "GPX exports"
  };
  var PATH_LABELS = {
    "/": "Map",
    "/privacy.html": "Privacy",
    "/terms.html": "Terms",
    "/404.html": "Not found"
  };

  function utcDay() {
    return new Date().toISOString().slice(0, 10);
  }

  function privacyOptOut() {
    try {
      if (navigator.globalPrivacyControl === true) return true;
      var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
      if (dnt === "1" || dnt === "yes" || dnt === true || dnt === 1) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function currentPath() {
    var path = String(location.pathname || "/").split("?")[0].split("#")[0];
    path = path.replace(/\/+$/, "") || "/";
    if (/\/index\.html$/i.test(path) || path === "/tk-adventures") return "/";
    if (/\/privacy\.html$/i.test(path)) return "/privacy.html";
    if (/\/terms\.html$/i.test(path)) return "/terms.html";
    if (/\/404\.html$/i.test(path)) return "/404.html";
    if (path === "/" || /\/tk-adventures$/i.test(path)) return "/";
    return "/";
  }

  function randomId() {
    var bytes = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    var out = "";
    for (var j = 0; j < bytes.length; j++) out += (bytes[j] + 256).toString(16).slice(1);
    return out;
  }

  function ensureVisitorId() {
    try {
      var id = localStorage.getItem(VID_KEY);
      if (!id || !/^[a-f0-9]{32}$/.test(id)) {
        id = randomId();
        localStorage.setItem(VID_KEY, id);
      }
      return id;
    } catch (e) {
      return "";
    }
  }

  function takeNewVisitorFlag() {
    ensureVisitorId();
    var day = utcDay();
    try {
      if (localStorage.getItem(DAY_KEY) === day) return false;
      localStorage.setItem(DAY_KEY, day);
      return true;
    } catch (e) {
      return false;
    }
  }

  function rpc(name, body) {
    if (!SUPA_URL || !SUPA_KEY) return Promise.resolve(null);
    return fetch(SUPA_URL + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: SUPA_KEY,
        Authorization: "Bearer " + SUPA_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body || {}),
      credentials: "omit",
      keepalive: true
    }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json().catch(function () { return null; });
    }).catch(function () { return null; });
  }

  function recordVisit() {
    if (privacyOptOut() || mockStatsEnabled()) return;
    var path = currentPath();
    /* First service-worker claim reloads the page. Skip a second count of the
       same path within a couple of seconds so that reload is not a second view. */
    try {
      var prev = JSON.parse(sessionStorage.getItem("tk_visit_stamp") || "null");
      var now = Date.now();
      if (prev && prev.path === path && now - prev.t < 2500) return;
      sessionStorage.setItem("tk_visit_stamp", JSON.stringify({ path: path, t: now }));
    } catch (e) { /* ignore */ }
    rpc("tk_record_visit", {
      p_path: path,
      p_new_visitor: takeNewVisitorFlag()
    });
  }

  function recordEvent(name) {
    if (privacyOptOut() || mockStatsEnabled()) return;
    if (!EVENTS[name]) return;
    rpc("tk_record_event", { p_event: name });
  }

  function requestUrl(input) {
    if (!input) return "";
    if (typeof input === "string") return input;
    if (typeof input.url === "string") return input.url;
    return String(input);
  }

  function requestMethod(input, init) {
    if (init && init.method) return String(init.method).toUpperCase();
    if (input && input.method) return String(input.method).toUpperCase();
    return "GET";
  }

  function watchNetwork() {
    if (privacyOptOut() || typeof window.fetch !== "function" || window.fetch.__tkStats) return;
    var orig = window.fetch;
    function wrapped(input, init) {
      var url = requestUrl(input);
      var method = requestMethod(input, init);
      return orig.apply(this, arguments).then(function (res) {
        try {
          if (res && res.ok && method === "POST") countFromUrl(url);
        } catch (e) { /* ignore */ }
        return res;
      });
    }
    wrapped.__tkStats = true;
    window.fetch = wrapped;
  }

  function countFromUrl(url) {
    var u = String(url || "");
    if (u.indexOf("/rpc/tk_record_") !== -1 || u.indexOf("/rpc/tk_admin_visitor_stats") !== -1) return;
    if (/\/auth\/v1\/signup(?:\?|$)/.test(u)) recordEvent("signup");
    else if (/\/rest\/v1\/saved_areas(?:\?|$)/.test(u)) recordEvent("saved_area");
    else if (/\/rest\/v1\/(?:trail_ratings|park_ratings|park_bathroom_ratings)(?:\?|$)/.test(u)) recordEvent("rating");
  }

  function wrapApi(obj, key, eventName) {
    if (!obj || typeof obj[key] !== "function" || obj[key].__tkStats) return;
    var orig = obj[key];
    function wrapped() {
      var result = orig.apply(this, arguments);
      if (result && typeof result.then === "function") {
        return result.then(function (value) {
          if (value) recordEvent(eventName);
          return value;
        });
      }
      if (result) recordEvent(eventName);
      return result;
    }
    wrapped.__tkStats = true;
    obj[key] = wrapped;
  }

  function watchLocalActions() {
    wrapApi(window.TK_OFFLINE, "save", "offline_save");
    wrapApi(window.TK_GPX_EXPORT, "exportNow", "gpx_export");
  }

  /* ---------- master stats UI ---------- */
  function h(tag, attrs, kids) {
    var ACC = window.TT_ACCOUNT;
    if (ACC && ACC.h) return ACC.h(tag, attrs, kids);
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null) return;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return el;
  }

  function injectCss() {
    if (document.getElementById("tk-visitor-stats-css")) return;
    var css = document.createElement("style");
    css.id = "tk-visitor-stats-css";
    css.textContent = [
      ".vs-sec .ma-head{display:flex;align-items:center;justify-content:space-between;gap:10px}",
      ".vs-sec .ma-refresh{width:auto;margin:0}",
      ".vs-root{margin-top:12px}",
      ".vs-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}",
      ".vs-kpi{background:var(--paper-2,#fff);border:1px solid var(--line,#ddd);border-radius:11px;padding:10px 10px 9px}",
      ".vs-kpi b{display:block;font:700 20px var(--display,Georgia,serif);letter-spacing:-.02em;color:var(--ink,#171717)}",
      ".vs-kpi span{display:block;margin-top:2px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-mute,#6b6b6b)}",
      ".vs-range{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}",
      ".vs-range button{appearance:none;cursor:pointer;padding:5px 11px;border:1.5px solid var(--line-strong,#ccc);border-radius:999px;background:var(--paper,#f7f7f8);font:600 12.5px var(--font,sans-serif);color:var(--ink-soft,#444)}",
      ".vs-range button.on{background:var(--t-char,#171717);border-color:var(--t-char,#171717);color:#fff}",
      ".vs-chart{margin-top:12px;padding:10px 8px 6px;background:var(--paper-2,#fff);border:1px solid var(--line,#ddd);border-radius:11px}",
      ".vs-chart svg{display:block;width:100%;height:140px}",
      ".vs-legend{display:flex;gap:12px;margin:6px 2px 0;font-size:11.5px;color:var(--ink-soft,#444)}",
      ".vs-legend i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;vertical-align:middle}",
      ".vs-cols{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}",
      ".vs-table{width:100%;border-collapse:collapse;font-size:12.5px}",
      ".vs-table th,.vs-table td{text-align:left;padding:6px 4px;border-bottom:1px solid var(--line,#eee)}",
      ".vs-table th{font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-mute,#6b6b6b)}",
      ".vs-table td.num,.vs-table th.num{text-align:right;font-variant-numeric:tabular-nums}",
      ".vs-note{margin-top:10px;font-size:12px;color:var(--ink-mute,#6b6b6b)}",
      ".vs-mock-overlay{position:fixed;inset:0;z-index:6000;background:rgba(14,14,14,.62);display:flex;align-items:flex-start;justify-content:center;padding:4vh 14px;overflow-y:auto}",
      ".vs-mock-panel{width:min(560px,100%);background:var(--paper,#f7f7f8);border:1px solid var(--line,#ddd);border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.28);color:var(--ink,#171717);padding:20px 20px 22px}",
      "@media(max-width:520px){.vs-kpis{grid-template-columns:1fr 1fr}.vs-cols{grid-template-columns:1fr}.vs-chart svg{height:120px}}"
    ].join("");
    document.head.appendChild(css);
  }

  function fmt(n) {
    n = Number(n) || 0;
    try { return n.toLocaleString("en-US"); } catch (e) { return String(n); }
  }

  function mockStatsEnabled() {
    try {
      var host = String(location.hostname || "");
      var local = host === "localhost" || host === "127.0.0.1";
      return local && /(?:^|[?&])mockStats=1(?:&|$)/.test(String(location.search || ""));
    } catch (e) {
      return false;
    }
  }

  function mockPayload(days) {
    days = days === 7 ? 7 : 30;
    var today = new Date();
    var daily = [];
    var pages = { "/": 0, "/privacy.html": 0, "/terms.html": 0 };
    var events = { signup: 0, saved_area: 0, rating: 0, offline_save: 0, gpx_export: 0 };
    var i, d, key, views, uniques, ev;
    for (i = days - 1; i >= 0; i--) {
      d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
      key = d.toISOString().slice(0, 10);
      views = 18 + ((i * 7) % 23) + (i % 5) * 3;
      uniques = Math.max(6, Math.round(views * 0.62));
      ev = 1 + (i % 4);
      daily.push({ day: key, page_views: views, unique_visitors: uniques, events: ev });
      pages["/"] += views - 4;
      pages["/privacy.html"] += 3;
      pages["/terms.html"] += 1;
      events.signup += i % 3 === 0 ? 1 : 0;
      events.saved_area += i % 2;
      events.rating += i % 4 === 0 ? 2 : 0;
      events.offline_save += i % 5 === 0 ? 1 : 0;
      events.gpx_export += i % 3 === 1 ? 1 : 0;
    }
    function sum(list, field) {
      return list.reduce(function (n, row) { return n + (Number(row[field]) || 0); }, 0);
    }
    var last7 = daily.slice(-7);
    return {
      today: utcDay(),
      days: days,
      totals: { page_views: 1842, unique_visitors: 967, events: 214 },
      last_7: { page_views: sum(last7, "page_views"), unique_visitors: sum(last7, "unique_visitors"), events: sum(last7, "events") },
      last_30: { page_views: days === 30 ? sum(daily, "page_views") : 612, unique_visitors: days === 30 ? sum(daily, "unique_visitors") : 341, events: days === 30 ? sum(daily, "events") : 48 },
      daily: daily,
      top_pages: [
        { path: "/", page_views: pages["/"], unique_visitors: Math.round(pages["/"] * 0.62) },
        { path: "/privacy.html", page_views: pages["/privacy.html"], unique_visitors: pages["/privacy.html"] },
        { path: "/terms.html", page_views: pages["/terms.html"], unique_visitors: pages["/terms.html"] }
      ],
      top_events: Object.keys(events).map(function (k) {
        return { event: k, event_count: events[k] };
      }).sort(function (a, b) { return b.event_count - a.event_count; })
    };
  }

  var statsState = {
    days: 30,
    data: null,
    loading: false,
    error: "",
    root: null
  };

  function loadStats(force) {
    if (statsState.loading) return Promise.resolve();
    if (statsState.data && !force && statsState.data.days === statsState.days) return Promise.resolve(statsState.data);
    statsState.loading = true;
    statsState.error = "";
    paintStats();
    var req;
    if (mockStatsEnabled()) {
      req = Promise.resolve(mockPayload(statsState.days));
    } else {
      var ACC = window.TT_ACCOUNT;
      if (!ACC || !ACC.db) {
        statsState.loading = false;
        statsState.error = "Stats are unavailable until accounts finish loading.";
        paintStats();
        return Promise.resolve();
      }
      req = ACC.db().rpc("tk_admin_visitor_stats", { p_days: statsState.days }).then(function (res) {
        if (res.error) throw res.error;
        return res.data;
      });
    }
    return req.then(function (data) {
      statsState.data = data || null;
    }).catch(function (e) {
      var m = (e && e.message) ? String(e.message) : "";
      if (/forbidden|master account required/i.test(m)) statsState.error = "Only the master account can view visitor stats.";
      else if (/could not find the function|schema cache|PGRST202/i.test(m)) statsState.error = "Visitor stats are not in the database yet. Apply supabase/visitor_stats.sql after approval.";
      else statsState.error = m || "Could not load visitor stats.";
    }).then(function () {
      statsState.loading = false;
      paintStats();
    });
  }

  function kpi(label, value) {
    return h("div", { class: "vs-kpi" }, [
      h("b", { text: fmt(value) }),
      h("span", { text: label })
    ]);
  }

  function chartSvg(daily) {
    var rows = daily || [];
    var w = 520, hgt = 140, padL = 8, padR = 8, padT = 10, padB = 22;
    var innerW = w - padL - padR, innerH = hgt - padT - padB;
    var max = 1;
    rows.forEach(function (r) {
      max = Math.max(max, Number(r.page_views) || 0, Number(r.unique_visitors) || 0);
    });
    var n = Math.max(rows.length, 1);
    var gap = n > 20 ? 1.5 : 3;
    var barW = Math.max(2, (innerW - gap * (n - 1)) / n);
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + hgt);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Daily page views and unique visitors");
    rows.forEach(function (r, i) {
      var x = padL + i * (barW + gap);
      var pv = Number(r.page_views) || 0;
      var uv = Number(r.unique_visitors) || 0;
      var h1 = Math.round((pv / max) * innerH);
      var h2 = Math.round((uv / max) * innerH);
      var rect1 = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect1.setAttribute("x", String(x));
      rect1.setAttribute("y", String(padT + innerH - h1));
      rect1.setAttribute("width", String(Math.max(1, barW * 0.62)));
      rect1.setAttribute("height", String(h1));
      rect1.setAttribute("fill", "#c8102e");
      var rect2 = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect2.setAttribute("x", String(x + barW * 0.38));
      rect2.setAttribute("y", String(padT + innerH - h2));
      rect2.setAttribute("width", String(Math.max(1, barW * 0.62)));
      rect2.setAttribute("height", String(h2));
      rect2.setAttribute("fill", "#171717");
      svg.appendChild(rect1);
      svg.appendChild(rect2);
    });
    if (rows.length) {
      var first = document.createElementNS("http://www.w3.org/2000/svg", "text");
      first.setAttribute("x", String(padL));
      first.setAttribute("y", String(hgt - 6));
      first.setAttribute("fill", "#6b6b6b");
      first.setAttribute("font-size", "10");
      first.textContent = String(rows[0].day || "").slice(5);
      var last = document.createElementNS("http://www.w3.org/2000/svg", "text");
      last.setAttribute("x", String(w - padR));
      last.setAttribute("y", String(hgt - 6));
      last.setAttribute("fill", "#6b6b6b");
      last.setAttribute("font-size", "10");
      last.setAttribute("text-anchor", "end");
      last.textContent = String(rows[rows.length - 1].day || "").slice(5);
      svg.appendChild(first);
      svg.appendChild(last);
    }
    return svg;
  }

  function table(headers, rows) {
    var thead = h("thead", {}, [h("tr", {}, headers.map(function (col) {
      return h("th", { class: col.num ? "num" : "", text: col.label });
    }))]);
    var body = h("tbody", {}, rows.length ? rows.map(function (cells) {
      return h("tr", {}, cells.map(function (cell, idx) {
        return h("td", { class: headers[idx] && headers[idx].num ? "num" : "", text: cell });
      }));
    }) : [h("tr", {}, [h("td", { colspan: String(headers.length), text: "No counts yet." })])]);
    return h("table", { class: "vs-table" }, [thead, body]);
  }

  function paintStats() {
    var root = statsState.root;
    if (!root) return;
    root.textContent = "";
    var range = h("div", { class: "vs-range", role: "group", "aria-label": "Stats range" }, [
      h("button", {
        type: "button", class: statsState.days === 7 ? "on" : "", text: "Last 7 days",
        onclick: function () { statsState.days = 7; loadStats(true); }
      }),
      h("button", {
        type: "button", class: statsState.days === 30 ? "on" : "", text: "Last 30 days",
        onclick: function () { statsState.days = 30; loadStats(true); }
      })
    ]);
    root.appendChild(range);
    if (statsState.loading && !statsState.data) {
      root.appendChild(h("p", { class: "acct-empty", text: "Loading visitor stats\u2026" }));
      return;
    }
    if (statsState.error) {
      root.appendChild(h("p", { class: "acct-status err", role: "alert", text: statsState.error }));
      return;
    }
    var data = statsState.data || {};
    var totals = data.totals || {};
    var last7 = data.last_7 || {};
    var last30 = data.last_30 || {};
    root.appendChild(h("div", { class: "vs-kpis" }, [
      kpi("All-time views", totals.page_views),
      kpi("All-time uniques", totals.unique_visitors),
      kpi("All-time events", totals.events)
    ]));
    root.appendChild(h("div", { class: "vs-kpis", style: "margin-top:8px" }, [
      kpi("7-day views", last7.page_views),
      kpi("7-day uniques", last7.unique_visitors),
      kpi("7-day events", last7.events)
    ]));
    root.appendChild(h("div", { class: "vs-kpis", style: "margin-top:8px" }, [
      kpi("30-day views", last30.page_views),
      kpi("30-day uniques", last30.unique_visitors),
      kpi("30-day events", last30.events)
    ]));
    var chart = h("div", { class: "vs-chart" });
    chart.appendChild(chartSvg(data.daily || []));
    chart.appendChild(h("div", { class: "vs-legend" }, [
      h("span", {}, [h("i", { style: "background:#c8102e" }), "Page views"]),
      h("span", {}, [h("i", { style: "background:#171717" }), "Unique visitors"])
    ]));
    root.appendChild(chart);
    var pages = (data.top_pages || []).map(function (p) {
      return [PATH_LABELS[p.path] || p.path, fmt(p.page_views), fmt(p.unique_visitors)];
    });
    var events = (data.top_events || []).map(function (e) {
      return [EVENT_LABELS[e.event] || e.event, fmt(e.event_count)];
    });
    root.appendChild(h("div", { class: "vs-cols" }, [
      h("div", {}, [
        h("h4", { text: "Top pages" }),
        table([{ label: "Page" }, { label: "Views", num: true }, { label: "Uniques", num: true }], pages)
      ]),
      h("div", {}, [
        h("h4", { text: "Top events" }),
        table([{ label: "Event" }, { label: "Count", num: true }], events)
      ])
    ]));
    root.appendChild(h("p", { class: "vs-note", text: "Anonymous daily totals only. Days are UTC. Do Not Track and Global Privacy Control visits are not counted. These numbers stay in Master Admin." }));
  }

  function statsSection() {
    var ACC = window.TT_ACCOUNT;
    if (!ACC || !ACC.isMaster || !ACC.isMaster()) {
      statsState.root = null;
      return null;
    }
    injectCss();
    statsState.root = h("div", { class: "vs-root", id: "vs-root" });
    var sec = h("section", { class: "acct-sec vs-sec", "data-section": "visitor-stats" }, [
      h("div", { class: "ma-head" }, [
        h("h3", { text: "Visitor stats" }),
        h("button", {
          type: "button", class: "btn alt sm ma-refresh", text: "Refresh",
          onclick: function () { loadStats(true); }
        })
      ]),
      h("p", { class: "acct-hint", text: "Sponsor traffic totals for the map, privacy, and terms pages. Counts are aggregate only." }),
      statsState.root
    ]);
    setTimeout(function () { loadStats(false); }, 0);
    return sec;
  }

  function mountMockPanel() {
    if (!mockStatsEnabled()) return;
    injectCss();
    if (document.getElementById("vs-mock-overlay")) return;
    statsState.root = h("div", { class: "vs-root", id: "vs-root" });
    var panel = h("div", { class: "vs-mock-panel acct-panel", role: "dialog", "aria-labelledby": "vs-mock-title" }, [
      h("div", { class: "acct-head" }, [
        h("div", {}, [
          h("h2", { id: "vs-mock-title", text: "Master Admin" }),
          h("p", { class: "acct-sub", text: "Local mock visitor stats. Live counts are not loaded." })
        ])
      ]),
      h("section", { class: "acct-sec vs-sec", "data-section": "visitor-stats" }, [
        h("div", { class: "ma-head" }, [
          h("h3", { text: "Visitor stats" }),
          h("button", { type: "button", class: "btn alt sm ma-refresh", text: "Refresh", onclick: function () { loadStats(true); } })
        ]),
        h("p", { class: "acct-hint", text: "Sponsor traffic totals for the map, privacy, and terms pages. Counts are aggregate only." }),
        statsState.root
      ])
    ]);
    document.body.appendChild(h("div", { class: "vs-mock-overlay", id: "vs-mock-overlay" }, [panel]));
    loadStats(true);
  }

  function registerMasterSection() {
    var ACC = window.TT_ACCOUNT;
    if (!ACC || !ACC.registerSection || ACC.__tkVisitorStats) return;
    ACC.registerSection(statsSection);
    ACC.__tkVisitorStats = true;
  }

  function start() {
    if (window.__tkVisitorStatsStarted) return;
    window.__tkVisitorStatsStarted = true;
    watchNetwork();
    watchLocalActions();
    recordVisit();
    registerMasterSection();
    mountMockPanel();
    var tries = 0;
    (function wait() {
      watchLocalActions();
      registerMasterSection();
      if ((!window.TK_OFFLINE || !window.TK_GPX_EXPORT || !window.TT_ACCOUNT) && tries++ < 40) {
        setTimeout(wait, 50);
      }
    })();
  }

  window.TK_VISITOR_STATS = {
    recordEvent: recordEvent,
    recordVisit: recordVisit,
    privacyOptOut: privacyOptOut,
    mockPayload: mockPayload
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
