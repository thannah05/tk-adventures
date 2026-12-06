/* TK Adventure Co. club management. Loaded by js/account.js after js/club-common.js.
   Used in two places: the "Your clubs" section of the account portal, and the manage view on club.html.
   A person logs in personally. Presidents and sponsors plan the club's activities and edit its details;
   presidents also manage members and roles; any member can leave. Every rule is enforced by row level
   security and security-definer functions (supabase/clubs.sql and supabase/club_pages.sql), not by this page. */
(function () {
  "use strict";
  var T = window.TT_ACCOUNT, X = window.TT_CLUBX;
  if (!T || !T.registerSection || !X) return;
  var h = T.h, db = T.db, setStatus = T.setStatus, errMsg = T.errMsg;

  var DIFFS = [["", "Not set"], ["easy", "Easy"], ["moderate", "Moderate"], ["difficult", "Difficult"], ["extreme", "Extreme"]];
  var ROLE_LABEL = { president: "President", sponsor: "Sponsor", member: "Member" };
  var CLUB_COLS = "id, name, home_base, description, website_url, contact_link, vehicle_focus, is_sample";

  var todayStr = X.todayStr;
  function when(a) { return X.fmtDate(a.event_date) + (a.start_time ? " \u00b7 " + X.fmtTime(a.start_time) : ""); }
  function chip(text, cls) { return h("span", { class: "acct-chiplet" + (cls ? " " + cls : ""), text: text }); }
  function isOfficer(role) { return role === "president" || role === "sponsor"; }

  /* Friendly text for database errors (constraint names come from the SQL files). */
  function clubErr(e) {
    var m = (e && e.message) || "", c = e && e.code;
    if (/clubs_name_lower_key/.test(m)) return "A club with that name already exists. Pick a different name.";
    if (/clubs_name_len/.test(m)) return "The club name needs 2 to 80 characters.";
    if (/clubs_website_url/.test(m)) return "The website must start with http:// or https://.";
    if (/clubs_contact_link/.test(m)) return "The contact link must start with http://, https:// or mailto:.";
    if (/clubs_(description|home_base)_len/.test(m)) return "One of the text fields is too long.";
    if (/clubs_vehicle_focus/.test(m)) return "Pick a vehicle focus from the list.";
    if (/already in this club/i.test(m)) return "You are already in this club.";
    if (/Sign in to join/i.test(m)) return "Sign in to join a club.";
    if (/That club was not found/i.test(m)) return "That club was not found.";
    if (/row-level security|permission denied/i.test(m)) return "You don't have permission to do that.";
    return errMsg(e);
  }
  /* armed two-step button: first click arms, second click runs */
  function armButton(btn, label, armedLabel, run) {
    btn.addEventListener("click", function () {
      if (!btn.classList.contains("armed")) {
        btn.textContent = armedLabel; btn.classList.add("armed");
        setTimeout(function () { if (btn.classList.contains("armed") && !btn.disabled) { btn.textContent = label; btn.classList.remove("armed"); } }, 5000);
        return;
      }
      run();
    });
  }
  function normWebsite(v) {
    v = (v || "").trim();
    if (!v) return "";
    return /^https?:\/\//i.test(v) ? v : (/^[^\s@\/]+\.[^\s@]+/.test(v) ? "https://" + v : v);
  }
  function normContact(v) {
    v = (v || "").trim();
    if (!v) return "";
    if (/^(https?:\/\/|mailto:)/i.test(v)) return v;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "mailto:" + v;
    return /^[^\s@\/]+\.[^\s@]+/.test(v) ? "https://" + v : v;
  }

  /* ---------- club detail fields (shared by create and edit) ---------- */
  function clubFields(pre, idp) {
    pre = pre || {};
    function inp(key, label, attrs) {
      var el = h("input", Object.assign({ id: idp + key, type: "text", maxlength: "120" }, attrs || {}));
      el.value = pre[key] == null ? "" : pre[key];
      return { label: h("label", { for: idp + key, text: label }), input: el };
    }
    var name = inp("name", "Club name", { maxlength: "80", placeholder: "Front Range Jeep Club" });
    var home = inp("home_base", "Home area or city", { placeholder: "Denver, CO" });
    var focus = h("select", { id: idp + "vehicle_focus", class: "acct-select" }, X.VEHICLE.map(function (v) { return h("option", { value: v[0], text: v[1] }); }));
    focus.value = pre.vehicle_focus || "";
    var desc = h("textarea", { id: idp + "description", rows: "4", maxlength: "1000", placeholder: "Who the club is for, how often you meet, how to join\u2026" });
    desc.value = pre.description || "";
    var site = inp("website_url", "Website (optional)", { maxlength: "300", placeholder: "https://yourclub.org", inputmode: "url", autocapitalize: "none" });
    var contact = inp("contact_link", "Contact link or email (optional)", { maxlength: "300", placeholder: "Facebook group link or club@example.com", autocapitalize: "none" });
    var nodes = [
      name.label, name.input, home.label, home.input,
      h("label", { for: idp + "vehicle_focus", text: "Vehicle focus" }), focus,
      h("label", { for: idp + "description", text: "Description" }), desc,
      site.label, site.input, contact.label, contact.input
    ];
    return {
      nodes: nodes,
      focusEl: name.input,
      read: function () {
        var out = {
          name: name.input.value.trim(), home_base: home.input.value.trim() || null,
          vehicle_focus: focus.value || null, description: desc.value.trim() || null,
          website_url: normWebsite(site.input.value) || null, contact_link: normContact(contact.input.value) || null
        };
        if (out.name.length < 2) return { error: "Give the club a name (at least 2 characters).", focus: name.input };
        if (out.website_url && !/^https?:\/\//i.test(out.website_url)) return { error: "The website must start with http:// or https://.", focus: site.input };
        if (out.contact_link && !/^(https?:\/\/|mailto:)/i.test(out.contact_link)) return { error: "The contact link must be a web link or an email address.", focus: contact.input };
        return { value: out };
      }
    };
  }

  /* ---------- create a club ---------- */
  function createForm(onCreated) {
    var f = clubFields({}, "cc-");
    var st = h("p", { class: "acct-status", role: "status" });
    var save = h("button", { type: "submit", class: "btn", text: "Create club" });
    return h("form", { class: "club-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      var r = f.read();
      if (r.error) { setStatus(st, r.error, "err"); r.focus.focus(); return; }
      var v = r.value;
      save.disabled = true; setStatus(st, "Creating\u2026");
      db().rpc("club_create", {
        p_name: v.name, p_home_base: v.home_base, p_description: v.description,
        p_website_url: v.website_url, p_contact_link: v.contact_link, p_vehicle_focus: v.vehicle_focus
      }).then(function (res) {
        if (res.error) throw res.error;
        setStatus(st, "Club created. You are its president.", "ok");
        if (onCreated) onCreated(res.data, v);
      }).catch(function (err) { setStatus(st, clubErr(err), "err"); }).then(function () { save.disabled = false; });
    } }, [
      h("h4", { text: "Start a club" }),
      h("p", { class: "acct-hint", text: "You become the club's president. The club gets a public page that anyone can read, so only add details you want public." })
    ].concat(f.nodes, [h("div", { class: "club-form-btns" }, [save]), st]));
  }

  /* ---------- manage one club ----------
     m = { role, clubs: {full club row} }
     opts: onChange(club)  the details were saved
           onMembership()  my own role changed or I left; reload
           onDeleted()     the club was deleted
           onActivities()  an activity was added, edited or deleted
           idp             prefix for element ids */
  function manager(m, opts) {
    opts = opts || {};
    var P = opts.idp || "";   /* id prefix, so the page and the account portal never share element ids */
    var club = m.clubs || {};
    var role = m.role;
    var officer = isOfficer(role);
    var body = h("div", { class: "club-body" });
    var status = h("p", { class: "acct-status", role: "status" });
    var list = h("ul", { class: "acct-list" });
    var formBox = h("div", { class: "club-form-box" });
    var rosterBox = h("div", { class: "club-roster" });
    var acts = [];

    function paintList() {
      list.textContent = "";
      var shown = officer ? acts : acts.filter(function (a) { return a.status === "published" && a.event_date >= todayStr(); });
      if (!shown.length) { list.appendChild(h("li", { class: "acct-empty", text: officer ? "No activities yet. Add the first one below." : "No upcoming activities yet." })); return; }
      shown.forEach(function (a) { list.appendChild(actRow(a)); });
    }
    function actRow(a) {
      var li = h("li", { class: "acct-item" });
      var meta = [when(a)];
      if (a.meeting_point) meta.push("Meet: " + a.meeting_point);
      if (a.trail) meta.push("Trail: " + a.trail);
      if (a.difficulty) meta.push(X.cap(a.difficulty));
      var main = h("div", { class: "acct-item-main" }, [h("b", { text: a.title }), h("span", { text: meta.join(" \u00b7 ") })]);
      main.appendChild(h("div", { class: "club-tags" }, [
        a.status === "draft" ? chip("Draft (only officers see it)", "draft") : null,
        a.is_sample ? chip("Sample data", "sample") : null,
        officer && a.event_date < todayStr() ? chip("Past", "past") : null
      ]));
      li.appendChild(main);
      if (officer) {
        var del = h("button", { type: "button", class: "btn alt sm danger", text: "Delete" });
        armButton(del, "Delete", "Confirm delete", function () {
          del.disabled = true;
          db().from("club_activities").delete().eq("id", a.id).select().then(function (res) {
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error("That activity could not be deleted (you may not be an officer of this club).");
            acts = acts.filter(function (x) { return x.id !== a.id; });
            paintList(); setStatus(status, "Deleted \u201c" + a.title + "\u201d.", "ok"); if (opts.onActivities) opts.onActivities();
          }).catch(function (e) { del.disabled = false; setStatus(status, errMsg(e), "err"); });
        });
        li.appendChild(h("div", { class: "acct-item-btns" }, [
          h("button", { type: "button", class: "btn alt sm", text: "Edit", onclick: function () { openForm(a); } }), del
        ]));
      }
      return li;
    }

    /* the activity form (unchanged from the first club release) */
    function openForm(a) {
      var editing = !!a, pre = a || { status: "published" };
      var id = P + "cf-" + club.id.slice(0, 8) + "-";
      function field(label, key, attrs) {
        var inp = h("input", Object.assign({ id: id + key, type: "text", maxlength: "200" }, attrs || {}));
        inp.value = pre[key] == null ? "" : (key === "start_time" ? String(pre[key]).slice(0, 5) : pre[key]);
        return { label: h("label", { for: id + key, text: label }), input: inp };
      }
      var title = field("Activity title", "title", { maxlength: "100", placeholder: "Trail run, club meeting, camp weekend\u2026" });
      var date = field("Date", "event_date", { type: "date" });
      var time = field("Start time", "start_time", { type: "time" });
      var meet = field("Meeting point", "meeting_point", { placeholder: "Where the group meets" });
      var dest = field("Destination", "destination", { placeholder: "Town, park or area" });
      var trail = field("Trail", "trail", { maxlength: "120", placeholder: "Trail or route name" });
      var diff = h("select", { id: id + "difficulty", class: "acct-select" }, DIFFS.map(function (d) { return h("option", { value: d[0], text: d[1] }); }));
      diff.value = pre.difficulty || "";
      var desc = h("textarea", { id: id + "description", rows: "3", maxlength: "2000", placeholder: "What to expect, what to bring, how to sign up\u2026" });
      desc.value = pre.description || "";
      var pub = h("input", { type: "checkbox", id: id + "pub" });
      pub.checked = pre.status !== "draft";
      var fstatus = h("p", { class: "acct-status", role: "status" });
      var save = h("button", { type: "submit", class: "btn", text: editing ? "Save changes" : "Add activity" });
      var cancel = h("button", { type: "button", class: "btn alt", text: "Cancel", onclick: function () { formBox.textContent = ""; showAddButton(); } });
      var form = h("form", { class: "club-form", novalidate: true, onsubmit: function (e) {
        e.preventDefault();
        var t = title.input.value.trim();
        if (!t) { setStatus(fstatus, "Give the activity a title.", "err"); title.input.focus(); return; }
        if (!date.input.value) { setStatus(fstatus, "Pick a date.", "err"); date.input.focus(); return; }
        var row = {
          title: t, event_date: date.input.value, start_time: time.input.value || null,
          meeting_point: meet.input.value.trim() || null, destination: dest.input.value.trim() || null,
          trail: trail.input.value.trim() || null, difficulty: diff.value || null,
          description: desc.value.trim() || null, status: pub.checked ? "published" : "draft"
        };
        save.disabled = true; setStatus(fstatus, "Saving\u2026");
        var q = editing
          ? db().from("club_activities").update(row).eq("id", a.id).select().single()
          : db().from("club_activities").insert(Object.assign({ club_id: club.id, created_by: T.uid() }, row)).select().single();
        q.then(function (res) {
          if (res.error) throw res.error;
          if (editing) acts = acts.map(function (x) { return x.id === a.id ? res.data : x; });
          else acts.push(res.data);
          sortActs(); paintList();
          formBox.textContent = ""; showAddButton();
          if (opts.onActivities) opts.onActivities();
          setStatus(status, (editing ? "Saved \u201c" : "Added \u201c") + res.data.title + "\u201d." + (res.data.status === "published" ? " It now shows on the club page and the Clubs page." : " It is a draft, so only officers see it."), "ok");
        }).catch(function (err) {
          save.disabled = false;
          setStatus(fstatus, /row-level security|permission denied|42501/i.test(err && err.message || "") ? "You are not an officer of this club, so you can't plan its activities." : errMsg(err), "err");
        });
      } }, [
        h("h4", { text: editing ? "Edit activity" : "Add an activity" }),
        title.label, title.input,
        h("div", { class: "acct-grid" }, [h("div", {}, [date.label, date.input]), h("div", {}, [time.label, time.input])]),
        meet.label, meet.input, dest.label, dest.input,
        h("div", { class: "acct-grid" }, [h("div", {}, [trail.label, trail.input]), h("div", {}, [h("label", { for: id + "difficulty", text: "Difficulty" }), diff])]),
        h("label", { for: id + "description", text: "Description" }), desc,
        h("label", { class: "club-pub", for: id + "pub" }, [pub, h("span", { text: " Publish on the club page (uncheck to save as a draft)" })]),
        h("div", { class: "club-form-btns" }, [save, cancel]), fstatus
      ]);
      formBox.textContent = ""; formBox.appendChild(form);
      title.input.focus();
    }
    function showAddButton() {
      if (!officer) return;
      formBox.textContent = "";
      formBox.appendChild(h("button", { type: "button", class: "btn", text: "Add an activity", onclick: function () { openForm(null); } }));
    }
    function sortActs() { acts.sort(function (x, y) { return (x.event_date + (x.start_time || "")) < (y.event_date + (y.start_time || "")) ? -1 : 1; }); }

    /* members: officers see the list, the president edits it */
    function paintRoster() {
      rosterBox.textContent = "";
      if (!officer) return;
      var president = role === "president";
      var rs = h("p", { class: "acct-status", role: "status" });
      var ul = h("ul", { class: "acct-list" });
      rosterBox.appendChild(h("h4", { text: "Members" }));
      rosterBox.appendChild(ul);
      function load() {
        db().rpc("club_roster", { p_club: club.id }).then(function (res) {
          if (res.error) throw res.error;
          ul.textContent = "";
          (res.data || []).forEach(function (r) {
            var mine = r.user_id === T.uid();
            var who = r.display_name || r.username || "Member";
            var li = h("li", { class: "acct-item" }, [h("div", { class: "acct-item-main" }, [
              h("b", { text: who + (mine ? " (you)" : "") }),
              h("span", { text: (r.username ? "@" + r.username + (president ? "" : " \u00b7 " + (ROLE_LABEL[r.role] || r.role)) : (ROLE_LABEL[r.role] || r.role)) })
            ])]);
            if (president) {
              var sel = h("select", { class: "acct-select club-role", "aria-label": "Role for " + who }, ["president", "sponsor", "member"].map(function (k) {
                return h("option", { value: k, text: ROLE_LABEL[k] });
              }));
              sel.value = r.role;
              sel.addEventListener("change", function () {
                var nv = sel.value;
                sel.disabled = true;
                db().rpc("club_set_role", { p_club: club.id, p_user: r.user_id, p_role: nv }).then(function (x) {
                  if (x.error) throw x.error;
                  setStatus(rs, who + " is now " + ROLE_LABEL[nv].toLowerCase() + ".", "ok");
                  if (mine) { if (opts.onMembership) opts.onMembership(); } else load();
                }).catch(function (e) { sel.value = r.role; sel.disabled = false; setStatus(rs, clubErr(e), "err"); });
              });
              var btns = [sel];
              if (!mine) {
                var rm = h("button", { type: "button", class: "btn alt sm danger", text: "Remove" });
                armButton(rm, "Remove", "Confirm remove", function () {
                  rm.disabled = true;
                  db().rpc("club_remove_member", { p_club: club.id, p_user: r.user_id }).then(function (x) {
                    if (x.error) throw x.error; setStatus(rs, "Removed " + who + ".", "ok"); load();
                  }).catch(function (e) { rm.disabled = false; setStatus(rs, clubErr(e), "err"); });
                });
                btns.push(rm);
              }
              li.appendChild(h("div", { class: "acct-item-btns" }, btns));
            }
            ul.appendChild(li);
          });
        }).catch(function (e) { setStatus(rs, clubErr(e), "err"); });
      }
      load();
      if (president) {
        var uidp = P + "ru-" + club.id.slice(0, 8);
        var un = h("input", { type: "text", id: uidp, placeholder: "Username or email", autocapitalize: "none", spellcheck: "false", maxlength: "120" });
        var rl = h("select", { class: "acct-select", "aria-label": "Role for the new member" }, [
          h("option", { value: "member", text: "Member" }),
          h("option", { value: "sponsor", text: "Sponsor (can plan activities)" }),
          h("option", { value: "president", text: "President" })
        ]);
        var add = h("button", { type: "button", class: "btn alt", text: "Add member", onclick: function () {
          var v = un.value.trim(); if (!v) { setStatus(rs, "Enter a username or email.", "err"); return; }
          add.disabled = true;
          db().rpc("club_add_member", { p_club: club.id, p_identifier: v, p_role: rl.value }).then(function (x) {
            if (x.error) throw x.error; un.value = ""; setStatus(rs, "Added " + v + " as " + ROLE_LABEL[rl.value].toLowerCase() + ".", "ok"); load();
          }).catch(function (e) { setStatus(rs, clubErr(e), "err"); }).then(function () { add.disabled = false; });
        } });
        rosterBox.appendChild(h("label", { for: uidp, text: "Add a member by username or email" }));
        rosterBox.appendChild(h("div", { class: "club-add-row" }, [un, rl, add]));
      }
      rosterBox.appendChild(rs);
    }

    /* edit club details (president or sponsor) */
    function editBlock() {
      var f = clubFields(club, P + "ce-" + club.id.slice(0, 8) + "-");
      var st = h("p", { class: "acct-status", role: "status" });
      var save = h("button", { type: "submit", class: "btn", text: "Save club details" });
      var form = h("form", { class: "club-form", novalidate: true, onsubmit: function (e) {
        e.preventDefault();
        var r = f.read();
        if (r.error) { setStatus(st, r.error, "err"); r.focus.focus(); return; }
        save.disabled = true; setStatus(st, "Saving\u2026");
        db().from("clubs").update(r.value).eq("id", club.id).select(CLUB_COLS).then(function (res) {
          if (res.error) throw res.error;
          if (!res.data || !res.data.length) throw new Error("You don't have permission to edit this club.");
          club = Object.assign(club, res.data[0]); m.clubs = club;
          setStatus(st, "Saved. The club page is updated.", "ok");
          if (opts.onChange) opts.onChange(club);
        }).catch(function (err) { setStatus(st, clubErr(err), "err"); }).then(function () { save.disabled = false; });
      } }, f.nodes.concat([h("div", { class: "club-form-btns" }, [save]), st]));
      return h("details", { class: "club-manage club-edit" }, [h("summary", { text: "Edit club details" }), form]);
    }

    /* leave / delete */
    function dangerBlock() {
      var st = h("p", { class: "acct-status", role: "status" });
      var kids = [];
      var leave = h("button", { type: "button", class: "btn alt sm danger", text: "Leave club" });
      armButton(leave, "Leave club", "Confirm: leave this club", function () {
        leave.disabled = true;
        db().rpc("club_leave", { p_club: club.id }).then(function (x) {
          if (x.error) throw x.error;
          setStatus(st, "You left " + club.name + ".", "ok");
          if (opts.onMembership) opts.onMembership(true);
        }).catch(function (e) { leave.disabled = false; leave.classList.remove("armed"); leave.textContent = "Leave club"; setStatus(st, clubErr(e), "err"); });
      });
      kids.push(leave);
      if (role === "president" && !club.is_sample) {
        var del = h("button", { type: "button", class: "btn alt sm danger", text: "Delete club" });
        armButton(del, "Delete club", "Confirm: delete club and its activities", function () {
          del.disabled = true;
          db().from("clubs").delete().eq("id", club.id).select("id").then(function (res) {
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error("This club could not be deleted.");
            setStatus(st, "Club deleted.", "ok");
            if (opts.onDeleted) opts.onDeleted();
          }).catch(function (e) { del.disabled = false; del.classList.remove("armed"); del.textContent = "Delete club"; setStatus(st, clubErr(e), "err"); });
        });
        kids.push(del);
      }
      return h("div", { class: "club-danger" }, [h("h4", { text: "Membership" }), h("div", { class: "club-form-btns" }, kids), st]);
    }

    body.appendChild(h("h4", { text: officer ? "Club activities" : "Upcoming club activities" }));
    body.appendChild(list); body.appendChild(formBox); body.appendChild(status);
    if (officer) body.appendChild(rosterBox);
    if (officer) body.appendChild(editBlock());
    body.appendChild(dangerBlock());
    if (officer) paintRoster();

    db().from("club_activities").select("*").eq("club_id", club.id).order("event_date", { ascending: true }).then(function (res) {
      if (res.error) throw res.error;
      acts = res.data || []; sortActs(); paintList(); showAddButton();
    }).catch(function (e) { setStatus(status, errMsg(e), "err"); });
    return body;
  }

  /* ---------- the "Your clubs" section of the account portal ---------- */
  T.registerSection(function (user) {
    var box = h("div", { class: "club-cards" }, [h("p", { class: "acct-hint", text: "Loading your clubs\u2026" })]);
    var createBox = h("details", { class: "club-manage club-create", id: "club-create-box" }, [h("summary", { text: "Start a club" })]);
    var made = h("p", { class: "acct-status", role: "status" });
    function paintCreate() {
      createBox.textContent = "";
      createBox.appendChild(h("summary", { text: "Start a club" }));
      createBox.appendChild(createForm(function (id, v) {
        createBox.open = false;
        made.textContent = "";
        made.className = "acct-status ok";
        made.appendChild(document.createTextNode("Created \u201c" + v.name + "\u201d. "));
        made.appendChild(h("a", { href: X.clubUrl(id), text: "Open the club page" }));
        paintCreate(); load();
      }));
    }
    paintCreate();
    var picker = h("div", { class: "club-picker", id: "club-picker" }, [h("p", { class: "acct-hint", text: "Loading clubs\u2026" })]);
    var sec = T.section("Your clubs", "Join a club from the list, or start one. Joining makes you a member; presidents and sponsors plan activities, and published ones show on the club page.", [picker, box, made, createBox]);
    if (X.wantCreate) {
      /* Opened from "Start a club". Keep the flag a moment so a quick re-render (session restore) also opens it. */
      createBox.open = true;
      setTimeout(function () { X.wantCreate = false; try { createBox.scrollIntoView({ block: "center" }); } catch (e) { /* ignore */ } }, 800);
    }
    function paintPicker(all, mine) {
      picker.textContent = "";
      picker.appendChild(h("p", { class: "acct-hint", text: "Pick a club to join. You join as a member; a president can change your role later." }));
      if (!all.length) { picker.appendChild(h("p", { class: "acct-empty", text: "No clubs to join yet. Start one below." })); return; }
      var q = h("input", { type: "search", id: "club-pick-q", class: "club-pick-q", placeholder: "Filter by name or area", "aria-label": "Filter clubs" });
      var list = h("div", { class: "club-pick-list" });
      function show() {
        var term = (q.value || "").trim().toLowerCase();
        list.textContent = "";
        all.forEach(function (c) {
          var hay = ((c.name || "") + " " + (c.home_base || "")).toLowerCase();
          if (term && hay.indexOf(term) < 0) return;
          var mem = mine[c.id];
          var row = h("div", { class: "club-pick-row" });
          var main = h("div", { class: "acct-item-main" }, [
            h("a", { class: "club-card-name", href: X.clubUrl(c.id), text: c.name }),
            h("span", { text: [c.home_base, X.vehicleLabel(c.vehicle_focus)].filter(Boolean).join(" \u00b7 ") || " " })
          ]);
          row.appendChild(main);
          if (mem) {
            row.appendChild(chip(ROLE_LABEL[mem] || mem, isOfficer(mem) ? "officer" : ""));
            if (mem === "member") {
              var lv = h("button", { type: "button", class: "btn alt sm", text: "Leave" });
              lv.addEventListener("click", function () {
                lv.disabled = true;
                db().rpc("club_leave", { p_club: c.id }).then(function (r) {
                  if (r.error) throw r.error; load();
                }).catch(function (e) { lv.disabled = false; setStatus(made, clubErr(e), "err"); });
              });
              row.appendChild(lv);
            }
          } else {
            var jn = h("button", { type: "button", class: "btn sm", text: "Join" });
            jn.addEventListener("click", function () {
              jn.disabled = true;
              db().rpc("club_join", { p_club: c.id }).then(function (r) {
                if (r.error) throw r.error;
                setStatus(made, "You joined \u201c" + c.name + "\u201d as a member.", "ok");
                load();
              }).catch(function (e) { jn.disabled = false; setStatus(made, clubErr(e), "err"); });
            });
            row.appendChild(jn);
          }
          list.appendChild(row);
        });
        if (!list.firstChild) list.appendChild(h("p", { class: "acct-empty", text: "No clubs match that filter." }));
      }
      q.addEventListener("input", show);
      picker.appendChild(q); picker.appendChild(list); show();
    }
    function load() {
      Promise.all([
        db().from("clubs").select(CLUB_COLS).order("name", { ascending: true }),
        db().from("club_members").select("role, clubs(" + CLUB_COLS + ")").eq("user_id", user.id)
      ]).then(function (rs) {
        if (rs[0].error) throw rs[0].error;
        if (rs[1].error) throw rs[1].error;
        var all = rs[0].data || [];
        var rows = (rs[1].data || []).filter(function (r) { return r.clubs; });
        var mine = {};
        rows.forEach(function (r) { mine[r.clubs.id] = r.role; });
        paintPicker(all, mine);
        box.textContent = "";
        if (!rows.length) { box.appendChild(h("p", { class: "acct-empty", text: "You are not in a club yet. Join one above, or start one below." })); return; }
        rows.sort(function (a, b) { return (isOfficer(a.role) ? 0 : 1) - (isOfficer(b.role) ? 0 : 1); });
        rows.forEach(function (r) { box.appendChild(portalCard(r, load)); });
      }).catch(function (e) { box.textContent = ""; box.appendChild(h("p", { class: "acct-status err", text: clubErr(e) })); picker.textContent = ""; });
    }
    load();
    return sec;
  });

  function portalCard(m, reload) {
    var club = m.clubs, officer = isOfficer(m.role);
    var card = h("div", { class: "club-card" });
    card.appendChild(h("div", { class: "club-card-head" }, [
      h("a", { class: "club-card-name", href: X.clubUrl(club.id), text: club.name || "Club" }),
      chip(ROLE_LABEL[m.role] || m.role, officer ? "officer" : ""),
      club.is_sample ? chip("Sample data", "sample") : null
    ]));
    var sub = [club.home_base, X.vehicleLabel(club.vehicle_focus)].filter(Boolean).join(" \u00b7 ");
    if (sub) card.appendChild(h("p", { class: "acct-hint", text: sub }));
    card.appendChild(h("p", { class: "club-card-link" }, [h("a", { href: X.clubUrl(club.id), text: "Open the public club page" })]));
    var body = manager(m, { onChange: function () { reload(); }, onMembership: function () { reload(); }, onDeleted: function () { reload(); } });
    if (officer) card.appendChild(h("details", { class: "club-manage" }, [h("summary", { text: "Manage this club" }), body]));
    else card.appendChild(body);
    return card;
  }

  window.TT_CLUBUI = { manager: manager, createForm: createForm, clubErr: clubErr, ROLE_LABEL: ROLE_LABEL, isOfficer: isOfficer };
  try { window.dispatchEvent(new Event("tt-clubui")); } catch (e) { /* old browser */ }
})();
