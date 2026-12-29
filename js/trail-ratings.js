/* TK Adventure Co. — community trail ratings, saved vehicles, and master moderation.
   Needs js/trail-difficulty.js. Database objects live in supabase/trail_ratings.sql.
   Until that file is applied, popups still show the baseline estimate. */
(function () {
  "use strict";

  var D = window.TK_TRAIL_DIFFICULTY;
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  if (!D) return;

  var mock = isMock();
  var vehicles = [];
  var vehiclesLoaded = false;
  var statsCache = {};

  function isMock() {
    try {
      var host = String(location.hostname || "");
      var local = host === "localhost" || host === "127.0.0.1";
      return local && /(?:^|[?&])mockRatings=1(?:&|$)/.test(String(location.search || ""));
    } catch (e) {
      return false;
    }
  }

  function h(tag, attrs, kids) {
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

  function signedIn() { return mock || !!(A && A.user && A.user()); }
  function uid() { return signedIn() ? A.user().id : null; }
  function db() { return A && A.client ? A.client() : null; }

  function storeGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function storeSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }

  function mockVehicles() { return storeGet("tk_mock_vehicles", []); }
  function mockRatings() { return storeGet("tk_mock_ratings", []); }
  function mockParkRatings() { return storeGet("tk_mock_park_ratings", []); }
  function mockBathRatings() { return storeGet("tk_mock_bath_ratings", []); }

  var TOILET_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h7v7a4 4 0 0 1-4 4H8a3 3 0 0 1-3-3V7a3 3 0 0 1 2-3z"/><path d="M8 15v3"/><path d="M6 20h8"/><path d="M16 8h2a2 2 0 0 1 0 4h-2"/></svg>';

  function capability(v) {
    var lift = parseFloat(String(v.lift_height || "").replace(/[^0-9.]/g, "")) || 0;
    var tireMatch = String(v.tire_size || "").match(/([0-9]{2}(?:\.[0-9]+)?)/);
    var tire = tireMatch ? parseFloat(tireMatch[1]) : 0;
    var pts = 0;
    if (lift >= 1) pts += 10;
    if (lift >= 2.5) pts += 10;
    if (lift >= 4) pts += 10;
    if (tire >= 33) pts += 10;
    if (tire >= 35) pts += 10;
    if (tire >= 37) pts += 10;
    if (v.locker_front) pts += 10;
    if (v.locker_rear) pts += 10;
    if (v.skid_plates) pts += 5;
    if (v.winch) pts += 5;
    if (pts > 100) pts = 100;
    var tier = pts >= 70 ? "built" : pts >= 40 ? "moderate" : pts >= 15 ? "mild" : "stock";
    return { tier: tier, score: pts };
  }

  function vehicleLabel(v) {
    if (!v) return "";
    var name = [v.year, v.make, v.model].filter(Boolean).join(" ");
    return (v.nickname ? v.nickname + " · " : "") + name;
  }

  function loadVehicles() {
    if (mock) {
      vehicles = mockVehicles();
      vehiclesLoaded = true;
      return Promise.resolve(vehicles);
    }
    if (!signedIn() || !db()) {
      vehicles = [];
      vehiclesLoaded = true;
      return Promise.resolve(vehicles);
    }
    return db().from("user_vehicles").select("*").eq("user_id", uid()).order("created_at", { ascending: false })
      .then(function (res) {
        if (res.error) throw res.error;
        vehicles = res.data || [];
        vehiclesLoaded = true;
        return vehicles;
      })
      .catch(function () {
        vehicles = [];
        vehiclesLoaded = true;
        return vehicles;
      });
  }

  function saveVehicle(row) {
    var cap = capability(row);
    row.capability_tier = cap.tier;
    row.capability_score = cap.score;
    if (mock) {
      var list = mockVehicles();
      if (!row.id) row.id = "mock-" + Date.now();
      var idx = list.findIndex(function (v) { return v.id === row.id; });
      if (idx >= 0) list[idx] = row; else list.unshift(row);
      storeSet("tk_mock_vehicles", list);
      vehicles = list;
      return Promise.resolve(row);
    }
    var payload = {
      nickname: row.nickname || null,
      year: row.year,
      make: row.make,
      model: row.model,
      lift_height: row.lift_height,
      tire_size: row.tire_size,
      locker_front: !!row.locker_front,
      locker_rear: !!row.locker_rear,
      skid_plates: !!row.skid_plates,
      winch: !!row.winch,
      other_mods: row.other_mods || null
    };
    var q = row.id
      ? db().from("user_vehicles").update(payload).eq("id", row.id).select().single()
      : db().from("user_vehicles").insert(payload).select().single();
    return q.then(function (res) {
      if (res.error) throw res.error;
      return loadVehicles().then(function () { return res.data; });
    });
  }

  function deleteVehicle(id) {
    if (mock) {
      var list = mockVehicles().filter(function (v) { return v.id !== id; });
      storeSet("tk_mock_vehicles", list);
      vehicles = list;
      return Promise.resolve();
    }
    return db().from("user_vehicles").delete().eq("id", id).then(function (res) {
      if (res.error) throw res.error;
      return loadVehicles();
    });
  }

  function loadStats(trailKey) {
    if (statsCache[trailKey]) return Promise.resolve(statsCache[trailKey]);
    if (mock) {
      var rows = mockRatings().filter(function (r) { return r.trail_key === trailKey && r.status !== "hidden"; });
      var avg = rows.length ? Math.round((rows.reduce(function (s, r) { return s + r.rating; }, 0) / rows.length) * 10) / 10 : null;
      var stat = { avg: avg, count: rows.length };
      statsCache[trailKey] = stat;
      return Promise.resolve(stat);
    }
    if (!db()) return Promise.resolve({ avg: null, count: 0, unavailable: true });
    return db().rpc("trail_rating_stats", { p_keys: [trailKey] }).then(function (res) {
      if (res.error) return { avg: null, count: 0, unavailable: true };
      var row = (res.data || [])[0];
      var stat = row ? { avg: Number(row.avg_rating), count: row.rating_count } : { avg: null, count: 0 };
      statsCache[trailKey] = stat;
      return stat;
    }).catch(function () { return { avg: null, count: 0, unavailable: true }; });
  }

  function loadMine(trailKey) {
    if (mock) {
      var row = mockRatings().filter(function (r) { return r.trail_key === trailKey; })[0] || null;
      return Promise.resolve(row);
    }
    if (!signedIn() || !db()) return Promise.resolve(null);
    return db().from("trail_ratings").select("*").eq("trail_key", trailKey).eq("user_id", uid()).maybeSingle()
      .then(function (res) { return res.error ? null : (res.data || null); })
      .catch(function () { return null; });
  }

  function saveRating(payload) {
    statsCache = {};
    if (mock) {
      var list = mockRatings().filter(function (r) { return r.trail_key !== payload.trail_key; });
      payload.id = payload.id || ("mock-r-" + Date.now());
      payload.status = "visible";
      list.unshift(payload);
      storeSet("tk_mock_ratings", list);
      return Promise.resolve(payload);
    }
    return db().from("trail_ratings").upsert(payload, { onConflict: "user_id,trail_key" }).select().single()
      .then(function (res) {
        if (res.error) throw res.error;
        return res.data;
      });
  }

  function esc(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function isPark(item) {
    return !!(D.isParkPlace && D.isParkPlace(item));
  }

  function loadParkStats(parkKey) {
    if (mock) {
      var rows = mockParkRatings().filter(function (r) { return r.park_key === parkKey && r.status !== "hidden"; });
      var avg = rows.length ? Math.round((rows.reduce(function (s, r) { return s + Number(r.rating); }, 0) / rows.length) * 10) / 10 : null;
      return Promise.resolve({ avg: avg, count: rows.length });
    }
    if (!db()) return Promise.resolve({ avg: null, count: 0, unavailable: true });
    return db().rpc("park_rating_stats", { p_keys: [parkKey] }).then(function (res) {
      if (res.error) return { avg: null, count: 0, unavailable: true };
      var row = (res.data || [])[0];
      return row ? { avg: Number(row.avg_rating), count: row.rating_count } : { avg: null, count: 0 };
    }).catch(function () { return { avg: null, count: 0, unavailable: true }; });
  }

  function loadBathStats(parkKey) {
    if (mock) {
      var rows = mockBathRatings().filter(function (r) { return r.park_key === parkKey && r.status !== "hidden" && r.rating != null; });
      var avg = rows.length ? Math.round((rows.reduce(function (s, r) { return s + Number(r.rating); }, 0) / rows.length) * 10) / 10 : null;
      return Promise.resolve({ avg: avg, count: rows.length });
    }
    if (!db()) return Promise.resolve({ avg: null, count: 0, unavailable: true });
    return db().rpc("park_bathroom_stats", { p_keys: [parkKey] }).then(function (res) {
      if (res.error) return { avg: null, count: 0, unavailable: true };
      var row = (res.data || [])[0];
      if (!row || !row.rating_count) return { avg: null, count: 0 };
      return { avg: Number(row.avg_rating), count: row.rating_count };
    }).catch(function () { return { avg: null, count: 0, unavailable: true }; });
  }

  function bathBadgeHtml(stat) {
    if (!stat || !stat.count || stat.avg == null) return "";
    return '<span class="bath-badge" title="Restroom rating ' + esc(stat.avg) + ' out of 10">' +
      '<span class="bath-badge-num">' + esc(stat.avg) + "</span>" +
      '<span class="bath-badge-ico">' + TOILET_SVG + "</span>" +
      "</span>";
  }

  function listBadgeHtml(place) {
    if (!isPark(place)) return "";
    return '<span class="bath-badge-slot" data-bath-park="' + esc(place.id) + '"></span>';
  }

  function refreshListBadges() {
    var slots = document.querySelectorAll(".bath-badge-slot[data-bath-park]");
    var keys = [];
    slots.forEach(function (slot) {
      var key = slot.getAttribute("data-bath-park");
      if (key && keys.indexOf(key) < 0) keys.push(key);
    });
    keys.forEach(function (key) {
      loadBathStats(key).then(function (stat) {
        document.querySelectorAll('.bath-badge-slot[data-bath-park="' + key + '"]').forEach(function (slot) {
          slot.innerHTML = bathBadgeHtml(stat);
        });
      });
    });
  }

  function parkSectionHtml(item) {
    return '<div class="tr-block" id="tr-block">' +
      '<div class="tr-park-head">' +
        '<div class="tr-community" id="tr-park-community">Park rating: loading…</div>' +
        '<span class="bath-badge-slot" id="tr-bath-badge" data-bath-park="' + esc(item.id) + '"></span>' +
      "</div>" +
      '<div class="tr-actions">' +
        '<button type="button" class="btn gold sm" id="tr-rate-park-btn">Rate this park</button>' +
        '<button type="button" class="btn alt sm" id="tr-rate-bath-btn">Rate restrooms</button>' +
      "</div>" +
      '<div class="tr-form-host" id="tr-form-host" hidden></div>' +
      "</div>";
  }

  function fillParkCommunity(item) {
    var el = document.getElementById("tr-park-community");
    loadParkStats(item.id).then(function (stat) {
      if (!el || !document.getElementById("tr-park-community")) return;
      if (stat.unavailable) {
        el.textContent = "Park ratings appear after the ratings database is applied.";
        return;
      }
      if (!stat.count) el.textContent = "Park rating: none yet";
      else el.textContent = "Park rating: " + stat.avg + "/10 · " + stat.count + (stat.count === 1 ? " rating" : " ratings");
    });
    loadBathStats(item.id).then(function (stat) {
      var slot = document.getElementById("tr-bath-badge");
      if (slot) slot.innerHTML = bathBadgeHtml(stat);
    });
  }

  function renderParkForm(item, kind) {
    var host = document.getElementById("tr-form-host");
    if (!host) return;
    host.hidden = false;
    var vehicleField = "";
    if (kind === "park") {
      var options = vehicles.map(function (v) {
        return '<option value="' + esc(v.id) + '">' + esc(vehicleLabel(v)) + "</option>";
      }).join("");
      vehicleField = "<label>Vehicle (optional)</label>" +
        '<select id="tr-vehicle"><option value="">No vehicle</option>' + options + "</select>" +
        "<label>Date visited (optional)</label>" +
        '<input id="tr-date" type="date" />';
    }
    var bathField = kind === "bath"
      ? '<label class="tr-na"><input id="tr-bath-na" type="checkbox" /> N/A / no facilities</label>'
      : "";
    host.innerHTML =
      '<form class="tr-form" id="tr-form">' +
        "<label>" + (kind === "bath" ? "Restroom rating (1-10)" : "Park rating (1-10)") + "</label>" +
        '<input id="tr-rating" type="number" min="1" max="10" step="1" />' +
        bathField + vehicleField +
        "<label>Short note (optional)</label>" +
        '<textarea id="tr-note" maxlength="280" rows="2"></textarea>' +
        '<div class="tr-form-actions">' +
          '<button type="submit" class="btn gold sm">Save rating</button>' +
          '<button type="button" class="btn alt sm" id="tr-cancel">Cancel</button>' +
        "</div>" +
        '<p class="tr-form-msg" id="tr-form-msg" role="status"></p>' +
      "</form>";
    var na = document.getElementById("tr-bath-na");
    var ratingIn = document.getElementById("tr-rating");
    if (na && ratingIn) {
      na.addEventListener("change", function () {
        ratingIn.disabled = na.checked;
        if (na.checked) ratingIn.value = "";
      });
    }
    document.getElementById("tr-cancel").addEventListener("click", function () {
      host.hidden = true;
      host.innerHTML = "";
    });
    document.getElementById("tr-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var msg = document.getElementById("tr-form-msg");
      var noFacilities = !!(na && na.checked);
      var rating = parseInt(ratingIn.value, 10);
      var note = (document.getElementById("tr-note").value || "").trim();
      if (!noFacilities && !(rating >= 1 && rating <= 10)) {
        msg.textContent = "Rating must be from 1 to 10, or choose N/A.";
        return;
      }
      msg.textContent = "Saving…";
      var done;
      if (kind === "bath") {
        done = saveBathRating({
          park_key: item.id,
          park_name: item.name,
          rating: noFacilities ? null : rating,
          no_facilities: noFacilities,
          note: note || null,
          user_id: uid() || "mock-user"
        });
      } else {
        var vehicleEl = document.getElementById("tr-vehicle");
        var dateEl = document.getElementById("tr-date");
        done = saveParkRating({
          park_key: item.id,
          park_name: item.name,
          rating: rating,
          note: note || null,
          visited_on: dateEl && dateEl.value ? dateEl.value : null,
          vehicle_id: vehicleEl && vehicleEl.value ? vehicleEl.value : null,
          user_id: uid() || "mock-user"
        });
      }
      done.then(function () {
        msg.textContent = "Rating saved.";
        fillParkCommunity(item);
        refreshListBadges();
      }).catch(function (err) {
        msg.textContent = (err && err.message) || "Could not save that rating.";
      });
    });
  }

  function saveParkRating(payload) {
    if (mock) {
      var list = mockParkRatings().filter(function (r) { return !(r.park_key === payload.park_key && r.user_id === payload.user_id); });
      payload.id = "mock-p-" + Date.now();
      payload.status = "visible";
      list.unshift(payload);
      storeSet("tk_mock_park_ratings", list);
      return Promise.resolve(payload);
    }
    return db().from("park_ratings").upsert(payload, { onConflict: "user_id,park_key" }).select().single()
      .then(function (res) { if (res.error) throw res.error; return res.data; });
  }

  function saveBathRating(payload) {
    if (mock) {
      var list = mockBathRatings().filter(function (r) { return !(r.park_key === payload.park_key && r.user_id === payload.user_id); });
      payload.id = "mock-b-" + Date.now();
      payload.status = "visible";
      list.unshift(payload);
      storeSet("tk_mock_bath_ratings", list);
      return Promise.resolve(payload);
    }
    return db().from("park_bathroom_ratings").upsert(payload, { onConflict: "user_id,park_key" }).select().single()
      .then(function (res) { if (res.error) throw res.error; return res.data; });
  }

  function wirePark(item) {
    fillParkCommunity(item);
    function openForm(kind) {
      if (!signedIn() && !mock) {
        openSignIn();
        return;
      }
      loadVehicles().then(function () { renderParkForm(item, kind); });
    }
    var parkBtn = document.getElementById("tr-rate-park-btn");
    var bathBtn = document.getElementById("tr-rate-bath-btn");
    if (parkBtn) parkBtn.addEventListener("click", function () { openForm("park"); });
    if (bathBtn) bathBtn.addEventListener("click", function () { openForm("bath"); });
  }

  function sectionHtml(item, info) {
    var est = info.estimate || {};
    var official = item.officialRating
      ? '<div class="tr-official">Official park rating: <b>' + esc(item.officialRating) + "</b></div>"
      : "";
    var community = info.inScope
      ? '<div class="tr-community" id="tr-community">Community rating: loading…</div>'
      : "";
    var actions = info.inScope
      ? '<button type="button" class="btn gold sm" id="tr-rate-btn">Rate this trail</button>'
      : "";
    return '<div class="tr-block" id="tr-block">' +
      '<div class="tr-est"><span class="tr-est-label">' + esc(est.label || "Not rated") + "</span>" +
      '<span class="tr-est-note">Estimate from available trail data</span></div>' +
      official + community +
      (est.basis ? '<p class="tr-basis">' + esc(est.basis) + "</p>" : "") +
      (actions ? '<div class="tr-actions">' + actions + "</div>" : "") +
      '<div class="tr-form-host" id="tr-form-host" hidden></div>' +
      "</div>";
  }

  function fillCommunity(item) {
    var el = document.getElementById("tr-community");
    if (!el) return;
    loadStats(item.id).then(function (stat) {
      if (!document.getElementById("tr-community")) return;
      if (stat.unavailable) {
        el.textContent = "Community ratings appear after the ratings database is applied.";
        return;
      }
      if (!stat.count) el.textContent = "Community rating: none yet";
      else el.textContent = "Community rating: " + stat.avg + "/10 · " + stat.count + (stat.count === 1 ? " rating" : " ratings");
    });
  }

  function openSignIn() {
    if (ACC && ACC.open) ACC.open();
  }

  function renderForm(item, mine) {
    var host = document.getElementById("tr-form-host");
    if (!host) return;
    host.hidden = false;
    var today = new Date().toISOString().slice(0, 10);
    var options = vehicles.map(function (v) {
      var sel = mine && mine.vehicle_id === v.id ? " selected" : "";
      return '<option value="' + esc(v.id) + '"' + sel + ">" + esc(vehicleLabel(v)) + " · " + esc(v.capability_tier || "") + "</option>";
    }).join("");
    host.innerHTML =
      '<form class="tr-form" id="tr-form">' +
        "<label>Your rating (1-10)</label>" +
        '<input id="tr-rating" type="number" min="1" max="10" step="1" required value="' + esc(mine && mine.rating ? mine.rating : "") + '" />' +
        "<label>Date driven</label>" +
        '<input id="tr-date" type="date" required value="' + esc((mine && mine.driven_on) || today) + '" />' +
        "<label>Vehicle</label>" +
        (vehicles.length
          ? '<select id="tr-vehicle" required><option value="">Choose a saved vehicle</option>' + options + "</select>"
          : '<p class="tr-need-vehicle">Save a vehicle in Account → My vehicles before rating. Year, make, model, and mods are required.</p>') +
        "<label>Short note (optional)</label>" +
        '<textarea id="tr-note" maxlength="280" rows="2">' + esc(mine && mine.note ? mine.note : "") + "</textarea>" +
        '<div class="tr-form-actions">' +
          '<button type="submit" class="btn gold sm"' + (vehicles.length ? "" : " disabled") + ">Save rating</button>" +
          '<button type="button" class="btn alt sm" id="tr-cancel">Cancel</button>' +
        "</div>" +
        '<p class="tr-form-msg" id="tr-form-msg" role="status"></p>' +
      "</form>";
    var cancel = document.getElementById("tr-cancel");
    if (cancel) cancel.addEventListener("click", function () { host.hidden = true; host.innerHTML = ""; });
    var form = document.getElementById("tr-form");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var msg = document.getElementById("tr-form-msg");
      var rating = parseInt(document.getElementById("tr-rating").value, 10);
      var driven = document.getElementById("tr-date").value;
      var vehicleId = (document.getElementById("tr-vehicle") || {}).value || "";
      var note = (document.getElementById("tr-note").value || "").trim();
      if (!(rating >= 1 && rating <= 10)) { msg.textContent = "Rating must be from 1 to 10."; return; }
      if (!driven) { msg.textContent = "Enter the date you drove the trail."; return; }
      if (!vehicleId) { msg.textContent = "Choose a saved vehicle with its mods."; return; }
      var veh = vehicles.filter(function (v) { return v.id === vehicleId; })[0];
      if (!veh) { msg.textContent = "Choose one of your saved vehicles."; return; }
      msg.textContent = "Saving…";
      saveRating({
        trail_key: item.id,
        trail_name: item.name,
        rating: rating,
        note: note || null,
        driven_on: driven,
        vehicle_id: vehicleId,
        vehicle_year: veh.year,
        vehicle_make: veh.make,
        vehicle_model: veh.model,
        capability_tier: veh.capability_tier,
        user_id: uid() || "mock-user"
      }).then(function () {
        msg.textContent = "Rating saved.";
        fillCommunity(item);
      }).catch(function (err) {
        msg.textContent = (err && err.message) || "Could not save that rating.";
      });
    });
  }

  function wire(item) {
    var info = D.describe(item);
    if (!info.show) return;
    fillCommunity(item);
    var btn = document.getElementById("tr-rate-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      if (!signedIn() && !mock) {
        openSignIn();
        return;
      }
      Promise.all([loadVehicles(), loadMine(item.id)]).then(function (pair) {
        renderForm(item, pair[1]);
      });
    });
  }

  function enhanceModal(item) {
    if (!item || !window.TK_ITEM_MODAL) return;
    var body = document.querySelector("#item-modal .im-body");
    if (!body || document.getElementById("tr-block")) return;
    var wrap = document.createElement("div");
    if (isPark(item)) {
      wrap.innerHTML = parkSectionHtml(item);
      var parkAnchor = body.querySelector(".im-desc") || body.querySelector(".im-title");
      if (parkAnchor && parkAnchor.nextSibling) body.insertBefore(wrap.firstChild, parkAnchor.nextSibling);
      else body.appendChild(wrap.firstChild);
      wirePark(item);
      return;
    }
    var info = D.describe(item);
    if (!info.show) return;
    wrap.innerHTML = sectionHtml(item, info);
    var anchor = body.querySelector(".im-desc") || body.querySelector(".im-title");
    if (anchor && anchor.nextSibling) body.insertBefore(wrap.firstChild, anchor.nextSibling);
    else body.appendChild(wrap.firstChild);
    wire(item);
  }

  function hookModal() {
    var modal = window.TK_ITEM_MODAL;
    if (!modal || modal._trailRatingsHooked) return;
    var orig = modal.open;
    modal.open = function (item, opts) {
      orig.call(modal, item, opts);
      enhanceModal(item);
    };
    modal._trailRatingsHooked = true;
  }

  /* ---------- Account: My vehicles ---------- */
  function vehiclesSection() {
    var status = h("p", { class: "acct-status", role: "status" });
    var list = h("ul", { class: "acct-list", id: "tr-vehicle-list" });
    function paintList() {
      list.textContent = "";
      if (!vehicles.length) {
        list.appendChild(h("li", { class: "acct-empty", text: "No saved vehicles yet. Add the rig you drive on trails." }));
        return;
      }
      vehicles.forEach(function (v) {
        var mods = [
          "Lift " + v.lift_height,
          "Tires " + v.tire_size,
          v.locker_front ? "front locker" : "no front locker",
          v.locker_rear ? "rear locker" : "no rear locker",
          v.skid_plates ? "skid plates" : "no skid plates",
          v.winch ? "winch" : "no winch"
        ].join(" · ");
        list.appendChild(h("li", { class: "acct-item" }, [
          h("div", { class: "acct-item-main" }, [
            h("b", { text: vehicleLabel(v) }),
            h("span", { text: mods + " · " + (v.capability_tier || capability(v).tier) })
          ]),
          h("div", { class: "acct-item-btns" }, [
            h("button", { type: "button", class: "btn alt sm", text: "Edit", onclick: function () { fillForm(v); } }),
            h("button", { type: "button", class: "btn alt sm", text: "Remove", onclick: function () {
              deleteVehicle(v.id).then(paintList).catch(function (e) { status.textContent = e.message || "Could not remove vehicle."; });
            } })
          ])
        ]));
      });
    }

    var idField = h("input", { type: "hidden", id: "tr-veh-id" });
    var nick = h("input", { id: "tr-veh-nick", type: "text", maxlength: "60", placeholder: "Trail Jeep" });
    var year = h("input", { id: "tr-veh-year", type: "number", min: "1900", max: "2100", placeholder: "2018" });
    var make = h("input", { id: "tr-veh-make", type: "text", maxlength: "60", placeholder: "Jeep" });
    var model = h("input", { id: "tr-veh-model", type: "text", maxlength: "60", placeholder: "Wrangler" });
    var lift = h("input", { id: "tr-veh-lift", type: "text", maxlength: "40", placeholder: "0 in stock, or 2.5 in" });
    var tire = h("input", { id: "tr-veh-tire", type: "text", maxlength: "40", placeholder: "33x12.50R17" });
    var other = h("input", { id: "tr-veh-other", type: "text", maxlength: "300", placeholder: "Other mods" });
    var front = h("input", { id: "tr-veh-front", type: "checkbox" });
    var rear = h("input", { id: "tr-veh-rear", type: "checkbox" });
    var skids = h("input", { id: "tr-veh-skids", type: "checkbox" });
    var winch = h("input", { id: "tr-veh-winch", type: "checkbox" });

    function fillForm(v) {
      idField.value = v && v.id ? v.id : "";
      nick.value = (v && v.nickname) || "";
      year.value = v && v.year ? String(v.year) : "";
      make.value = (v && v.make) || "";
      model.value = (v && v.model) || "";
      lift.value = (v && v.lift_height) || "";
      tire.value = (v && v.tire_size) || "";
      other.value = (v && v.other_mods) || "";
      front.checked = !!(v && v.locker_front);
      rear.checked = !!(v && v.locker_rear);
      skids.checked = !!(v && v.skid_plates);
      winch.checked = !!(v && v.winch);
    }

    var save = h("button", { type: "button", class: "btn", text: "Save vehicle", onclick: function () {
      var row = {
        id: idField.value || null,
        nickname: nick.value.trim(),
        year: parseInt(year.value, 10),
        make: make.value.trim(),
        model: model.value.trim(),
        lift_height: lift.value.trim(),
        tire_size: tire.value.trim(),
        locker_front: front.checked,
        locker_rear: rear.checked,
        skid_plates: skids.checked,
        winch: winch.checked,
        other_mods: other.value.trim()
      };
      if (!(row.year >= 1900 && row.year <= 2100) || !row.make || !row.model || !row.lift_height || !row.tire_size) {
        status.textContent = "Year, make, model, lift height, and tire size are required. Use 0 in or stock if unmodified.";
        status.className = "acct-status err";
        return;
      }
      saveVehicle(row).then(function () {
        status.textContent = "Vehicle saved.";
        status.className = "acct-status ok";
        fillForm(null);
        paintList();
      }).catch(function (e) {
        status.textContent = (e && e.message) || "Could not save that vehicle. Apply supabase/trail_ratings.sql if the table is missing.";
        status.className = "acct-status err";
      });
    } });

    var grid = h("div", { class: "acct-grid" }, [
      h("div", {}, [h("label", { for: "tr-veh-year", text: "Year" }), year]),
      h("div", {}, [h("label", { for: "tr-veh-make", text: "Make" }), make]),
      h("div", {}, [h("label", { for: "tr-veh-model", text: "Model" }), model]),
      h("div", {}, [h("label", { for: "tr-veh-lift", text: "Lift height" }), lift]),
      h("div", {}, [h("label", { for: "tr-veh-tire", text: "Tire size" }), tire]),
      h("div", {}, [h("label", { for: "tr-veh-nick", text: "Nickname" }), nick])
    ]);
    var checks = h("div", { class: "tr-mod-checks" }, [
      h("label", {}, [front, document.createTextNode(" Front locker")]),
      h("label", {}, [rear, document.createTextNode(" Rear locker")]),
      h("label", {}, [skids, document.createTextNode(" Skid plates / sliders")]),
      h("label", {}, [winch, document.createTextNode(" Winch")])
    ]);

    var sec = ACC.section(
      "My vehicles",
      "Save the vehicles you drive. A vehicle and its mods are required to rate a trail. Capability tier is a simple stock / mild / moderate / built estimate for later vehicle-adjusted ratings.",
      [list, idField, grid, h("label", { for: "tr-veh-other", text: "Other mods" }), other, checks, save, status]
    );
    loadVehicles().then(paintList);
    return sec;
  }

  /* ---------- Master moderation ---------- */
  function masterSection() {
    if (!ACC || !ACC.isMaster || !ACC.isMaster()) return null;
    var status = h("p", { class: "acct-status", role: "status" });
    var list = h("div", { class: "tr-admin-list" });
    function paint(rows) {
      list.textContent = "";
      if (!rows.length) {
        list.appendChild(h("p", { class: "acct-empty", text: "No trail ratings yet." }));
        return;
      }
      rows.forEach(function (r) {
        var row = h("div", { class: "acct-item" }, [
          h("div", { class: "acct-item-main" }, [
            h("b", { text: r.trail_name + " · " + r.rating + "/10" }),
            h("span", { text: [r.vehicle_year, r.vehicle_make, r.vehicle_model, r.capability_tier, r.status, r.note || ""].filter(Boolean).join(" · ") })
          ]),
          h("div", { class: "acct-item-btns" }, [
            h("button", { type: "button", class: "btn alt sm", text: r.status === "hidden" ? "Unhide" : "Hide", onclick: function () {
              setStatus(r.id, r.status === "hidden" ? "visible" : "hidden").then(load).catch(function (e) {
                status.textContent = e.message || "Could not update rating.";
              });
            } })
          ])
        ]);
        list.appendChild(row);
      });
    }
    function load() {
      if (mock) {
        paint(mockRatings());
        return Promise.resolve();
      }
      return db().rpc("tk_admin_list_trail_ratings").then(function (res) {
        if (res.error) throw res.error;
        paint(res.data || []);
      }).catch(function (e) {
        status.textContent = (e && e.message) || "Trail ratings table is not available yet.";
      });
    }
    function setStatus(id, next) {
      if (mock) {
        var rows = mockRatings().map(function (r) {
          if (r.id === id) r.status = next;
          return r;
        });
        storeSet("tk_mock_ratings", rows);
        return Promise.resolve();
      }
      return db().rpc("tk_admin_set_trail_rating_status", { p_id: id, p_status: next, p_note: null }).then(function (res) {
        if (res.error) throw res.error;
      });
    }
    var sec = ACC.section("Trail ratings", "Hide or restore community trail ratings.", [
      list,
      h("button", { type: "button", class: "btn alt sm", text: "Refresh ratings", onclick: function () { load(); } }),
      status
    ]);
    load();
    return sec;
  }

  function bootMockSession() {
    if (!mock || !ACC) return;
    if (/(?:^|[?&])mockMaster=1(?:&|$)/.test(location.search)) {
      ACC.isMaster = function () { return true; };
    }
  }

  function seedMockParkRatings() {
    if (!mock) return;
    if (!mockBathRatings().length) {
      storeSet("tk_mock_bath_ratings", [
        { id: "mock-b-seed", user_id: "seed-1", park_key: "ohv:tx-hidden-falls", park_name: "Hidden Falls Adventure Park", rating: 9, no_facilities: false, status: "visible" },
        { id: "mock-b-seed-2", user_id: "seed-2", park_key: "ohv:tx-hidden-falls", park_name: "Hidden Falls Adventure Park", rating: 10, no_facilities: false, status: "visible" }
      ]);
    }
    if (!mockParkRatings().length) {
      storeSet("tk_mock_park_ratings", [
        { id: "mock-p-seed", user_id: "seed-1", park_key: "ohv:tx-hidden-falls", park_name: "Hidden Falls Adventure Park", rating: 8, status: "visible" }
      ]);
    }
  }

  function mountMockAccount() {
    if (!mock || !/(?:^|[?&])mockAccount=1(?:&|$)/.test(location.search)) return;
    var panel = document.createElement("div");
    panel.id = "tr-mock-account";
    panel.className = "acct-panel";
    panel.style.cssText = "position:fixed;z-index:6000;left:12px;top:64px;max-height:calc(100vh - 88px);overflow:auto;width:min(520px,calc(100% - 24px));background:#fff;";
    panel.appendChild(h("h2", { text: "Your account" }));
    panel.appendChild(vehiclesSection());
    document.body.appendChild(panel);
  }

  function start() {
    bootMockSession();
    seedMockParkRatings();
    hookModal();
    D.ready().catch(function () {});
    if (ACC && ACC.registerSection) {
      ACC.registerSection(function () { return vehiclesSection(); });
      ACC.registerSection(function () { return masterSection(); });
    }
    mountMockAccount();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  window.TK_TRAIL_RATINGS = {
    mock: mock,
    loadVehicles: loadVehicles,
    enhanceModal: enhanceModal,
    listBadgeHtml: listBadgeHtml,
    refreshListBadges: refreshListBadges
  };
})();
