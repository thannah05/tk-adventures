/* TK Adventure Co. — private camp spots for premium members.
   Only the signed-in owner can load these rows. They never go on the public
   map, master moderation views, or visitor stats. Local mock mode
   (?mockCampSpots=1 or ?mockCampSpots=free) is localhost-only for UI checks. */
(function () {
  "use strict";

  var APP = window.TK_APP;
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  if (!APP || !APP.map) return;

  var map = APP.map;
  var TABLE = "private_camp_spots";
  var STORE_KEY = "tk_mock_camp_spots_v1";
  var LAYER_KEY = "tk_camp_spots_layer_v1";
  var TYPES = [
    { id: "dispersed", label: "Dispersed" },
    { id: "established", label: "Established" },
    { id: "boondocking", label: "Boondocking" },
    { id: "other", label: "Other" }
  ];
  var TYPE_LABEL = {};
  TYPES.forEach(function (t) { TYPE_LABEL[t.id] = t.label; });

  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 19.5 12 5l8.5 14.5"/><path d="M8 19.5h8"/><rect x="9.2" y="13.2" width="5.6" height="4.4" rx="0.8"/><path d="M10.4 13.2v-1.3a1.6 1.6 0 0 1 3.2 0v1.3"/></svg>';

  var spots = [];
  var markers = [];
  var layerOn = true;
  var premium = false;
  var loadedFor = null;
  var profile = null;
  var dialog = document.getElementById("add-dialog");
  var addControl = document.getElementById("add-control");
  var overlayBar = document.getElementById("overlay-bar");
  var dropHint = document.getElementById("drop-hint");
  var picking = false;

  function mockMode() {
    try {
      var host = String(location.hostname || "");
      var local = host === "localhost" || host === "127.0.0.1";
      var m = String(location.search || "").match(/(?:^|[?&])mockCampSpots=([^&]*)/);
      if (!local || !m) return "";
      return m[1] === "free" ? "free" : "premium";
    } catch (e) {
      return "";
    }
  }
  var MOCK = mockMode();

  function signedIn() {
    if (MOCK) return true;
    return !!(A && A.user && A.user());
  }
  function uid() {
    if (MOCK) return "mock-camp-user";
    var u = A && A.user ? A.user() : null;
    return u ? u.id : null;
  }
  function db() { return A && A.client ? A.client() : null; }
  function isPremium() {
    if (MOCK) return MOCK === "premium";
    if (premium) return true;
    if (window.TK_SAVED_AREAS && TK_SAVED_AREAS.isPremiumPlan && TK_SAVED_AREAS.signedIn && TK_SAVED_AREAS.signedIn()) {
      return TK_SAVED_AREAS.isPremiumPlan();
    }
    return false;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function toast(msg) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.hidden = false;
    t.textContent = msg;
    clearTimeout(toast._csTid);
    toast._csTid = setTimeout(function () { t.hidden = true; }, 4200);
  }
  function typeLabel(id) { return TYPE_LABEL[id] || "Camp spot"; }
  function fmtCoord(lat, lon) { return Number(lat).toFixed(5) + ", " + Number(lon).toFixed(5); }

  function storeGet() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function storeSet(arr) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(arr)); } catch (e) {}
  }
  function seedMock() {
    if (!MOCK) return;
    if (storeGet().length) return;
    if (MOCK !== "premium") return;
    storeSet([
      {
        id: "mock-spot-1", user_id: uid(), name: "Onion Creek bench", notes: "Level tent pad, morning shade.",
        spot_type: "dispersed", rating: 8, tag_shade: true, tag_water: true, tag_cell: false,
        tag_fits_trailer: false, max_rig_length_ft: 22, visited_on: "2026-09-12",
        lat: 38.5733, lon: -109.5498
      },
      {
        id: "mock-spot-2", user_id: uid(), name: "La Sal pull-off", notes: "Fits a short trailer.",
        spot_type: "boondocking", rating: 7, tag_shade: false, tag_water: false, tag_cell: true,
        tag_fits_trailer: true, max_rig_length_ft: 28, visited_on: "2026-08-02",
        lat: 38.496, lon: -109.278
      }
    ]);
  }

  function readLayerPref() {
    try {
      var v = localStorage.getItem(LAYER_KEY);
      if (v === "0") layerOn = false;
      if (v === "1") layerOn = true;
    } catch (e) {}
  }
  function writeLayerPref() {
    try { localStorage.setItem(LAYER_KEY, layerOn ? "1" : "0"); } catch (e) {}
  }

  function missingRelation(err) {
    var m = String((err && (err.message || err.code || err.details)) || "");
    return /private_camp_spots|schema cache|does not exist|PGRST205|42P01/i.test(m);
  }
  function friendly(err) {
    var m = String((err && err.message) || "");
    if (/premium/i.test(m)) return "Private camp spots are a Premium feature.";
    if (/Sign in/i.test(m)) return "Sign in to save a camp spot.";
    if (missingRelation(err)) return "Private camp spots are not available yet. Try again after the site update is applied.";
    if (A && A.friendly) return A.friendly(err);
    return m || "Could not save that camp spot. Try again.";
  }

  function loadProfile() {
    if (MOCK) {
      premium = MOCK === "premium";
      profile = { premium: premium, account_type: "individual" };
      return Promise.resolve(profile);
    }
    var c = db();
    var id = uid();
    if (!c || !id) {
      premium = false;
      profile = null;
      return Promise.resolve(null);
    }
    return c.from("profiles").select("premium, account_type").eq("id", id).maybeSingle().then(function (res) {
      profile = (res && res.data) || null;
      premium = !!(profile && (profile.premium || profile.account_type === "master" || profile.account_type === "club"));
      return profile;
    }, function () {
      premium = false;
      return null;
    });
  }

  function loadSpots() {
    if (MOCK) {
      seedMock();
      spots = storeGet();
      loadedFor = uid();
      draw();
      refreshAccount();
      return Promise.resolve(spots.slice());
    }
    var c = db();
    var id = uid();
    if (!c || !id) {
      spots = [];
      loadedFor = null;
      draw();
      refreshAccount();
      return Promise.resolve([]);
    }
    return loadProfile().then(function () {
      return c.from(TABLE).select("*").eq("user_id", id).order("updated_at", { ascending: false });
    }).then(function (res) {
      if (uid() !== id) return spots;
      if (res.error) {
        if (!missingRelation(res.error)) console.error("TK camp spots load:", res.error);
        spots = [];
      } else {
        spots = res.data || [];
      }
      loadedFor = id;
      mergeOfflineSpots();
      draw();
      refreshAccount();
      return spots.slice();
    }, function (e) {
      console.error("TK camp spots load:", e);
      mergeOfflineSpots();
      draw();
      return spots.slice();
    });
  }

  function mergeOfflineSpots() {
    if (spots.length) return;
    if (!window.TK_OFFLINE || !TK_OFFLINE.list) return;
    var rec = TK_OFFLINE.coveringCurrentView && TK_OFFLINE.coveringCurrentView();
    var list = TK_OFFLINE.list() || [];
    var src = rec && Array.isArray(rec.campSpots) ? rec.campSpots : null;
    if (!src) {
      for (var i = 0; i < list.length; i++) {
        if (list[i] && Array.isArray(list[i].campSpots) && list[i].campSpots.length) {
          src = list[i].campSpots;
          break;
        }
      }
    }
    if (src && src.length) spots = src.slice();
  }

  function refreshAccount() {
    if (ACC && ACC.refresh && ACC.isOpen && ACC.isOpen()) ACC.refresh();
    paintMockAccount();
  }

  function clearMarkers() {
    markers.forEach(function (m) { m.remove(); });
    markers = [];
  }

  function draw() {
    clearMarkers();
    paintToggle();
    if (!layerOn || !signedIn() || typeof maplibregl === "undefined") return;
    spots.forEach(function (p) {
      if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return;
      var el = document.createElement("div");
      el.className = "camp-spot-marker";
      el.title = p.name + " (private)";
      el.innerHTML = "<span>" + ICON + "</span>";
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        openSpotModal(p);
      });
      var marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([Number(p.lon), Number(p.lat)])
        .addTo(map);
      markers.push(marker);
    });
  }

  function openDialog(html) {
    if (!dialog) return;
    dialog.innerHTML = html;
    if (!dialog.open) {
      if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
    }
  }
  function closeDialog() {
    if (!dialog) return;
    if (dialog.open && dialog.close) dialog.close(); else dialog.removeAttribute("open");
    dialog.innerHTML = "";
  }
  function head(title, sub) {
    return '<div class="ad-head"><div><h2 id="add-dialog-title">' + esc(title) + "</h2>" +
      (sub ? '<p class="ad-sub">' + esc(sub) + "</p>" : "") +
      '</div><button type="button" class="ad-x" data-act="close" aria-label="Close">&times;</button></div>';
  }

  function promptSignIn() {
    if (ACC && ACC.open) ACC.open();
    else toast("Sign in to save a private camp spot.");
  }

  function openPremiumPrompt() {
    openDialog(
      head("Premium feature", "Private camp spots") +
      '<div class="camp-spot-premium">' +
        "<p>Saving private camp spots is a Premium feature. Premium is coming soon. Ask the site owner if you need access now.</p>" +
        '<p>Contact: <a href="mailto:contact@tkadventureco.com">contact@tkadventureco.com</a></p>' +
        '<div class="ad-actions"><button type="button" class="btn gold" data-act="close">OK</button></div>' +
      "</div>"
    );
    dialog.onclick = function (e) {
      if (e.target === dialog || e.target.closest('[data-act="close"]')) closeDialog();
    };
  }

  function guardSave() {
    if (!signedIn()) { promptSignIn(); return false; }
    if (!isPremium()) { openPremiumPrompt(); return false; }
    return true;
  }

  function tagsHtml(p) {
    p = p || {};
    function box(id, label, on) {
      return '<label><input type="checkbox" id="' + id + '"' + (on ? " checked" : "") + " /> " + label + "</label>";
    }
    return '<div class="camp-spot-tags" role="group" aria-label="Camp spot tags">' +
      box("cs-shade", "Shade", p.tag_shade) +
      box("cs-water", "Water nearby", p.tag_water) +
      box("cs-cell", "Cell signal", p.tag_cell) +
      box("cs-trailer", "Fits trailer", p.tag_fits_trailer) +
      "</div>";
  }

  function openSaveDialog(info, existing) {
    info = info || {};
    existing = existing || null;
    if (!existing && !guardSave()) return;
    if (existing && !signedIn()) { promptSignIn(); return; }
    var lat = existing ? existing.lat : info.lat;
    var lon = existing ? existing.lon : info.lon;
    var type = existing ? existing.spot_type : "dispersed";
    var canEdit = isPremium();
    openDialog(
      head(existing ? "Edit camp spot" : "Save camp spot", fmtCoord(lat, lon) + " · only you can see this") +
      '<form class="ad-form" id="cs-form">' +
        '<label for="cs-name">Name</label>' +
        '<input id="cs-name" type="text" maxlength="80" required value="' + esc(existing ? existing.name : (info.name || "")) + '" />' +
        '<label for="cs-type">Type</label>' +
        '<select id="cs-type">' + TYPES.map(function (t) {
          return '<option value="' + t.id + '"' + (t.id === type ? " selected" : "") + ">" + t.label + "</option>";
        }).join("") + "</select>" +
        '<label for="cs-notes">Notes (optional)</label>' +
        '<textarea id="cs-notes" rows="3" maxlength="500">' + esc(existing ? (existing.notes || "") : "") + "</textarea>" +
        '<label for="cs-rating">Rating 1–10 (optional)</label>' +
        '<input id="cs-rating" type="number" min="1" max="10" step="1" value="' + esc(existing && existing.rating != null ? existing.rating : "") + '" />' +
        tagsHtml(existing) +
        '<label for="cs-rig">Max rig length, feet (optional)</label>' +
        '<input id="cs-rig" type="number" min="1" max="80" step="0.5" value="' + esc(existing && existing.max_rig_length_ft != null ? existing.max_rig_length_ft : "") + '" />' +
        '<label for="cs-visited">Date visited (optional)</label>' +
        '<input id="cs-visited" type="date" value="' + esc(existing && existing.visited_on ? existing.visited_on : "") + '" />' +
        '<div class="ad-actions">' +
          '<button type="button" class="btn alt" data-act="close">Cancel</button>' +
          (existing ? '<button type="button" class="btn alt" data-act="delete">Delete</button>' : "") +
          (canEdit || !existing ? '<button type="submit" class="btn gold" id="cs-save">Save camp spot</button>' : "") +
        "</div>" +
        (!canEdit && existing ? '<p class="ad-msg">Premium is off, so this spot can be viewed or deleted, but not edited.</p>' : "") +
      "</form>"
    );
    var nameIn = document.getElementById("cs-name");
    if (nameIn) nameIn.focus();
    dialog.onclick = function (e) {
      if (e.target === dialog || e.target.closest('[data-act="close"]')) { closeDialog(); return; }
      if (e.target.closest('[data-act="delete"]') && existing) {
        if (!confirm("Delete this private camp spot?")) return;
        removeSpot(existing.id).then(function () { closeDialog(); toast("Camp spot deleted."); });
      }
    };
    var form = document.getElementById("cs-form");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!guardSave()) return;
      var payload = readForm(lat, lon);
      if (!payload.name) { nameIn.focus(); return; }
      var job = existing ? updateSpot(existing.id, payload) : insertSpot(payload);
      job.then(function () {
        closeDialog();
        layerOn = true;
        writeLayerPref();
        toast(existing ? "Camp spot updated." : "Camp spot saved. Only you can see it.");
      }).catch(function (err) {
        toast(friendly(err));
      });
    });
  }

  function readForm(lat, lon) {
    var ratingRaw = document.getElementById("cs-rating").value;
    var rigRaw = document.getElementById("cs-rig").value;
    var visited = document.getElementById("cs-visited").value;
    return {
      name: document.getElementById("cs-name").value.trim(),
      notes: document.getElementById("cs-notes").value.trim(),
      spot_type: document.getElementById("cs-type").value,
      rating: ratingRaw === "" ? null : Number(ratingRaw),
      tag_shade: document.getElementById("cs-shade").checked,
      tag_water: document.getElementById("cs-water").checked,
      tag_cell: document.getElementById("cs-cell").checked,
      tag_fits_trailer: document.getElementById("cs-trailer").checked,
      max_rig_length_ft: rigRaw === "" ? null : Number(rigRaw),
      visited_on: visited || null,
      lat: Number(lat),
      lon: Number(lon)
    };
  }

  function insertSpot(payload) {
    if (MOCK) {
      payload.id = "mock-" + Date.now().toString(36);
      payload.user_id = uid();
      var list = storeGet();
      list.unshift(payload);
      storeSet(list);
      return loadSpots();
    }
    var c = db();
    payload.user_id = uid();
    return c.from(TABLE).insert(payload).select("*").then(function (res) {
      if (res.error) throw res.error;
      return loadSpots();
    });
  }
  function updateSpot(id, payload) {
    if (MOCK) {
      storeSet(storeGet().map(function (p) { return p.id === id ? Object.assign({}, p, payload) : p; }));
      return loadSpots();
    }
    return db().from(TABLE).update(payload).eq("id", id).eq("user_id", uid()).select("*").then(function (res) {
      if (res.error) throw res.error;
      return loadSpots();
    });
  }
  function removeSpot(id) {
    if (MOCK) {
      storeSet(storeGet().filter(function (p) { return p.id !== id; }));
      return loadSpots();
    }
    return db().from(TABLE).delete().eq("id", id).eq("user_id", uid()).then(function (res) {
      if (res.error) throw res.error;
      return loadSpots();
    });
  }

  function openSpotModal(p) {
    var tags = [];
    if (p.tag_shade) tags.push("Shade");
    if (p.tag_water) tags.push("Water nearby");
    if (p.tag_cell) tags.push("Cell signal");
    if (p.tag_fits_trailer) tags.push("Fits trailer");
    if (p.max_rig_length_ft) tags.push("Max rig " + p.max_rig_length_ft + " ft");
    var meta = [typeLabel(p.spot_type), fmtCoord(p.lat, p.lon)];
    if (p.rating != null) meta.push(p.rating + "/10");
    if (p.visited_on) meta.push("Visited " + p.visited_on);
    if (tags.length) meta.push(tags.join(" · "));
    openDialog(
      head(p.name, "Private camp spot · only you can see this") +
      '<div class="camp-spot-detail">' +
        '<p class="camp-spot-detail-meta">' + esc(meta.join(" · ")) + "</p>" +
        (p.notes ? '<p class="camp-spot-detail-notes">' + esc(p.notes) + "</p>" : "") +
        '<div class="ad-actions" style="padding:0 20px 20px">' +
          '<a class="btn gold sm" href="https://www.google.com/maps/dir/?api=1&destination=' + Number(p.lat).toFixed(6) + "," + Number(p.lon).toFixed(6) + '" target="_blank" rel="noopener">Google Maps</a>' +
          '<button type="button" class="btn alt sm" data-act="edit">Edit</button>' +
          '<button type="button" class="btn alt sm" data-act="delete">Delete</button>' +
          '<button type="button" class="btn alt sm" data-act="close">Close</button>' +
        "</div>" +
      "</div>"
    );
    dialog.onclick = function (e) {
      if (e.target === dialog || e.target.closest('[data-act="close"]')) { closeDialog(); return; }
      if (e.target.closest('[data-act="edit"]')) { openSaveDialog(p, p); return; }
      if (e.target.closest('[data-act="delete"]')) {
        if (!confirm("Delete this private camp spot?")) return;
        removeSpot(p.id).then(function () { closeDialog(); toast("Camp spot deleted."); });
      }
    };
  }

  function openPinChoice(latlng) {
    if (!latlng) return;
    openDialog(
      head("This spot on the map", fmtCoord(latlng.lat, latlng.lng != null ? latlng.lng : latlng.lon)) +
      '<div class="camp-spot-choice">' +
        '<button type="button" class="ad-choice-btn" data-act="drop-pin"><span><b>Drop a pin</b><small>Save a personal pin on this device</small></span></button>' +
        '<button type="button" class="ad-choice-btn" data-act="camp-spot"><span><b>Save camp spot</b><small>Premium · only you can see it</small></span></button>' +
      "</div>"
    );
    dialog.onclick = function (e) {
      if (e.target === dialog || e.target.closest('[data-act="close"]')) { closeDialog(); return; }
      var lat = latlng.lat, lon = latlng.lng != null ? latlng.lng : latlng.lon;
      if (e.target.closest('[data-act="drop-pin"]')) {
        closeDialog();
        if (window.TK_USER_PLACES && TK_USER_PLACES.openPinDialog) TK_USER_PLACES.openPinDialog({ lat: lat, lon: lon });
        return;
      }
      if (e.target.closest('[data-act="camp-spot"]')) {
        closeDialog();
        startSaveAt(lat, lon);
      }
    };
  }

  function startSaveAt(lat, lon) {
    if (!guardSave()) return;
    openSaveDialog({ lat: lat, lon: lon });
  }

  function beginPick() {
    if (!guardSave()) return;
    picking = true;
    if (dropHint) {
      dropHint.hidden = false;
      var txt = document.getElementById("drop-hint-text");
      if (txt) txt.textContent = "Click the map to save a private camp spot · Esc to cancel";
    }
    map.getContainer().classList.add("drop-cursor");
  }
  function cancelPick() {
    picking = false;
    if (dropHint && dropHint.hidden === false && document.getElementById("drop-hint-text") &&
        /camp spot/i.test(document.getElementById("drop-hint-text").textContent || "")) {
      dropHint.hidden = true;
    }
    map.getContainer().classList.remove("drop-cursor");
  }

  function ensureButtons() {
    if (addControl && !document.getElementById("btn-save-camp-spot")) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "add-control-btn camp-spot-btn";
      btn.id = "btn-save-camp-spot";
      btn.title = "Save a private camp spot";
      btn.innerHTML = ICON + "<span>Save camp spot</span>";
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        beginPick();
      });
      addControl.appendChild(btn);
    }
    if (overlayBar && !document.getElementById("btn-camp-spots-layer")) {
      var tog = document.createElement("button");
      tog.type = "button";
      tog.id = "btn-camp-spots-layer";
      tog.className = "camp-spot-layer-toggle";
      tog.innerHTML = ICON + "<span>My camp spots</span>";
      tog.addEventListener("click", function () {
        if (!signedIn()) { promptSignIn(); return; }
        layerOn = !layerOn;
        writeLayerPref();
        draw();
      });
      var saveMobile = document.createElement("button");
      saveMobile.type = "button";
      saveMobile.id = "btn-save-camp-spot-mobile";
      saveMobile.className = "camp-spot-layer-toggle camp-spot-save-mobile";
      saveMobile.innerHTML = ICON + "<span>Save camp spot</span>";
      saveMobile.addEventListener("click", function () { beginPick(); });
      var legend = document.getElementById("overlay-legend");
      if (legend && legend.parentNode) {
        legend.parentNode.insertBefore(tog, legend);
        legend.parentNode.insertBefore(saveMobile, legend);
      } else {
        overlayBar.appendChild(tog);
        overlayBar.appendChild(saveMobile);
      }
    }
  }

  function paintToggle() {
    var tog = document.getElementById("btn-camp-spots-layer");
    if (!tog) return;
    tog.classList.toggle("on", !!layerOn && signedIn());
    tog.setAttribute("aria-pressed", layerOn && signedIn() ? "true" : "false");
    tog.hidden = false;
  }

  function injectNearMeButton() {
    var summary = document.getElementById("near-me-summary");
    if (!summary || document.getElementById("btn-near-me-camp-spot")) return;
    var wrap = document.createElement("div");
    wrap.className = "camp-spot-near";
    wrap.innerHTML = '<button type="button" class="btn gold sm" id="btn-near-me-camp-spot">Save this location as a camp spot</button>';
    summary.appendChild(wrap);
    wrap.querySelector("button").addEventListener("click", function () {
      var fix = window.TK_NEAR_ME && TK_NEAR_ME.lastFix ? TK_NEAR_ME.lastFix() : null;
      if (!fix) { toast("Tap Near me first so the map can use your location."); return; }
      startSaveAt(fix.lat, fix.lon);
    });
  }

  function accountSection() {
    if (!ACC) return null;
    var h = ACC.h;
    if (!signedIn() && !MOCK) return null;
    var hint = isPremium()
      ? "Only you can see these spots. They stay private even from the master account."
      : "Private camp spots are a Premium feature. Premium is coming soon. Ask the site owner if you need access.";
    var kids = [];
    if (!isPremium() && !spots.length) {
      kids.push(h("button", {
        type: "button", class: "btn gold sm", text: "Premium feature",
        onclick: function () { openPremiumPrompt(); }
      }));
    } else {
      if (!spots.length) kids.push(h("p", { class: "acct-empty", text: "No private camp spots yet. Long-press the map, use Save camp spot, or save your Near me location." }));
      var list = h("ul", { class: "acct-list", id: "acct-camp-spots" });
      spots.forEach(function (p) {
        var meta = typeLabel(p.spot_type) + " · " + fmtCoord(p.lat, p.lon);
        if (p.rating != null) meta += " · " + p.rating + "/10";
        list.appendChild(h("li", { class: "acct-item" }, [
          h("div", { class: "acct-item-main" }, [h("b", { text: p.name }), h("span", { text: meta })]),
          h("div", { class: "acct-item-btns" }, [
            h("button", { type: "button", class: "btn sm", text: "Show on map", onclick: function () {
              closeMockAccount();
              if (ACC.close) ACC.close();
              layerOn = true; writeLayerPref(); draw();
              map.setView([Number(p.lat), Number(p.lon)], Math.max(map.getZoom(), 12), { animate: true });
              openSpotModal(p);
            } }),
            h("button", { type: "button", class: "btn alt sm", text: "Edit", onclick: function () { openSaveDialog(p, p); } }),
            h("button", { type: "button", class: "btn alt sm", text: "Delete", onclick: function () {
              if (!confirm("Delete " + p.name + "?")) return;
              removeSpot(p.id);
            } })
          ])
        ]));
      });
      kids.push(list);
      if (isPremium()) {
        kids.push(h("button", {
          type: "button", class: "btn gold sm", text: "Save camp spot",
          onclick: function () { closeMockAccount(); if (ACC.close) ACC.close(); beginPick(); }
        }));
      }
    }
    return ACC.section("My camp spots", hint, kids);
  }

  function closeMockAccount() {
    var existing = document.getElementById("cs-mock-account");
    if (existing) existing.remove();
  }

  function paintMockAccount() {
    if (!MOCK) return;
    var existing = document.getElementById("cs-mock-account");
    if (!existing) return;
    existing.remove();
    if (!ACC) return;
    var panel = document.createElement("div");
    panel.id = "cs-mock-account";
    panel.className = "acct-panel camp-spot-mock-account";
    var headRow = ACC.h("div", { class: "acct-head" }, [
      ACC.h("h2", { text: MOCK === "premium" ? "Your account · Premium mock" : "Your account · Free mock" }),
      ACC.h("button", { type: "button", class: "acct-x", "aria-label": "Close", text: "×", onclick: function () { panel.remove(); } })
    ]);
    panel.appendChild(headRow);
    var sec = accountSection();
    if (sec) panel.appendChild(sec);
    document.body.appendChild(panel);
  }

  function snapshot() {
    return spots.map(function (p) {
      return {
        id: p.id, name: p.name, notes: p.notes, spot_type: p.spot_type, rating: p.rating,
        tag_shade: p.tag_shade, tag_water: p.tag_water, tag_cell: p.tag_cell,
        tag_fits_trailer: p.tag_fits_trailer, max_rig_length_ft: p.max_rig_length_ft,
        visited_on: p.visited_on, lat: p.lat, lon: p.lon
      };
    });
  }

  function exportPlaces() {
    if (!signedIn()) return [];
    return spots.map(function (p) {
      return {
        id: "camp-spot:" + p.id,
        name: p.name,
        lat: Number(p.lat),
        lon: Number(p.lon),
        category: "camp",
        subtype: "Private camp · " + typeLabel(p.spot_type),
        description: p.notes || "",
        campKind: p.spot_type === "dispersed" || p.spot_type === "boondocking" ? "dispersed" : "camp",
        privateCampSpot: true
      };
    }).filter(function (p) { return p.name && isFinite(p.lat) && isFinite(p.lon); });
  }

  map.on("click", function (e) {
    if (!picking) return;
    var ll = e && (e.lngLat || e.latlng);
    if (!ll) return;
    cancelPick();
    startSaveAt(ll.lat, ll.lng);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && picking) cancelPick();
  });

  function start() {
    readLayerPref();
    ensureButtons();
    if (MOCK) {
      seedMock();
      var acctBtn = document.getElementById("acct-btn");
      if (acctBtn) {
        acctBtn.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          var panel = document.getElementById("cs-mock-account");
          if (panel) { panel.remove(); return; }
          if (!ACC) return;
          var wrap = document.createElement("div");
          wrap.id = "cs-mock-account";
          wrap.className = "acct-panel camp-spot-mock-account";
          document.body.appendChild(wrap);
          paintMockAccount();
        }, true);
      }
    }
    loadSpots();
    if (A && A.onChange) A.onChange(function () { setTimeout(loadSpots, 0); });
    if (window.TK_SAVED_AREAS && TK_SAVED_AREAS.subscribe) {
      TK_SAVED_AREAS.subscribe(function () { loadProfile().then(function () { refreshAccount(); paintToggle(); }); });
    }
    if (ACC && ACC.registerSection) ACC.registerSection(accountSection);
    if (typeof MutationObserver !== "undefined") {
      var obs = new MutationObserver(function () {
        injectNearMeButton();
        ensureButtons();
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
    injectNearMeButton();
  }

  window.TK_CAMP_SPOTS = {
    list: function () { return spots.slice(); },
    snapshot: snapshot,
    exportPlaces: exportPlaces,
    load: loadSpots,
    openPinChoice: openPinChoice,
    openSaveDialog: openSaveDialog,
    startSaveAt: startSaveAt,
    isPremium: isPremium,
    layerOn: function () { return layerOn; }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
