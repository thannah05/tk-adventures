/* TK Adventure Co. V2 Phase 6: Master Admin panel.
   Registers a "Master Admin" section inside the Account panel, strictly for the master
   account (TT_ACCOUNT.isMaster()). Hidden for signed-out visitors, Research (individual)
   accounts and Club accounts. Three tabs:
     Accounts - all accounts, search, role dropdown + Save (public.tk_set_account_type)
     Clubs    - all clubs by status, Approve / Suspend (public.tk_admin_set_club_status),
                Remove Logo (public.tk_admin_clear_club_logo + club-logos storage cleanup)
     Events   - all club events, Publish / Unpublish (public.tk_admin_set_activity_status),
                Delete with inline confirmation (public.tk_admin_delete_activity)
     Places   - add, edit, publish, and delete master-curated map pins,
                and review user-submitted pin suggestions
   Club and event moderation dispatches "tk:club-events-changed" so the Club Events map
   overlay refreshes immediately. Every RPC re-checks master on the server. */
(function () {
  "use strict";
  var A = window.TT_AUTH;
  var ACC = window.TT_ACCOUNT;
  if (!A || !A.enabled() || !ACC || !ACC.registerSection) return;

  var h = ACC.h;
  var db = ACC.db;
  var uid = ACC.uid;
  var CHANGED_EVENT = "tk:club-events-changed";
  var CFG = window.TT_CONFIG || {};
  var SUPA_URL = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");

  var ROLE_LABELS = { individual: "Research", club: "Club", master: "Master" };
  var CLUB_STATUS_LABELS = { pending: "Pending", active: "Active", suspended: "Suspended" };
  var TABS = [
    { id: "accounts", label: "Accounts" },
    { id: "clubs", label: "Clubs" },
    { id: "events", label: "Events" },
    { id: "places", label: "Places" }
  ];
  var PLACE_KINDS = [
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
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var state = {
    ownerId: null,
    tab: "accounts",
    accounts: [], accountsLoaded: false, accountsLoading: false, accountsError: "",
    accountQuery: "",
    roleDrafts: {},
    clubs: [], clubsLoaded: false, clubsLoading: false, clubsError: "",
    clubFilter: "all",
    events: [], eventsLoaded: false, eventsLoading: false, eventsError: "",
    eventFilter: "all",
    places: [], placesLoaded: false, placesLoading: false, placesError: "",
    suggestions: [], suggestionsLoaded: false, suggestionsLoading: false, suggestionsError: "",
    suggestionEdit: null,
    rejectDrafts: {},
    miniMaps: {},
    placeDraft: null,
    confirmDeleteId: null,
    busy: {},
    messages: {}
  };
  var rootEl = null;
  var paintTries = 0;

  function isMaster() { return !!(ACC.isMaster && ACC.isMaster()); }

  function resetFor(id) {
    if (state.ownerId === id) return;
    state.ownerId = id;
    state.tab = "accounts";
    state.accounts = []; state.accountsLoaded = false; state.accountsError = "";
    state.accountQuery = ""; state.roleDrafts = {};
    state.clubs = []; state.clubsLoaded = false; state.clubsError = "";
    state.clubFilter = "all";
    state.events = []; state.eventsLoaded = false; state.eventsError = "";
    state.eventFilter = "all";
    state.places = []; state.placesLoaded = false; state.placesError = "";
    state.suggestions = []; state.suggestionsLoaded = false; state.suggestionsError = "";
    state.suggestionEdit = null;
    state.rejectDrafts = {};
    destroyMiniMaps();
    state.placeDraft = null;
    state.confirmDeleteId = null;
    state.busy = {}; state.messages = {};
  }

  function notifyMap(reason) {
    try { window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { reason: "master-admin:" + (reason || "") } })); } catch (e) { /* ignore */ }
  }

  function rpcError(e) {
    var m = (e && e.message) ? String(e.message) : "";
    if (/last master/i.test(m)) return "You can't demote the last master account. Make another account Master first.";
    if (/forbidden|master account required|only the master/i.test(m)) return "Only the master account can do that.";
    if (ACC.errMsg) return ACC.errMsg(e);
    return m || "Something went wrong. Try again.";
  }

  function fmtDate(v) {
    if (!v) return "";
    var d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return MONTHS[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear();
  }
  function fmtIsoDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
    if (!m) return "";
    return MONTHS[+m[2] - 1] + " " + (+m[3]) + ", " + m[1];
  }
  function fmtRange(a, b) {
    var s = fmtIsoDay(a), e = fmtIsoDay(b);
    if (!s) return "";
    if (!e || String(a).slice(0, 10) === String(b).slice(0, 10)) return s;
    return s + " \u2013 " + e;
  }
  function safeColor(c) { return /^#[0-9a-fA-F]{6}$/.test(String(c || "")) ? String(c) : "#2563eb"; }
  function initials(name) {
    var words = String(name || "").trim().split(/\s+/).filter(function (w) { return /[a-z0-9]/i.test(w) && !/^(the|of|and|&|a)$/i.test(w); });
    if (!words.length) return "TK";
    if (words.length === 1) return (words[0].replace(/[^a-z0-9]/gi, "").slice(0, 2) || "TK").toUpperCase();
    return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
  }
  function logoUrl(path) {
    var p = String(path || "").trim();
    if (!p || !SUPA_URL) return "";
    if (/^(https?:\/\/|data:image\/)/i.test(p)) return p;
    return SUPA_URL + "/storage/v1/object/public/club-logos/" + p.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  }
  function plural(n, one, many) { n = Number(n) || 0; return n + " " + (n === 1 ? one : many); }

  /* ---------- data loading ---------- */
  function loadAccounts(force) {
    if (state.accountsLoading || (state.accountsLoaded && !force)) return Promise.resolve();
    state.accountsLoading = true; state.accountsError = "";
    return db().rpc("tk_admin_list_accounts").then(function (res) {
      if (res.error) throw res.error;
      state.accounts = res.data || [];
      state.accountsLoaded = true;
    }).catch(function (e) {
      state.accountsError = rpcError(e);
    }).then(function () { state.accountsLoading = false; paint(); });
  }
  function loadClubs(force) {
    if (state.clubsLoading || (state.clubsLoaded && !force)) return Promise.resolve();
    state.clubsLoading = true; state.clubsError = "";
    return db().rpc("tk_admin_list_clubs").then(function (res) {
      if (res.error) throw res.error;
      state.clubs = res.data || [];
      state.clubsLoaded = true;
    }).catch(function (e) {
      state.clubsError = rpcError(e);
    }).then(function () { state.clubsLoading = false; paint(); });
  }
  function loadEvents(force) {
    if (state.eventsLoading || (state.eventsLoaded && !force)) return Promise.resolve();
    state.eventsLoading = true; state.eventsError = "";
    return db().rpc("tk_admin_list_activities").then(function (res) {
      if (res.error) throw res.error;
      state.events = res.data || [];
      state.eventsLoaded = true;
    }).catch(function (e) {
      state.eventsError = rpcError(e);
    }).then(function () { state.eventsLoading = false; paint(); });
  }
  function loadPlaces(force) {
    if (state.placesLoading || (state.placesLoaded && !force)) return Promise.resolve();
    state.placesLoading = true; state.placesError = "";
    return db().from("custom_places").select("*").order("created_at", { ascending: false }).then(function (res) {
      if (res.error) throw res.error;
      state.places = res.data || [];
      state.placesLoaded = true;
    }).catch(function (e) {
      state.placesError = rpcError(e);
    }).then(function () { state.placesLoading = false; paint(); });
  }
  function loadSuggestions(force) {
    if (state.suggestionsLoading || (state.suggestionsLoaded && !force)) return Promise.resolve();
    state.suggestionsLoading = true; state.suggestionsError = "";
    return db().from("place_suggestions").select("*").order("created_at", { ascending: false }).then(function (res) {
      if (res.error) throw res.error;
      state.suggestions = res.data || [];
      state.suggestionsLoaded = true;
    }).catch(function (e) {
      state.suggestionsError = rpcError(e);
    }).then(function () { state.suggestionsLoading = false; paint(); });
  }
  function pendingSuggestions() {
    return (state.suggestions || []).filter(function (s) { return s.status === "pending"; });
  }
  function loadTab(tab, force) {
    if (tab === "accounts") return loadAccounts(force);
    if (tab === "clubs") return loadClubs(force);
    if (tab === "places") {
      return Promise.all([loadPlaces(force), loadSuggestions(force)]);
    }
    return loadEvents(force);
  }
  function notifyPlaces() {
    try { window.dispatchEvent(new CustomEvent("tk:custom-places-changed")); } catch (e) { /* ignore */ }
  }
  function emptyPlaceDraft() {
    return { id: null, name: "", kind: "campground", lat: "", lon: "", description: "", url: "", published: true };
  }
  function startMapPick() {
    var APP = window.TK_APP;
    if (!APP || !APP.map) return;
    if (ACC.close) ACC.close();
    var hint = document.getElementById("drop-hint");
    var hintText = document.getElementById("drop-hint-text");
    if (hint) hint.hidden = false;
    if (hintText) hintText.textContent = "Click the map to set this place’s coordinates · Esc to cancel";
    APP.map.getContainer().classList.add("drop-cursor");
    function finish(latlng) {
      APP.map.off("click", onClick);
      document.removeEventListener("keydown", onEsc);
      if (hint) hint.hidden = true;
      APP.map.getContainer().classList.remove("drop-cursor");
      if (latlng) {
        state.placeDraft = state.placeDraft || emptyPlaceDraft();
        state.placeDraft.lat = Number(latlng.lat).toFixed(6);
        state.placeDraft.lon = Number(latlng.lng).toFixed(6);
      }
      if (ACC.open) ACC.open();
      state.tab = "places";
    }
    function onClick(e) {
      var ll = e && (e.lngLat || e.latlng);
      if (ll) finish(ll);
    }
    function onEsc(e) {
      if (e.key === "Escape") finish(null);
    }
    APP.map.on("click", onClick);
    document.addEventListener("keydown", onEsc);
  }

  /* ---------- painting (only the section body, so typing elsewhere is safe) ---------- */
  function paint() {
    if (!rootEl) return;
    if (!rootEl.isConnected) {
      if (paintTries++ < 20) setTimeout(paint, 0);
      return;
    }
    paintTries = 0;
    if (!isMaster()) { rootEl.textContent = ""; rootEl.hidden = true; return; }
    var active = document.activeElement;
    var focusKey = active && rootEl.contains(active) ? active.getAttribute("data-ma-focus") : null;
    var selStart = null, selEnd = null;
    if (focusKey && typeof active.selectionStart === "number" && /^(text|search)$/.test(active.type)) {
      selStart = active.selectionStart; selEnd = active.selectionEnd;
    }
    destroyMiniMaps();
    rootEl.textContent = "";
    rootEl.hidden = false;
    rootEl.appendChild(buildTabs());
    var body = h("div", { class: "ma-body", id: "ma-panel-" + state.tab, role: "tabpanel", "aria-labelledby": "ma-tab-" + state.tab });
    rootEl.appendChild(body);
    if (state.tab === "accounts") buildAccounts(body);
    else if (state.tab === "clubs") buildClubs(body);
    else if (state.tab === "places") buildPlaces(body);
    else buildEvents(body);
    if (focusKey) {
      var f = rootEl.querySelector('[data-ma-focus="' + focusKey + '"]');
      if (f) {
        f.focus();
        if (selStart != null) { try { f.setSelectionRange(selStart, selEnd); } catch (e) { /* ignore */ } }
      }
    }
  }

  function buildTabs() {
    var counts = {
      accounts: state.accountsLoaded ? state.accounts.length : null,
      clubs: state.clubsLoaded ? state.clubs.length : null,
      events: state.eventsLoaded ? state.events.length : null,
      places: state.suggestionsLoaded ? pendingSuggestions().length : (state.placesLoaded ? state.places.length : null)
    };
    return h("div", { class: "ma-tabs", role: "tablist", "aria-label": "Master Admin sections" }, TABS.map(function (t) {
      var on = state.tab === t.id;
      var pending = t.id === "places" && state.suggestionsLoaded ? pendingSuggestions().length : 0;
      return h("button", {
        type: "button", role: "tab", id: "ma-tab-" + t.id, class: "ma-tab" + (on ? " on" : ""),
        "aria-selected": on ? "true" : "false", "aria-controls": "ma-panel-" + t.id, "data-ma-tab": t.id,
        "data-ma-focus": "tab-" + t.id,
        onclick: function () {
          state.tab = t.id;
          state.confirmDeleteId = null;
          paint();
          loadTab(t.id);
        }
      }, [t.label, counts[t.id] != null ? h("span", { class: "ma-tab-cnt" + (pending ? " pending" : ""), text: String(counts[t.id]) }) : null]);
    }));
  }

  function filterPills(options, current, onPick, prefix) {
    return h("div", { class: "ma-filters", role: "group", "aria-label": "Filter" }, options.map(function (o) {
      var on = current === o.id;
      return h("button", {
        type: "button", class: "ma-filter" + (on ? " on" : ""), "aria-pressed": on ? "true" : "false",
        "data-ma-filter": prefix + "-" + o.id, "data-ma-focus": "filter-" + prefix + "-" + o.id,
        onclick: function () { onPick(o.id); }
      }, [o.label, o.count != null ? h("span", { class: "ma-filter-cnt", text: String(o.count) }) : null]);
    }));
  }

  function msgEl(key) {
    var m = state.messages[key];
    return h("p", { class: "acct-status ma-msg" + (m && m.kind ? " " + m.kind : ""), role: "status", "data-ma-msg": key, text: m ? m.text : "" });
  }
  function setMsg(key, text, kind) { state.messages[key] = text ? { text: text, kind: kind || "" } : null; }

  /* ---------- Accounts tab ---------- */
  function accountMatches(a, q) {
    if (!q) return true;
    var hay = [a.display_name, a.username, a.email, ROLE_LABELS[a.account_type] || a.account_type].join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (part) { return hay.indexOf(part) !== -1; });
  }

  function buildAccounts(body) {
    var search = h("input", {
      type: "search", id: "ma-acct-search", class: "ma-search", placeholder: "Search name, username or email",
      "aria-label": "Search accounts", autocomplete: "off", value: state.accountQuery, "data-ma-focus": "acct-search",
      oninput: function () {
        state.accountQuery = search.value;
        var list = body.querySelector(".ma-list");
        if (list) { list.replaceWith(accountList()); }
        var cnt = body.querySelector(".ma-count");
        if (cnt) cnt.textContent = countText();
      }
    });
    function countText() {
      var n = state.accounts.filter(function (a) { return accountMatches(a, state.accountQuery.trim()); }).length;
      return state.accountQuery.trim() ? n + " of " + plural(state.accounts.length, "account", "accounts") : plural(state.accounts.length, "account", "accounts");
    }
    body.appendChild(h("div", { class: "ma-toolbar" }, [search]));
    if (state.accountsLoading && !state.accountsLoaded) { body.appendChild(h("p", { class: "acct-empty", text: "Loading accounts\u2026" })); return; }
    if (state.accountsError) { body.appendChild(h("p", { class: "acct-status err", role: "alert", text: state.accountsError })); return; }
    body.appendChild(h("p", { class: "ma-count", text: countText() }));
    body.appendChild(accountList());
  }

  function accountList() {
    var q = state.accountQuery.trim();
    var rows = state.accounts.filter(function (a) { return accountMatches(a, q); });
    var list = h("ul", { class: "ma-list", "data-ma-list": "accounts" });
    if (!rows.length) {
      list.appendChild(h("li", { class: "acct-empty", text: q ? "No accounts match \u201c" + q + "\u201d." : "No accounts yet." }));
      return list;
    }
    rows.forEach(function (a) { list.appendChild(accountRow(a)); });
    return list;
  }

  function accountRow(a) {
    var type = ROLE_LABELS[a.account_type] ? a.account_type : "individual";
    var name = a.display_name || a.username || (a.email || "").split("@")[0] || "Account";
    var isSelf = a.id === uid();
    var draft = state.roleDrafts[a.id] || type;
    var busy = !!state.busy["acct-" + a.id];

    var meta = [];
    if (a.username) meta.push("@" + a.username);
    if (a.email) meta.push(a.email);

    var sub = [plural(a.club_count, "club", "clubs")];
    if (a.created_at) sub.push("Joined " + fmtDate(a.created_at));
    sub.push(a.last_sign_in_at ? "Last sign-in " + fmtDate(a.last_sign_in_at) : "Never signed in");

    var sel = h("select", {
      class: "ma-role-select", "aria-label": "Role for " + name, "data-ma-role": a.id, "data-ma-focus": "role-" + a.id,
      disabled: busy,
      onchange: function () { state.roleDrafts[a.id] = sel.value; saveBtn.disabled = busy || sel.value === type; }
    }, Object.keys(ROLE_LABELS).map(function (k) {
      return h("option", { value: k, selected: k === draft }, [ROLE_LABELS[k]]);
    }));
    var saveBtn = h("button", {
      type: "button", class: "btn sm", text: busy ? "Saving\u2026" : "Save", "data-ma-save-role": a.id,
      "data-ma-focus": "save-role-" + a.id, disabled: busy || draft === type,
      onclick: function () { saveRole(a, sel.value); }
    });

    return h("li", { class: "ma-row ma-acct-row", "data-ma-account": a.id }, [
      h("div", { class: "ma-row-top" }, [
        h("div", { class: "ma-main" }, [
          h("div", { class: "ma-title-line" }, [
            h("b", { class: "ma-title", text: name }),
            h("span", { class: "acct-type-badge acct-type-" + type + " ma-role-badge", text: ROLE_LABELS[type] }),
            isSelf ? h("span", { class: "ma-you", text: "You" }) : null
          ]),
          h("span", { class: "ma-sub", text: meta.join(" \u00b7 ") }),
          h("span", { class: "ma-sub ma-sub-dim", text: sub.join(" \u00b7 ") })
        ])
      ]),
      h("div", { class: "ma-actions ma-role-edit" }, [h("label", { class: "ma-inline-label", text: "Role" }), sel, saveBtn]),
      msgEl("acct-" + a.id)
    ]);
  }

  function saveRole(a, newType) {
    if (!ROLE_LABELS[newType]) return;
    var key = "acct-" + a.id;
    var name = a.display_name || a.username || "account";
    state.busy[key] = true;
    setMsg(key, "Saving\u2026");
    paint();
    db().rpc("tk_set_account_type", { target_user_id: a.id, new_account_type: newType }).then(function (res) {
      if (res.error) throw res.error;
      a.account_type = newType;
      delete state.roleDrafts[a.id];
      setMsg(key, name + " is now " + ROLE_LABELS[newType] + ".", "ok");
      if (a.id === uid() && newType !== "master") {
        // The master just demoted their own account; reload so the panel reflects the new role.
        setTimeout(function () { window.location.reload(); }, 800);
      }
    }).catch(function (e) {
      delete state.roleDrafts[a.id];
      setMsg(key, rpcError(e), "err");
    }).then(function () {
      state.busy[key] = false;
      paint();
    });
  }

  /* ---------- Clubs tab ---------- */
  function buildClubs(body) {
    var counts = { all: state.clubs.length, pending: 0, active: 0, suspended: 0 };
    state.clubs.forEach(function (c) { if (counts[c.status] != null) counts[c.status]++; });
    body.appendChild(filterPills([
      { id: "all", label: "All", count: counts.all },
      { id: "pending", label: "Pending", count: counts.pending },
      { id: "active", label: "Active", count: counts.active },
      { id: "suspended", label: "Suspended", count: counts.suspended }
    ], state.clubFilter, function (id) { state.clubFilter = id; paint(); }, "club"));

    if (state.clubsLoading && !state.clubsLoaded) { body.appendChild(h("p", { class: "acct-empty", text: "Loading clubs\u2026" })); return; }
    if (state.clubsError) { body.appendChild(h("p", { class: "acct-status err", role: "alert", text: state.clubsError })); return; }

    var rows = state.clubs.filter(function (c) { return state.clubFilter === "all" || c.status === state.clubFilter; });
    var list = h("ul", { class: "ma-list", "data-ma-list": "clubs" });
    if (!rows.length) list.appendChild(h("li", { class: "acct-empty", text: state.clubs.length ? "No " + state.clubFilter + " clubs." : "No clubs yet." }));
    rows.forEach(function (c) { list.appendChild(clubRow(c)); });
    body.appendChild(list);
  }

  function clubSwatch(c) {
    var color = safeColor(c.map_color);
    var box = h("span", { class: "ma-swatch", style: "background:" + color + ";border-color:" + color, "aria-hidden": "true" });
    var ini = h("span", { class: "ma-swatch-ini", text: initials(c.name) });
    box.appendChild(ini);
    var url = logoUrl(c.logo_path);
    if (url) {
      var img = h("img", { src: url, alt: "", loading: "lazy", onerror: function () { img.remove(); box.classList.remove("has-logo"); } });
      box.appendChild(img);
      box.classList.add("has-logo");
    }
    return box;
  }

  function clubRow(c) {
    var status = CLUB_STATUS_LABELS[c.status] ? c.status : "active";
    var key = "club-" + c.id;
    var busy = !!state.busy[key];
    var info = [
      plural(c.member_count, "member", "members"),
      (Number(c.event_window_days) || 14) + "-day window",
      plural(c.published_event_count, "published event", "published events") + " of " + (Number(c.event_count) || 0)
    ];
    var btns = [];
    if (status !== "active") {
      btns.push(h("button", { type: "button", class: "btn sm", text: status === "suspended" ? "Approve" : "Approve", "data-ma-approve": c.id, disabled: busy,
        onclick: function () { setClubStatus(c, "active"); } }));
    }
    if (status !== "suspended") {
      btns.push(h("button", { type: "button", class: "btn alt sm ma-danger-text", text: "Suspend", "data-ma-suspend": c.id, disabled: busy,
        onclick: function () { setClubStatus(c, "suspended"); } }));
    }
    if (status !== "pending") {
      btns.push(h("button", { type: "button", class: "btn alt sm", text: "Set pending", "data-ma-pending": c.id, disabled: busy,
        onclick: function () { setClubStatus(c, "pending"); } }));
    }
    btns.push(h("button", { type: "button", class: "btn alt sm", text: "Remove Logo", "data-ma-clear-logo": c.id, disabled: busy || !c.logo_path,
      title: c.logo_path ? "Remove this club's logo" : "This club has no logo",
      onclick: function () { clearLogo(c); } }));

    return h("li", { class: "ma-row ma-club-row", "data-ma-club": c.id, "data-ma-club-status": status }, [
      h("div", { class: "ma-row-top" }, [
        clubSwatch(c),
        h("div", { class: "ma-main" }, [
          h("div", { class: "ma-title-line" }, [
            h("b", { class: "ma-title", text: c.name || "Club" }),
            h("span", { class: "ma-pill ma-pill-" + status, text: CLUB_STATUS_LABELS[status] })
          ]),
          h("span", { class: "ma-sub", text: info.join(" \u00b7 ") }),
          c.logo_path ? null : h("span", { class: "ma-sub ma-sub-dim", text: "No logo (initials shown on the map)" })
        ])
      ]),
      h("div", { class: "ma-actions" }, btns),
      msgEl(key)
    ]);
  }

  function setClubStatus(c, newStatus) {
    var key = "club-" + c.id;
    state.busy[key] = true;
    setMsg(key, "Saving\u2026");
    paint();
    db().rpc("tk_admin_set_club_status", { target_club_id: c.id, new_status: newStatus }).then(function (res) {
      if (res.error) throw res.error;
      c.status = newStatus;
      var note = newStatus === "active" ? " is approved and visible on the map."
        : newStatus === "suspended" ? " is suspended. Its events are hidden from the public map."
        : " is now pending. Its events are hidden from the public map.";
      setMsg(key, (c.name || "Club") + note, "ok");
      notifyMap("club-status");
      return loadClubs(true);
    }).catch(function (e) {
      setMsg(key, rpcError(e), "err");
    }).then(function () { state.busy[key] = false; paint(); });
  }

  function clearLogo(c) {
    var key = "club-" + c.id;
    state.busy[key] = true;
    setMsg(key, "Removing logo\u2026");
    paint();
    var prev = null;
    db().rpc("tk_admin_clear_club_logo", { target_club_id: c.id }).then(function (res) {
      if (res.error) throw res.error;
      prev = typeof res.data === "string" ? res.data : (c.logo_path || null);
      c.logo_path = null;
      if (prev && !/^(https?:\/\/|data:)/i.test(prev)) {
        return db().storage.from("club-logos").remove([prev]).then(function (r) {
          if (r && r.error) console.warn("Club logo file could not be removed from storage:", r.error.message || r.error);
        }, function (err) { console.warn("Club logo file could not be removed from storage:", err && err.message); });
      }
    }).then(function () {
      setMsg(key, prev ? "Logo removed for " + (c.name || "club") + "." : (c.name || "Club") + " had no logo.", "ok");
      notifyMap("club-logo");
    }).catch(function (e) {
      setMsg(key, rpcError(e), "err");
    }).then(function () { state.busy[key] = false; paint(); });
  }

  /* ---------- Events tab ---------- */
  function buildEvents(body) {
    var counts = { all: state.events.length, published: 0, draft: 0 };
    state.events.forEach(function (e) { if (counts[e.status] != null) counts[e.status]++; });
    body.appendChild(filterPills([
      { id: "all", label: "All", count: counts.all },
      { id: "published", label: "Published", count: counts.published },
      { id: "draft", label: "Draft", count: counts.draft }
    ], state.eventFilter, function (id) { state.eventFilter = id; state.confirmDeleteId = null; paint(); }, "event"));

    if (state.eventsLoading && !state.eventsLoaded) { body.appendChild(h("p", { class: "acct-empty", text: "Loading events\u2026" })); return; }
    if (state.eventsError) { body.appendChild(h("p", { class: "acct-status err", role: "alert", text: state.eventsError })); return; }

    var rows = state.events.filter(function (e) { return state.eventFilter === "all" || e.status === state.eventFilter; });
    var list = h("ul", { class: "ma-list", "data-ma-list": "events" });
    if (!rows.length) list.appendChild(h("li", { class: "acct-empty", text: state.events.length ? "No " + state.eventFilter + " events." : "No club events yet." }));
    rows.forEach(function (e) { list.appendChild(eventRow(e)); });
    body.appendChild(list);
  }

  function eventRow(ev) {
    var key = "event-" + ev.id;
    var busy = !!state.busy[key];
    var published = ev.status === "published";
    var color = safeColor(ev.map_color);
    var loc = [ev.meeting_point, ev.destination || ev.trail].filter(Boolean).join(" \u2192 ");
    if (ev.state && loc.indexOf(ev.state) === -1) loc = loc ? loc + " \u00b7 " + ev.state : ev.state;
    var noPin = ev.lat == null || ev.lon == null;
    var clubStatus = ev.club_status && ev.club_status !== "active" ? ev.club_status : "";

    var actions;
    if (state.confirmDeleteId === ev.id) {
      actions = h("div", { class: "ma-actions ma-del-confirm", "data-ma-confirm": ev.id }, [
        h("span", { class: "ma-confirm-text", text: "Delete this event permanently?" }),
        h("button", { type: "button", class: "btn sm danger armed", text: "Yes, delete", "data-ma-delete-yes": ev.id, disabled: busy,
          onclick: function () { deleteEvent(ev); } }),
        h("button", { type: "button", class: "btn alt sm", text: "Cancel", "data-ma-delete-cancel": ev.id,
          onclick: function () { state.confirmDeleteId = null; paint(); } })
      ]);
    } else {
      actions = h("div", { class: "ma-actions" }, [
        h("button", { type: "button", class: "btn alt sm", text: published ? "Unpublish" : "Publish", "data-ma-toggle-event": ev.id, disabled: busy,
          onclick: function () { setEventStatus(ev, published ? "draft" : "published"); } }),
        h("button", { type: "button", class: "btn alt sm ma-danger-text", text: "Delete", "data-ma-delete": ev.id, disabled: busy,
          onclick: function () { state.confirmDeleteId = ev.id; paint(); } })
      ]);
    }

    return h("li", { class: "ma-row ma-event-row", "data-ma-event": ev.id, "data-ma-event-status": ev.status }, [
      h("div", { class: "ma-row-top" }, [
        h("div", { class: "ma-main" }, [
          h("div", { class: "ma-title-line" }, [
            h("span", { class: "ma-club-pill", style: "background:" + color, text: ev.club_name || "Club" }),
            clubStatus ? h("span", { class: "ma-pill ma-pill-" + clubStatus, text: "Club " + (CLUB_STATUS_LABELS[clubStatus] || clubStatus).toLowerCase() }) : null
          ]),
          h("b", { class: "ma-title ma-event-title", text: ev.title || "Club event" }),
          h("span", { class: "ma-sub", text: fmtRange(ev.event_date, ev.end_date) + (noPin ? " \u00b7 No map pin" : "") }),
          loc ? h("span", { class: "ma-sub ma-sub-dim", text: loc }) : null
        ]),
        h("span", { class: "ma-pill " + (published ? "ma-pill-published" : "ma-pill-draft"), text: published ? "Published" : "Draft" })
      ]),
      actions,
      msgEl(key)
    ]);
  }

  function setEventStatus(ev, newStatus) {
    var key = "event-" + ev.id;
    state.busy[key] = true;
    setMsg(key, "Saving\u2026");
    paint();
    db().rpc("tk_admin_set_activity_status", { target_activity_id: ev.id, new_status: newStatus }).then(function (res) {
      if (res.error) throw res.error;
      ev.status = newStatus;
      setMsg(key, "\u201c" + (ev.title || "Event") + "\u201d is now " + (newStatus === "published" ? "published" : "a draft") + ".", "ok");
      notifyMap("event-status");
      state.clubsLoaded = false;
    }).catch(function (e) {
      setMsg(key, rpcError(e), "err");
    }).then(function () { state.busy[key] = false; paint(); });
  }

  function deleteEvent(ev) {
    var key = "event-" + ev.id;
    state.busy[key] = true;
    paint();
    db().rpc("tk_admin_delete_activity", { target_activity_id: ev.id }).then(function (res) {
      if (res.error) throw res.error;
      state.events = state.events.filter(function (x) { return x.id !== ev.id; });
      state.confirmDeleteId = null;
      state.clubsLoaded = false;
      notifyMap("event-delete");
      state.flash = "Deleted \u201c" + (ev.title || "event") + "\u201d.";
    }).catch(function (e) {
      state.confirmDeleteId = null;
      setMsg(key, rpcError(e), "err");
    }).then(function () { state.busy[key] = false; paint(); });
  }

  /* ---------- Places tab ---------- */
  function destroyMiniMaps() {
    Object.keys(state.miniMaps || {}).forEach(function (id) {
      try { state.miniMaps[id].remove(); } catch (e) { /* ignore */ }
    });
    state.miniMaps = {};
  }
  function locateSuggestion(s) {
    var APP = window.TK_APP;
    if (!APP || !APP.map) return;
    if (ACC.close) ACC.close();
    APP.map.setView([Number(s.lat), Number(s.lon)], Math.max(APP.map.getZoom(), 13));
  }
  function mountMiniMap(container, s) {
    if (!container || !window.maplibregl) return;
    var id = String(s.id);
    if (state.miniMaps[id]) {
      try { state.miniMaps[id].remove(); } catch (e) { /* ignore */ }
    }
    var mini = new maplibregl.Map({
      container: container,
      style: {
        version: 8,
        sources: {
          osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, attribution: "&copy; OpenStreetMap" }
        },
        layers: [{ id: "osm", type: "raster", source: "osm" }]
      },
      center: [Number(s.lon), Number(s.lat)],
      zoom: 11,
      interactive: false,
      attributionControl: false
    });
    mini.on("load", function () {
      try { mini.resize(); } catch (e) { /* ignore */ }
      new maplibregl.Marker({ color: "#c8102e" }).setLngLat([Number(s.lon), Number(s.lat)]).addTo(mini);
    });
    setTimeout(function () { try { mini.resize(); } catch (e) { /* ignore */ } }, 80);
    state.miniMaps[id] = mini;
  }
  function kindLabel(id) {
    var hit = PLACE_KINDS.filter(function (k) { return k.id === id; })[0];
    return hit ? hit.label : (id || "Place");
  }
  function suggestionDraft(s) {
    return state.suggestionEdit && state.suggestionEdit.id === s.id ? state.suggestionEdit : {
      id: s.id,
      name: s.name || "",
      kind: s.kind || "campground",
      lat: String(s.lat),
      lon: String(s.lon),
      note: s.note || "",
      url: s.url || ""
    };
  }
  function buildSuggestionQueue(body) {
    var pending = pendingSuggestions();
    var box = h("div", { class: "ma-suggest-queue" }, [
      h("h4", { text: "Pending pin suggestions" }),
      h("p", { class: "acct-hint", text: "User-submitted pins stay hidden until you approve them. Approving publishes a custom place with the matching icon." })
    ]);
    if (state.suggestionsLoading && !state.suggestionsLoaded) {
      box.appendChild(h("p", { class: "acct-empty", text: "Loading suggestions\u2026" }));
      body.appendChild(box);
      return;
    }
    if (state.suggestionsError) {
      box.appendChild(h("p", { class: "acct-status err", role: "alert", text: state.suggestionsError }));
      body.appendChild(box);
      return;
    }
    if (!pending.length) {
      box.appendChild(h("p", { class: "acct-empty", text: "No pending pin suggestions." }));
      body.appendChild(box);
      return;
    }
    var list = h("ul", { class: "ma-list", "data-ma-list": "suggestions" });
    pending.forEach(function (s) { list.appendChild(suggestionRow(s)); });
    box.appendChild(list);
    body.appendChild(box);
    pending.forEach(function (s) {
      var el = body.querySelector('[data-ma-mini="' + s.id + '"]');
      if (el) mountMiniMap(el, s);
    });
  }
  function suggestionRow(s) {
    var key = "sug-" + s.id;
    var busy = !!state.busy[key];
    var editing = !!(state.suggestionEdit && state.suggestionEdit.id === s.id);
    var draft = suggestionDraft(s);
    var who = s.submitter_username ? "@" + s.submitter_username : "Signed-in user";
    var kids = [
      h("div", { class: "ma-main" }, [
        h("div", { class: "ma-title-line" }, [
          h("b", { class: "ma-title", text: s.name || "Suggestion" }),
          h("span", { class: "ma-pill ma-pill-pending", text: "Pending" })
        ]),
        h("span", { class: "ma-sub", text: who + " · " + kindLabel(s.kind) }),
        s.note ? h("span", { class: "ma-sub", text: s.note }) : null,
        h("span", { class: "ma-sub ma-sub-dim", text: Number(s.lat).toFixed(5) + ", " + Number(s.lon).toFixed(5) }),
        s.url ? h("span", { class: "ma-sub ma-sub-dim", text: s.url }) : null
      ]),
      h("div", { class: "ma-mini-map", "data-ma-mini": s.id, "aria-hidden": "true" })
    ];
    if (editing) {
      var name = h("input", { type: "text", maxlength: "120", value: draft.name, "data-ma-focus": "sug-name-" + s.id, oninput: function () { draft.name = name.value; } });
      var kind = h("select", { class: "ma-role-select", "data-ma-focus": "sug-kind-" + s.id, onchange: function () { draft.kind = kind.value; } }, PLACE_KINDS.map(function (k) {
        return h("option", { value: k.id, selected: k.id === draft.kind }, [k.label]);
      }));
      var lat = h("input", { type: "text", inputmode: "decimal", value: draft.lat, "data-ma-focus": "sug-lat-" + s.id, oninput: function () { draft.lat = lat.value; } });
      var lon = h("input", { type: "text", inputmode: "decimal", value: draft.lon, "data-ma-focus": "sug-lon-" + s.id, oninput: function () { draft.lon = lon.value; } });
      var note = h("textarea", { rows: "2", maxlength: "500", "data-ma-focus": "sug-note-" + s.id, oninput: function () { draft.note = note.value; } });
      note.value = draft.note || "";
      var url = h("input", { type: "url", maxlength: "500", value: draft.url, "data-ma-focus": "sug-url-" + s.id, oninput: function () { draft.url = url.value; } });
      state.suggestionEdit = draft;
      kids.push(h("div", { class: "ma-suggest-edit" }, [
        h("label", { text: "Name" }), name,
        h("label", { text: "Type" }), kind,
        h("div", { class: "ma-coord-row" }, [
          h("div", {}, [h("label", { text: "Latitude" }), lat]),
          h("div", {}, [h("label", { text: "Longitude" }), lon])
        ]),
        h("label", { text: "Note" }), note,
        h("label", { text: "URL" }), url
      ]));
    }
    var reason = h("input", {
      type: "text", maxlength: "500", placeholder: "Optional reject reason",
      value: state.rejectDrafts[s.id] || "", "data-ma-focus": "sug-reason-" + s.id,
      oninput: function () { state.rejectDrafts[s.id] = reason.value; }
    });
    kids.push(h("div", { class: "ma-actions" }, [
      h("button", { type: "button", class: "btn alt sm", text: "Locate", disabled: busy, onclick: function () { locateSuggestion(s); } }),
      editing
        ? h("button", { type: "button", class: "btn sm", text: "Save and approve", disabled: busy, onclick: function () { approveSuggestion(s, draft); } })
        : h("button", { type: "button", class: "btn sm", text: "Approve", disabled: busy, onclick: function () { approveSuggestion(s, null); } }),
      editing
        ? h("button", { type: "button", class: "btn alt sm", text: "Cancel edit", disabled: busy, onclick: function () { state.suggestionEdit = null; paint(); } })
        : h("button", { type: "button", class: "btn alt sm", text: "Edit then approve", disabled: busy, onclick: function () { state.suggestionEdit = suggestionDraft(s); paint(); } }),
      h("button", { type: "button", class: "btn alt sm ma-danger-text", text: "Reject", disabled: busy, onclick: function () { rejectSuggestion(s); } })
    ]));
    kids.push(reason);
    kids.push(msgEl(key));
    return h("li", { class: "ma-row", "data-ma-suggestion": s.id }, kids);
  }
  function approveSuggestion(s, draft) {
    var key = "sug-" + s.id;
    var payload = { p_id: s.id };
    if (draft) {
      var name = String(draft.name || "").trim();
      var lat = parseFloat(draft.lat), lon = parseFloat(draft.lon);
      var url = String(draft.url || "").trim();
      if (!name) { setMsg(key, "Enter a place name.", "err"); paint(); return; }
      if (!isFinite(lat) || !isFinite(lon) || lat < 17.5 || lat > 72.5 || lon < -180 || lon > -64.5) {
        setMsg(key, "Custom places must be in the US.", "err"); paint(); return;
      }
      if (url && !/^https?:\/\//i.test(url)) { setMsg(key, "URL must start with http:// or https://.", "err"); paint(); return; }
      payload.p_name = name;
      payload.p_kind = draft.kind;
      payload.p_lat = lat;
      payload.p_lon = lon;
      payload.p_note = String(draft.note || "").trim();
      payload.p_url = url;
    }
    state.busy[key] = true;
    setMsg(key, "Approving\u2026");
    paint();
    db().rpc("tk_approve_place_suggestion", payload).then(function (res) {
      if (res.error) throw res.error;
      state.suggestionEdit = null;
      setMsg(key, "Approved and published to the map.", "ok");
      notifyPlaces();
      try { window.dispatchEvent(new CustomEvent("tk:place-suggestions-changed")); } catch (e) { /* ignore */ }
      return Promise.all([loadPlaces(true), loadSuggestions(true)]);
    }).catch(function (e) {
      setMsg(key, rpcError(e), "err");
    }).then(function () { state.busy[key] = false; paint(); });
  }
  function rejectSuggestion(s) {
    var key = "sug-" + s.id;
    state.busy[key] = true;
    setMsg(key, "Rejecting\u2026");
    paint();
    db().rpc("tk_reject_place_suggestion", { p_id: s.id, p_reason: String(state.rejectDrafts[s.id] || "").trim() || null }).then(function (res) {
      if (res.error) throw res.error;
      delete state.rejectDrafts[s.id];
      setMsg(key, "Suggestion rejected.", "ok");
      return loadSuggestions(true);
    }).catch(function (e) {
      setMsg(key, rpcError(e), "err");
    }).then(function () { state.busy[key] = false; paint(); });
  }

  function buildPlaces(body) {
    buildSuggestionQueue(body);
    var draft = state.placeDraft || emptyPlaceDraft();
    state.placeDraft = draft;
    var name = h("input", { type: "text", maxlength: "120", value: draft.name, "data-ma-focus": "place-name", oninput: function () { draft.name = name.value; } });
    var kind = h("select", { class: "ma-role-select", "data-ma-focus": "place-kind", onchange: function () { draft.kind = kind.value; } }, PLACE_KINDS.map(function (k) {
      return h("option", { value: k.id, selected: k.id === draft.kind }, [k.label]);
    }));
    var lat = h("input", { type: "text", inputmode: "decimal", value: draft.lat, "data-ma-focus": "place-lat", oninput: function () { draft.lat = lat.value; } });
    var lon = h("input", { type: "text", inputmode: "decimal", value: draft.lon, "data-ma-focus": "place-lon", oninput: function () { draft.lon = lon.value; } });
    var desc = h("textarea", { rows: "3", maxlength: "2000", "data-ma-focus": "place-desc", oninput: function () { draft.description = desc.value; } });
    desc.value = draft.description || "";
    var url = h("input", { type: "url", maxlength: "500", value: draft.url, placeholder: "https://", "data-ma-focus": "place-url", oninput: function () { draft.url = url.value; } });
    var published = h("input", { type: "checkbox", id: "ma-place-pub" });
    published.checked = draft.published !== false;
    published.addEventListener("change", function () { draft.published = published.checked; });

    body.appendChild(h("div", { class: "ma-place-form" }, [
      h("p", { class: "acct-hint", text: "Add a custom pin to the public map. Click the map or type coordinates. Pins use the same overlay icons as existing places." }),
      h("label", { text: "Name" }), name,
      h("label", { text: "Category" }), kind,
      h("div", { class: "ma-coord-row" }, [
        h("div", {}, [h("label", { text: "Latitude" }), lat]),
        h("div", {}, [h("label", { text: "Longitude" }), lon])
      ]),
      h("div", { class: "ma-place-actions" }, [
        h("button", { type: "button", class: "btn alt sm", text: "Click on map", onclick: startMapPick }),
        h("button", { type: "button", class: "btn alt sm", text: "Use map center", onclick: function () {
          var APP = window.TK_APP;
          if (!APP || !APP.map) return;
          var c = APP.map.getCenter();
          draft.lat = Number(c.lat).toFixed(6);
          draft.lon = Number(c.lng).toFixed(6);
          paint();
        } })
      ]),
      h("label", { text: "Description (optional)" }), desc,
      h("label", { text: "URL (optional)" }), url,
      h("label", { class: "club-pub", for: "ma-place-pub" }, [published, h("span", { text: "Published on the public map" })]),
      h("div", { class: "ma-place-actions" }, [
        h("button", { type: "button", class: "btn sm", text: draft.id ? "Save place" : "Add a place", onclick: function () { savePlace(draft); } }),
        draft.id ? h("button", { type: "button", class: "btn alt sm", text: "Cancel edit", onclick: function () { state.placeDraft = emptyPlaceDraft(); paint(); } }) : null
      ]),
      msgEl("place-form")
    ]));

    if (state.placesLoading && !state.placesLoaded) { body.appendChild(h("p", { class: "acct-empty", text: "Loading places\u2026" })); return; }
    if (state.placesError) { body.appendChild(h("p", { class: "acct-status err", role: "alert", text: state.placesError })); return; }
    var list = h("ul", { class: "ma-list", "data-ma-list": "places" });
    if (!state.places.length) list.appendChild(h("li", { class: "acct-empty", text: "No custom places yet." }));
    state.places.forEach(function (p) { list.appendChild(placeRow(p)); });
    body.appendChild(list);
  }

  function placeRow(p) {
    var kind = PLACE_KINDS.filter(function (k) { return k.id === p.kind; })[0];
    return h("li", { class: "ma-row", "data-ma-place": p.id }, [
      h("div", { class: "ma-main" }, [
        h("b", { class: "ma-title", text: p.name || "Place" }),
        h("span", { class: "ma-sub", text: (kind ? kind.label : p.kind) + " · " + Number(p.lat).toFixed(5) + ", " + Number(p.lon).toFixed(5) }),
        h("span", { class: "ma-sub ma-sub-dim", text: p.published ? "Published" : "Hidden" })
      ]),
      h("div", { class: "ma-actions" }, [
        h("button", { type: "button", class: "btn alt sm", text: "Edit", onclick: function () {
          state.placeDraft = {
            id: p.id, name: p.name || "", kind: p.kind || "campground",
            lat: String(p.lat), lon: String(p.lon),
            description: p.description || "", url: p.url || "", published: p.published !== false
          };
          paint();
        } }),
        h("button", { type: "button", class: "btn alt sm ma-danger-text", text: "Delete", onclick: function () { deletePlace(p); } })
      ]),
      msgEl("place-" + p.id)
    ]);
  }

  function savePlace(draft) {
    var name = String(draft.name || "").trim();
    var lat = parseFloat(draft.lat), lon = parseFloat(draft.lon);
    var url = String(draft.url || "").trim();
    if (!name) { setMsg("place-form", "Enter a place name.", "err"); paint(); return; }
    if (!isFinite(lat) || !isFinite(lon)) { setMsg("place-form", "Set coordinates by clicking the map or typing latitude and longitude.", "err"); paint(); return; }
    if (lat < 17.5 || lat > 72.5 || lon < -180 || lon > -64.5) { setMsg("place-form", "Custom places must be in the US.", "err"); paint(); return; }
    if (url && !/^https?:\/\//i.test(url)) { setMsg("place-form", "URL must start with http:// or https://.", "err"); paint(); return; }
    var row = {
      name: name,
      kind: draft.kind,
      category: "mustsee",
      lat: lat,
      lon: lon,
      cell_x: Math.floor(lon / 0.25),
      cell_y: Math.floor(lat / 0.25),
      description: String(draft.description || "").trim() || null,
      url: url || null,
      published: draft.published !== false
    };
    setMsg("place-form", "Saving\u2026");
    paint();
    var req = draft.id
      ? db().from("custom_places").update(row).eq("id", draft.id)
      : db().from("custom_places").insert(row);
    req.then(function (res) {
      if (res.error) throw res.error;
      state.placeDraft = emptyPlaceDraft();
      setMsg("place-form", draft.id ? "Place updated." : "Place added to the map.", "ok");
      notifyPlaces();
      return loadPlaces(true);
    }).catch(function (e) {
      setMsg("place-form", rpcError(e), "err");
      paint();
    });
  }

  function deletePlace(p) {
    var key = "place-" + p.id;
    setMsg(key, "Deleting\u2026");
    paint();
    db().from("custom_places").delete().eq("id", p.id).then(function (res) {
      if (res.error) throw res.error;
      notifyPlaces();
      return loadPlaces(true);
    }).catch(function (e) {
      setMsg(key, rpcError(e), "err");
      paint();
    });
  }

  /* ---------- section ---------- */
  function accountSection() {
    if (!isMaster()) { rootEl = null; return null; }
    resetFor(uid());
    rootEl = h("div", { class: "ma-root" });
    var sec = h("section", { class: "acct-sec ma-sec", "data-section": "master-admin" }, [
      h("div", { class: "ma-head" }, [
        h("h3", { text: "Master Admin" }),
        h("button", { type: "button", class: "btn alt sm ma-refresh", text: "Refresh", "data-ma-focus": "refresh", onclick: function () {
          state.messages = {};
          loadTab(state.tab, true);
          if (state.tab !== "accounts") loadAccounts(true);
        } })
      ]),
      h("p", { class: "acct-hint", text: "Manage account roles, approve or suspend clubs, moderate events, add custom map places, and review pin suggestions." }),
      rootEl
    ]);
    setTimeout(function () {
      paint();
      loadTab(state.tab);
      // Prefetch the other tabs' counts quietly.
      if (state.tab !== "clubs") loadClubs();
      if (state.tab !== "events") loadEvents();
      if (state.tab !== "places") { loadPlaces(); loadSuggestions(); }
      if (state.tab !== "accounts") loadAccounts();
    }, 0);
    return sec;
  }

  ACC.registerSection(accountSection);

  window.TK_MASTER_ADMIN = {
    refresh: function () { loadAccounts(true); loadClubs(true); loadEvents(true); loadPlaces(true); loadSuggestions(true); },
    state: function () { return state; }
  };
})();
