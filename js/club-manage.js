/* TK Adventures club management, shown inside the account portal (js/account.js loads this file).
   A person logs in personally. Presidents and sponsors of a club can plan that club's activities
   here; the club president can also manage members. Members see their clubs and upcoming activities.
   Access is enforced by row level security in supabase/clubs.sql, not by this page. */
(function () {
  "use strict";
  var T = window.TT_ACCOUNT;
  if (!T || !T.registerSection) return;
  var h = T.h, db = T.db, setStatus = T.setStatus, errMsg = T.errMsg;

  var DIFFS = [["", "Not set"], ["easy", "Easy"], ["moderate", "Moderate"], ["difficult", "Difficult"], ["extreme", "Extreme"]];
  var ROLE_LABEL = { president: "President", sponsor: "Sponsor", member: "Member" };

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function fmtDate(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return iso || "";
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function fmtTime(t) {
    if (!t) return "";
    var p = String(t).split(":"), hh = +p[0], mm = p[1] || "00";
    return (hh % 12 || 12) + ":" + mm + " " + (hh < 12 ? "a.m." : "p.m.");
  }
  function when(a) { return fmtDate(a.event_date) + (a.start_time ? " \u00b7 " + fmtTime(a.start_time) : ""); }
  function chip(text, cls) { return h("span", { class: "acct-chiplet" + (cls ? " " + cls : ""), text: text }); }
  function isOfficer(role) { return role === "president" || role === "sponsor"; }

  /* ---------- one club ---------- */
  function clubCard(m) {
    var club = m.clubs || {};
    var officer = isOfficer(m.role);
    var card = h("div", { class: "club-card" });
    var head = h("div", { class: "club-card-head" }, [
      h("b", { text: club.name || "Club" }),
      chip(ROLE_LABEL[m.role] || m.role, officer ? "officer" : ""),
      club.is_sample ? chip("Sample data", "sample") : null
    ]);
    card.appendChild(head);
    if (club.home_base) card.appendChild(h("p", { class: "acct-hint", text: club.home_base }));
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
      if (a.difficulty) meta.push(a.difficulty.charAt(0).toUpperCase() + a.difficulty.slice(1));
      var titleRow = h("b", { text: a.title });
      var main = h("div", { class: "acct-item-main" }, [
        titleRow,
        h("span", { text: meta.join(" \u00b7 ") })
      ]);
      var tags = h("div", { class: "club-tags" }, [
        a.status === "draft" ? chip("Draft (only officers see it)", "draft") : null,
        a.is_sample ? chip("Sample data", "sample") : null,
        officer && a.event_date < todayStr() ? chip("Past", "past") : null
      ]);
      main.appendChild(tags);
      li.appendChild(main);
      if (officer) {
        var del = h("button", { type: "button", class: "btn alt sm danger", text: "Delete" });
        del.addEventListener("click", function () {
          if (!del.classList.contains("armed")) {
            del.textContent = "Confirm delete"; del.classList.add("armed");
            setTimeout(function () { if (del.classList.contains("armed") && !del.disabled) { del.textContent = "Delete"; del.classList.remove("armed"); } }, 5000);
            return;
          }
          del.disabled = true;
          db().from("club_activities").delete().eq("id", a.id).select().then(function (res) {
            if (res.error) throw res.error;
            if (!res.data || !res.data.length) throw new Error("That activity could not be deleted (you may not be an officer of this club).");
            acts = acts.filter(function (x) { return x.id !== a.id; });
            paintList(); setStatus(status, "Deleted \u201c" + a.title + "\u201d.", "ok");
          }).catch(function (e) { del.disabled = false; setStatus(status, errMsg(e), "err"); });
        });
        li.appendChild(h("div", { class: "acct-item-btns" }, [
          h("button", { type: "button", class: "btn alt sm", text: "Edit", onclick: function () { openForm(a); } }),
          del
        ]));
      }
      return li;
    }

    function openForm(a) {
      var editing = !!a, pre = a || { status: "published" };
      var id = "cf-" + club.id.slice(0, 8) + "-";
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
          title: t,
          event_date: date.input.value,
          start_time: time.input.value || null,
          meeting_point: meet.input.value.trim() || null,
          destination: dest.input.value.trim() || null,
          trail: trail.input.value.trim() || null,
          difficulty: diff.value || null,
          description: desc.value.trim() || null,
          status: pub.checked ? "published" : "draft"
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
          setStatus(status, (editing ? "Saved \u201c" : "Added \u201c") + res.data.title + "\u201d." + (res.data.status === "published" ? " It now shows on the Clubs page." : " It is a draft, so only officers see it."), "ok");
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
        h("label", { class: "club-pub", for: id + "pub" }, [pub, h("span", { text: " Publish on the Clubs page (uncheck to save as a draft)" })]),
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

    function paintRoster() {
      rosterBox.textContent = "";
      if (!officer) return;
      var rs = h("p", { class: "acct-status", role: "status" });
      var ul = h("ul", { class: "acct-list" });
      rosterBox.appendChild(h("h4", { text: "Members" }));
      rosterBox.appendChild(ul);
      function load() {
        db().rpc("club_roster", { p_club: club.id }).then(function (res) {
          if (res.error) throw res.error;
          ul.textContent = "";
          (res.data || []).forEach(function (r) {
            var li = h("li", { class: "acct-item" }, [h("div", { class: "acct-item-main" }, [
              h("b", { text: r.display_name || r.username || "Member" }),
              h("span", { text: (r.username ? "@" + r.username + " \u00b7 " : "") + (ROLE_LABEL[r.role] || r.role) })
            ])]);
            if (m.role === "president" && r.role !== "president") {
              var rm = h("button", { type: "button", class: "btn alt sm danger", text: "Remove" });
              rm.addEventListener("click", function () {
                if (!rm.classList.contains("armed")) { rm.textContent = "Confirm remove"; rm.classList.add("armed"); return; }
                rm.disabled = true;
                db().rpc("club_remove_member", { p_club: club.id, p_user: r.user_id }).then(function (x) {
                  if (x.error) throw x.error; setStatus(rs, "Removed.", "ok"); load();
                }).catch(function (e) { rm.disabled = false; setStatus(rs, errMsg(e), "err"); });
              });
              li.appendChild(h("div", { class: "acct-item-btns" }, [rm]));
            }
            ul.appendChild(li);
          });
        }).catch(function (e) { setStatus(rs, errMsg(e), "err"); });
      }
      load();
      if (m.role === "president") {
        var uid = "ru-" + club.id.slice(0, 8);
        var un = h("input", { type: "text", id: uid, placeholder: "Username, like kimugh", autocapitalize: "none", spellcheck: "false", maxlength: "60" });
        var rl = h("select", { class: "acct-select", "aria-label": "Role" }, [h("option", { value: "member", text: "Member" }), h("option", { value: "sponsor", text: "Sponsor (can plan activities)" })]);
        var add = h("button", { type: "button", class: "btn alt", text: "Add member", onclick: function () {
          var v = un.value.trim(); if (!v) { setStatus(rs, "Enter a username.", "err"); return; }
          add.disabled = true;
          db().rpc("club_add_member", { p_club: club.id, p_username: v, p_role: rl.value }).then(function (x) {
            if (x.error) throw x.error; un.value = ""; setStatus(rs, "Added " + v + ".", "ok"); load();
          }).catch(function (e) { setStatus(rs, errMsg(e), "err"); }).then(function () { add.disabled = false; });
        } });
        rosterBox.appendChild(h("label", { for: uid, text: "Add a member by username" }));
        rosterBox.appendChild(h("div", { class: "club-add-row" }, [un, rl, add]));
      }
      rosterBox.appendChild(rs);
    }

    var body = h("div", { class: "club-body" }, [
      h("h4", { text: officer ? "Club activities" : "Upcoming club activities" }), list, formBox, status, rosterBox
    ]);
    if (officer) {
      var d = h("details", { class: "club-manage" }, [h("summary", { text: "Plan activities for this club" }), body]);
      d.addEventListener("toggle", function () { if (d.open && !d._loaded) { d._loaded = true; paintRoster(); } });
      card.appendChild(d);
    } else card.appendChild(body);

    db().from("club_activities").select("*").eq("club_id", club.id).order("event_date", { ascending: true }).then(function (res) {
      if (res.error) throw res.error;
      acts = res.data || []; sortActs(); paintList(); showAddButton();
    }).catch(function (e) { setStatus(status, errMsg(e), "err"); });
    return card;
  }

  /* ---------- the section ---------- */
  T.registerSection(function (user) {
    var box = h("div", { class: "club-cards" }, [h("p", { class: "acct-hint", text: "Loading your clubs\u2026" })]);
    var sec = T.section("Your clubs", "Club presidents and sponsors plan the club's activities here. Published activities show on the Clubs page.", [box]);
    db().from("club_members").select("role, clubs(id, name, home_base, is_sample)").eq("user_id", user.id).then(function (res) {
      if (res.error) throw res.error;
      box.textContent = "";
      var rows = (res.data || []).filter(function (r) { return r.clubs; });
      if (!rows.length) { box.appendChild(h("p", { class: "acct-empty", text: "You are not in a club yet. A club president can add you by username." })); return; }
      rows.sort(function (a, b) { return (isOfficer(a.role) ? 0 : 1) - (isOfficer(b.role) ? 0 : 1); });
      rows.forEach(function (r) { box.appendChild(clubCard(r)); });
    }).catch(function (e) { box.textContent = ""; box.appendChild(h("p", { class: "acct-status err", text: errMsg(e) })); });
    return sec;
  });
})();
