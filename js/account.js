/* TK Adventure Co. accounts UI: sign in, profile, rig, activity preferences, saved itineraries.
   Needs js/auth.js and a configured Supabase project. With empty keys it adds nothing to the page. */
(function () {
  "use strict";
  var A = window.TT_AUTH;
  if (!A || !A.enabled()) return;

  var MAX_AVATAR = 2 * 1024 * 1024;
  var AVATAR_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  var ACTIVITIES = [
    { id: "offroad", label: "Off-road" },
    { id: "overland", label: "Overland" },
    { id: "hiking", label: "Hiking" },
    { id: "camping", label: "Camping" }
  ];
  var RIG_FIELDS = [
    { k: "make", label: "Make", ph: "Dodge" },
    { k: "model", label: "Model", ph: "Power Wagon" },
    { k: "year", label: "Year", ph: "2022", type: "number" },
    { k: "lift", label: "Lift", ph: "2 in" },
    { k: "tire_size", label: "Tire size", ph: "35x12.50R17" },
    { k: "winch", label: "Winch", ph: "12,000 lb" },
    { k: "lockers", label: "Lockers", ph: "Front and rear" },
    { k: "skids", label: "Skids", ph: "Full skid plates" }
  ];

  var overlay = null, panel = null, lastFocus = null, headBtn = null;
  var data = { profile: null, rig: null, prefs: [], itins: [], avatarUrl: "" };
  var loadedFor = null;
  var extraSections = [];

  /* ---------- tiny DOM helper ---------- */
  function h(tag, attrs, kids) {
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
  function db() { return A.client(); }
  function uid() { var u = A.user(); return u ? u.id : null; }
  function setStatus(el, msg, kind) {
    el.textContent = msg || "";
    el.className = "acct-status" + (kind ? " " + kind : "");
  }
  function errMsg(e) { return (e && e.message) ? A.friendly(e) : "Something went wrong. Try again."; }

  /* ---------- header button ---------- */
  function mountHeaderButton() {
    var existing = document.getElementById("acct-btn");
    if (existing) {
      headBtn = existing;
      if (!headBtn.getAttribute("type")) headBtn.setAttribute("type", "button");
      headBtn.setAttribute("aria-haspopup", "dialog");
      if (!headBtn.querySelector(".acct-btn-av")) headBtn.insertBefore(h("span", { class: "acct-btn-av", "aria-hidden": "true" }), headBtn.firstChild);
      if (!headBtn.querySelector(".acct-btn-txt")) headBtn.appendChild(h("span", { class: "acct-btn-txt", text: "Log in" }));
      headBtn.addEventListener("click", openPanel);
      return;
    }
    var host = document.querySelector(".head-right");
    if (!host) return;
    headBtn = h("button", { type: "button", class: "acct-btn", id: "acct-btn", "aria-haspopup": "dialog", onclick: openPanel }, [
      h("span", { class: "acct-btn-av", "aria-hidden": "true" }),
      h("span", { class: "acct-btn-txt", text: "Log in" })
    ]);
    host.insertBefore(headBtn, host.firstChild);
  }
  function refreshHeaderButton() {
    if (!headBtn) return;
    var user = A.user();
    var av = headBtn.querySelector(".acct-btn-av");
    var txt = headBtn.querySelector(".acct-btn-txt");
    av.textContent = "";
    if (user) {
      var name = (data.profile && data.profile.display_name) || userLabel(user);
      txt.textContent = name;
      headBtn.classList.add("in");
      headBtn.setAttribute("aria-label", name ? "Account, " + name : "Your account");
      if (data.avatarUrl) av.appendChild(h("img", { src: data.avatarUrl, alt: "" }));
      else av.textContent = (name || "?").charAt(0).toUpperCase();
    } else {
      txt.textContent = "Log in";
      headBtn.setAttribute("aria-label", "Log in");
      headBtn.classList.remove("in");
    }
  }
  function userLabel(user) {
    var md = user.user_metadata || {};
    return md.display_name || md.username || (user.email || "").split("@")[0];
  }

  /* ---------- panel shell ---------- */
  function openPanel() {
    lastFocus = document.activeElement;
    if (!overlay) {
      panel = h("div", { class: "acct-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "acct-title", tabindex: "-1" });
      overlay = h("div", { class: "acct-overlay", onmousedown: function (e) { if (e.target === overlay) closePanel(); } }, [panel]);
      document.body.appendChild(overlay);
      document.addEventListener("keydown", onKey);
    }
    overlay.hidden = false;
    document.body.classList.add("acct-open");
    render();
    var first = panel.querySelector("input, button");
    (first || panel).focus();
  }
  function closePanel() {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.classList.remove("acct-open");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function onKey(e) {
    if (!overlay || overlay.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); closePanel(); return; }
    if (e.key !== "Tab") return;
    var f = panel.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), textarea, select");
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function render() {
    if (!panel) return;
    panel.textContent = "";
    var user = A.user();
    if (!user) renderSignIn(); else renderAccount(user);
  }
  function titleBar(title, sub) {
    return h("div", { class: "acct-head" }, [
      h("div", {}, [h("h2", { id: "acct-title", text: title }), sub ? h("p", { class: "acct-sub", text: sub }) : null]),
      h("button", { type: "button", class: "acct-x", "aria-label": "Close account panel", onclick: closePanel, text: "\u00d7" })
    ]);
  }

  /* ---------- signed out ---------- */
  function renderSignIn() {
    var status = h("p", { class: "acct-status", role: "status" });
    var user = h("input", { id: "acct-user", type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", required: true, placeholder: "Kim Ugh, kimugh, or an email" });
    var pass = h("input", { id: "acct-pass", type: "password", autocomplete: "current-password", required: true });
    var btn = h("button", { type: "submit", class: "btn", text: "Sign in" });
    var form = h("form", { class: "acct-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      btn.disabled = true; setStatus(status, "Signing in\u2026");
      A.signIn(user.value, pass.value).then(function () {
        setStatus(status, "");
      }).catch(function (err) {
        setStatus(status, errMsg(err), "err");
        btn.disabled = false;
        pass.focus();
      });
    } }, [
      h("label", { for: "acct-user", text: "Username or email" }), user,
      h("label", { for: "acct-pass", text: "Password" }), pass,
      btn, status
    ]);
    panel.appendChild(titleBar("Sign in", "Save your rig, activity preferences and trip itineraries to your account."));
    panel.appendChild(form);
    panel.appendChild(h("p", { class: "acct-fine", text: "Accounts are invite-only while TK Adventure Co. is in beta. Sign in here if you were given an account. You can search, plan trips and browse every page without an account." }));
    var help = h("details", { class: "acct-forgot" }, [
      h("summary", { text: "Forgot password?" }),
      h("p", { class: "acct-fine", text: "Beta accounts use a username, so there is no reset email. Ask the person who invited you to TK Adventure Co. to reset your password." })
    ]);
    panel.appendChild(help);
  }

  /* ---------- signed in ---------- */
  function renderAccount(user) {
    var name = (data.profile && data.profile.display_name) || userLabel(user);
    panel.appendChild(titleBar("Your account", user.email));
    var body = h("div", { class: "acct-body" });
    panel.appendChild(body);
    body.appendChild(profileSection(user, name));
    body.appendChild(rigSection());
    body.appendChild(prefsSection());
    body.appendChild(itinerarySection());
    extraSections.forEach(function (fn) {
      try { var el = fn(user); if (el) body.appendChild(el); } catch (e) { console.error("account section failed", e); }
    });
    body.appendChild(h("div", { class: "acct-foot" }, [
      h("button", { type: "button", class: "btn alt", text: "Sign out", onclick: function () {
        A.signOut().catch(function (e) { alert(errMsg(e)); });
      } })
    ]));
  }

  function section(title, hint, kids) {
    return h("section", { class: "acct-sec" }, [h("h3", { text: title }), hint ? h("p", { class: "acct-hint", text: hint }) : null].concat(kids));
  }

  /* profile: avatar + display name */
  function profileSection(user, name) {
    var status = h("p", { class: "acct-status", role: "status" });
    var avBox = h("div", { class: "acct-avatar" });
    function paintAvatar() {
      avBox.textContent = "";
      if (data.avatarUrl) avBox.appendChild(h("img", { src: data.avatarUrl, alt: "Your profile picture" }));
      else avBox.appendChild(h("span", { "aria-hidden": "true", text: (name || "?").charAt(0).toUpperCase() }));
    }
    paintAvatar();
    var file = h("input", { type: "file", id: "acct-file", accept: "image/jpeg,image/png,image/webp", class: "acct-file", onchange: function () {
      var f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      if (!AVATAR_TYPES[f.type]) { setStatus(status, "Choose a JPG, PNG or WebP image.", "err"); return; }
      if (f.size > MAX_AVATAR) { setStatus(status, "That image is " + (f.size / 1048576).toFixed(1) + " MB. The limit is 2 MB.", "err"); return; }
      setStatus(status, "Uploading\u2026");
      uploadAvatar(f).then(function () {
        setStatus(status, "Profile picture updated.", "ok");
        paintAvatar(); refreshHeaderButton();
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); });
    } });
    var nameIn = h("input", { id: "acct-name", type: "text", maxlength: "60", value: name, autocomplete: "name" });
    var save = h("button", { type: "button", class: "btn", text: "Save name", onclick: function () {
      var v = nameIn.value.trim();
      if (!v) { setStatus(status, "Enter a display name.", "err"); return; }
      save.disabled = true;
      upsertProfile({ display_name: v }).then(function () {
        setStatus(status, "Name saved.", "ok"); refreshHeaderButton();
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { save.disabled = false; });
    } });
    return section("Profile", "JPG, PNG or WebP, up to 2 MB.", [
      h("div", { class: "acct-row" }, [avBox, h("div", { class: "acct-col" }, [
        h("label", { for: "acct-file", class: "btn alt acct-filebtn", text: "Upload picture" }), file
      ])]),
      h("label", { for: "acct-name", text: "Display name" }), nameIn, save, status
    ]);
  }

  function upsertProfile(patch) {
    var row = Object.assign({ id: uid() }, patch);
    return db().from("profiles").upsert(row, { onConflict: "id" }).select().single().then(function (res) {
      if (res.error) throw res.error;
      data.profile = res.data;
    });
  }
  function signedAvatar(path) {
    if (!path) return Promise.resolve("");
    return db().storage.from("avatars").createSignedUrl(path, 3600).then(function (res) {
      return res.error || !res.data ? "" : res.data.signedUrl;
    });
  }
  function uploadAvatar(file) {
    var old = data.profile && data.profile.avatar_path;
    var path = uid() + "/avatar-" + Date.now() + "." + AVATAR_TYPES[file.type];
    return db().storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false }).then(function (res) {
      if (res.error) throw res.error;
      return upsertProfile({ avatar_path: path });
    }).then(function () {
      if (old && old !== path) db().storage.from("avatars").remove([old]);
      return signedAvatar(path);
    }).then(function (url) { data.avatarUrl = url; });
  }

  /* rig */
  function rigSection() {
    var status = h("p", { class: "acct-status", role: "status" });
    var rig = data.rig || {};
    var inputs = {};
    var grid = h("div", { class: "acct-grid" });
    RIG_FIELDS.forEach(function (f) {
      var attrs = { id: "rig-" + f.k, type: f.type || "text", placeholder: f.ph, maxlength: f.type ? null : "80", value: rig[f.k] == null ? "" : String(rig[f.k]) };
      if (f.type === "number") { attrs.min = "1900"; attrs.max = "2100"; attrs.inputmode = "numeric"; }
      inputs[f.k] = h("input", attrs);
      grid.appendChild(h("div", {}, [h("label", { for: "rig-" + f.k, text: f.label }), inputs[f.k]]));
    });
    var notes = h("textarea", { id: "rig-notes", rows: "3", maxlength: "1000", placeholder: "Anything else about your rig, like recovery gear, fridge, roof tent\u2026" });
    notes.value = rig.notes || "";
    var save = h("button", { type: "button", class: "btn", text: "Save rig", onclick: function () {
      var row = { user_id: uid(), notes: notes.value.trim() || null };
      RIG_FIELDS.forEach(function (f) {
        var v = inputs[f.k].value.trim();
        row[f.k] = v === "" ? null : (f.type === "number" ? parseInt(v, 10) : v);
      });
      if (row.year != null && (isNaN(row.year) || row.year < 1900 || row.year > 2100)) { setStatus(status, "Year must be between 1900 and 2100.", "err"); return; }
      save.disabled = true;
      db().from("rigs").upsert(row, { onConflict: "user_id" }).select().single().then(function (res) {
        if (res.error) throw res.error;
        data.rig = res.data;
        setStatus(status, "Rig saved.", "ok");
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { save.disabled = false; });
    } });
    return section("About your rig", "Make, model, year and mods.", [grid, h("label", { for: "rig-notes", text: "Notes" }), notes, save, status]);
  }

  /* preferences */
  function prefsSection() {
    var status = h("p", { class: "acct-status", role: "status" });
    var boxes = {};
    var wrap = h("div", { class: "acct-chips", role: "group", "aria-label": "Activity preferences" });
    ACTIVITIES.forEach(function (a) {
      var cb = h("input", { type: "checkbox", id: "pref-" + a.id, value: a.id });
      cb.checked = data.prefs.indexOf(a.id) >= 0;
      boxes[a.id] = cb;
      wrap.appendChild(h("label", { class: "acct-chip", for: "pref-" + a.id }, [cb, h("span", { text: a.label })]));
    });
    var save = h("button", { type: "button", class: "btn", text: "Save preferences", onclick: function () {
      var picked = ACTIVITIES.filter(function (a) { return boxes[a.id].checked; }).map(function (a) { return a.id; });
      save.disabled = true;
      db().from("preferences").upsert({ user_id: uid(), activities: picked }, { onConflict: "user_id" }).select().single().then(function (res) {
        if (res.error) throw res.error;
        data.prefs = res.data.activities || [];
        setStatus(status, "Preferences saved.", "ok");
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { save.disabled = false; });
    } });
    return section("Activity preferences", "Pick as many as you like.", [wrap, save, status]);
  }

  /* itineraries */
  function currentItinerary() {
    var T = window.TrailTrip;
    if (!T || !T.state || !T.state.dest) return null;
    var s = T.state, d = s.dest;
    return {
      v: 1,
      dest: { name: d.name, state: d.state, display: d.display, lat: d.lat, lon: d.lon, source: d.source, packId: d.packId || null, radiusMi: d.radiusMi },
      acts: Object.assign({}, s.acts),
      length: s.length,
      mode: s.mode,
      picks: (s.picks || []).slice(),
      tripStops: (s.tripStops || []).slice()
    };
  }
  function destName(it) {
    var d = it && it.dest;
    return d ? (d.display || (d.name && d.state ? d.name + ", " + d.state : d.name) || "Unknown destination") : "Unknown destination";
  }
  function summary(row) {
    var it = row.data || {};
    var n = (it.tripStops || []).length, p = (it.picks || []).length;
    var bits = [destName(it), n + " stop" + (n === 1 ? "" : "s") + " on trip"];
    if (p) bits.push(p + " selected");
    return bits.join(" \u00b7 ");
  }
  function itinerarySection() {
    var status = h("p", { class: "acct-status", role: "status" });
    var list = h("ul", { class: "acct-list" });
    var nameIn = h("input", { id: "itin-name", type: "text", maxlength: "80", placeholder: "Name this itinerary, like Ouray weekend" });
    var saveBtn = h("button", { type: "button", class: "btn", text: "Save current trip", onclick: function () {
      var it = currentItinerary();
      var name = nameIn.value.trim();
      if (!it) { setStatus(status, "Load a destination on the planner first.", "err"); return; }
      if (!name) { setStatus(status, "Give the itinerary a name.", "err"); nameIn.focus(); return; }
      saveBtn.disabled = true;
      db().from("itineraries").insert({ user_id: uid(), name: name, data: it }).select().single().then(function (res) {
        if (res.error) throw res.error;
        data.itins.unshift(res.data);
        nameIn.value = "";
        paintList();
        setStatus(status, "Saved \u201c" + name + "\u201d.", "ok");
      }).catch(function (e) { setStatus(status, errMsg(e), "err"); }).then(function () { saveBtn.disabled = false; });
    } });

    function paintList() {
      list.textContent = "";
      if (!data.itins.length) { list.appendChild(h("li", { class: "acct-empty", text: "No saved itineraries yet." })); return; }
      data.itins.forEach(function (row) { list.appendChild(itemRow(row)); });
    }
    function itemRow(row) {
      var li = h("li", { class: "acct-item" });
      function view() {
        li.textContent = "";
        var del = h("button", { type: "button", class: "btn alt sm danger", text: "Delete", onclick: function () {
          del.textContent = "Confirm delete";
          del.classList.add("armed");
          del.onclick = function () {
            del.disabled = true;
            db().from("itineraries").delete().eq("id", row.id).then(function (res) {
              if (res.error) throw res.error;
              data.itins = data.itins.filter(function (r) { return r.id !== row.id; });
              paintList();
              setStatus(status, "Deleted.", "ok");
            }).catch(function (e) { del.disabled = false; setStatus(status, errMsg(e), "err"); });
          };
          setTimeout(function () { if (li.contains(del) && !del.disabled) view(); }, 5000);
        } });
        li.appendChild(h("div", { class: "acct-item-main" }, [
          h("b", { text: row.name }),
          h("span", { text: summary(row) })
        ]));
        li.appendChild(h("div", { class: "acct-item-btns" }, [
          h("button", { type: "button", class: "btn sm", text: "Load", onclick: function () { loadItinerary(row, status); } }),
          h("button", { type: "button", class: "btn alt sm", text: "Rename", onclick: edit }),
          del
        ]));
      }
      function edit() {
        li.textContent = "";
        var inp = h("input", { type: "text", maxlength: "80", "aria-label": "New itinerary name", value: row.name });
        function commit() {
          var v = inp.value.trim();
          if (!v) { setStatus(status, "Give the itinerary a name.", "err"); return; }
          db().from("itineraries").update({ name: v }).eq("id", row.id).select().single().then(function (res) {
            if (res.error) throw res.error;
            row.name = res.data.name; row.updated_at = res.data.updated_at;
            setStatus(status, "Renamed.", "ok"); view();
          }).catch(function (e) { setStatus(status, errMsg(e), "err"); });
        }
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); commit(); } else if (e.key === "Escape") { e.stopPropagation(); view(); } });
        li.appendChild(h("div", { class: "acct-item-main" }, [inp]));
        li.appendChild(h("div", { class: "acct-item-btns" }, [
          h("button", { type: "button", class: "btn sm", text: "Save", onclick: commit }),
          h("button", { type: "button", class: "btn alt sm", text: "Cancel", onclick: view })
        ]));
        inp.focus(); inp.select();
      }
      view();
      return li;
    }
    paintList();
    return section("Saved itineraries", "Saves the current destination, activities, trip length, mode, and the stops you selected or added to your trip.", [
      h("label", { for: "itin-name", text: "Itinerary name" }), nameIn, saveBtn, status, list
    ]);
  }

  function loadItinerary(row, status) {
    var T = window.TrailTrip, it = row.data || {};
    if (!T || !T.applyDestination || !it.dest || !it.dest.lat) { setStatus(status, "This itinerary can't be loaded on this page.", "err"); return; }
    setStatus(status, "Loading \u201c" + row.name + "\u201d\u2026");
    var s = T.state;
    if (it.acts) Object.keys(s.acts).forEach(function (k) { if (k in it.acts) s.acts[k] = !!it.acts[k]; });
    if (it.length) s.length = it.length;
    if (it.mode) s.mode = it.mode;
    var dest = Object.assign({}, it.dest);
    T.applyDestination(dest).then(function () {
      var cat = T.getCatalog ? T.getCatalog() : null;
      function keep(arr) { return (arr || []).filter(function (k) { return typeof k === "string" && (!cat || cat[k]); }); }
      var trip = keep(it.tripStops), picks = keep(it.picks);
      var lost = (it.tripStops || []).length + (it.picks || []).length - trip.length - picks.length;
      s.tripStops = trip; s.picks = picks;
      if (T.persistPicks) T.persistPicks();
      if (T.syncSwitches) T.syncSwitches();
      T.renderAll();
      var di = document.getElementById("dest");
      if (di) di.value = destName(it);
      setStatus(status, "Loaded \u201c" + row.name + "\u201d." + (lost > 0 ? " " + lost + " saved stop" + (lost === 1 ? "" : "s") + " could not be matched in the current place lists." : ""), lost > 0 ? "" : "ok");
      closePanel();
      var card = document.getElementById("plan-card");
      if (card) { card.open = true; card.scrollIntoView({ behavior: "smooth", block: "start" }); }
    }).catch(function (e) { setStatus(status, errMsg(e), "err"); });
  }

  /* ---------- data loading ---------- */
  function loadAccountData() {
    var id = uid();
    if (!id) { data = { profile: null, rig: null, prefs: [], itins: [], avatarUrl: "" }; loadedFor = null; return Promise.resolve(); }
    var c = db();
    return Promise.all([
      c.from("profiles").select("*").eq("id", id).maybeSingle(),
      c.from("rigs").select("*").eq("user_id", id).maybeSingle(),
      c.from("preferences").select("*").eq("user_id", id).maybeSingle(),
      c.from("itineraries").select("*").order("updated_at", { ascending: false })
    ]).then(function (r) {
      data.profile = r[0].data || null;
      data.rig = r[1].data || null;
      data.prefs = (r[2].data && r[2].data.activities) || [];
      data.itins = r[3].data || [];
      var failed = r.filter(function (x) { return x.error; })[0];
      if (failed) console.error("TK Adventure Co. account load:", failed.error);
      return signedAvatar(data.profile && data.profile.avatar_path);
    }).then(function (url) { data.avatarUrl = url; loadedFor = id; });
  }

  function onAuthChange() {
    var id = uid();
    var p = (id && id !== loadedFor) || !id ? loadAccountData() : Promise.resolve();
    p.catch(function (e) { console.error(e); }).then(function () {
      if (window.TrailTrip && TrailTrip.applyAccountPrefs) TrailTrip.applyAccountPrefs(data.prefs);
      refreshHeaderButton();
      /* Don't rebuild an in-progress sign-in form when the initial session
         arrives; testers may already be typing. Rebuild when signed in (to
         show account data) or when the sign-in fields are not on screen. */
      if (overlay && !overlay.hidden) {
        if (uid() || !panel.querySelector("#acct-user")) render();
      }
    });
  }

  function start() {
    mountHeaderButton();
    A.onChange(onAuthChange);
    A.init().catch(function (e) {
      console.error("TK Adventure Co. accounts:", e);
      if (headBtn) { headBtn.querySelector(".acct-btn-txt").textContent = "Accounts unavailable"; headBtn.disabled = true; }
    });
  }
  /* Extra account sections (club management lives in js/club-manage.js). */
  function loadExtra(src, then) {
    var sc = document.createElement("script");
    sc.src = src; sc.async = true;
    if (then) sc.onload = then;
    document.head.appendChild(sc);
  }
  window.TT_ACCOUNT = {
    open: openPanel, close: closePanel,
    h: h, db: db, uid: uid, section: section, setStatus: setStatus, errMsg: errMsg,
    registerSection: function (fn) {
      extraSections.push(fn);
      if (overlay && !overlay.hidden && A.user()) render();
    }
  };
  /* club-common.js (shared helpers) first, unless the page already loaded it; then club-manage.js. */
  if (window.TT_CLUBX) loadExtra("js/club-manage.js");
  else loadExtra("js/club-common.js", function () { loadExtra("js/club-manage.js"); });
  loadExtra("js/notify.js");
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
