/* TK Adventure Co. V2 Phase 4: Club Events & Branding dashboard.
   Registers a "Club Events & Branding" section inside the Account panel for
   club accounts, master accounts, and club officers (presidents / sponsors).
   Hidden completely for individual (Research) accounts without officer roles. */
(function () {
  "use strict";
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  if (!A || !A.enabled() || !ACC || !ACC.registerSection) return;

  var h = ACC.h;
  var db = ACC.db;
  var uid = ACC.uid;
  var setStatus = ACC.setStatus;
  var errMsg = ACC.errMsg;

  var MAX_LOGO = 2 * 1024 * 1024;
  var LOGO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  var COLOR_PRESETS = [
    { hex: "#2563eb", name: "Blue" },
    { hex: "#dc2626", name: "Red" },
    { hex: "#16a34a", name: "Green" },
    { hex: "#d97706", name: "Amber" },
    { hex: "#7c3aed", name: "Purple" },
    { hex: "#0891b2", name: "Teal" },
    { hex: "#db2777", name: "Magenta" },
    { hex: "#ea580c", name: "Orange" }
  ];
  var WINDOW_PRESETS = [7, 14, 30, 60, 90, 365];
  var VEHICLE_FOCUSES = [
    { id: "jeep", label: "Jeep" },
    { id: "overland", label: "Overland" },
    { id: "truck_4x4", label: "4x4 Trucks" },
    { id: "rock_crawling", label: "Rock Crawling" },
    { id: "atv_utv", label: "ATV / UTV" },
    { id: "mixed", label: "Mixed Off-Road" },
    { id: "other", label: "Other" }
  ];
  var DIFFICULTIES = [
    { id: "", label: "Not specified" },
    { id: "easy", label: "Easy" },
    { id: "moderate", label: "Moderate" },
    { id: "difficult", label: "Difficult" },
    { id: "extreme", label: "Extreme" }
  ];
  var MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  var SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var US_BBOX = "-125.0,24.0,-66.5,49.5";

  var STATE_NAME_TO_CODE = {};
  (function buildStateMap() {
    var names = (window.TK_OHV && window.TK_OHV.STATE_NAMES) || {
      AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
      CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
      FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
      IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
      ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
      MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
      NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
      NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
      PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
      TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
      WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming"
    };
    Object.keys(names).forEach(function (code) {
      STATE_NAME_TO_CODE[names[code].toLowerCase()] = code;
      STATE_NAME_TO_CODE[code.toLowerCase()] = code;
    });
  })();

  function normalizeState(val) {
    if (!val) return "";
    var s = String(val).trim();
    if (!s) return "";
    var hit = STATE_NAME_TO_CODE[s.toLowerCase()];
    if (hit) return hit;
    return /^[A-Za-z]{2}$/.test(s) ? s.toUpperCase() : "";
  }

  /* ---------- state ---------- */
  var state = {
    loadedKey: "",
    loading: false,
    error: "",
    officerClubIds: [],
    clubs: [],
    selectedClubId: null,
    activities: [],
    loadingActivities: false,
    selectedYear: new Date().getFullYear(),
    showCreateClub: false,
    logoCacheBust: {},
    /* event form */
    formOpen: false,
    editingId: null,
    formDraft: null,
    locMode: "ohv",
    confirmDeleteId: null
  };

  var bodyHost = null;
  var mapPickCleanup = null;

  /* V2 Phase 5: tell the public Club Events map overlay to reload after a club changes
     branding / rolling window or adds, edits, publishes, unpublishes or deletes an event. */
  function notifyMapOverlay(reason) {
    try {
      window.dispatchEvent(new CustomEvent("tk:club-events-changed", { detail: { reason: reason || "" } }));
    } catch (e) { /* older browsers: overlay still refreshes on next page load */ }
  }

  function canAccess() {
    if (!uid()) return false;
    return !!(ACC.isMaster() || ACC.isClub() || state.officerClubIds.length > 0);
  }

  function selectedClub() {
    if (!state.clubs.length) return null;
    for (var i = 0; i < state.clubs.length; i++) {
      if (state.clubs[i].id === state.selectedClubId) return state.clubs[i];
    }
    return state.clubs[0];
  }

  function logoPublicUrl(club) {
    if (!club || !club.logo_path) return "";
    var res = db().storage.from("club-logos").getPublicUrl(club.logo_path);
    var url = res && res.data && res.data.publicUrl ? res.data.publicUrl : "";
    if (!url) return "";
    var v = state.logoCacheBust[club.id];
    return v ? url + (url.indexOf("?") >= 0 ? "&" : "?") + "v=" + v : url;
  }

  /* ---------- date helpers ---------- */
  function localIsoDate(d) {
    var dt = d || new Date();
    var y = dt.getFullYear();
    var m = String(dt.getMonth() + 1).padStart(2, "0");
    var day = String(dt.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function addDaysIso(days) {
    var dt = new Date();
    dt.setHours(0, 0, 0, 0);
    dt.setDate(dt.getDate() + (days || 14));
    return localIsoDate(dt);
  }

  function isInActiveWindow(ev, windowDays) {
    if (!ev || ev.status !== "published") return false;
    if (ev.lat == null || ev.lon == null) return false;
    var today = localIsoDate();
    var cutoff = addDaysIso(windowDays || 14);
    var end = ev.end_date || ev.event_date;
    return end >= today && ev.event_date <= cutoff;
  }

  function fmtDateRange(startStr, endStr) {
    if (!startStr) return "";
    var sp = startStr.split("-");
    var sm = SHORT_MONTHS[parseInt(sp[1], 10) - 1] || sp[1];
    var sd = parseInt(sp[2], 10);
    if (!endStr || endStr === startStr) return sm + " " + sd;
    var ep = endStr.split("-");
    var em = SHORT_MONTHS[parseInt(ep[1], 10) - 1] || ep[1];
    var ed = parseInt(ep[2], 10);
    if (sp[1] === ep[1] && sp[0] === ep[0]) return sm + " " + sd + "–" + ed;
    return sm + " " + sd + "–" + em + " " + ed;
  }

  function fmtTime(t) {
    if (!t) return "";
    var parts = String(t).split(":");
    var hr = parseInt(parts[0], 10);
    var mn = parts[1] || "00";
    if (isNaN(hr)) return "";
    var ap = hr >= 12 ? "PM" : "AM";
    var h12 = hr % 12 || 12;
    return h12 + ":" + mn + " " + ap;
  }

  function emptyDraft() {
    var yr = state.selectedYear || new Date().getFullYear();
    var today = localIsoDate();
    var defDate = today.slice(0, 4) === String(yr) ? today : yr + "-01-15";
    return {
      title: "",
      event_date: defDate,
      end_date: "",
      start_time: "",
      status: "published",
      difficulty: "",
      meeting_point: "",
      destination: "",
      trail: "",
      state: "",
      lat: null,
      lon: null,
      place_key: null,
      description: ""
    };
  }

  function draftFromActivity(ev) {
    return {
      title: ev.title || "",
      event_date: ev.event_date || "",
      end_date: ev.end_date || "",
      start_time: ev.start_time ? String(ev.start_time).slice(0, 5) : "",
      status: ev.status || "published",
      difficulty: ev.difficulty || "",
      meeting_point: ev.meeting_point || "",
      destination: ev.destination || "",
      trail: ev.trail || "",
      state: ev.state || "",
      lat: ev.lat != null ? Number(ev.lat) : null,
      lon: ev.lon != null ? Number(ev.lon) : null,
      place_key: ev.place_key || null,
      description: ev.description || ""
    };
  }

  /* ---------- data loading ---------- */
  function resetState() {
    state.loadedKey = "";
    state.loading = false;
    state.error = "";
    state.officerClubIds = [];
    state.clubs = [];
    state.selectedClubId = null;
    state.activities = [];
    state.loadingActivities = false;
    state.showCreateClub = false;
    state.formOpen = false;
    state.editingId = null;
    state.formDraft = null;
    state.confirmDeleteId = null;
  }

  function loadClubsForUser(force) {
    var id = uid();
    if (!id) { resetState(); return Promise.resolve(); }
    var acctType = ACC.getAccountType() || "loading";
    var key = id + "|" + acctType;
    if (!force && state.loadedKey === key) return Promise.resolve();
    state.loadedKey = key;
    state.loading = true;
    state.error = "";
    var wasVisible = canAccess();
    var c = db();
    var master = ACC.isMaster();

    var clubsPromise;
    if (master) {
      clubsPromise = c.from("clubs")
        .select("id, name, home_base, description, website_url, contact_link, vehicle_focus, logo_path, event_window_days, map_color, is_sample")
        .order("name", { ascending: true })
        .then(function (res) {
          if (res.error) throw res.error;
          state.officerClubIds = (res.data || []).map(function (x) { return x.id; });
          return res.data || [];
        });
    } else {
      clubsPromise = c.from("club_members")
        .select("club_id, role")
        .eq("user_id", id)
        .in("role", ["president", "sponsor"])
        .then(function (res) {
          if (res.error) throw res.error;
          var ids = (res.data || []).map(function (r) { return r.club_id; });
          state.officerClubIds = ids;
          if (!ids.length) return [];
          return c.from("clubs")
            .select("id, name, home_base, description, website_url, contact_link, vehicle_focus, logo_path, event_window_days, map_color, is_sample")
            .in("id", ids)
            .order("name", { ascending: true })
            .then(function (r2) {
              if (r2.error) throw r2.error;
              return r2.data || [];
            });
        });
    }

    return clubsPromise.then(function (clubs) {
      state.clubs = clubs;
      state.loading = false;
      var keep = clubs.some(function (x) { return x.id === state.selectedClubId; });
      if (!keep) state.selectedClubId = clubs.length ? clubs[0].id : null;
      var nowVisible = canAccess();
      if (nowVisible && !wasVisible && ACC.isOpen()) {
        ACC.refresh();
      } else {
        paintBody();
      }
      if (state.selectedClubId) return loadActivities(state.selectedClubId);
      state.activities = [];
    }).catch(function (e) {
      state.loading = false;
      state.error = errMsg(e);
      paintBody();
    });
  }

  function loadActivities(clubId) {
    if (!clubId) { state.activities = []; paintBody(); return Promise.resolve(); }
    state.loadingActivities = true;
    paintBody();
    return db().from("club_activities")
      .select("id, club_id, title, event_date, end_date, start_time, meeting_point, destination, trail, difficulty, description, status, lat, lon, state, place_key, is_sample")
      .eq("club_id", clubId)
      .order("event_date", { ascending: true })
      .order("start_time", { ascending: true, nullsFirst: false })
      .then(function (res) {
        if (res.error) throw res.error;
        if (state.selectedClubId !== clubId) return;
        state.activities = res.data || [];
        state.loadingActivities = false;
        paintBody();
      }).catch(function (e) {
        state.loadingActivities = false;
        state.error = errMsg(e);
        paintBody();
      });
  }

  /* ---------- geocoding (Photon + Nominatim fallback) ---------- */
  function fetchJsonWithTimeout(url, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 5500);
    return fetch(url, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .finally(function () { clearTimeout(timer); });
  }

  function geocodePlace(query) {
    var q = String(query || "").trim();
    if (!q) return Promise.resolve([]);
    var u = "https://photon.komoot.io/api/?q=" + encodeURIComponent(q) + "&limit=6&lang=en&bbox=" + US_BBOX;
    return fetchJsonWithTimeout(u, 5500).then(function (j) {
      var feats = (j && Array.isArray(j.features)) ? j.features : [];
      var hits = feats.map(function (f) {
        var coords = f && f.geometry && f.geometry.coordinates;
        if (!coords || coords.length < 2) return null;
        var p = f.properties || {};
        var name = p.name || p.city || p.town || p.village || p.postcode || "";
        var locality = p.city || p.town || p.village || p.county || "";
        var st = normalizeState(p.state);
        var parts = [name];
        if (locality && locality !== name) parts.push(locality);
        if (st) parts.push(st);
        else if (p.state) parts.push(p.state);
        if (p.postcode && parts.indexOf(p.postcode) < 0) parts.push(p.postcode);
        return {
          lat: Number(coords[1].toFixed(5)),
          lon: Number(coords[0].toFixed(5)),
          name: name || parts[0] || q,
          display: parts.filter(Boolean).join(", "),
          state: st
        };
      }).filter(Boolean);
      if (hits.length) return hits;
      throw new Error("no photon hits");
    }).catch(function () {
      var nu = "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=us&limit=6&q=" + encodeURIComponent(q);
      return fetchJsonWithTimeout(nu, 8000).then(function (arr) {
        return (arr || []).map(function (x) {
          var lat = parseFloat(x.lat), lon = parseFloat(x.lon);
          if (!isFinite(lat) || !isFinite(lon)) return null;
          var addr = x.address || {};
          var st = normalizeState(addr.state || addr["ISO3166-2-lvl4"] && addr["ISO3166-2-lvl4"].slice(-2));
          return {
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            name: x.name || (x.display_name || "").split(",")[0],
            display: x.display_name || q,
            state: st
          };
        }).filter(Boolean);
      });
    });
  }

  function reverseGeocode(lat, lon) {
    var u = "https://photon.komoot.io/reverse?lat=" + lat + "&lon=" + lon + "&lang=en";
    return fetchJsonWithTimeout(u, 4500).then(function (j) {
      var f = j && j.features && j.features[0];
      if (!f || !f.properties) return null;
      var p = f.properties;
      var st = normalizeState(p.state);
      var locality = p.name || p.city || p.town || p.village || p.county || "";
      return {
        label: locality ? (st ? locality + ", " + st : locality) : "",
        state: st
      };
    }).catch(function () { return null; });
  }

  /* ---------- Pick on map flow ---------- */
  function stopMapPick() {
    if (mapPickCleanup) {
      mapPickCleanup();
      mapPickCleanup = null;
    }
  }

  function startMapPick() {
    stopMapPick();
    var map = window.TK_APP && window.TK_APP.map;
    if (!map) return;

    ACC.close();
    var mapEl = map.getContainer ? map.getContainer() : null;
    var prevCursor = mapEl ? mapEl.style.cursor : "";
    if (mapEl) mapEl.style.cursor = "crosshair";

    var bar = h("div", { class: "ce-map-pick-bar", role: "status" }, [
      h("span", { text: "Click anywhere on the map to set the club event location" }),
      h("button", { type: "button", class: "btn alt sm", text: "Cancel", onclick: function () {
        stopMapPick();
        ACC.open();
        scrollToSection();
      } })
    ]);
    document.body.appendChild(bar);

    function onMapClick(e) {
      var ll = e && (e.lngLat || e.latlng);
      if (!ll) return;
      var lat = Number(ll.lat.toFixed(5));
      var lon = Number(ll.lng.toFixed(5));
      stopMapPick();
      if (!state.formDraft) state.formDraft = emptyDraft();
      state.formDraft.lat = lat;
      state.formDraft.lon = lon;
      state.formDraft.place_key = null;
      state.formOpen = true;
      ACC.open();
      paintBody();
      scrollToSection();

      reverseGeocode(lat, lon).then(function (info) {
        if (!info || !state.formOpen || !state.formDraft) return;
        var changed = false;
        if (info.state && !state.formDraft.state) {
          state.formDraft.state = info.state;
          changed = true;
        }
        if (info.label && !state.formDraft.destination) {
          state.formDraft.destination = info.label;
          changed = true;
        }
        if (changed) paintBody();
      });
    }

    function onEsc(e) {
      if (e.key === "Escape") {
        stopMapPick();
        ACC.open();
        scrollToSection();
      }
    }

    map.on("click", onMapClick);
    document.addEventListener("keydown", onEsc);

    mapPickCleanup = function () {
      map.off("click", onMapClick);
      document.removeEventListener("keydown", onEsc);
      if (mapEl) mapEl.style.cursor = prevCursor;
      if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    };
  }

  function scrollToSection() {
    setTimeout(function () {
      var el = document.getElementById("ce-section");
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  }

  /* ---------- UI builders ---------- */
  function buildCreateClubForm() {
    var status = h("p", { class: "acct-status", role: "status" });
    var nameIn = h("input", { type: "text", id: "ce-new-name", maxlength: "80", placeholder: "Lone Star Jeep Club", required: true });
    var baseIn = h("input", { type: "text", id: "ce-new-base", maxlength: "120", placeholder: "Dallas–Fort Worth, TX" });
    var focusSel = h("select", { id: "ce-new-focus" }, VEHICLE_FOCUSES.map(function (v) {
      return h("option", { value: v.id, text: v.label });
    }));
    var webIn = h("input", { type: "url", id: "ce-new-web", maxlength: "300", placeholder: "https://example.com" });
    var descIn = h("textarea", { id: "ce-new-desc", rows: "2", maxlength: "1000", placeholder: "What your club rides and where you gather…" });
    var submitBtn = h("button", { type: "submit", class: "btn", text: "Create club" });

    var form = h("form", { class: "ce-card ce-create-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      var nm = nameIn.value.trim();
      if (nm.length < 2) { setStatus(status, "Club name must be at least 2 characters.", "err"); nameIn.focus(); return; }
      var web = webIn.value.trim();
      if (web && !/^https?:\/\//i.test(web)) { setStatus(status, "Website URL must start with http:// or https://.", "err"); webIn.focus(); return; }
      submitBtn.disabled = true;
      setStatus(status, "Creating club…");
      db().rpc("club_create", {
        p_name: nm,
        p_home_base: baseIn.value.trim() || null,
        p_description: descIn.value.trim() || null,
        p_website_url: web || null,
        p_contact_link: null,
        p_vehicle_focus: focusSel.value || null
      }).then(function (res) {
        if (res.error) throw res.error;
        state.selectedClubId = res.data;
        state.showCreateClub = false;
        return loadClubsForUser(true);
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
        submitBtn.disabled = false;
      });
    } }, [
      h("div", { class: "ce-card-head" }, [
        h("h4", { text: "Create a club" }),
        state.clubs.length ? h("button", { type: "button", class: "btn alt sm", text: "Cancel", onclick: function () {
          state.showCreateClub = false;
          paintBody();
        } }) : null
      ]),
      h("label", { for: "ce-new-name", text: "Club name *" }), nameIn,
      h("div", { class: "acct-grid" }, [
        h("div", {}, [h("label", { for: "ce-new-base", text: "Home base" }), baseIn]),
        h("div", {}, [h("label", { for: "ce-new-focus", text: "Vehicle focus" }), focusSel])
      ]),
      h("label", { for: "ce-new-web", text: "Website URL (optional)" }), webIn,
      h("label", { for: "ce-new-desc", text: "Short description (optional)" }), descIn,
      h("div", { class: "ce-form-actions" }, [submitBtn]),
      status
    ]);
    return form;
  }

  function buildBrandingCard(club) {
    var status = h("p", { class: "acct-status", role: "status" });
    var logoStatus = h("p", { class: "acct-status", role: "status" });
    var currentColor = /^#[0-9a-fA-F]{6}$/.test(club.map_color || "") ? club.map_color : "#2563eb";
    var currentWindow = Number(club.event_window_days) || 14;

    /* Logo preview & upload */
    var logoBox = h("div", { class: "ce-logo-box" });
    function paintLogoBox(color) {
      logoBox.textContent = "";
      var url = logoPublicUrl(club);
      if (url) {
        logoBox.style.background = "";
        logoBox.style.borderColor = color || currentColor;
        logoBox.appendChild(h("img", { src: url, alt: club.name + " logo" }));
      } else {
        logoBox.style.background = color || currentColor;
        logoBox.style.borderColor = color || currentColor;
        logoBox.appendChild(h("span", { "aria-hidden": "true", text: (club.name || "C").charAt(0).toUpperCase() }));
      }
    }
    paintLogoBox(currentColor);

    var fileInput = h("input", {
      type: "file",
      id: "ce-logo-file",
      class: "acct-file",
      accept: "image/jpeg,image/png,image/webp",
      onchange: function () {
        var f = fileInput.files && fileInput.files[0];
        fileInput.value = "";
        if (!f) return;
        var ext = LOGO_TYPES[f.type];
        if (!ext) { setStatus(logoStatus, "Choose a JPG, PNG or WebP image (no SVG).", "err"); return; }
        if (f.size > MAX_LOGO) { setStatus(logoStatus, "That file is " + (f.size / 1048576).toFixed(1) + " MB. Max is 2 MB.", "err"); return; }
        var path = club.id + "/logo." + ext;
        var oldPath = club.logo_path;
        setStatus(logoStatus, "Uploading logo…");
        db().storage.from("club-logos").upload(path, f, { contentType: f.type, upsert: true }).then(function (res) {
          if (res.error) throw res.error;
          return db().from("clubs").update({ logo_path: path }).eq("id", club.id).select("logo_path").single();
        }).then(function (res) {
          if (res.error) throw res.error;
          if (oldPath && oldPath !== path) db().storage.from("club-logos").remove([oldPath]);
          club.logo_path = res.data.logo_path;
          state.logoCacheBust[club.id] = Date.now();
          notifyMapOverlay("logo");
          setStatus(logoStatus, "Club logo updated.", "ok");
          paintBody();
        }).catch(function (e) {
          setStatus(logoStatus, errMsg(e), "err");
        });
      }
    });

    var removeLogoBtn = club.logo_path ? h("button", {
      type: "button",
      class: "btn alt sm",
      text: "Remove",
      onclick: function () {
        var oldPath = club.logo_path;
        setStatus(logoStatus, "Removing logo…");
        db().from("clubs").update({ logo_path: null }).eq("id", club.id).then(function (res) {
          if (res.error) throw res.error;
          if (oldPath) db().storage.from("club-logos").remove([oldPath]);
          club.logo_path = null;
          notifyMapOverlay("logo");
          setStatus(logoStatus, "Logo removed.", "ok");
          paintBody();
        }).catch(function (e) { setStatus(logoStatus, errMsg(e), "err"); });
      }
    }) : null;

    /* Color picker */
    var colorPicker = h("input", { type: "color", id: "ce-color-pick", value: currentColor, "aria-label": "Map overlay color picker" });
    var colorHex = h("input", { type: "text", id: "ce-color-hex", value: currentColor, maxlength: "7", placeholder: "#2563eb", "aria-label": "Hex color code" });
    var swatchWrap = h("div", { class: "ce-swatches", role: "group", "aria-label": "Preset overlay colors" });
    var swatchBtns = [];

    function syncColor(hex) {
      var valid = /^#[0-9a-fA-F]{6}$/.test(hex);
      if (valid) {
        colorPicker.value = hex.toLowerCase();
        paintLogoBox(hex);
      }
      colorHex.value = hex;
      swatchBtns.forEach(function (b) {
        b.classList.toggle("active", b.dataset.hex === hex.toLowerCase());
      });
    }

    COLOR_PRESETS.forEach(function (c) {
      var b = h("button", {
        type: "button",
        class: "ce-swatch" + (c.hex === currentColor.toLowerCase() ? " active" : ""),
        title: c.name + " (" + c.hex + ")",
        "aria-label": c.name + " " + c.hex,
        onclick: function () { syncColor(c.hex); }
      });
      b.dataset.hex = c.hex;
      b.style.background = c.hex;
      swatchBtns.push(b);
      swatchWrap.appendChild(b);
    });
    colorPicker.addEventListener("input", function () { syncColor(colorPicker.value); });
    colorHex.addEventListener("input", function () {
      var v = colorHex.value.trim();
      if (v && v.charAt(0) !== "#") v = "#" + v;
      if (/^#[0-9a-fA-F]{6}$/.test(v)) {
        colorPicker.value = v.toLowerCase();
        paintLogoBox(v);
      }
      swatchBtns.forEach(function (b) {
        b.classList.toggle("active", b.dataset.hex === v.toLowerCase());
      });
    });

    /* Rolling display window */
    var winInput = h("input", { type: "number", id: "ce-window-days", min: "1", max: "366", step: "1", inputmode: "numeric", value: String(currentWindow) });
    var winHelper = h("p", { class: "acct-hint ce-win-hint" });
    var winChipsWrap = h("div", { class: "ce-preset-chips", role: "group", "aria-label": "Rolling window presets" });
    var winChipBtns = [];

    function updateWinHint(days) {
      var n = parseInt(days, 10);
      if (isFinite(n) && n >= 1 && n <= 366) {
        winHelper.textContent = "Published events with a map pin appear on the map for the next " + n + (n === 1 ? " day" : " days") + " (including multi-day runs already underway).";
      } else {
        winHelper.textContent = "Enter a rolling display window between 1 and 366 days.";
      }
      winChipBtns.forEach(function (b) {
        b.classList.toggle("active", Number(b.dataset.days) === n);
      });
    }

    WINDOW_PRESETS.forEach(function (days) {
      var b = h("button", {
        type: "button",
        class: "ce-chip" + (days === currentWindow ? " active" : ""),
        text: days === 365 ? "1 yr" : days + "d",
        title: days + " days",
        onclick: function () {
          winInput.value = String(days);
          updateWinHint(days);
        }
      });
      b.dataset.days = String(days);
      winChipBtns.push(b);
      winChipsWrap.appendChild(b);
    });
    winInput.addEventListener("input", function () { updateWinHint(winInput.value); });
    updateWinHint(currentWindow);

    var saveBtn = h("button", {
      type: "button",
      class: "btn",
      id: "ce-save-branding",
      text: "Save branding & window",
      onclick: function () {
        var hex = colorHex.value.trim();
        if (hex && hex.charAt(0) !== "#") hex = "#" + hex;
        if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
          setStatus(status, "Enter a valid 6-digit hex color like #2563eb.", "err");
          colorHex.focus();
          return;
        }
        var days = parseInt(winInput.value, 10);
        if (!isFinite(days) || days < 1 || days > 366) {
          setStatus(status, "Rolling window must be between 1 and 366 days.", "err");
          winInput.focus();
          return;
        }
        saveBtn.disabled = true;
        setStatus(status, "Saving…");
        db().from("clubs")
          .update({ map_color: hex.toLowerCase(), event_window_days: days })
          .eq("id", club.id)
          .select("map_color, event_window_days")
          .single()
          .then(function (res) {
            if (res.error) throw res.error;
            club.map_color = res.data.map_color;
            club.event_window_days = res.data.event_window_days;
            notifyMapOverlay("branding");
            setStatus(status, "Branding & rolling window saved.", "ok");
            paintBody();
          }).catch(function (e) {
            setStatus(status, errMsg(e), "err");
            saveBtn.disabled = false;
          });
      }
    });

    return h("div", { class: "ce-card ce-branding" }, [
      h("div", { class: "ce-card-head" }, [
        h("h4", { text: "Branding & Map Window" }),
        club.home_base ? h("span", { class: "ce-meta-tag", text: club.home_base }) : null
      ]),
      h("div", { class: "ce-logo-row" }, [
        logoBox,
        h("div", { class: "ce-logo-actions" }, [
          h("div", { class: "ce-logo-btns" }, [
            h("label", { for: "ce-logo-file", class: "btn alt sm acct-filebtn", text: club.logo_path ? "Replace logo" : "Upload logo" }),
            fileInput,
            removeLogoBtn
          ]),
          h("p", { class: "acct-hint", text: "JPG, PNG or WebP, max 2 MB. Shown on your club’s map pins." }),
          logoStatus
        ])
      ]),
      h("label", { for: "ce-color-hex", text: "Map overlay color" }),
      h("div", { class: "ce-color-row" }, [swatchWrap, colorPicker, colorHex]),
      h("label", { for: "ce-window-days", text: "Rolling display window (days)" }),
      h("div", { class: "ce-window-row" }, [winChipsWrap, winInput]),
      winHelper,
      h("div", { class: "ce-form-actions" }, [saveBtn]),
      status
    ]);
  }

  /* ---------- Add / Edit Event Form ---------- */
  function buildEventForm(club) {
    var d = state.formDraft || emptyDraft();
    state.formDraft = d;
    var statusEl = h("p", { class: "acct-status", role: "status" });

    var titleIn = h("input", { type: "text", id: "ce-ev-title", maxlength: "100", value: d.title, placeholder: "Spring Trail Run at Bridgeport", required: true });
    var startIn = h("input", { type: "date", id: "ce-ev-start", value: d.event_date, required: true });
    var endIn = h("input", { type: "date", id: "ce-ev-end", value: d.end_date });
    var timeIn = h("input", { type: "time", id: "ce-ev-time", value: d.start_time });
    var statusSel = h("select", { id: "ce-ev-status" }, [
      h("option", { value: "published", text: "Published (visible on map)", selected: d.status !== "draft" }),
      h("option", { value: "draft", text: "Draft (officers only)", selected: d.status === "draft" })
    ]);
    var diffSel = h("select", { id: "ce-ev-diff" }, DIFFICULTIES.map(function (df) {
      return h("option", { value: df.id, text: df.label, selected: d.difficulty === df.id });
    }));
    var destIn = h("input", { type: "text", id: "ce-ev-dest", maxlength: "200", value: d.destination, placeholder: "Northwest OHV Park" });
    var trailIn = h("input", { type: "text", id: "ce-ev-trail", maxlength: "120", value: d.trail, placeholder: "South Loop / Barnwell Mountain" });
    var meetIn = h("input", { type: "text", id: "ce-ev-meet", maxlength: "200", value: d.meeting_point, placeholder: "Main trailhead parking lot" });
    var stateIn = h("input", { type: "text", id: "ce-ev-state", maxlength: "2", value: d.state, placeholder: "TX" });
    var descIn = h("textarea", { id: "ce-ev-desc", rows: "3", maxlength: "2000", placeholder: "Required gear, radio channel, staging notes…" });
    descIn.value = d.description || "";

    function syncDraftFromInputs() {
      d.title = titleIn.value;
      d.event_date = startIn.value;
      d.end_date = endIn.value;
      d.start_time = timeIn.value;
      d.status = statusSel.value;
      d.difficulty = diffSel.value;
      d.destination = destIn.value;
      d.trail = trailIn.value;
      d.meeting_point = meetIn.value;
      d.state = stateIn.value.toUpperCase();
      d.description = descIn.value;
    }

    [titleIn, startIn, endIn, timeIn, statusSel, diffSel, destIn, trailIn, meetIn, stateIn, descIn].forEach(function (el) {
      el.addEventListener("input", syncDraftFromInputs);
      el.addEventListener("change", syncDraftFromInputs);
    });

    /* Location summary chip */
    var pinChip = h("div", { class: "ce-pin-summary" });
    function paintPinChip() {
      pinChip.textContent = "";
      if (d.lat != null && d.lon != null) {
        var txt = d.lat.toFixed(4) + ", " + d.lon.toFixed(4) + (d.state ? " · " + d.state : "") + (d.place_key ? " · OHV Park" : "");
        pinChip.classList.add("has-pin");
        pinChip.appendChild(h("span", { text: "Map pin: " + txt }));
        pinChip.appendChild(h("button", {
          type: "button",
          class: "ce-link-btn",
          text: "Clear pin",
          onclick: function () {
            d.lat = null; d.lon = null; d.place_key = null;
            paintPinChip();
          }
        }));
      } else {
        pinChip.classList.remove("has-pin");
        pinChip.appendChild(h("span", { text: "No map pin set yet — pick an OHV park, search a city/ZIP, or click on the map." }));
      }
    }
    paintPinChip();

    /* 3-way location picker */
    var modeWrap = h("div", { class: "ce-loc-modes", role: "tablist", "aria-label": "Location picker mode" });
    var pickerBody = h("div", { class: "ce-loc-body" });
    var modeButtons = {};

    function setLocMode(m) {
      state.locMode = m;
      Object.keys(modeButtons).forEach(function (k) {
        var active = k === m;
        modeButtons[k].classList.toggle("active", active);
        modeButtons[k].setAttribute("aria-selected", active ? "true" : "false");
      });
      paintPickerBody();
    }

    function paintPickerBody() {
      pickerBody.textContent = "";
      if (state.locMode === "ohv") {
        var ohvIn = h("input", { type: "text", id: "ce-ohv-q", placeholder: "Search 824 verified OHV parks (e.g. Bridgeport, Barnwell, Moab)…", autocomplete: "off" });
        var ohvList = h("div", { class: "ce-pick-results", id: "ce-ohv-results" });
        var parksReady = (window.TK_OHV && window.TK_OHV.getCached && window.TK_OHV.getCached()) || [];
        if (!parksReady.length && window.TK_OHV && window.TK_OHV.loadAll) {
          ohvList.appendChild(h("p", { class: "acct-hint", text: "Loading OHV parks catalog…" }));
          window.TK_OHV.loadAll().then(function (list) {
            parksReady = list || [];
            renderOhvMatches(ohvIn.value);
          }).catch(function () {
            ohvList.textContent = "";
            ohvList.appendChild(h("p", { class: "acct-hint", text: "Could not load OHV parks catalog." }));
          });
        }

        function renderOhvMatches(q) {
          ohvList.textContent = "";
          var raw = String(q || "").trim().toLowerCase();
          if (!raw) {
            ohvList.appendChild(h("p", { class: "acct-hint", text: "Type a park name, city, or state (e.g. \"Bridgeport\" or \"TX\")." }));
            return;
          }
          var tokens = raw.split(/\s+/).filter(Boolean);
          var matches = [];
          for (var i = 0; i < parksReady.length && matches.length < 8; i++) {
            var p = parksReady[i];
            var hay = ((p.name || "") + " " + (p.city || "") + " " + (p.region || "") + " " + (p.state || "") + " " + (p.stateName || "")).toLowerCase();
            var ok = true;
            for (var t = 0; t < tokens.length; t++) {
              if (hay.indexOf(tokens[t]) < 0) { ok = false; break; }
            }
            if (ok) matches.push(p);
          }
          if (!matches.length) {
            ohvList.appendChild(h("p", { class: "acct-hint", text: "No matching OHV parks. Try City / ZIP search or Pick on map." }));
            return;
          }
          matches.forEach(function (p) {
            var sub = [p.city || p.region, p.state].filter(Boolean).join(", ");
            var btn = h("button", {
              type: "button",
              class: "ce-pick-hit",
              onclick: function () {
                d.lat = Number(Number(p.lat).toFixed(5));
                d.lon = Number(Number(p.lon).toFixed(5));
                d.state = normalizeState(p.state);
                d.destination = p.name || "";
                d.place_key = p.id || null;
                destIn.value = d.destination;
                stateIn.value = d.state;
                paintPinChip();
                ohvIn.value = p.name || "";
                ohvList.textContent = "";
                ohvList.appendChild(h("p", { class: "acct-status ok", text: "Selected " + p.name + (d.state ? " (" + d.state + ")" : "") + "." }));
              }
            }, [
              h("strong", { text: p.name }),
              sub ? h("span", { text: sub }) : null
            ]);
            ohvList.appendChild(btn);
          });
        }

        ohvIn.addEventListener("input", function () { renderOhvMatches(ohvIn.value); });
        pickerBody.appendChild(ohvIn);
        pickerBody.appendChild(ohvList);
        if (parksReady.length) renderOhvMatches("");
      } else if (state.locMode === "search") {
        var geoIn = h("input", { type: "text", id: "ce-geo-q", placeholder: "City, ZIP code, or address (e.g. Gilmer, TX or 76426)" });
        var geoList = h("div", { class: "ce-pick-results", id: "ce-geo-results" });
        var geoBtn = h("button", {
          type: "button",
          class: "btn alt sm",
          text: "Search",
          onclick: runGeoSearch
        });
        geoIn.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); runGeoSearch(); }
        });

        function runGeoSearch() {
          var q = geoIn.value.trim();
          if (!q) return;
          geoBtn.disabled = true;
          geoList.textContent = "";
          geoList.appendChild(h("p", { class: "acct-hint", text: "Searching…" }));
          geocodePlace(q).then(function (hits) {
            geoList.textContent = "";
            if (!hits.length) {
              geoList.appendChild(h("p", { class: "acct-hint", text: "No matches found. Try another city, ZIP, or Pick on map." }));
              return;
            }
            hits.forEach(function (hit) {
              geoList.appendChild(h("button", {
                type: "button",
                class: "ce-pick-hit",
                onclick: function () {
                  d.lat = hit.lat;
                  d.lon = hit.lon;
                  d.place_key = null;
                  if (hit.state) { d.state = hit.state; stateIn.value = hit.state; }
                  d.destination = hit.name || hit.display;
                  destIn.value = d.destination;
                  paintPinChip();
                  geoList.textContent = "";
                  geoList.appendChild(h("p", { class: "acct-status ok", text: "Pinned " + hit.display + "." }));
                }
              }, [
                h("strong", { text: hit.name }),
                h("span", { text: hit.display })
              ]));
            });
          }).catch(function () {
            geoList.textContent = "";
            geoList.appendChild(h("p", { class: "acct-status err", text: "Location search failed. Try again or use Pick on map." }));
          }).then(function () { geoBtn.disabled = false; });
        }

        pickerBody.appendChild(h("div", { class: "ce-geo-row" }, [geoIn, geoBtn]));
        pickerBody.appendChild(geoList);
      }
    }

    var ohvTab = h("button", { type: "button", role: "tab", class: "ce-loc-tab", text: "OHV Park", onclick: function () { setLocMode("ohv"); } });
    var searchTab = h("button", { type: "button", role: "tab", class: "ce-loc-tab", text: "City / ZIP", onclick: function () { setLocMode("search"); } });
    var mapPickBtn = h("button", {
      type: "button",
      class: "ce-loc-tab ce-loc-map",
      text: "Pick on map",
      onclick: function () {
        syncDraftFromInputs();
        startMapPick();
      }
    });
    modeButtons.ohv = ohvTab;
    modeButtons.search = searchTab;
    modeWrap.appendChild(ohvTab);
    modeWrap.appendChild(searchTab);
    modeWrap.appendChild(mapPickBtn);
    setLocMode(state.locMode === "search" ? "search" : "ohv");

    var saveBtn = h("button", { type: "submit", class: "btn", id: "ce-ev-save", text: state.editingId ? "Update event" : "Save event" });
    var cancelBtn = h("button", {
      type: "button",
      class: "btn alt",
      text: "Cancel",
      onclick: function () {
        state.formOpen = false;
        state.editingId = null;
        state.formDraft = null;
        paintBody();
      }
    });

    var form = h("form", { class: "ce-card ce-event-form", id: "ce-event-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      syncDraftFromInputs();
      var title = d.title.trim();
      if (!title) { setStatus(statusEl, "Enter an event title.", "err"); titleIn.focus(); return; }
      if (!d.event_date) { setStatus(statusEl, "Choose a start date.", "err"); startIn.focus(); return; }
      if (d.end_date && d.end_date < d.event_date) { setStatus(statusEl, "End date must be on or after the start date.", "err"); endIn.focus(); return; }
      var stNorm = normalizeState(d.state);
      if (d.state.trim() && !stNorm) { setStatus(statusEl, "State must be a valid 2-letter U.S. code (e.g. TX).", "err"); stateIn.focus(); return; }

      var payload = {
        title: title,
        event_date: d.event_date,
        end_date: d.end_date || null,
        start_time: d.start_time || null,
        status: d.status === "draft" ? "draft" : "published",
        difficulty: d.difficulty || null,
        meeting_point: d.meeting_point.trim() || null,
        destination: d.destination.trim() || null,
        trail: d.trail.trim() || null,
        state: stNorm || null,
        lat: d.lat != null ? d.lat : null,
        lon: d.lon != null ? d.lon : null,
        place_key: d.place_key || null,
        description: d.description.trim() || null
      };

      saveBtn.disabled = true;
      setStatus(statusEl, state.editingId ? "Updating event…" : "Saving event…");
      var req = state.editingId
        ? db().from("club_activities").update(payload).eq("id", state.editingId)
        : db().from("club_activities").insert(Object.assign({ club_id: club.id, created_by: uid(), is_sample: false }, payload));

      req.then(function (res) {
        if (res.error) throw res.error;
        var yr = parseInt(d.event_date.slice(0, 4), 10);
        if (isFinite(yr)) state.selectedYear = yr;
        state.formOpen = false;
        state.editingId = null;
        state.formDraft = null;
        notifyMapOverlay("event-saved");
        return loadActivities(club.id);
      }).catch(function (err) {
        setStatus(statusEl, errMsg(err), "err");
        saveBtn.disabled = false;
      });
    } }, [
      h("div", { class: "ce-card-head" }, [
        h("h4", { text: state.editingId ? "Edit event" : "Add club event" }),
        h("button", { type: "button", class: "btn alt sm", text: "Close", onclick: function () {
          state.formOpen = false;
          state.editingId = null;
          state.formDraft = null;
          paintBody();
        } })
      ]),
      h("label", { for: "ce-ev-title", text: "Event title *" }), titleIn,
      h("div", { class: "acct-grid" }, [
        h("div", {}, [h("label", { for: "ce-ev-start", text: "Start date *" }), startIn]),
        h("div", {}, [h("label", { for: "ce-ev-end", text: "End date (optional)" }), endIn])
      ]),
      h("div", { class: "acct-grid" }, [
        h("div", {}, [h("label", { for: "ce-ev-time", text: "Start time" }), timeIn]),
        h("div", {}, [h("label", { for: "ce-ev-diff", text: "Difficulty" }), diffSel])
      ]),
      h("label", { for: "ce-ev-status", text: "Visibility status" }), statusSel,
      h("label", { text: "Location (map pin)" }),
      modeWrap,
      pickerBody,
      pinChip,
      h("div", { class: "ce-dest-grid" }, [
        h("div", {}, [h("label", { for: "ce-ev-dest", text: "Destination / Park" }), destIn]),
        h("div", {}, [h("label", { for: "ce-ev-state", text: "State" }), stateIn])
      ]),
      h("div", { class: "acct-grid" }, [
        h("div", {}, [h("label", { for: "ce-ev-trail", text: "Trail / Area" }), trailIn]),
        h("div", {}, [h("label", { for: "ce-ev-meet", text: "Meeting point" }), meetIn])
      ]),
      h("label", { for: "ce-ev-desc", text: "Description" }), descIn,
      h("div", { class: "ce-form-actions" }, [saveBtn, cancelBtn]),
      statusEl
    ]);
    return form;
  }

  /* ---------- Full-year Month-Grouped Itinerary ---------- */
  function buildItineraryCard(club) {
    var curYear = new Date().getFullYear();
    var yearSet = {};
    yearSet[curYear - 1] = true;
    yearSet[curYear] = true;
    yearSet[curYear + 1] = true;
    state.activities.forEach(function (ev) {
      if (ev.event_date) {
        var y = parseInt(ev.event_date.slice(0, 4), 10);
        if (isFinite(y)) yearSet[y] = true;
      }
    });
    var years = Object.keys(yearSet).map(Number).sort(function (a, b) { return a - b; });
    if (years.indexOf(state.selectedYear) < 0) state.selectedYear = curYear;

    var yearActivities = state.activities.filter(function (ev) {
      return ev.event_date && parseInt(ev.event_date.slice(0, 4), 10) === state.selectedYear;
    });

    var yearSel = h("select", { id: "ce-year-sel", "aria-label": "Itinerary year", onchange: function () {
      state.selectedYear = parseInt(yearSel.value, 10) || curYear;
      paintBody();
    } }, years.map(function (y) {
      return h("option", { value: String(y), text: String(y), selected: y === state.selectedYear });
    }));

    var addBtn = h("button", {
      type: "button",
      class: "btn sm",
      id: "ce-add-event-btn",
      text: "+ Add event",
      onclick: function () {
        if (window.TK_EVENT_PLANNER && TK_EVENT_PLANNER.openCreate) {
          TK_EVENT_PLANNER.openCreate({ club_id: club.id });
          return;
        }
        state.formOpen = true;
        state.editingId = null;
        state.formDraft = emptyDraft();
        state.confirmDeleteId = null;
        paintBody();
      }
    });

    var listWrap = h("div", { class: "ce-itin-list" });
    if (state.loadingActivities) {
      listWrap.appendChild(h("p", { class: "acct-hint", text: "Loading events…" }));
    } else if (!yearActivities.length) {
      listWrap.appendChild(h("p", { class: "acct-hint ce-empty", text: "No events scheduled for " + state.selectedYear + " yet. Click \"+ Add event\" to build your club’s annual itinerary." }));
    } else {
      var byMonth = {};
      yearActivities.forEach(function (ev) {
        var mIdx = parseInt(ev.event_date.slice(5, 7), 10) - 1;
        if (!byMonth[mIdx]) byMonth[mIdx] = [];
        byMonth[mIdx].push(ev);
      });
      var winDays = Number(club.event_window_days) || 14;
      var clubColor = /^#[0-9a-fA-F]{6}$/.test(club.map_color || "") ? club.map_color : "#2563eb";

      Object.keys(byMonth).map(Number).sort(function (a, b) { return a - b; }).forEach(function (mIdx) {
        var evs = byMonth[mIdx];
        var mGroup = h("div", { class: "ce-month-group" }, [
          h("div", { class: "ce-month-head" }, [
            h("span", { text: (MONTHS[mIdx] || "") + " " + state.selectedYear }),
            h("span", { class: "ce-month-cnt", text: String(evs.length) })
          ])
        ]);

        evs.forEach(function (ev) {
          var inWin = isInActiveWindow(ev, winDays);
          var dateText = fmtDateRange(ev.event_date, ev.end_date) + (ev.start_time ? " · " + fmtTime(ev.start_time) : "");
          var locParts = [ev.destination, ev.trail, ev.state].filter(Boolean);
          var hasPin = ev.lat != null && ev.lon != null;

          var onMapPill = inWin ? h("span", { class: "ce-pill ce-pill-map", text: "On map" }) : null;
          if (onMapPill) { onMapPill.style.background = clubColor; }

          var pills = h("div", { class: "ce-ev-pills" }, [
            h("span", { class: "ce-pill " + (ev.status === "published" ? "ce-pill-pub" : "ce-pill-draft"), text: ev.status === "published" ? "Published" : "Draft" }),
            onMapPill,
            ev.difficulty ? h("span", { class: "ce-pill ce-pill-diff", text: ev.difficulty.charAt(0).toUpperCase() + ev.difficulty.slice(1) }) : null
          ]);

          var editBtn = h("button", {
            type: "button",
            class: "btn alt sm",
            text: "Edit",
            onclick: function () {
              if (window.TK_EVENT_PLANNER && TK_EVENT_PLANNER.openCreate) {
                TK_EVENT_PLANNER.openCreate({ club_id: club.id, event: ev });
                return;
              }
              state.formOpen = true;
              state.editingId = ev.id;
              state.formDraft = draftFromActivity(ev);
              state.confirmDeleteId = null;
              paintBody();
            }
          });

          var pubBtn = h("button", {
            type: "button",
            class: "btn alt sm",
            text: ev.status === "published" ? "Unpublish" : "Publish",
            onclick: function () {
              pubBtn.disabled = true;
              var next = ev.status === "published" ? "draft" : "published";
              db().from("club_activities").update({ status: next }).eq("id", ev.id).then(function (res) {
                if (res.error) throw res.error;
                ev.status = next;
                notifyMapOverlay("event-status");
                paintBody();
              }).catch(function (e) {
                state.error = errMsg(e);
                paintBody();
              });
            }
          });

          var delArea;
          if (state.confirmDeleteId === ev.id) {
            var confirmBtn = h("button", {
              type: "button",
              class: "btn danger armed sm",
              text: "Confirm delete",
              onclick: function () {
                confirmBtn.disabled = true;
                db().from("club_activities").delete().eq("id", ev.id).then(function (res) {
                  if (res.error) throw res.error;
                  state.confirmDeleteId = null;
                  state.activities = state.activities.filter(function (x) { return x.id !== ev.id; });
                  notifyMapOverlay("event-deleted");
                  paintBody();
                }).catch(function (e) {
                  state.error = errMsg(e);
                  state.confirmDeleteId = null;
                  paintBody();
                });
              }
            });
            var cancelDel = h("button", {
              type: "button",
              class: "btn alt sm",
              text: "Cancel",
              onclick: function () { state.confirmDeleteId = null; paintBody(); }
            });
            delArea = h("span", { class: "ce-del-confirm" }, [confirmBtn, cancelDel]);
          } else {
            delArea = h("button", {
              type: "button",
              class: "btn alt danger sm",
              text: "Delete",
              onclick: function () { state.confirmDeleteId = ev.id; paintBody(); }
            });
          }

          mGroup.appendChild(h("div", { class: "ce-ev-row", "data-event-id": ev.id }, [
            h("div", { class: "ce-ev-top" }, [
              h("div", { class: "ce-ev-main" }, [
                h("div", { class: "ce-ev-date", text: dateText }),
                h("div", { class: "ce-ev-title", text: ev.title }),
                h("div", { class: "ce-ev-loc" }, [
                  h("span", { text: locParts.length ? locParts.join(" · ") : "Location TBD" }),
                  !hasPin ? h("span", { class: "ce-no-pin", text: " · No map pin" }) : null
                ])
              ]),
              pills
            ]),
            h("div", { class: "ce-ev-actions" }, [editBtn, pubBtn, delArea])
          ]));
        });
        listWrap.appendChild(mGroup);
      });
    }

    return h("div", { class: "ce-card ce-itinerary" }, [
      h("div", { class: "ce-itin-head" }, [
        h("div", { class: "ce-itin-title" }, [
          h("h4", { text: "Full-Year Event Itinerary" }),
          h("span", { class: "fav-total", text: String(yearActivities.length) })
        ]),
        h("div", { class: "ce-itin-controls" }, [yearSel, addBtn])
      ]),
      state.formOpen ? buildEventForm(club) : null,
      listWrap
    ]);
  }

  /* ---------- main section renderer ---------- */
  function paintBody() {
    if (!bodyHost) return;
    bodyHost.textContent = "";

    if (state.error) {
      bodyHost.appendChild(h("p", { class: "acct-status err", text: state.error }));
    }
    if (state.loading) {
      bodyHost.appendChild(h("p", { class: "acct-hint", text: "Loading clubs…" }));
      return;
    }

    var canCreate = ACC.isClub() || ACC.isMaster();

    if (!state.clubs.length) {
      bodyHost.appendChild(h("p", { class: "acct-hint", text: "Create your club profile to upload a logo, set your map overlay color, and manage your full-year event schedule." }));
      if (canCreate) bodyHost.appendChild(buildCreateClubForm());
      return;
    }

    var club = selectedClub();
    /* Club selector bar */
    var bar = h("div", { class: "ce-club-bar" });
    if (state.clubs.length > 1) {
      var sel = h("select", { id: "ce-club-sel", "aria-label": "Select club to manage", onchange: function () {
        state.selectedClubId = sel.value;
        state.formOpen = false;
        state.editingId = null;
        state.formDraft = null;
        state.confirmDeleteId = null;
        loadActivities(state.selectedClubId);
      } }, state.clubs.map(function (c) {
        return h("option", { value: c.id, text: c.name + (c.is_sample ? " (Sample)" : ""), selected: c.id === club.id });
      }));
      bar.appendChild(sel);
    } else {
      bar.appendChild(h("div", { class: "ce-club-single", text: club.name + (club.is_sample ? " (Sample)" : "") }));
    }
    if (canCreate && !state.showCreateClub) {
      bar.appendChild(h("button", {
        type: "button",
        class: "btn alt sm",
        id: "ce-new-club-btn",
        text: "+ New club",
        onclick: function () { state.showCreateClub = true; paintBody(); }
      }));
    }
    bodyHost.appendChild(bar);

    if (state.showCreateClub) {
      bodyHost.appendChild(buildCreateClubForm());
    }

    bodyHost.appendChild(buildBrandingCard(club));
    bodyHost.appendChild(buildItineraryCard(club));
  }

  function accountSection(user) {
    if (!user) return null;
    /* Ensure clubs & officer memberships are loaded for this user + account type. */
    loadClubsForUser(false);
    if (!canAccess()) return null;

    bodyHost = h("div", { class: "ce-body" });
    var sec = h("section", { class: "acct-sec ce-sec", id: "ce-section" }, [
      h("h3", { text: "Club Events & Branding" }),
      h("p", { class: "acct-hint", text: "Manage your club’s map logo, overlay color, rolling display window, and full-year run itinerary." }),
      bodyHost
    ]);
    paintBody();
    return sec;
  }

  A.onChange(function () {
    stopMapPick();
    if (!uid()) {
      resetState();
      return;
    }
    loadClubsForUser(false);
  });

  ACC.registerSection(accountSection);
})();
