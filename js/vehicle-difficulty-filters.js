/* TK Adventure Co. — Vehicle & Difficulty Filters (#15).
   Narrows OHV parks and trails by real vehicle access data (ohv-parks.json vehicles,
   OSM access tags, BOH list) and real 1-10 difficulty / park ratings.
   Places lacking data are kept in results and labeled unknown. Never guesses. */
(function () {
  "use strict";

  var VEHICLES = [
    { id: "4x4", label: "4x4" },
    { id: "utv", label: "UTV / SxS" },
    { id: "atv", label: "ATV" },
    { id: "dirtbike", label: "Dirt bike" }
  ];

  var DIFFICULTIES = [
    { id: "easy", label: "Easy (1–3)", min: 1, max: 3.99 },
    { id: "moderate", label: "Moderate (4–6)", min: 4, max: 6.99 },
    { id: "hard", label: "Difficult (7–8)", min: 7, max: 8.99 },
    { id: "extreme", label: "Extreme (9–10)", min: 9, max: 10.01 }
  ];

  var state = {
    vehicles: {},      // id -> true
    difficulties: {}   // id -> true
  };

  // Live community rating cache (park_key / trail_key -> number|null)
  var parkRatings = {};
  var trailRatings = {};
  var ratingsFetchInFlight = false;
  var ratingsFetchedKeys = {};

  function activeVehicleIds() {
    return Object.keys(state.vehicles).filter(function (k) { return state.vehicles[k]; });
  }
  function activeDifficultyIds() {
    return Object.keys(state.difficulties).filter(function (k) { return state.difficulties[k]; });
  }
  function isActive() {
    return activeVehicleIds().length > 0 || activeDifficultyIds().length > 0;
  }

  function isFilterable(p) {
    if (!p) return false;
    return p.category === "ohv" || p.category === "hiking";
  }

  function normTag(v) {
    return String(v == null ? "" : v).trim().toLowerCase();
  }
  function isYes(v) {
    var s = normTag(v);
    return s === "yes" || s === "designated" || s === "permissive" || s === "official" || s === "recommended";
  }
  function isNo(v) {
    var s = normTag(v);
    return s === "no" || s === "private" || s === "dismount";
  }

  // Returns { known: boolean, allowed: {4x4, utv, atv, dirtbike}, denied: {...} }
  function extractVehicles(p) {
    var allowed = {};
    var denied = {};
    var known = false;

    // 1. Existing catalog vehicles array (e.g. data/ohv-parks.json)
    if (Array.isArray(p.vehicles) && p.vehicles.length) {
      known = true;
      p.vehicles.forEach(function (raw) {
        var v = normTag(raw);
        if (v.indexOf("4x4") >= 0 || v.indexOf("4wd") >= 0 || v.indexOf("jeep") >= 0) allowed["4x4"] = true;
        if (v.indexOf("utv") >= 0 || v.indexOf("sxs") >= 0 || v.indexOf("side") >= 0) allowed["utv"] = true;
        if (v.indexOf("atv") >= 0 || v.indexOf("quad") >= 0) allowed["atv"] = true;
        if (v.indexOf("dirt") >= 0 || v.indexOf("moto") >= 0 || v.indexOf("bike") >= 0) allowed["dirtbike"] = true;
      });
    }

    // 2. Published Jeep Badge of Honor trails
    if (p.placeKind === "boh") {
      known = true;
      allowed["4x4"] = true;
    }

    // 3. Real OSM tags
    var t = p.tags && typeof p.tags === "object" ? p.tags : null;
    if (t) {
      if (isYes(t["4wd_only"])) { known = true; allowed["4x4"] = true; }
      if (isYes(t.atv)) { known = true; allowed["atv"] = true; }
      else if (isNo(t.atv)) { known = true; denied["atv"] = true; }

      if (isYes(t.motorcycle)) { known = true; allowed["dirtbike"] = true; }
      else if (isNo(t.motorcycle)) { known = true; denied["dirtbike"] = true; }

      var utvTag = t.utv || t.side_by_side || t.sxs;
      if (isYes(utvTag)) { known = true; allowed["utv"] = true; }
      else if (isNo(utvTag)) { known = true; denied["utv"] = true; }

      if (isNo(t.motor_vehicle) || isNo(t.ohv)) {
        known = true;
        denied["4x4"] = denied["utv"] = denied["atv"] = denied["dirtbike"] = true;
      }

      var sp = normTag(t.sport);
      if (sp === "motocross") { known = true; allowed["dirtbike"] = true; }
      else if (sp === "atv") { known = true; allowed["atv"] = true; allowed["utv"] = true; }
      else if (sp === "4x4") { known = true; allowed["4x4"] = true; }
    }

    return { known: known, allowed: allowed, denied: denied };
  }

  // Returns { known: boolean, rating: number|null } using real ratings/estimates only.
  function extractDifficulty(p) {
    if (!p) return { known: false, rating: null };
    var key = String(p.id || "");

    // 1. Community trail rating average (1-10)
    if (trailRatings[key] != null && isFinite(trailRatings[key])) {
      return { known: true, rating: Number(trailRatings[key]) };
    }
    // 2. Community park rating average (1-10)
    if (parkRatings[key] != null && isFinite(parkRatings[key])) {
      return { known: true, rating: Number(parkRatings[key]) };
    }
    // 3. Explicit numeric estimate on Hidden Falls or BOH place
    if (p.estimate != null && isFinite(Number(p.estimate))) {
      return { known: true, rating: Number(p.estimate) };
    }
    // 4. Existing TK_TRAIL_DIFFICULTY baseline estimate (only returns non-null for real sourced/OSM data)
    if (window.TK_TRAIL_DIFFICULTY && window.TK_TRAIL_DIFFICULTY.estimate) {
      var est = window.TK_TRAIL_DIFFICULTY.estimate(p);
      if (est && est.rating != null && isFinite(Number(est.rating))) {
        return { known: true, rating: Number(est.rating) };
      }
    }
    return { known: false, rating: null };
  }

  function evaluate(p) {
    var vIds = activeVehicleIds();
    var dIds = activeDifficultyIds();
    if (!vIds.length && !dIds.length) {
      return { pass: true, unknownVehicle: false, unknownDifficulty: false };
    }
    if (!isFilterable(p)) {
      return { pass: true, unknownVehicle: false, unknownDifficulty: false };
    }

    var unknownVehicle = false;
    var unknownDifficulty = false;

    if (vIds.length) {
      var vInfo = extractVehicles(p);
      if (!vInfo.known) {
        // Keep places with no vehicle data and label them unknown
        unknownVehicle = true;
      } else {
        var hasAnyAllowed = Object.keys(vInfo.allowed).length > 0;
        var matched = vIds.some(function (id) {
          if (vInfo.allowed[id]) return true;
          if (vInfo.denied[id]) return false;
          // If only denials were specified (e.g. atv=no) and this vehicle wasn't denied, it's unknown for this vehicle
          if (!hasAnyAllowed) return true;
          return false;
        });
        if (!matched) return { pass: false, unknownVehicle: false, unknownDifficulty: false };
        if (!hasAnyAllowed && vIds.some(function (id) { return !vInfo.denied[id]; })) {
          unknownVehicle = true;
        }
      }
    }

    if (dIds.length) {
      var dInfo = extractDifficulty(p);
      if (!dInfo.known || dInfo.rating == null) {
        // Keep places with no difficulty/rating data and label them unknown
        unknownDifficulty = true;
      } else {
        var r = dInfo.rating;
        var dMatch = dIds.some(function (id) {
          for (var i = 0; i < DIFFICULTIES.length; i++) {
            if (DIFFICULTIES[i].id === id) {
              return r >= DIFFICULTIES[i].min && r <= DIFFICULTIES[i].max;
            }
          }
          return false;
        });
        if (!dMatch) return { pass: false, unknownVehicle: false, unknownDifficulty: false };
      }
    }

    return { pass: true, unknownVehicle: unknownVehicle, unknownDifficulty: unknownDifficulty };
  }

  function matches(p) {
    return evaluate(p).pass;
  }

  function unknownBadgeHtml(p) {
    if (!isActive() || !isFilterable(p)) return "";
    var res = evaluate(p);
    if (!res.pass) return "";
    var labels = [];
    if (res.unknownVehicle) labels.push("Vehicle: unknown");
    if (res.unknownDifficulty) labels.push("Difficulty: unknown");
    if (!labels.length) return "";
    return '<div class="vd-unknown-row">' + labels.map(function (t) {
      return '<span class="vd-unknown-badge">' + t + '</span>';
    }).join("") + '</div>';
  }

  // Batch-load community park & trail ratings when difficulty filter is active
  function fetchCommunityRatings() {
    if (ratingsFetchInFlight || !activeDifficultyIds().length) return;
    var client = window.TT_AUTH && window.TT_AUTH.client ? window.TT_AUTH.client() : null;
    if (!client || !window.TK_APP || !window.TK_APP.getAllPlaces) return;

    var all = window.TK_APP.getAllPlaces();
    var parkKeys = [];
    var trailKeys = [];
    all.forEach(function (p) {
      if (!p || !p.id || ratingsFetchedKeys[p.id]) return;
      if (p.category === "ohv") {
        if (window.TK_TRAIL_DIFFICULTY && window.TK_TRAIL_DIFFICULTY.isTrailPlace && window.TK_TRAIL_DIFFICULTY.isTrailPlace(p)) {
          trailKeys.push(String(p.id));
        } else {
          parkKeys.push(String(p.id));
        }
      } else if (p.category === "hiking") {
        trailKeys.push(String(p.id));
      }
    });

    parkKeys = parkKeys.slice(0, 80);
    trailKeys = trailKeys.slice(0, 80);
    if (!parkKeys.length && !trailKeys.length) return;

    ratingsFetchInFlight = true;
    var jobs = [];
    if (parkKeys.length) {
      parkKeys.forEach(function (k) { ratingsFetchedKeys[k] = true; });
      jobs.push(
        client.rpc("park_rating_stats", { p_keys: parkKeys }).then(function (res) {
          if (res && !res.error && Array.isArray(res.data)) {
            res.data.forEach(function (row) {
              if (row && row.park_key && row.avg_rating != null) {
                parkRatings[row.park_key] = Number(row.avg_rating);
              }
            });
          }
        }).catch(function () {})
      );
    }
    if (trailKeys.length) {
      trailKeys.forEach(function (k) { ratingsFetchedKeys[k] = true; });
      jobs.push(
        client.rpc("trail_rating_stats", { p_keys: trailKeys }).then(function (res) {
          if (res && !res.error && Array.isArray(res.data)) {
            res.data.forEach(function (row) {
              if (row && row.trail_key && row.avg_rating != null) {
                trailRatings[row.trail_key] = Number(row.avg_rating);
              }
            });
          }
        }).catch(function () {})
      );
    }
    Promise.all(jobs).then(function () {
      ratingsFetchInFlight = false;
      if (activeDifficultyIds().length && window.TK_APP && window.TK_APP.applyFilters) {
        window.TK_APP.applyFilters();
      }
    });
  }

  function applyNow() {
    updateUiState();
    if (activeDifficultyIds().length) fetchCommunityRatings();
    if (window.TK_APP && window.TK_APP.applyFilters) {
      window.TK_APP.applyFilters();
    }
  }

  function clearAll() {
    state.vehicles = {};
    state.difficulties = {};
    applyNow();
  }

  function updateUiState() {
    var count = activeVehicleIds().length + activeDifficultyIds().length;
    var layersBtn = document.getElementById("btn-map-layers");
    if (layersBtn) {
      var badge = layersBtn.querySelector(".vd-rail-badge");
      if (count > 0) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "vd-rail-badge";
          badge.setAttribute("aria-hidden", "true");
          layersBtn.appendChild(badge);
        }
        if (badge.textContent !== String(count)) badge.textContent = String(count);
      } else if (badge) {
        badge.remove();
      }
    }

    var section = document.getElementById("vd-layers-section");
    if (section) {
      section.querySelectorAll("[data-vd-vehicle]").forEach(function (btn) {
        var on = !!state.vehicles[btn.getAttribute("data-vd-vehicle")];
        if (btn.classList.contains("on") !== on) btn.classList.toggle("on", on);
        var pressed = on ? "true" : "false";
        if (btn.getAttribute("aria-pressed") !== pressed) btn.setAttribute("aria-pressed", pressed);
      });
      section.querySelectorAll("[data-vd-diff]").forEach(function (btn) {
        var on = !!state.difficulties[btn.getAttribute("data-vd-diff")];
        if (btn.classList.contains("on") !== on) btn.classList.toggle("on", on);
        var pressed = on ? "true" : "false";
        if (btn.getAttribute("aria-pressed") !== pressed) btn.setAttribute("aria-pressed", pressed);
      });
      var clearBtn = document.getElementById("vd-clear-btn");
      if (clearBtn && clearBtn.hidden !== (count === 0)) clearBtn.hidden = count === 0;
    }

    // Active filter banner inside the Area Guide panel
    var banner = document.getElementById("vd-active-banner");
    if (banner) {
      if (count === 0) {
        if (!banner.hidden) banner.hidden = true;
      } else {
        var parts = [];
        activeVehicleIds().forEach(function (id) {
          var v = VEHICLES.find(function (x) { return x.id === id; });
          if (v) parts.push(v.label);
        });
        activeDifficultyIds().forEach(function (id) {
          var d = DIFFICULTIES.find(function (x) { return x.id === id; });
          if (d) parts.push(d.label);
        });
        var txt = "Filtered: " + parts.join(" · ") + " (places without data shown as unknown)";
        var span = banner.querySelector(".vd-banner-text");
        if (span && span.textContent !== txt) span.textContent = txt;
        if (banner.hidden) banner.hidden = false;
      }
    }
  }

  function mountUi() {
    var body = document.querySelector("#map-layers-panel .map-layers-body");
    if (body && !document.getElementById("vd-layers-section")) {
      var sec = document.createElement("div");
      sec.id = "vd-layers-section";
      sec.className = "vd-layers-section";
      sec.innerHTML =
        '<div class="vd-head-row">' +
          '<p class="map-layers-label">Vehicle &amp; difficulty</p>' +
          '<button type="button" class="vd-clear-link" id="vd-clear-btn" hidden>Clear</button>' +
        '</div>' +
        '<p class="vd-sub-label">Vehicle (parks &amp; trails)</p>' +
        '<div class="vd-chip-grid" role="group" aria-label="Filter by vehicle">' +
          VEHICLES.map(function (v) {
            return '<button type="button" class="vd-chip" data-vd-vehicle="' + v.id + '" aria-pressed="false">' + v.label + '</button>';
          }).join("") +
        '</div>' +
        '<p class="vd-sub-label">Difficulty (1–10 ratings)</p>' +
        '<div class="vd-chip-grid" role="group" aria-label="Filter by difficulty">' +
          DIFFICULTIES.map(function (d) {
            return '<button type="button" class="vd-chip" data-vd-diff="' + d.id + '" aria-pressed="false">' + d.label + '</button>';
          }).join("") +
        '</div>' +
        '<p class="vd-note">Uses real access tags &amp; ratings. Places without data stay visible as unknown.</p>';
      body.appendChild(sec);

      sec.querySelectorAll("[data-vd-vehicle]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-vd-vehicle");
          state.vehicles[id] = !state.vehicles[id];
          applyNow();
        });
      });
      sec.querySelectorAll("[data-vd-diff]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-vd-diff");
          state.difficulties[id] = !state.difficulties[id];
          applyNow();
        });
      });
      var clearBtn = document.getElementById("vd-clear-btn");
      if (clearBtn) clearBtn.addEventListener("click", clearAll);
    }

    // Active filter banner above #place-list
    var listEl = document.getElementById("place-list");
    if (listEl && listEl.parentNode && !document.getElementById("vd-active-banner")) {
      var banner = document.createElement("div");
      banner.id = "vd-active-banner";
      banner.className = "vd-active-banner";
      banner.hidden = true;
      banner.innerHTML = '<span class="vd-banner-text"></span><button type="button" class="vd-banner-clear">Clear</button>';
      banner.querySelector(".vd-banner-clear").addEventListener("click", clearAll);
      listEl.parentNode.insertBefore(banner, listEl);
    }
    updateUiState();
  }

  function boot() {
    mountUi();
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      mountUi();
      if (document.getElementById("vd-layers-section") || tries > 20) clearInterval(t);
    }, 200);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.TK_VD_FILTERS = {
    matches: matches,
    evaluate: evaluate,
    unknownBadgeHtml: unknownBadgeHtml,
    isActive: isActive,
    clearAll: clearAll,
    getState: function () {
      return { vehicles: activeVehicleIds(), difficulties: activeDifficultyIds() };
    }
  };
})();
