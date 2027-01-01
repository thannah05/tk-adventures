// TK Adventure Co. — #17 Conditions & Weather (NWS forecast + dated user condition reports)
(function () {
  "use strict";

  var NWS_CACHE_KEY = "tk_nws_cache_v1";
  var NWS_TTL_MS = 60 * 60 * 1000; // 60 minutes
  var NWS_UA = "TKAdventureCo/1.0 (contact@tkadventureco.com)";
  var memCache = Object.create(null);

  var CONDITIONS = [
    { key: "muddy",   label: "Muddy",            tone: "muddy" },
    { key: "dry",     label: "Dry",              tone: "dry" },
    { key: "snow",    label: "Snow",             tone: "snow" },
    { key: "washout", label: "Washout / closed", tone: "washout" },
    { key: "crowded", label: "Crowded",          tone: "crowded" }
  ];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function conditionMeta(key) {
    for (var i = 0; i < CONDITIONS.length; i++) {
      if (CONDITIONS[i].key === key) return CONDITIONS[i];
    }
    return { key: key || "other", label: key || "Update", tone: "other" };
  }

  function getClient() {
    return window.TT_AUTH && window.TT_AUTH.client ? window.TT_AUTH.client() : null;
  }

  function getUser() {
    return window.TT_AUTH && window.TT_AUTH.user ? window.TT_AUTH.user() : null;
  }

  function isMaster() {
    return !!(window.TT_ACCOUNT && typeof window.TT_ACCOUNT.isMaster === "function" && window.TT_ACCOUNT.isMaster());
  }

  function placeKeyFor(item) {
    if (!item) return "";
    if (window.TK_SAVED && typeof window.TK_SAVED.keyFor === "function") {
      return window.TK_SAVED.keyFor(item);
    }
    if (item.place_key) return String(item.place_key);
    var cat = item.category || "place";
    var id = item.id || item.name || "unknown";
    return cat + ":" + String(id);
  }

  function isUsCoords(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    return lat >= 18 && lat <= 72 && lon >= -180 && lon <= -64;
  }

  function readStorageCache() {
    try {
      var raw = localStorage.getItem(NWS_CACHE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeStorageCache(map) {
    try {
      var keys = Object.keys(map);
      if (keys.length > 40) {
        keys.sort(function (a, b) { return (map[a].ts || 0) - (map[b].ts || 0); });
        for (var i = 0; i < keys.length - 40; i++) delete map[keys[i]];
      }
      localStorage.setItem(NWS_CACHE_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  async function fetchNwsForecast(lat, lon) {
    if (!isUsCoords(lat, lon)) {
      return { ok: false, reason: "outside-us", message: "NWS forecast is available for US locations only." };
    }
    var rLat = Number(lat).toFixed(2);
    var rLon = Number(lon).toFixed(2);
    var cacheKey = rLat + "," + rLon;
    var now = Date.now();

    if (memCache[cacheKey] && (now - memCache[cacheKey].ts) < NWS_TTL_MS) {
      return { ok: true, periods: memCache[cacheKey].periods, cached: true };
    }

    var store = readStorageCache();
    if (store[cacheKey] && (now - store[cacheKey].ts) < NWS_TTL_MS && Array.isArray(store[cacheKey].periods)) {
      memCache[cacheKey] = store[cacheKey];
      return { ok: true, periods: store[cacheKey].periods, cached: true };
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { ok: false, reason: "offline", message: "Weather forecast unavailable offline." };
    }

    var headers = {
      "Accept": "application/geo+json",
      "User-Agent": NWS_UA
    };

    try {
      var ptUrl = "https://api.weather.gov/points/" + rLat + "," + rLon;
      var ptRes = await fetch(ptUrl, { headers: headers, mode: "cors" });
      if (!ptRes.ok) {
        return { ok: false, reason: "http-" + ptRes.status, message: "Forecast unavailable for this location." };
      }
      var ptData = await ptRes.json();
      var forecastUrl = ptData && ptData.properties && ptData.properties.forecast;
      if (!forecastUrl) {
        return { ok: false, reason: "no-url", message: "Forecast unavailable for this location." };
      }
      var fcRes = await fetch(forecastUrl, { headers: headers, mode: "cors" });
      if (!fcRes.ok) {
        return { ok: false, reason: "http-" + fcRes.status, message: "Forecast temporarily unavailable." };
      }
      var fcData = await fcRes.json();
      var rawPeriods = (fcData && fcData.properties && Array.isArray(fcData.properties.periods))
        ? fcData.properties.periods
        : [];
      var periods = rawPeriods.slice(0, 3).map(function (p) {
        return {
          name: p.name || "",
          temperature: p.temperature,
          temperatureUnit: p.temperatureUnit || "F",
          windSpeed: p.windSpeed || "",
          windDirection: p.windDirection || "",
          shortForecast: p.shortForecast || ""
        };
      });
      if (!periods.length) {
        return { ok: false, reason: "empty", message: "No forecast periods returned." };
      }
      var entry = { ts: now, periods: periods };
      memCache[cacheKey] = entry;
      store[cacheKey] = entry;
      writeStorageCache(store);
      return { ok: true, periods: periods, cached: false };
    } catch (_) {
      return { ok: false, reason: "network", message: "Weather forecast unavailable offline." };
    }
  }

  function formatShortDate(iso) {
    if (!iso) return "";
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "";
      var diffMs = Date.now() - d.getTime();
      var diffDays = Math.floor(diffMs / 86400000);
      var label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      if (diffDays <= 0) return "Today (" + label + ")";
      if (diffDays === 1) return "Yesterday (" + label + ")";
      return diffDays + "d ago (" + label + ")";
    } catch (_) {
      return "";
    }
  }

  async function loadReports(placeKey) {
    var sb = getClient();
    if (!sb) return { ok: false, rows: [], error: "Unavailable offline." };
    try {
      var res = await sb.rpc("condition_reports_for_place", { p_place_key: placeKey });
      if (res.error) return { ok: false, rows: [], error: res.error.message || "Could not load reports." };
      return { ok: true, rows: Array.isArray(res.data) ? res.data : [] };
    } catch (err) {
      return { ok: false, rows: [], error: (err && err.message) || "Could not load reports." };
    }
  }

  function renderForecast(host, result) {
    if (!host) return;
    if (!result.ok) {
      host.innerHTML = '<p class="cw-muted">' + esc(result.message || "Forecast unavailable.") + "</p>";
      return;
    }
    var html = '<div class="cw-forecast-grid">' + result.periods.map(function (p) {
      var temp = (p.temperature != null) ? (esc(p.temperature) + "&deg;" + esc(p.temperatureUnit || "F")) : "";
      var wind = p.windSpeed ? (esc(p.windSpeed) + (p.windDirection ? " " + esc(p.windDirection) : "")) : "";
      return (
        '<div class="cw-period">' +
          '<div class="cw-period-top">' +
            '<span class="cw-period-name">' + esc(p.name) + "</span>" +
            (temp ? '<span class="cw-period-temp">' + temp + "</span>" : "") +
          "</div>" +
          '<div class="cw-period-desc">' + esc(p.shortForecast) + "</div>" +
          (wind ? '<div class="cw-period-wind">Wind ' + wind + "</div>" : "") +
        "</div>"
      );
    }).join("") + "</div>";
    host.innerHTML = html;
  }

  function renderReportsList(listEl, rows, onReload) {
    if (!listEl) return;
    if (!rows.length) {
      listEl.innerHTML = '<p class="cw-muted">No recent condition reports in the last 14 days.</p>';
      return;
    }
    var master = isMaster();
    listEl.innerHTML = rows.map(function (r) {
      var meta = conditionMeta(r.condition);
      var who = r.reporter_name ? esc(r.reporter_name) : "Anonymous";
      var when = formatShortDate(r.created_at);
      var canDelete = !!(r.is_mine || master);
      return (
        '<div class="cw-report" data-report-id="' + esc(r.id) + '">' +
          '<div class="cw-report-head">' +
            '<span class="cw-cond-pill cw-cond-' + esc(meta.tone) + '">' + esc(meta.label) + "</span>" +
            '<span class="cw-report-meta">' + who + (when ? " &middot; " + esc(when) : "") + "</span>" +
            (master
              ? '<button type="button" class="cw-report-act" data-act="hide" data-id="' + esc(r.id) + '">Hide</button>'
              : "") +
            (canDelete
              ? '<button type="button" class="cw-report-act cw-report-del" data-act="delete" data-id="' + esc(r.id) + '">Remove</button>'
              : "") +
          "</div>" +
          (r.note ? '<p class="cw-report-note">' + esc(r.note) + "</p>" : "") +
        "</div>"
      );
    }).join("");

    listEl.querySelectorAll(".cw-report-act").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        var act = btn.getAttribute("data-act");
        var id = btn.getAttribute("data-id");
        var sb = getClient();
        if (!sb || !id) return;
        btn.disabled = true;
        try {
          if (act === "hide") {
            await sb.rpc("tk_admin_set_condition_report_status", { p_id: id, p_status: "hidden" });
          } else if (act === "delete") {
            if (isMaster()) {
              await sb.rpc("tk_admin_set_condition_report_status", { p_id: id, p_status: "delete" });
            } else {
              await sb.from("condition_reports").delete().eq("id", id);
            }
          }
          if (typeof onReload === "function") onReload();
        } catch (_) {
          btn.disabled = false;
        }
      });
    });
  }

  function mountSection(item) {
    if (!item) return;
    var cat = item.category || "";
    if (cat === "radio" || cat === "club") return;

    var modal = document.getElementById("item-modal");
    if (!modal || modal.hidden) return;
    var modalBody = modal.querySelector(".im-body");
    if (!modalBody) return;

    var existing = modalBody.querySelector(".cw-wrap");
    if (existing) existing.remove();

    var wrap = document.createElement("section");
    wrap.className = "cw-wrap";
    wrap.setAttribute("aria-label", "Weather and conditions");

    var user = getUser();
    var placeKey = placeKeyFor(item);
    var placeName = item.name || "This place";

    var chipsHtml = CONDITIONS.map(function (c, idx) {
      return (
        '<button type="button" class="cw-chip' + (idx === 0 ? " is-selected" : "") + '" ' +
          'data-cond="' + esc(c.key) + '" aria-pressed="' + (idx === 0 ? "true" : "false") + '">' +
          esc(c.label) +
        "</button>"
      );
    }).join("");

    wrap.innerHTML =
      '<div class="cw-block">' +
        '<div class="cw-head">' +
          '<h4 class="cw-title">Weather forecast</h4>' +
          '<span class="cw-source">NWS (api.weather.gov)</span>' +
        "</div>" +
        '<div class="cw-forecast-host"><p class="cw-muted">Loading forecast&hellip;</p></div>' +
      "</div>" +
      '<div class="cw-block">' +
        '<div class="cw-head">' +
          '<h4 class="cw-title">Recent conditions</h4>' +
          '<span class="cw-source">Auto-expires after 14 days</span>' +
        "</div>" +
        '<div class="cw-reports-list"><p class="cw-muted">Loading reports&hellip;</p></div>' +
        (user
          ? '<form class="cw-form" novalidate>' +
              '<div class="cw-form-label">Report current condition</div>' +
              '<div class="cw-chips" role="group" aria-label="Condition">' + chipsHtml + "</div>" +
              '<div class="cw-form-row">' +
                '<input type="text" class="cw-note-input" maxlength="300" placeholder="Optional note (e.g. north trail rutted)" aria-label="Condition note">' +
                '<button type="submit" class="cw-submit-btn">Post</button>' +
              "</div>" +
              '<div class="cw-status" role="status" aria-live="polite"></div>' +
            "</form>"
          : '<div class="cw-signin-row">' +
              '<button type="button" class="cw-signin-btn">Sign in to report conditions</button>' +
            "</div>") +
      "</div>";

    modalBody.appendChild(wrap);

    var forecastHost = wrap.querySelector(".cw-forecast-host");
    var reportsList = wrap.querySelector(".cw-reports-list");

    var lat = Number(item.lat);
    var lon = Number(item.lon);
    fetchNwsForecast(lat, lon).then(function (res) {
      if (!document.body.contains(wrap)) return;
      renderForecast(forecastHost, res);
    });

    function reloadReports() {
      loadReports(placeKey).then(function (res) {
        if (!document.body.contains(wrap)) return;
        if (!res.ok) {
          reportsList.innerHTML = '<p class="cw-muted">' + esc(res.error) + "</p>";
          return;
        }
        renderReportsList(reportsList, res.rows, reloadReports);
      });
    }
    reloadReports();

    var signInBtn = wrap.querySelector(".cw-signin-btn");
    if (signInBtn) {
      signInBtn.addEventListener("click", function () {
        if (window.TT_ACCOUNT && typeof window.TT_ACCOUNT.open === "function") {
          window.TT_ACCOUNT.open();
        } else {
          var acctBtn = document.getElementById("acct-btn");
          if (acctBtn) acctBtn.click();
        }
      });
    }

    var form = wrap.querySelector(".cw-form");
    if (form) {
      var selectedCond = CONDITIONS[0].key;
      var chipBtns = form.querySelectorAll(".cw-chip");
      chipBtns.forEach(function (btn) {
        btn.addEventListener("click", function () {
          selectedCond = btn.getAttribute("data-cond");
          chipBtns.forEach(function (b) {
            var active = b === btn;
            b.classList.toggle("is-selected", active);
            b.setAttribute("aria-pressed", active ? "true" : "false");
          });
        });
      });

      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        var sb = getClient();
        var curUser = getUser();
        var statusEl = form.querySelector(".cw-status");
        var noteInput = form.querySelector(".cw-note-input");
        var submitBtn = form.querySelector(".cw-submit-btn");
        if (!sb || !curUser) {
          if (statusEl) statusEl.textContent = "Sign in to post a condition report.";
          return;
        }
        submitBtn.disabled = true;
        if (statusEl) statusEl.textContent = "Posting…";
        var reporterName = (curUser.user_metadata && curUser.user_metadata.username) ||
          (curUser.email ? curUser.email.split("@")[0] : "Rider");
        var noteVal = noteInput ? noteInput.value.trim() : "";
        try {
          var ins = await sb.from("condition_reports").insert({
            user_id: curUser.id,
            place_key: placeKey,
            place_name: placeName,
            condition: selectedCond,
            note: noteVal || null,
            reporter_name: reporterName
          });
          if (ins.error) {
            if (statusEl) statusEl.textContent = ins.error.message || "Could not post report.";
          } else {
            if (noteInput) noteInput.value = "";
            if (statusEl) statusEl.textContent = "Condition reported.";
            reloadReports();
          }
        } catch (err) {
          if (statusEl) statusEl.textContent = (err && err.message) || "Could not post report.";
        } finally {
          submitBtn.disabled = false;
        }
      });
    }
  }

  function registerMasterModeration() {
    if (!window.TT_ACCOUNT || typeof window.TT_ACCOUNT.registerSection !== "function") return false;
    if (window.TT_ACCOUNT.__cwModRegistered) return true;
    window.TT_ACCOUNT.__cwModRegistered = true;
    window.TT_ACCOUNT.registerSection(function (body) {
      if (!isMaster()) return;
      var sec = document.createElement("div");
      sec.className = "acct-sec cw-mod-sec";
      sec.innerHTML = '<h4>Condition reports (moderation)</h4><div class="cw-mod-host"><p class="cw-muted">Loading&hellip;</p></div>';
      body.appendChild(sec);
      var host = sec.querySelector(".cw-mod-host");
      var sb = getClient();
      if (!sb) {
        host.innerHTML = '<p class="cw-muted">Not connected.</p>';
        return;
      }
      function loadMod() {
        sb.rpc("tk_admin_list_condition_reports").then(function (res) {
          if (res.error) {
            host.innerHTML = '<p class="cw-muted">' + esc(res.error.message || "Could not load reports.") + "</p>";
            return;
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          if (!rows.length) {
            host.innerHTML = '<p class="cw-muted">No condition reports submitted yet.</p>';
            return;
          }
          host.innerHTML = '<div class="cw-mod-list">' + rows.map(function (r) {
            var meta = conditionMeta(r.condition);
            var isHidden = r.status === "hidden";
            return (
              '<div class="cw-mod-row">' +
                '<div class="cw-mod-top">' +
                  '<strong>' + esc(r.place_name) + "</strong> " +
                  '<span class="cw-cond-pill cw-cond-' + esc(meta.tone) + '">' + esc(meta.label) + "</span> " +
                  '<span class="cw-report-meta">' + esc(r.status) + " &middot; " + esc(formatShortDate(r.created_at)) + "</span>" +
                "</div>" +
                (r.note ? '<p class="cw-report-note">' + esc(r.note) + "</p>" : "") +
                '<div class="cw-mod-actions">' +
                  '<button type="button" class="cw-report-act" data-mod-id="' + esc(r.id) + '" data-mod-status="' + (isHidden ? "visible" : "hidden") + '">' +
                    (isHidden ? "Restore" : "Hide") +
                  "</button>" +
                  '<button type="button" class="cw-report-act cw-report-del" data-mod-id="' + esc(r.id) + '" data-mod-status="delete">Delete</button>' +
                "</div>" +
              "</div>"
            );
          }).join("") + "</div>";

          host.querySelectorAll("[data-mod-id]").forEach(function (btn) {
            btn.addEventListener("click", function () {
              btn.disabled = true;
              sb.rpc("tk_admin_set_condition_report_status", {
                p_id: btn.getAttribute("data-mod-id"),
                p_status: btn.getAttribute("data-mod-status")
              }).then(loadMod);
            });
          });
        });
      }
      loadMod();
    });
    return true;
  }

  function hookModal() {
    if (!window.TK_ITEM_MODAL || typeof window.TK_ITEM_MODAL.open !== "function") return false;
    if (window.TK_ITEM_MODAL.__cwHooked) return true;
    var origOpen = window.TK_ITEM_MODAL.open;
    window.TK_ITEM_MODAL.open = function (item, opts) {
      var ret = origOpen.apply(this, arguments);
      setTimeout(function () {
        try { mountSection(item); } catch (_) {}
      }, 0);
      return ret;
    };
    window.TK_ITEM_MODAL.__cwHooked = true;
    return true;
  }

  function boot() {
    registerMasterModeration();
    if (!hookModal()) {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        registerMasterModeration();
        if (hookModal() || tries > 40) clearInterval(t);
      }, 150);
    }
  }

  window.TK_CONDITIONS = {
    fetchNwsForecast: fetchNwsForecast,
    mountSection: mountSection
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
