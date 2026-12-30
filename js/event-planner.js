/* TK Adventure Co. club & group event planner.
   Extends club_activities. Officers plan club runs; any signed-in user can host a
   private invite-only group event. Mock mode (?mockEvents=1 on localhost) uses
   in-memory data so the flow can be checked before supabase/event_planner.sql is applied. */
(function () {
  "use strict";

  var CFG = window.TT_CONFIG || {};
  var SUPA_URL = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var SUPA_KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  var CHANGED = "tk:club-events-changed";
  var STORE = "tk_mock_events_v1";

  var DIFFICULTIES = [
    { id: "", label: "Not specified" },
    { id: "easy", label: "Easy" },
    { id: "moderate", label: "Moderate" },
    { id: "difficult", label: "Difficult" },
    { id: "extreme", label: "Extreme" }
  ];
  var GMRS = ["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22"];

  var mock = isMock();
  var officerClubs = [];
  var myVehicle = null;
  var sheet = null;
  var scrim = null;
  var draft = null;
  var searchTimer = null;
  var hfCache = null;

  function isMock() {
    try {
      var host = String(location.hostname || "");
      var local = host === "localhost" || host === "127.0.0.1";
      return local && /(?:^|[?&])mockEvents=1(?:&|$)/.test(String(location.search || ""));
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

  function uid() {
    if (mock) return "mock-officer";
    return A && A.user && A.user() ? A.user().id : null;
  }
  function db() { return A && A.client ? A.client() : null; }
  function signedIn() { return !!uid(); }

  function localIso(d) {
    var dt = d || new Date();
    return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  }

  function ratingToDifficulty(n) {
    var v = parseInt(n, 10);
    if (!isFinite(v)) return "";
    if (v <= 3) return "easy";
    if (v <= 6) return "moderate";
    if (v <= 8) return "difficult";
    return "extreme";
  }

  function emptyDraft(opts) {
    opts = opts || {};
    return {
      id: opts.id || null,
      club_id: opts.club_id || (officerClubs[0] && officerClubs[0].id) || "",
      title: "",
      event_date: localIso(),
      end_date: "",
      start_time: "08:00",
      placeQuery: "",
      place: null,
      meetQuery: "",
      meet: null,
      meeting_point: "",
      difficulty: "",
      trail_rating: null,
      min_tire_size: "",
      require_lockers: false,
      require_winch: false,
      capacity: "",
      description: "",
      gmrs_channel: "16",
      gmrs_privacy: "",
      ham_frequency: "",
      ham_repeater: "",
      visibility: opts.club_id || officerClubs.length ? "public" : "private",
      status: "published"
    };
  }

  /* ---------- mock store ---------- */
  function mockState() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignore */ }
    var seed = {
      clubs: [{ id: "mock-club", name: "Sierra Trail Club", map_color: "#2563eb", event_window_days: 90, status: "active" }],
      events: [],
      rsvps: {},
      vehicles: [{ id: "mock-veh", nickname: "Trail Rig", year: 2018, make: "Jeep", model: "Wrangler", tire_size: "35" }]
    };
    saveMock(seed);
    return seed;
  }
  function saveMock(s) {
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* ignore */ }
  }

  /* ---------- data ---------- */
  function loadOfficerClubs() {
    if (mock) {
      officerClubs = mockState().clubs;
      myVehicle = mockState().vehicles[0] || null;
      return Promise.resolve(officerClubs);
    }
    if (!signedIn() || !db()) {
      officerClubs = [];
      return Promise.resolve([]);
    }
    var id = uid();
    var master = ACC && ACC.isMaster && ACC.isMaster();
    var clubsP = master
      ? db().from("clubs").select("id, name, status, map_color, event_window_days").order("name")
      : db().from("club_members").select("club_id, role").eq("user_id", id).in("role", ["president", "sponsor"]).then(function (res) {
          if (res.error) throw res.error;
          var ids = (res.data || []).map(function (r) { return r.club_id; });
          if (!ids.length) return { data: [] };
          return db().from("clubs").select("id, name, status, map_color, event_window_days").in("id", ids).order("name");
        });
    return Promise.resolve(clubsP).then(function (res) {
      if (res.error) throw res.error;
      officerClubs = res.data || [];
      return db().from("user_vehicles").select("id, nickname, year, make, model, tire_size").eq("user_id", id).order("created_at", { ascending: false }).limit(1);
    }).then(function (res) {
      myVehicle = res && res.data && res.data[0] ? res.data[0] : null;
      return officerClubs;
    }).catch(function () {
      officerClubs = [];
      return [];
    });
  }

  function notifyOverlay() {
    try { window.dispatchEvent(new CustomEvent(CHANGED, { detail: { reason: "planner" } })); } catch (e) { /* ignore */ }
  }

  /* ---------- place search ---------- */
  function loadHiddenFalls() {
    if (hfCache) return Promise.resolve(hfCache);
    return fetch("data/hidden-falls-trails.json", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : { trails: [] }; })
      .then(function (j) {
        hfCache = (j && j.trails) || [];
        return hfCache;
      })
      .catch(function () { hfCache = []; return hfCache; });
  }

  function matches(hay, q) {
    var tokens = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    var h = String(hay || "").toLowerCase();
    for (var i = 0; i < tokens.length; i++) if (h.indexOf(tokens[i]) < 0) return false;
    return tokens.length > 0;
  }

  function placeHit(p) {
    return {
      key: p.key,
      kind: p.kind,
      name: p.name,
      state: p.state || "",
      nearest_town: p.nearest_town || "",
      lat: p.lat,
      lon: p.lon,
      trail_rating: p.trail_rating != null ? p.trail_rating : null,
      label: p.label || [p.name, p.nearest_town, p.state].filter(Boolean).join(" · ")
    };
  }

  function searchLocal(q) {
    var out = [];
    var jobs = [];
    if (window.TK_BOH && TK_BOH.loadAll) {
      jobs.push(TK_BOH.loadAll().then(function (list) {
        (list || []).forEach(function (t) {
          if (matches((t.name || "") + " " + (t.city || "") + " " + (t.state || ""), q)) {
            var rating = null;
            if (window.TK_TRAIL_DIFFICULTY && TK_TRAIL_DIFFICULTY.estimate) {
              var est = TK_TRAIL_DIFFICULTY.estimate(t);
              if (est && est.estimate) rating = est.estimate;
            }
            if (/rubicon/i.test(t.name)) rating = rating || 10;
            out.push(placeHit({
              key: t.id, kind: "boh", name: t.name, state: t.state, nearest_town: t.city,
              lat: t.lat, lon: t.lon, trail_rating: rating,
              label: t.name + " · Badge of Honor · " + [t.city, t.state].filter(Boolean).join(", ")
            }));
          }
        });
      }).catch(function () {}));
    }
    if (window.TK_OHV && TK_OHV.loadAll) {
      jobs.push(TK_OHV.loadAll().then(function (list) {
        (list || []).forEach(function (p) {
          if (out.length > 18) return;
          if (matches((p.name || "") + " " + (p.city || "") + " " + (p.region || "") + " " + (p.state || ""), q)) {
            out.push(placeHit({
              key: p.id, kind: p.ohvKind === "trail" ? "ohv_trail" : "ohv_park",
              name: p.name, state: p.state, nearest_town: p.city || p.region,
              lat: p.lat, lon: p.lon,
              label: p.name + " · OHV · " + [p.city || p.region, p.state].filter(Boolean).join(", ")
            }));
          }
        });
      }).catch(function () {}));
    }
    jobs.push(loadHiddenFalls().then(function (trails) {
      trails.forEach(function (t) {
        if (matches((t.name || "") + " hidden falls", q)) {
          out.push(placeHit({
            key: t.id, kind: "hidden_falls", name: t.name, state: "TX", nearest_town: "Marble Falls",
            lat: t.lat, lon: t.lon, trail_rating: t.estimate || null,
            label: t.name + " · Hidden Falls · TX"
          }));
        }
      });
    }));
    return Promise.all(jobs).then(function () { return out; });
  }

  function restGet(path) {
    if (!SUPA_URL || !SUPA_KEY) return Promise.resolve([]);
    return fetch(SUPA_URL + path, {
      headers: { apikey: SUPA_KEY, Authorization: "Bearer " + SUPA_KEY, Accept: "application/json" }
    }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
  }

  function searchRemote(q) {
    var enc = encodeURIComponent("*" + q.replace(/[%*,]/g, "") + "*");
    var outdoor = restGet("/rest/v1/outdoor_places?select=osm_type,osm_id,category,subtype,name,lat,lon,tags&name=ilike." + enc + "&limit=8");
    var custom = restGet("/rest/v1/custom_places?select=id,name,kind,lat,lon,category&published=eq.true&name=ilike." + enc + "&limit=6");
    return Promise.all([outdoor, custom]).then(function (pair) {
      var hits = [];
      (pair[0] || []).forEach(function (r) {
        var tags = r.tags || {};
        var st = String(tags.state || tags["addr:state"] || "").toUpperCase().slice(0, 2);
        var town = tags.city || tags["addr:city"] || tags.town || "";
        var kind = r.category === "camp" ? "campground" : (r.category === "ohv" ? "ohv_trail" : "outdoor");
        hits.push(placeHit({
          key: "osm:" + r.osm_type + ":" + r.osm_id,
          kind: kind,
          name: r.name,
          state: /^[A-Z]{2}$/.test(st) ? st : "",
          nearest_town: town,
          lat: r.lat, lon: r.lon,
          label: r.name + " · " + (r.subtype || r.category) + (town || st ? " · " + [town, st].filter(Boolean).join(", ") : "")
        }));
      });
      (pair[1] || []).forEach(function (r) {
        hits.push(placeHit({
          key: "custom:" + r.id,
          kind: "custom",
          name: r.name,
          lat: r.lat, lon: r.lon,
          label: r.name + " · Custom place"
        }));
      });
      return hits;
    });
  }

  function searchPlaces(q) {
    q = String(q || "").trim();
    if (q.length < 2) return Promise.resolve([]);
    return Promise.all([searchLocal(q), mock ? Promise.resolve([]) : searchRemote(q)]).then(function (pair) {
      var seen = {};
      var out = [];
      pair[0].concat(pair[1]).forEach(function (hit) {
        var k = (hit.kind || "") + ":" + (hit.key || hit.name);
        if (seen[k]) return;
        seen[k] = true;
        out.push(hit);
      });
      out.sort(function (a, b) {
        var ar = /rubicon/i.test(a.name) ? 0 : 1;
        var br = /rubicon/i.test(b.name) ? 0 : 1;
        if (ar !== br) return ar - br;
        return String(a.name).localeCompare(String(b.name));
      });
      return out.slice(0, 8);
    });
  }

  function fillRadio(place) {
    if (!place || !window.TK_RADIO || !TK_RADIO.findNearby) return Promise.resolve(null);
    return TK_RADIO.findNearby([{ lat: place.lat, lon: place.lon }]).then(function (items) {
      var ham = (items || []).filter(function (x) { return x && (x.subtype === "Ham repeater" || /repeater/i.test(x.subtype || "") || x.freq); })[0];
      return ham || (items && items[0]) || null;
    }).catch(function () { return null; });
  }

  /* ---------- sheet UI ---------- */
  function closeSheet() {
    if (scrim && scrim.parentNode) scrim.parentNode.removeChild(scrim);
    scrim = null;
    sheet = null;
  }

  function openSheet(title, kicker) {
    closeSheet();
    sheet = h("div", { class: "ep-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "ep-title" });
    scrim = h("div", { class: "ep-scrim", onclick: function (e) { if (e.target === scrim) closeSheet(); } }, [sheet]);
    document.body.appendChild(scrim);
    sheet.appendChild(h("div", { class: "ep-head" }, [
      h("div", {}, [
        kicker ? h("div", { class: "ep-kicker", text: kicker }) : null,
        h("h2", { id: "ep-title", text: title })
      ]),
      h("button", { type: "button", class: "ep-x", "aria-label": "Close", text: "\u00d7", onclick: closeSheet })
    ]));
    return sheet;
  }

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg || "";
    el.className = "ep-status" + (kind ? " " + kind : "");
  }

  function paintPlaceHits(listEl, hits, onPick) {
    listEl.textContent = "";
    if (!hits.length) {
      listEl.appendChild(h("p", { class: "ep-hint", text: "No matching trails or parks yet. Keep typing a trail, park, or campground name." }));
      return;
    }
    hits.forEach(function (hit) {
      listEl.appendChild(h("button", {
        type: "button",
        class: "ep-hit",
        onclick: function () { onPick(hit); }
      }, [
        h("strong", { text: hit.name }),
        h("span", { text: hit.label })
      ]));
    });
  }

  function bindSearch(input, listEl, onPick) {
    input.addEventListener("input", function () {
      clearTimeout(searchTimer);
      var q = input.value;
      searchTimer = setTimeout(function () {
        if (String(q).trim().length < 2) { listEl.textContent = ""; return; }
        listEl.textContent = "";
        listEl.appendChild(h("p", { class: "ep-hint", text: "Searching trails, parks, and campgrounds…" }));
        searchPlaces(q).then(function (hits) { paintPlaceHits(listEl, hits, onPick); });
      }, 160);
    });
  }

  function openPlanner(opts) {
    opts = opts || {};
    if (!signedIn()) {
      if (ACC && ACC.open) ACC.open();
      return;
    }
    loadOfficerClubs().then(function () {
      draft = emptyDraft(opts);
      if (opts.event) draftFromEvent(opts.event);
      if (!officerClubs.length) {
        draft.club_id = "";
        draft.visibility = "private";
      }
      paintPlanner();
    });
  }

  function draftFromEvent(ev) {
    draft.id = ev.id;
    draft.club_id = ev.club_id || "";
    draft.title = ev.title || "";
    draft.event_date = ev.event_date || "";
    draft.end_date = ev.end_date || "";
    draft.start_time = ev.start_time ? String(ev.start_time).slice(0, 5) : "";
    draft.meeting_point = ev.meeting_point || "";
    draft.difficulty = ev.difficulty || "";
    draft.trail_rating = ev.trail_rating || null;
    draft.min_tire_size = ev.min_tire_size || "";
    draft.require_lockers = !!ev.require_lockers;
    draft.require_winch = !!ev.require_winch;
    draft.capacity = ev.capacity != null ? String(ev.capacity) : "";
    draft.description = ev.description || "";
    draft.gmrs_channel = ev.gmrs_channel || "";
    draft.gmrs_privacy = ev.gmrs_privacy || "";
    draft.ham_frequency = ev.ham_frequency || "";
    draft.ham_repeater = ev.ham_repeater || "";
    draft.visibility = ev.visibility || (ev.club_id ? "public" : "private");
    draft.status = ev.status || "published";
    if (ev.lat != null && ev.lon != null) {
      draft.place = {
        key: ev.place_key, kind: ev.place_kind, name: ev.place_name || ev.destination || ev.trail,
        state: ev.state, nearest_town: ev.nearest_town, lat: Number(ev.lat), lon: Number(ev.lon),
        trail_rating: ev.trail_rating, label: ev.place_name || ev.destination
      };
    }
  }

  function paintPlanner() {
    var root = openSheet(draft.id ? "Edit event" : "Plan an event", draft.club_id ? "Club run" : "Private group event");
    var status = h("p", { class: "ep-status", role: "status" });

    var titleIn = h("input", { type: "text", id: "ep-title-in", maxlength: "100", value: draft.title, placeholder: "Rubicon trip" });
    var clubSel = null;
    if (officerClubs.length) {
      clubSel = h("select", { id: "ep-club" }, [
        h("option", { value: "", text: "Private group (invite link only)" })
      ].concat(officerClubs.map(function (c) {
        return h("option", { value: c.id, text: c.name, selected: draft.club_id === c.id });
      })));
      clubSel.value = draft.club_id || "";
    }

    var placeIn = h("input", { type: "search", id: "ep-place", value: draft.placeQuery || (draft.place && draft.place.name) || "", placeholder: "Start typing a trail or park, e.g. Rubicon", autocomplete: "off" });
    var placeHits = h("div", { class: "ep-hits", id: "ep-place-hits" });
    var placePicked = h("div", { class: "ep-picked", id: "ep-place-picked", hidden: !draft.place });
    function paintPicked() {
      placePicked.textContent = "";
      if (!draft.place) { placePicked.hidden = true; return; }
      placePicked.hidden = false;
      var bits = [draft.place.state, draft.place.nearest_town, draft.place.lat.toFixed(4) + ", " + draft.place.lon.toFixed(4)];
      if (draft.trail_rating) bits.push("Trail rating " + draft.trail_rating + "/10");
      placePicked.appendChild(h("b", { text: draft.place.name }));
      placePicked.appendChild(h("span", { text: bits.filter(Boolean).join(" · ") }));
    }
    paintPicked();
    bindSearch(placeIn, placeHits, function (hit) {
      draft.place = hit;
      draft.placeQuery = hit.name;
      placeIn.value = hit.name;
      placeHits.textContent = "";
      if (!draft.title) { draft.title = hit.name + " trip"; titleIn.value = draft.title; }
      if (hit.trail_rating) {
        draft.trail_rating = hit.trail_rating;
        draft.difficulty = ratingToDifficulty(hit.trail_rating);
        diffSel.value = draft.difficulty;
      }
      paintPicked();
      fillRadio(hit).then(function (ham) {
        if (!ham || !draft) return;
        if (!draft.ham_frequency && ham.freq) {
          draft.ham_frequency = String(ham.freq);
          hamFreq.value = draft.ham_frequency;
        }
        if (!draft.ham_repeater && ham.name) {
          draft.ham_repeater = ham.name;
          hamRep.value = draft.ham_repeater;
        }
      });
    });

    var startIn = h("input", { type: "date", id: "ep-start", value: draft.event_date });
    var endIn = h("input", { type: "date", id: "ep-end", value: draft.end_date });
    var timeIn = h("input", { type: "time", id: "ep-time", value: draft.start_time });
    var meetIn = h("input", { type: "search", id: "ep-meet", value: draft.meeting_point, placeholder: "Optional meeting point or trailhead" });
    var meetHits = h("div", { class: "ep-hits", id: "ep-meet-hits" });
    bindSearch(meetIn, meetHits, function (hit) {
      draft.meet = hit;
      draft.meeting_point = hit.name + (hit.nearest_town ? " · " + hit.nearest_town : "");
      meetIn.value = draft.meeting_point;
      meetHits.textContent = "";
    });

    var diffSel = h("select", { id: "ep-diff" }, DIFFICULTIES.map(function (d) {
      return h("option", { value: d.id, text: d.label, selected: draft.difficulty === d.id });
    }));
    var tireIn = h("input", { type: "text", id: "ep-tire", maxlength: "40", value: draft.min_tire_size, placeholder: "35" });
    var lockIn = h("input", { type: "checkbox", id: "ep-lock" });
    lockIn.checked = !!draft.require_lockers;
    var winchIn = h("input", { type: "checkbox", id: "ep-winch" });
    winchIn.checked = !!draft.require_winch;
    var capIn = h("input", { type: "number", id: "ep-cap", min: "1", max: "500", value: draft.capacity, placeholder: "No limit" });
    var descIn = h("textarea", { id: "ep-desc", maxlength: "2000", placeholder: "Staging notes, required gear, and what to expect." });
    descIn.value = draft.description || "";
    var gmrsSel = h("select", { id: "ep-gmrs" }, GMRS.map(function (ch) {
      return h("option", { value: ch, text: ch ? "Channel " + ch : "No GMRS channel", selected: draft.gmrs_channel === ch });
    }));
    var privIn = h("input", { type: "text", id: "ep-priv", maxlength: "20", value: draft.gmrs_privacy, placeholder: "Privacy code, e.g. 22" });
    var hamFreq = h("input", { type: "text", id: "ep-ham", maxlength: "40", value: draft.ham_frequency, placeholder: "146.520" });
    var hamRep = h("input", { type: "text", id: "ep-rep", maxlength: "80", value: draft.ham_repeater, placeholder: "Nearby repeater name" });
    var visSel = h("select", { id: "ep-vis" }, [
      h("option", { value: "public", text: "Public — anyone can see it on the map" }),
      h("option", { value: "club", text: "Club members only" }),
      h("option", { value: "private", text: "Private link — invite only" })
    ]);
    visSel.value = draft.visibility;
    if (!officerClubs.length) visSel.value = "private";

    function sync() {
      draft.title = titleIn.value;
      draft.event_date = startIn.value;
      draft.end_date = endIn.value;
      draft.start_time = timeIn.value;
      draft.meeting_point = meetIn.value;
      draft.difficulty = diffSel.value;
      draft.min_tire_size = tireIn.value;
      draft.require_lockers = lockIn.checked;
      draft.require_winch = winchIn.checked;
      draft.capacity = capIn.value;
      draft.description = descIn.value;
      draft.gmrs_channel = gmrsSel.value;
      draft.gmrs_privacy = privIn.value;
      draft.ham_frequency = hamFreq.value;
      draft.ham_repeater = hamRep.value;
      draft.visibility = visSel.value;
      if (clubSel) draft.club_id = clubSel.value;
      if (!draft.club_id) draft.visibility = "private";
    }

    var saveBtn = h("button", { type: "button", class: "btn gold", id: "ep-save", text: draft.id ? "Save changes" : "Create event", onclick: function () {
      sync();
      saveEvent(status, saveBtn);
    } });

    if (clubSel) {
      root.appendChild(h("label", { for: "ep-club", text: "Who is this for?" }));
      root.appendChild(clubSel);
      clubSel.addEventListener("change", function () {
        draft.club_id = clubSel.value;
        if (!draft.club_id) { visSel.value = "private"; visSel.disabled = true; }
        else visSel.disabled = false;
      });
    } else {
      root.appendChild(h("p", { class: "ep-hint", text: "This stays private. Share the invite link with your group." }));
      visSel.disabled = true;
    }

    root.appendChild(h("label", { for: "ep-title-in", text: "Event title" }));
    root.appendChild(titleIn);
    root.appendChild(h("label", { for: "ep-place", text: "Place" }));
    root.appendChild(placeIn);
    root.appendChild(placeHits);
    root.appendChild(placePicked);
    root.appendChild(h("p", { class: "ep-hint", text: "Pick a trail, OHV park, Badge of Honor trail, Hidden Falls trail, campground, or custom pin. Name, state, map pin, and nearest town fill in automatically." }));
    root.appendChild(h("div", { class: "ep-grid" }, [
      h("div", {}, [h("label", { for: "ep-start", text: "Start date" }), startIn]),
      h("div", {}, [h("label", { for: "ep-time", text: "Start time" }), timeIn])
    ]));
    root.appendChild(h("label", { for: "ep-end", text: "End date (optional, for multi-day trips)" }));
    root.appendChild(endIn);
    root.appendChild(h("label", { for: "ep-meet", text: "Meeting point (optional)" }));
    root.appendChild(meetIn);
    root.appendChild(meetHits);
    root.appendChild(h("div", { class: "ep-grid" }, [
      h("div", {}, [h("label", { for: "ep-diff", text: "Difficulty" }), diffSel]),
      h("div", {}, [h("label", { for: "ep-tire", text: "Min tire size" }), tireIn])
    ]));
    root.appendChild(h("label", { class: "ep-check", for: "ep-lock" }, [lockIn, "Lockers required"]));
    root.appendChild(h("label", { class: "ep-check", for: "ep-winch" }, [winchIn, "Winch required"]));
    root.appendChild(h("label", { for: "ep-cap", text: "Spots / capacity" }));
    root.appendChild(capIn);
    root.appendChild(h("label", { for: "ep-desc", text: "Description" }));
    root.appendChild(descIn);
    root.appendChild(h("label", { for: "ep-gmrs", text: "Trail radio — GMRS" }));
    root.appendChild(h("div", { class: "ep-grid" }, [gmrsSel, privIn]));
    root.appendChild(h("label", { for: "ep-ham", text: "Ham frequency / repeater" }));
    root.appendChild(h("div", { class: "ep-grid" }, [hamFreq, hamRep]));
    root.appendChild(h("label", { for: "ep-vis", text: "Visibility" }));
    root.appendChild(visSel);
    root.appendChild(h("div", { class: "ep-actions" }, [
      saveBtn,
      h("button", { type: "button", class: "btn alt", text: "Cancel", onclick: closeSheet })
    ]));
    root.appendChild(status);
    setTimeout(function () { placeIn.focus(); }, 30);
  }

  function payloadFromDraft() {
    var p = draft.place || {};
    var cap = parseInt(draft.capacity, 10);
    return {
      club_id: draft.club_id || null,
      title: String(draft.title || "").trim(),
      event_date: draft.event_date,
      end_date: draft.end_date || null,
      start_time: draft.start_time || null,
      meeting_point: String(draft.meeting_point || "").trim() || null,
      destination: p.name || null,
      trail: p.name || null,
      difficulty: draft.difficulty || null,
      description: String(draft.description || "").trim() || null,
      status: "published",
      lat: p.lat != null ? p.lat : null,
      lon: p.lon != null ? p.lon : null,
      state: p.state || null,
      place_key: p.key || null,
      visibility: draft.club_id ? (draft.visibility || "public") : "private",
      capacity: isFinite(cap) ? cap : null,
      nearest_town: p.nearest_town || null,
      place_kind: p.kind || null,
      place_name: p.name || null,
      meet_lat: draft.meet ? draft.meet.lat : null,
      meet_lon: draft.meet ? draft.meet.lon : null,
      meet_place_key: draft.meet ? draft.meet.key : null,
      min_tire_size: String(draft.min_tire_size || "").trim() || null,
      require_lockers: !!draft.require_lockers,
      require_winch: !!draft.require_winch,
      trail_rating: draft.trail_rating || null,
      gmrs_channel: draft.gmrs_channel || null,
      gmrs_privacy: String(draft.gmrs_privacy || "").trim() || null,
      ham_frequency: String(draft.ham_frequency || "").trim() || null,
      ham_repeater: String(draft.ham_repeater || "").trim() || null
    };
  }

  function saveEvent(status, saveBtn) {
    var payload = payloadFromDraft();
    if (!payload.title) { setStatus(status, "Enter an event title.", "err"); return; }
    if (!payload.event_date) { setStatus(status, "Pick a start date.", "err"); return; }
    if (payload.end_date && payload.end_date < payload.event_date) { setStatus(status, "End date must be on or after the start date.", "err"); return; }
    if (payload.lat == null || payload.lon == null) { setStatus(status, "Pick a place from the search list so the map pin can be set.", "err"); return; }
    saveBtn.disabled = true;
    setStatus(status, "Saving event…");

    if (mock) {
      var s = mockState();
      var id = draft.id || ("mock-ev-" + Date.now());
      var row = Object.assign({ id: id, created_by: uid(), rsvp_count: 0, is_sample: false }, payload);
      s.events = s.events.filter(function (e) { return e.id !== id; }).concat([row]);
      if (payload.visibility === "private") s.tokens = s.tokens || {}, s.tokens[id] = s.tokens[id] || "mocktokenmocktoken";
      saveMock(s);
      notifyOverlay();
      injectMockOverlay();
      closeSheet();
      openEventPopup(row);
      if (ACC && ACC.refresh) ACC.refresh();
      return;
    }

    var req = draft.id
      ? db().from("club_activities").update(payload).eq("id", draft.id).select("*").single()
      : db().from("club_activities").insert(Object.assign({ created_by: uid(), is_sample: false }, payload)).select("*").single();
    req.then(function (res) {
      if (res.error) throw res.error;
      notifyOverlay();
      closeSheet();
      if (ACC && ACC.refresh) ACC.refresh();
      openEventPopup(res.data);
    }).catch(function (err) {
      saveBtn.disabled = false;
      var msg = (err && err.message) || "Could not save the event.";
      if (/visibility|capacity|place_kind|column/i.test(msg)) {
        msg = "The event planner needs supabase/event_planner.sql applied first. " + msg;
      }
      setStatus(status, msg, "err");
    });
  }

  /* ---------- popup extras: RSVP, calendar, share ---------- */
  function icsDate(dateStr, timeStr) {
    var d = String(dateStr || "").replace(/-/g, "");
    if (!timeStr) return d;
    var t = String(timeStr).slice(0, 5).replace(":", "") + "00";
    return d + "T" + t;
  }

  function downloadIcs(ev) {
    var start = icsDate(ev.event_date || ev.eventDate, ev.start_time || ev.startTime);
    var endDay = ev.end_date || ev.endDate || ev.event_date || ev.eventDate;
    var end = icsDate(endDay, ev.start_time || ev.startTime);
    var title = ev.title || ev.name || "TK Adventure event";
    var loc = [ev.place_name || ev.destination, ev.nearest_town, ev.state].filter(Boolean).join(", ");
    var desc = ev.description || "";
    var ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//TK Adventure Co.//Event Planner//EN",
      "BEGIN:VEVENT",
      "UID:" + (ev.id || ev.eventId || Date.now()) + "@tkadventureco.com",
      "DTSTAMP:" + icsDate(localIso(), "00:00"),
      "DTSTART:" + start,
      "DTEND:" + end,
      "SUMMARY:" + title.replace(/\n/g, " "),
      loc ? "LOCATION:" + loc.replace(/\n/g, " ") : "",
      desc ? "DESCRIPTION:" + desc.replace(/\n/g, "\\n") : "",
      "END:VEVENT",
      "END:VCALENDAR"
    ].filter(Boolean).join("\r\n");
    var blob = new Blob([ics], { type: "text/calendar" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (title.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") || "event") + ".ics";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function shareUrl(ev, token) {
    var url = new URL(location.href);
    url.searchParams.set("event", ev.id || ev.eventId);
    if (token) url.searchParams.set("k", token);
    else url.searchParams.delete("k");
    url.searchParams.delete("mockEvents");
    if (mock) url.searchParams.set("mockEvents", "1");
    return url.toString();
  }

  function eventIdOf(item) {
    return item && (item.eventId || item.id && String(item.id).replace(/^club-event:/, ""));
  }

  function loadEventRow(id, token) {
    if (mock) {
      var s = mockState();
      var row = (s.events || []).filter(function (e) { return e.id === id; })[0];
      return Promise.resolve(row || null);
    }
    if (token) {
      return db() ? db().rpc("event_by_share_token", { p_event: id, p_token: token }).then(function (res) {
        if (res.error) throw res.error;
        return (res.data && res.data[0]) || null;
      }) : restGet("/rest/v1/rpc/event_by_share_token").then(function () { return null; });
    }
    var client = db();
    if (client && signedIn()) {
      return client.from("club_activities").select("*").eq("id", id).maybeSingle().then(function (res) {
        if (res.error) throw res.error;
        return res.data;
      });
    }
    return restGet("/rest/v1/club_activities?id=eq." + encodeURIComponent(id) + "&select=*").then(function (rows) {
      return rows && rows[0] ? rows[0] : null;
    });
  }

  function myRsvp(eventId) {
    if (mock) {
      var s = mockState();
      return Promise.resolve(!!(s.rsvps[eventId] && s.rsvps[eventId][uid()]));
    }
    if (!signedIn() || !db()) return Promise.resolve(false);
    return db().from("club_event_rsvps").select("event_id").eq("event_id", eventId).eq("user_id", uid()).maybeSingle()
      .then(function (res) { return !!(res.data); })
      .catch(function () { return false; });
  }

  function enhanceClubPopup(item) {
    var body = document.querySelector(".im-body-club");
    if (!body || body.querySelector(".ep-pop")) return;
    var id = eventIdOf(item);
    if (!id) return;
    var box = h("div", { class: "ep-pop", id: "ep-pop" });
    body.appendChild(box);
    box.appendChild(h("p", { class: "ep-hint", text: "Loading RSVP…" }));

    Promise.all([loadEventRow(id, item.shareToken), myRsvp(id)]).then(function (pair) {
      var ev = pair[0] || item;
      var joined = pair[1];
      paintPopupExtras(box, ev, item, joined);
    }).catch(function () {
      paintPopupExtras(box, item, item, false);
    });
  }

  function paintPopupExtras(box, ev, item, joined) {
    box.textContent = "";
    var count = Number(ev.rsvp_count != null ? ev.rsvp_count : (item.rsvpCount || 0)) || 0;
    var cap = ev.capacity != null ? ev.capacity : item.capacity;
    var countText = cap ? (count + " of " + cap + " spots filled") : (count + (count === 1 ? " person going" : " people going"));
    box.appendChild(h("p", { class: "ep-pop-count", id: "ep-rsvp-count", text: countText }));

    var radioBits = [];
    if (ev.gmrs_channel || item.gmrsChannel) radioBits.push("GMRS " + (ev.gmrs_channel || item.gmrsChannel) + ((ev.gmrs_privacy || item.gmrsPrivacy) ? " / privacy " + (ev.gmrs_privacy || item.gmrsPrivacy) : ""));
    if (ev.ham_frequency || item.hamFrequency) radioBits.push("Ham " + (ev.ham_frequency || item.hamFrequency) + ((ev.ham_repeater || item.hamRepeater) ? " · " + (ev.ham_repeater || item.hamRepeater) : ""));
    if (radioBits.length) box.appendChild(h("p", { class: "ep-radio", text: radioBits.join(" · ") }));

    var req = [];
    if (ev.min_tire_size) req.push(ev.min_tire_size + "\" tires");
    if (ev.require_lockers) req.push("lockers");
    if (ev.require_winch) req.push("winch");
    if (req.length) box.appendChild(h("p", { class: "ep-hint", text: "Rig needs: " + req.join(", ") }));

    var status = h("p", { class: "ep-status", role: "status" });
    var rsvpBtn = h("button", {
      type: "button",
      class: "btn gold sm",
      id: "ep-rsvp-btn",
      text: joined ? "Leave event" : "Join event",
      onclick: function () {
        if (!signedIn()) { if (ACC && ACC.open) ACC.open(); return; }
        rsvpBtn.disabled = true;
        toggleRsvp(ev, item, !joined).then(function (res) {
          paintPopupExtras(box, Object.assign({}, ev, { rsvp_count: res.rsvp_count, capacity: res.capacity }), item, res.joined);
        }).catch(function (err) {
          rsvpBtn.disabled = false;
          setStatus(status, (err && err.message) || "Could not update RSVP.", "err");
        });
      }
    });

    var actions = h("div", { class: "ep-actions" }, [
      rsvpBtn,
      h("button", { type: "button", class: "btn alt sm", id: "ep-cal-btn", text: "Add to calendar", onclick: function () { downloadIcs(ev.id ? ev : item); } }),
      h("button", { type: "button", class: "btn alt sm", id: "ep-share-btn", text: "Copy share link", onclick: function () {
        var tokenP = Promise.resolve(item.shareToken || "");
        if (!mock && (ev.visibility === "private" || item.visibility === "private") && db() && signedIn()) {
          tokenP = db().rpc("event_share_token", { p_event: ev.id || eventIdOf(item) }).then(function (res) { return res.data || ""; });
        } else if (mock && (ev.visibility === "private")) {
          tokenP = Promise.resolve((mockState().tokens || {})[ev.id] || "mocktokenmocktoken");
        }
        tokenP.then(function (tok) {
          var url = shareUrl(ev.id ? ev : { id: eventIdOf(item) }, tok);
          if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(url).then(function () { setStatus(status, "Share link copied.", "ok"); });
          }
          setStatus(status, url, "ok");
        }).catch(function () {
          setStatus(status, shareUrl(ev.id ? ev : { id: eventIdOf(item) }), "ok");
        });
      } })
    ]);
    box.appendChild(actions);
    box.appendChild(status);

    var canManage = mock || (signedIn() && (ev.created_by === uid() || officerClubs.some(function (c) { return c.id === ev.club_id; }) || (ACC && ACC.isMaster && ACC.isMaster())));
    if (canManage) {
      var list = h("ul", { class: "ep-attendees", id: "ep-attendees" });
      box.appendChild(h("p", { class: "ep-hint", text: "Attendees" }));
      box.appendChild(list);
      loadAttendees(ev.id || eventIdOf(item)).then(function (rows) {
        list.textContent = "";
        if (!rows.length) list.appendChild(h("li", { text: "No RSVPs yet." }));
        rows.forEach(function (r) {
          list.appendChild(h("li", { text: r.display_name + (r.vehicle_label ? " · " + r.vehicle_label : "") }));
        });
      });
    }
  }

  function toggleRsvp(ev, item, join) {
    var id = ev.id || eventIdOf(item);
    if (mock) {
      var s = mockState();
      s.rsvps[id] = s.rsvps[id] || {};
      if (join) s.rsvps[id][uid()] = { display_name: "Tyler H.", vehicle_label: myVehicle ? ((myVehicle.nickname ? myVehicle.nickname + " · " : "") + myVehicle.year + " " + myVehicle.make + " " + myVehicle.model) : "" };
      else delete s.rsvps[id][uid()];
      var n = Object.keys(s.rsvps[id]).length;
      s.events = (s.events || []).map(function (e) { if (e.id === id) e.rsvp_count = n; return e; });
      saveMock(s);
      return Promise.resolve({ joined: join, rsvp_count: n, capacity: ev.capacity });
    }
    var token = item.shareToken || new URLSearchParams(location.search).get("k");
    var rpc = join
      ? db().rpc("event_rsvp_join", { p_event: id, p_vehicle: myVehicle ? myVehicle.id : null, p_token: token || null })
      : db().rpc("event_rsvp_leave", { p_event: id });
    return rpc.then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  function loadAttendees(id) {
    if (mock) {
      var bag = mockState().rsvps[id] || {};
      return Promise.resolve(Object.keys(bag).map(function (k) { return bag[k]; }));
    }
    if (!db()) return Promise.resolve([]);
    return db().rpc("event_attendees", { p_event: id }).then(function (res) {
      if (res.error) return [];
      return res.data || [];
    });
  }

  function rowToModalItem(ev, club) {
    club = club || {};
    var CE = window.TK_CLUB_EVENTS;
    return {
      id: "club-event:" + ev.id,
      eventId: ev.id,
      category: "club",
      isClubEvent: true,
      name: ev.title,
      clubId: ev.club_id || "",
      clubName: club.name || ev.club_name || (ev.club_id ? "Club" : "Group event"),
      clubColor: club.map_color || "#2563eb",
      clubInitials: CE && CE.clubInitials ? CE.clubInitials(club.name || "Group") : "TK",
      eventDate: ev.event_date,
      endDate: ev.end_date,
      dateText: CE && CE.formatDateRange ? CE.formatDateRange(ev.event_date, ev.end_date) : ev.event_date,
      startTime: ev.start_time,
      startTimeText: CE && CE.formatTime ? CE.formatTime(ev.start_time) : "",
      meetingPoint: ev.meeting_point,
      destination: ev.destination || ev.place_name,
      trail: ev.trail,
      difficulty: ev.difficulty,
      difficultyLabel: ev.difficulty ? ev.difficulty.charAt(0).toUpperCase() + ev.difficulty.slice(1) : "",
      description: ev.description,
      state: ev.state,
      lat: ev.lat,
      lon: ev.lon,
      visibility: ev.visibility,
      capacity: ev.capacity,
      rsvpCount: ev.rsvp_count,
      gmrsChannel: ev.gmrs_channel,
      gmrsPrivacy: ev.gmrs_privacy,
      hamFrequency: ev.ham_frequency,
      hamRepeater: ev.ham_repeater
    };
  }

  function openEventPopup(ev) {
    var club = officerClubs.filter(function (c) { return c.id === ev.club_id; })[0] || {};
    var item = rowToModalItem(ev, club);
    var map = window.TK_APP && TK_APP.map;
    if (map && ev.lat != null && ev.lon != null && map.flyTo) {
      map.flyTo({ center: [Number(ev.lon), Number(ev.lat)], zoom: Math.max(map.getZoom ? map.getZoom() : 8, 9) });
    }
    if (window.TK_ITEM_MODAL) TK_ITEM_MODAL.open(item);
  }

  function injectMockOverlay() {
    if (!mock || !window.TK_CLUB_EVENTS) return;
    var s = mockState();
    var today = localIso();
    var list = (s.events || []).filter(function (e) {
      return e.status === "published" && e.visibility === "public" && e.lat != null && (e.end_date || e.event_date) >= today;
    }).map(function (e) {
      return rowToModalItem(e, s.clubs[0]);
    });
    TK_CLUB_EVENTS.list = function () { return list.slice(); };
    try { window.dispatchEvent(new CustomEvent(CHANGED, { detail: { reason: "mock" } })); } catch (e) { /* ignore */ }
    if (window.TK_APP && TK_APP.refreshOverlays) TK_APP.refreshOverlays();
  }

  /* ---------- My events account section ---------- */
  function myEventsSection() {
    if (!signedIn() && !mock) return null;
    var wrap = h("section", { class: "acct-sec ep-my", id: "ep-my-events" }, [
      h("h3", { text: "My events" }),
      h("p", { class: "acct-hint", text: "Upcoming runs you are hosting or attending." })
    ]);
    var list = h("div", { class: "ep-my-list", id: "ep-my-list" });
    wrap.appendChild(h("div", { class: "ep-actions" }, [
      h("button", { type: "button", class: "btn sm", id: "ep-plan-btn", text: "Plan an event", onclick: function () {
        if (ACC && ACC.close) ACC.close();
        openPlanner({});
      } })
    ]));
    wrap.appendChild(list);
    fillMyList(list);
    return wrap;
  }

  function fillMyList(list) {
    list.textContent = "";
    list.appendChild(h("p", { class: "acct-hint", text: "Loading events…" }));
    loadMyEvents().then(function (rows) {
      list.textContent = "";
      if (!rows.length) {
        list.appendChild(h("p", { class: "acct-hint", text: "No upcoming events yet. Plan one to get started." }));
        return;
      }
      rows.forEach(function (ev) {
        var item = h("div", { class: "ep-my-item" }, [
          h("h4", { text: ev.title }),
          h("div", { class: "ep-my-meta", text: [ev.event_date, ev.place_name || ev.destination, ev.state, ev.my_role === "going" ? "Going" : "Hosting"].filter(Boolean).join(" · ") }),
          h("button", { type: "button", class: "btn alt sm", text: "Open", onclick: function () {
            if (ACC && ACC.close) ACC.close();
            openEventPopup(ev);
          } })
        ]);
        list.appendChild(item);
      });
    }).catch(function () {
      list.textContent = "";
      list.appendChild(h("p", { class: "acct-hint", text: "Events will show here after the planner database update is applied." }));
    });
  }

  function loadMyEvents() {
    if (mock) {
      var s = mockState();
      var going = s.rsvps || {};
      return Promise.resolve((s.events || []).map(function (e) {
        var mine = e.created_by === uid() || (going[e.id] && going[e.id][uid()]);
        if (!mine) return null;
        return Object.assign({ my_role: e.created_by === uid() ? "host" : "going" }, e);
      }).filter(Boolean));
    }
    if (!db()) return Promise.resolve([]);
    return db().rpc("my_events").then(function (res) {
      if (res.error) throw res.error;
      return res.data || [];
    });
  }

  function openMyEventsSheet() {
    var root = openSheet("My events", "Hosting and attending");
    var list = h("div", { class: "ep-my-list", id: "ep-my-list" });
    root.appendChild(h("div", { class: "ep-actions" }, [
      h("button", { type: "button", class: "btn sm", id: "ep-plan-btn", text: "Plan an event", onclick: function () { openPlanner({}); } })
    ]));
    root.appendChild(list);
    fillMyList(list);
  }

  /* ---------- map launch button ---------- */
  function mountLaunch() {
    if (document.getElementById("ep-launch")) return;
    var host = document.querySelector(".map-stage") || document.body;
    var bar = h("div", { class: "ep-launch", id: "ep-launch" }, [
      h("button", { type: "button", class: "btn gold sm", id: "ep-launch-plan", text: "Plan an event", onclick: function () { openPlanner({}); } })
    ]);
    host.appendChild(bar);
  }

  function hookModal() {
    if (!window.TK_ITEM_MODAL || TK_ITEM_MODAL.__epHooked) return;
    var orig = TK_ITEM_MODAL.open;
    TK_ITEM_MODAL.open = function (item, opts) {
      orig.call(TK_ITEM_MODAL, item, opts);
      if (item && (item.category === "club" || item.isClubEvent)) {
        setTimeout(function () { enhanceClubPopup(item); }, 0);
      }
    };
    TK_ITEM_MODAL.__epHooked = true;
  }

  function handleDeepLink() {
    var params = new URLSearchParams(location.search);
    var id = params.get("event");
    var token = params.get("k");
    if (params.get("planEvent") === "1") openPlanner({});
    if (params.get("myEvents") === "1") openMyEventsSheet();
    if (!id) return;
    loadEventRow(id, token).then(function (row) {
      if (!row) return;
      if (token) row.shareToken = token;
      openEventPopup(row);
    }).catch(function () {});
  }

  function boot() {
    hookModal();
    mountLaunch();
    loadOfficerClubs().then(function () {
      if (mock) injectMockOverlay();
      handleDeepLink();
    });
    if (ACC && ACC.registerSection) ACC.registerSection(myEventsSection);
    if (A && A.onChange) A.onChange(function () { loadOfficerClubs(); });
  }

  window.TK_EVENT_PLANNER = {
    openCreate: openPlanner,
    openMyEvents: openMyEventsSheet,
    searchPlaces: searchPlaces,
    mock: mock
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
