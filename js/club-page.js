/* club.html: one club's public page, with the manage view for its officers and members.
   Public details, officers (name and role only), member count and published activities are readable by
   anyone. The manage view only appears for a signed-in member, and every action it offers is enforced by
   row level security and security-definer functions in supabase/club_pages.sql. */
(function () {
  "use strict";
  var root = document.getElementById("club-root");
  var A = window.TT_AUTH, X = window.TT_CLUBX;
  if (!root || !X) return;
  var esc = X.esc;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var id = new URLSearchParams(location.search).get("id") || "";

  var state = { club: null, officers: [], members: 0, upcoming: [], past: [], role: null, uid: null };
  var pubBox = document.createElement("div"), slot = document.createElement("div");

  function msg(html) { root.innerHTML = '<section class="card"><p class="act-mini">' + html + "</p></section>"; }
  if (!UUID.test(id)) { msg('That club link is not valid. <a href="clubs.html">Browse the clubs</a>.'); return; }
  if (!A || !A.enabled()) { msg('Club pages are not available right now. <a href="clubs.html">Back to the clubs list</a>.'); return; }

  /* ---- public view ---- */
  function link(url, label) {
    var u = X.safeLink(url);
    return u ? '<a class="btn alt sm" href="' + esc(u) + '" rel="noopener nofollow ugc"' + (/^mailto:/i.test(u) ? "" : ' target="_blank"') + ">" + esc(label) + "</a>" : "";
  }
  function paintPublic() {
    var c = state.club, vl = X.vehicleLabel(c.vehicle_focus);
    var tags = "";
    if (vl) tags += '<span class="tag trail">' + esc(vl) + "</span>";
    if (c.is_sample) tags += '<span class="tag sample">Sample data</span>';
    var pres = state.officers.filter(function (o) { return o.role === "president"; });
    var spons = state.officers.filter(function (o) { return o.role === "sponsor"; });
    function names(l) { return l.map(function (o) { return esc(o.display_name); }).join(", "); }
    var officers = "";
    if (pres.length) officers += "<div><dt>" + (pres.length > 1 ? "Presidents" : "President") + "</dt><dd>" + names(pres) + "</dd></div>";
    if (spons.length) officers += "<div><dt>" + (spons.length > 1 ? "Sponsors" : "Sponsor") + "</dt><dd>" + names(spons) + "</dd></div>";
    var links = link(c.website_url, "Club website") + link(c.contact_link, /^mailto:/i.test(c.contact_link || "") ? "Email the club" : "Contact the club");
    var h = '<section class="card act-hero club-hero"><div class="kicker">Club</div><h1>' + esc(c.name) + "</h1>" +
      (tags ? '<div class="act-tags">' + tags + "</div>" : "") +
      '<p class="club-meta">' + (c.home_base ? esc(c.home_base) + " &middot; " : "") + state.members + (state.members === 1 ? " member" : " members") + "</p>" +
      (c.is_sample ? '<p class="act-honest">Sample data: this is a made-up club used to test club pages. It is not a real club or real events.</p>' : "") +
      (c.description ? '<p class="lede club-desc">' + esc(c.description) + "</p>" : "") +
      (officers ? '<dl class="club-officers">' + officers + "</dl>" : "") +
      (links ? '<div class="club-links">' + links + "</div>" : "") + "</section>";

    h += '<section class="card act-group"><div class="card-head"><h2>Upcoming activities</h2><span class="act-mini">' + state.upcoming.length + " upcoming</span></div>";
    h += state.upcoming.length
      ? '<div class="act-list">' + state.upcoming.map(function (a) { return X.activityCard(a, c, { noClubLine: true, noClubLink: true, noLinks: true }); }).join("") + "</div>"
      : '<p class="act-mini">No upcoming activities are posted yet.</p>';
    h += "</section>";
    if (state.past.length) {
      h += '<details class="card act-group club-past"><summary>Past activities (' + state.past.length + ')</summary><div class="act-list">' +
        state.past.map(function (a) { return X.activityCard(a, c, { noClubLine: true, noClubLink: true, noLinks: true }); }).join("") + "</div></details>";
    }
    pubBox.innerHTML = h;
    document.title = c.name + " \u00b7 TK Adventure Co.";
    var can = document.querySelector('link[rel="canonical"]');
    if (can) can.setAttribute("href", "https://thannah05.github.io/tk-adventures/club.html?id=" + encodeURIComponent(c.id));
  }

  /* ---- member / officer view ---- */
  var uiWaiters = [];
  function withUi(fn) {
    if (window.TT_CLUBUI) fn(window.TT_CLUBUI); else uiWaiters.push(fn);
  }
  window.addEventListener("tt-clubui", function () { var w = uiWaiters; uiWaiters = []; w.forEach(function (fn) { fn(window.TT_CLUBUI); }); });

  function paintSlot() {
    slot.innerHTML = "";
    if (!state.uid) {
      slot.innerHTML = '<section class="card club-signin"><p class="act-mini">Have an account? <button type="button" class="text-link" id="club-login">Log in</button> to join this club, or <a href="clubs.html#club-directory">start a club</a> of your own.</p></section>';
      var b = document.getElementById("club-login");
      if (b) b.addEventListener("click", function () { if (window.TT_ACCOUNT) window.TT_ACCOUNT.open(); });
      return;
    }
    if (!state.role) {
      var joinCard = document.createElement("section");
      joinCard.className = "card club-signin club-join-card";
      joinCard.innerHTML = '<p class="act-mini">You are not in this club yet. Join as a member &mdash; a president can promote you later if needed.</p><p class="acct-status" role="status"></p>';
      var jb = document.createElement("button");
      jb.type = "button"; jb.className = "btn"; jb.id = "club-join"; jb.textContent = "Join club";
      joinCard.insertBefore(jb, joinCard.lastChild);
      slot.appendChild(joinCard);
      jb.addEventListener("click", function () {
        jb.disabled = true;
        var st = joinCard.querySelector(".acct-status");
        st.textContent = "Joining\u2026"; st.className = "acct-status";
        A.client().rpc("club_join", { p_club: id }).then(function (res) {
          if (res.error) throw res.error;
          return loadAll();
        }).catch(function (e) {
          jb.disabled = false;
          st.textContent = (window.TT_CLUBUI && window.TT_CLUBUI.clubErr) ? window.TT_CLUBUI.clubErr(e) : ((e && e.message) || "Could not join.");
          st.className = "acct-status err";
        });
      });
      return;
    }
    var officer = state.role === "president" || state.role === "sponsor";
    var card = document.createElement("section");
    card.className = "card act-group club-manage-card";
    card.innerHTML = '<div class="card-head"><h2>' + (officer ? "Manage this club" : "Your membership") + '</h2><span class="acct-chiplet' + (officer ? " officer" : "") + '">' + esc(X.cap(state.role)) + "</span></div>" +
      '<p class="act-note">' + (officer
        ? (state.role === "president" ? "You are a president: you can edit the club, plan activities, and manage members and roles." : "You are a sponsor: you can edit the club and plan activities. Only a president can change members.")
        : "You are a member of this club. You can see upcoming activities and leave the club.") + "</p>";
    var holder = document.createElement("div");
    card.appendChild(holder);
    slot.appendChild(card);
    withUi(function (UI) {
      holder.appendChild(UI.manager({ role: state.role, clubs: state.club }, {
        idp: "pg-",
        onChange: function () { loadPublic().then(paintPublic); },
        onActivities: function () { loadPublic().then(paintPublic); },
        onMembership: function () { loadAll(); },
        onDeleted: function () {
          root.innerHTML = '<section class="card"><p class="act-mini">That club was deleted. <a href="clubs.html">Back to the clubs list</a>.</p></section>';
        }
      }));
    });
  }

  /* ---- data ---- */
  function loadPublic() {
    var c = A.client(), today = X.todayStr();
    return Promise.all([
      c.from("clubs").select("*").eq("id", id).maybeSingle(),
      c.rpc("club_officers", { p_club: id }),
      c.rpc("club_member_count", { p_club: id }),
      c.from("club_activities").select("*").eq("club_id", id).eq("status", "published").order("event_date", { ascending: true }).order("start_time", { ascending: true, nullsFirst: true })
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      if (!r[0].data) { state.club = null; return; }
      state.club = r[0].data;
      state.officers = r[1].error ? [] : (r[1].data || []);
      state.members = r[2].error ? 0 : (r[2].data || 0);
      var acts = r[3].error ? [] : (r[3].data || []);
      state.upcoming = acts.filter(function (a) { return a.event_date >= today; });
      state.past = acts.filter(function (a) { return a.event_date < today; }).reverse();
    });
  }
  function loadRole() {
    var u = A.user();
    state.uid = u ? u.id : null; state.role = null;
    if (!u) return Promise.resolve();
    return A.client().from("club_members").select("role").eq("club_id", id).eq("user_id", u.id).maybeSingle().then(function (r) {
      state.role = r.error || !r.data ? null : r.data.role;
    });
  }
  function loadAll() {
    return Promise.all([loadPublic(), loadRole()]).then(function () {
      /* Sample clubs are test data: hidden from the public, still open to the club's own members. */
      if (state.club && state.club.is_sample && !state.role) { state.club = null; }
      if (!state.club) { msg('That club was not found. It may have been deleted. <a href="clubs.html">Browse the clubs</a>.'); return; }
      root.innerHTML = "";
      root.appendChild(pubBox); root.appendChild(slot);
      paintPublic(); paintSlot();
      var hash = (location.hash || "").replace(/^#/, "");
      if (/^act-/.test(hash)) {
        var el = document.getElementById(hash);
        if (el) { el.classList.add("sel"); try { el.scrollIntoView({ block: "center" }); } catch (e) { /* ignore */ } }
      }
    });
  }

  A.init().then(function () {
    state.uid = A.user() ? A.user().id : null;
    var last = state.uid;
    A.onChange(function () {
      var now = A.user() ? A.user().id : null;
      if (now === last) return;       /* ignore token refreshes */
      last = now;
      if (state.club) loadAll().catch(fail);
    });
    return loadAll();
  }).catch(fail);

  function fail(e) {
    console.error("club page:", e);
    msg('This club could not be loaded right now. <button type="button" class="text-link" onclick="location.reload()">Try again</button> or <a href="clubs.html">go back to the clubs list</a>.');
  }
})();
