/* TK Adventure Co. — signed-in users can suggest a US map pin from the live map.
   Submissions stay pending until the master account approves them. The submitter
   can see their own pending pins; the public map never loads this table. */
(function () {
  "use strict";

  var APP = window.TK_APP;
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  if (!APP || !APP.map) return;

  var map = APP.map;
  var welcomeCard = document.getElementById("welcome-card");
  var addControl = document.getElementById("add-control");
  var dropHint = document.getElementById("drop-hint");
  var dropHintText = document.getElementById("drop-hint-text");
  var dropCancel = document.getElementById("btn-drop-cancel");
  var dialog = document.getElementById("add-dialog");

  var KINDS = [
    { id: "campground", label: "Campground" },
    { id: "dispersed", label: "Dispersed camping" },
    { id: "rv", label: "RV park" },
    { id: "ohv_park", label: "OHV / off-road park" },
    { id: "ohv_trail", label: "Off-road trail" },
    { id: "boh", label: "Badge of Honor trail" },
    { id: "emergency", label: "Emergency services" },
    { id: "mustsee", label: "Must-see" },
    { id: "hiking", label: "Hiking" },
    { id: "hazard", label: "Trail hazard / closure" },
    { id: "other", label: "Other" }
  ];
  var KIND_LABEL = {};
  KINDS.forEach(function (k) { KIND_LABEL[k.id] = k.label; });

  var US = { latMin: 17.5, latMax: 72.5, lonMin: -180, lonMax: -64.5 };
  var picking = false;
  var draftMarker = null;
  var pendingMarkers = [];
  var mine = [];
  var mineLoadedFor = null;
  var btn = null;
  var locBtn = null;

  function signedIn() { return !!(A && A.user && A.user()); }
  function db() { return A && A.client ? A.client() : null; }
  function uid() { var u = A && A.user ? A.user() : null; return u ? u.id : null; }
  function inMapView() {
    return !!(welcomeCard && welcomeCard.hidden);
  }
  function inUS(lat, lon) {
    return isFinite(lat) && isFinite(lon) &&
      lat >= US.latMin && lat <= US.latMax &&
      lon >= US.lonMin && lon <= US.lonMax;
  }
  function kindLabel(id) { return KIND_LABEL[id] || id || "Place"; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function friendly(err) {
    var m = (err && err.message) ? String(err.message) : "";
    if (/5 pin suggestions/i.test(m)) return "You already have 5 pin suggestions waiting for review.";
    if (/8 pin suggestions/i.test(m)) return "You can send 8 pin suggestions per day. Try again tomorrow.";
    if (/Sign in/i.test(m)) return "Sign in to suggest a pin.";
    if (/place_suggestions|schema cache|Could not find/i.test(m) || (err && (err.code === "PGRST205" || err.code === "42P01"))) {
      return "Pin suggestions are not available yet. Try again after the site update is applied.";
    }
    if (A && A.friendly) return A.friendly(err);
    return m || "Could not send that suggestion. Try again.";
  }

  function ensureButton() {
    if (btn || !addControl) return;
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "add-control-btn suggest-pin-btn";
    btn.id = "btn-suggest-pin";
    btn.hidden = true;
    btn.title = "Suggest a pin for the public map";
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z"/><path d="M12 8v5"/><path d="M9.5 10.5h5"/></svg><span>Suggest a pin</span>';
    btn.addEventListener("click", startSuggest);
    addControl.appendChild(btn);
  }

  function syncButton() {
    ensureButton();
    if (!btn) return;
    var show = inMapView();
    btn.hidden = !show;
    if (!show && picking) cancelPick();
  }

  function promptSignIn() {
    if (ACC && ACC.open) ACC.open();
    else if (window.TT_ACCOUNT && window.TT_ACCOUNT.open) window.TT_ACCOUNT.open();
  }

  function cancelOtherPickModes() {
    if (dropCancel && dropHint && !dropHint.hidden && !picking) dropCancel.click();
  }

  function startSuggest() {
    if (!inMapView()) return;
    if (!signedIn()) {
      promptSignIn();
      return;
    }
    cancelOtherPickModes();
    picking = true;
    if (btn) btn.classList.add("active");
    map.getContainer().classList.add("drop-cursor");
    if (dropHint) dropHint.hidden = false;
    if (dropHintText) dropHintText.textContent = window.matchMedia("(max-width:760px)").matches
      ? "Tap the map or use your location"
      : "Click the map to suggest a pin, or use your location";
    ensureLocBtn();
    if (locBtn) locBtn.hidden = false;
    map.on("click", onMapClick);
    document.addEventListener("keydown", onEsc);
  }

  function ensureLocBtn() {
    if (locBtn || !dropHint) return;
    locBtn = document.createElement("button");
    locBtn.type = "button";
    locBtn.className = "mini-link";
    locBtn.id = "btn-suggest-locate";
    locBtn.textContent = "Use my location";
    locBtn.hidden = true;
    locBtn.addEventListener("click", useCurrentLocation);
    dropHint.insertBefore(locBtn, dropCancel || null);
  }

  function cancelPick() {
    picking = false;
    if (btn) btn.classList.remove("active");
    map.off("click", onMapClick);
    document.removeEventListener("keydown", onEsc);
    map.getContainer().classList.remove("drop-cursor");
    if (locBtn) locBtn.hidden = true;
    if (dropHint && dropHintText && /suggest a pin/i.test(dropHintText.textContent || "")) {
      dropHint.hidden = true;
    }
  }

  function onEsc(e) {
    if (e.key === "Escape") cancelPick();
  }

  function onMapClick(e) {
    if (!picking) return;
    var ll = e && (e.lngLat || e.latlng);
    if (!ll) return;
    var lat = Number(ll.lat), lon = Number(ll.lng != null ? ll.lng : ll.lon);
    finishPick(lat, lon);
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      showToast("This browser cannot share your location. Click the map instead.");
      return;
    }
    if (locBtn) locBtn.textContent = "Locating…";
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (locBtn) locBtn.textContent = "Use my location";
      finishPick(pos.coords.latitude, pos.coords.longitude);
    }, function () {
      if (locBtn) locBtn.textContent = "Use my location";
      showToast("Could not read your location. Click the map instead.");
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
  }

  function finishPick(lat, lon) {
    if (!inUS(lat, lon)) {
      showToast("Suggested pins must be in the US.");
      return;
    }
    cancelPick();
    openForm({ lat: lat, lon: lon, kind: "campground", name: "", note: "", url: "" });
  }

  function showToast(msg) {
    var toast = document.getElementById("toast");
    if (!toast) { window.alert(msg); return; }
    toast.hidden = false;
    toast.textContent = msg;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toast.hidden = true; }, 4200);
  }

  function clearDraftMarker() {
    if (draftMarker) { draftMarker.remove(); draftMarker = null; }
  }

  function showDraftMarker(lat, lon) {
    clearDraftMarker();
    var el = document.createElement("div");
    el.className = "suggest-draft-marker";
    el.title = "Suggested pin";
    draftMarker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([lon, lat]).addTo(map);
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
    clearDraftMarker();
  }

  function kindOptions(selected) {
    return KINDS.map(function (k) {
      return '<option value="' + k.id + '"' + (k.id === selected ? " selected" : "") + ">" + esc(k.label) + "</option>";
    }).join("");
  }

  function openForm(draft) {
    showDraftMarker(draft.lat, draft.lon);
    map.setView([draft.lat, draft.lon], Math.max(map.getZoom(), 12));
    openDialog(
      '<div class="ad-head"><div><h2 id="add-dialog-title">Suggest a pin</h2>' +
      '<p class="ad-sub">TK Adventure Co. reviews every suggestion. It stays hidden until it is approved.</p></div>' +
      '<button type="button" class="ad-x" data-sg="close" aria-label="Close">&times;</button></div>' +
      '<form class="ad-form" id="sg-form">' +
        '<p class="ad-msg">' + draft.lat.toFixed(5) + ", " + draft.lon.toFixed(5) + "</p>" +
        '<label for="sg-kind">Type</label>' +
        '<select id="sg-kind" class="sg-select">' + kindOptions(draft.kind) + "</select>" +
        '<label for="sg-name">Name</label>' +
        '<input id="sg-name" type="text" maxlength="120" required placeholder="Place or trail name" value="' + esc(draft.name) + '" />' +
        '<label for="sg-note">Short note</label>' +
        '<textarea id="sg-note" rows="3" maxlength="500" placeholder="What should people know?">' + esc(draft.note) + "</textarea>" +
        '<label for="sg-url">URL (optional)</label>' +
        '<input id="sg-url" type="url" maxlength="500" placeholder="https://" value="' + esc(draft.url) + '" />' +
        '<p class="ad-msg" id="sg-status" role="status"></p>' +
        '<div class="ad-actions">' +
          '<button type="button" class="btn alt" data-sg="close">Cancel</button>' +
          '<button type="submit" class="btn" id="sg-submit">Send suggestion</button>' +
        "</div>" +
      "</form>"
    );
    var form = document.getElementById("sg-form");
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        submitSuggestion(draft);
      });
    }
    var name = document.getElementById("sg-name");
    if (name) name.focus();
  }

  function setFormStatus(text, kind) {
    var el = document.getElementById("sg-status");
    if (!el) return;
    el.textContent = text || "";
    el.className = "ad-msg" + (kind ? " " + kind : "");
  }

  function submitSuggestion(draft) {
    var name = String((document.getElementById("sg-name") || {}).value || "").trim();
    var kind = String((document.getElementById("sg-kind") || {}).value || "other");
    var note = String((document.getElementById("sg-note") || {}).value || "").trim();
    var url = String((document.getElementById("sg-url") || {}).value || "").trim();
    var submitBtn = document.getElementById("sg-submit");
    if (!name) { setFormStatus("Enter a name for this pin.", "err"); return; }
    if (!KIND_LABEL[kind]) { setFormStatus("Pick a pin type.", "err"); return; }
    if (url && !/^https?:\/\//i.test(url)) { setFormStatus("URL must start with http:// or https://.", "err"); return; }
    if (!inUS(draft.lat, draft.lon)) { setFormStatus("Suggested pins must be in the US.", "err"); return; }
    var client = db();
    if (!client || !uid()) { promptSignIn(); return; }
    if (submitBtn) submitBtn.disabled = true;
    setFormStatus("Sending…");
    client.from("place_suggestions").insert({
      name: name,
      kind: kind,
      note: note || null,
      url: url || null,
      lat: draft.lat,
      lon: draft.lon,
      cell_x: Math.floor(draft.lon / 0.25),
      cell_y: Math.floor(draft.lat / 0.25),
      status: "pending"
    }).select("id, name, kind, note, lat, lon, status, created_at").then(function (res) {
      if (res.error) throw res.error;
      mineLoadedFor = null;
      return loadMine(true).then(function () {
        showThanks(name);
      });
    }).catch(function (err) {
      setFormStatus(friendly(err), "err");
      if (submitBtn) submitBtn.disabled = false;
    });
  }

  function showThanks(name) {
    openDialog(
      '<div class="ad-head"><div><h2 id="add-dialog-title">Thanks, pending review</h2>' +
      '<p class="ad-sub">“' + esc(name) + '” is saved. It will not appear on the public map until TK Adventure Co. approves it.</p></div>' +
      '<button type="button" class="ad-x" data-sg="close" aria-label="Close">&times;</button></div>' +
      '<div class="ad-form">' +
        pendingListHtml() +
        '<div class="ad-actions"><button type="button" class="btn" data-sg="close">Done</button></div>' +
      "</div>"
    );
  }

  function pendingListHtml() {
    var pending = mine.filter(function (r) { return r.status === "pending"; });
    if (!pending.length) return '<p class="ad-msg">You have no other pending suggestions.</p>';
    return '<p class="sg-mine-head">Your pending suggestions</p><ul class="sg-mine-list">' +
      pending.map(function (r) {
        return "<li><b>" + esc(r.name) + "</b><small>" + esc(kindLabel(r.kind)) + " · pending review</small></li>";
      }).join("") + "</ul>";
  }

  function loadMine(force) {
    var id = uid();
    var client = db();
    if (!id || !client) {
      mine = [];
      mineLoadedFor = null;
      drawPendingMarkers();
      return Promise.resolve([]);
    }
    if (!force && mineLoadedFor === id) return Promise.resolve(mine);
    return client.from("place_suggestions")
      .select("id, name, kind, note, url, lat, lon, status, review_note, created_at, reviewed_at")
      .eq("submitted_by", id)
      .order("created_at", { ascending: false })
      .then(function (res) {
        if (res.error) throw res.error;
        mine = res.data || [];
        mineLoadedFor = id;
        drawPendingMarkers();
        return mine;
      })
      .catch(function () {
        mine = [];
        mineLoadedFor = id;
        drawPendingMarkers();
        return mine;
      });
  }

  function drawPendingMarkers() {
    pendingMarkers.forEach(function (m) { m.remove(); });
    pendingMarkers = [];
    if (!signedIn() || !inMapView()) return;
    mine.filter(function (r) { return r.status === "pending"; }).forEach(function (r) {
      var el = document.createElement("div");
      el.className = "suggest-pending-marker";
      el.title = "Pending: " + r.name;
      el.addEventListener("click", function (ev) {
        ev.stopPropagation();
        showToast("Pending review: " + r.name);
      });
      pendingMarkers.push(
        new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([r.lon, r.lat]).addTo(map)
      );
    });
  }

  function accountSection() {
    if (!signedIn() || !ACC) return null;
    var wrap = ACC.h("section", { class: "acct-sec sg-acct", "data-section": "pin-suggestions" }, [
      ACC.h("h3", { text: "My pin suggestions" }),
      ACC.h("p", { class: "acct-hint", text: "Pins you suggested from the map. They stay private until approved." })
    ]);
    var list = ACC.h("ul", { class: "sg-acct-list" });
    wrap.appendChild(list);
    loadMine().then(function (rows) {
      list.textContent = "";
      if (!rows.length) {
        list.appendChild(ACC.h("li", { class: "acct-empty", text: "No suggestions yet. Open the map and tap Suggest a pin." }));
        return;
      }
      rows.slice(0, 12).forEach(function (r) {
        var status = r.status === "approved" ? "Approved" : r.status === "rejected" ? "Not added" : "Pending review";
        list.appendChild(ACC.h("li", { class: "sg-acct-item" }, [
          ACC.h("b", { text: r.name || "Suggestion" }),
          ACC.h("span", { text: kindLabel(r.kind) + " · " + status }),
          r.status === "rejected" && r.review_note ? ACC.h("small", { text: r.review_note }) : null
        ]));
      });
    });
    return wrap;
  }

  function notifySection() {
    if (!signedIn() || !ACC) return null;
    var wrap = ACC.h("section", { class: "acct-sec sg-acct", "data-section": "notifications" }, [
      ACC.h("h3", { text: "Notifications" })
    ]);
    var list = ACC.h("ul", { class: "sg-acct-list" });
    wrap.appendChild(list);
    var client = db();
    if (!client) return wrap;
    client.from("notifications")
      .select("id, kind, title, body, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(12)
      .then(function (res) {
        list.textContent = "";
        var rows = (res && res.data) || [];
        if (res.error || !rows.length) {
          list.appendChild(ACC.h("li", { class: "acct-empty", text: res.error ? "Notifications will show here after the site update is applied." : "No notifications yet." }));
          return;
        }
        rows.forEach(function (n) {
          var item = ACC.h("li", { class: "sg-acct-item" + (n.read_at ? "" : " unread") }, [
            ACC.h("b", { text: n.title || "Update" }),
            n.body ? ACC.h("span", { text: n.body }) : null
          ]);
          if (!n.read_at) {
            item.addEventListener("click", function () {
              client.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id);
              item.classList.remove("unread");
            });
          }
          list.appendChild(item);
        });
      });
    return wrap;
  }

  if (dialog) {
    dialog.addEventListener("click", function (e) {
      var t = e.target.closest("[data-sg]");
      if (!t) return;
      if (t.getAttribute("data-sg") === "close") closeDialog();
    });
  }
  if (dropCancel) {
    dropCancel.addEventListener("click", function () {
      if (picking) cancelPick();
    });
  }

  if (welcomeCard && typeof MutationObserver !== "undefined") {
    new MutationObserver(syncButton).observe(welcomeCard, { attributes: true, attributeFilter: ["hidden"] });
  }
  window.addEventListener("resize", syncButton);

  if (A && A.onChange) {
    A.onChange(function () {
      mineLoadedFor = null;
      loadMine(true);
      syncButton();
    });
  }

  if (ACC && ACC.registerSection) {
    ACC.registerSection(notifySection);
    ACC.registerSection(accountSection);
  }

  ensureButton();
  syncButton();
  loadMine();

  window.TK_PLACE_SUGGESTIONS = {
    KINDS: KINDS,
    kindLabel: kindLabel,
    inUS: inUS,
    reloadMine: function () { return loadMine(true); }
  };
})();
