/* Clubs page: upcoming activities planned by clubs on TK Adventures, plus the club directory.
   Both are public. Read with the public key; row level security returns published activities
   and public club details only. Needs js/club-common.js. */
(function () {
  "use strict";
  var box = document.getElementById("club-live");
  var A = window.TT_AUTH, X = window.TT_CLUBX;
  if (!box) return;
  if (!A || !A.enabled() || !X) { box.hidden = true; return; }
  var esc = X.esc;

  var actBox = document.createElement("div");
  var dirBox = document.createElement("div");
  box.appendChild(actBox); box.appendChild(dirBox);

  function paintActs(list) {
    var h = '<section class="card act-group"><div class="card-head"><h2>Planned by clubs on TK Adventures</h2><span class="act-mini">' + list.length + " upcoming</span></div>" +
      '<p class="act-note">Activities posted by club presidents and sponsors who log in to TK Adventures. Dates and details come from the club, so confirm with the club before you go.</p>';
    h += list.length ? '<div class="act-list">' + list.map(function (a) { return X.activityCard(a, Object.assign({ id: a.club_id }, a.clubs || {})); }).join("") + "</div>"
      : '<p class="act-mini">No club has posted an upcoming activity yet. Club presidents and sponsors can plan activities from the Log in menu.</p>';
    actBox.innerHTML = h + "</section>";
  }

  function dirCard(c, upcoming) {
    var tags = "";
    var vl = X.vehicleLabel(c.vehicle_focus);
    if (vl) tags += '<span class="tag trail">' + esc(vl) + "</span>";
    if (c.is_sample) tags += '<span class="tag sample">Sample data</span>';
    var desc = c.description ? (c.description.length > 160 ? c.description.slice(0, 157) + "\u2026" : c.description) : "";
    var n = upcoming[c.id] || 0;
    return '<article class="act-item curated"><div class="act-item-body"><div class="act-item-top"><h3><a href="' + esc(X.clubUrl(c.id)) + '">' + esc(c.name) + "</a></h3></div>" +
      (c.home_base ? '<p class="act-info">' + esc(c.home_base) + "</p>" : "") +
      (tags ? '<div class="act-tags">' + tags + "</div>" : "") +
      (desc ? '<p class="act-info">' + esc(desc) + "</p>" : "") +
      '<div class="act-links"><a href="' + esc(X.clubUrl(c.id)) + '">View club page</a> &middot; ' + n + " upcoming " + (n === 1 ? "activity" : "activities") + "</div></div></article>";
  }

  function paintDir(clubs, upcoming) {
    var h = '<section class="card act-group" id="club-directory"><div class="card-head"><h2>Club directory</h2><span class="act-mini">' + clubs.length + (clubs.length === 1 ? " club" : " clubs") + "</span></div>" +
      '<p class="act-note">Clubs that run on TK Adventures. Each has a public page with its officers and upcoming activities. Anyone with an account can start one.</p>' +
      '<p><button type="button" class="btn" id="club-start">Start a club</button></p>';
    h += clubs.length ? '<div class="act-list">' + clubs.map(function (c) { return dirCard(c, upcoming); }).join("") + "</div>"
      : '<p class="act-mini">No clubs yet. Start the first one.</p>';
    dirBox.innerHTML = h + "</section>";
    var b = document.getElementById("club-start");
    if (b) b.addEventListener("click", function () {
      X.wantCreate = true;
      if (window.TT_ACCOUNT && window.TT_ACCOUNT.open) window.TT_ACCOUNT.open();
      else if (document.getElementById("acct-btn")) document.getElementById("acct-btn").click();
    });
  }

  actBox.innerHTML = '<section class="card act-group"><p class="act-mini">Loading club activities\u2026</p></section>';
  A.init().then(function (c) {
    var acts = c.from("club_activities").select("*, clubs(name, home_base, website_url, is_sample)")
      .eq("status", "published").gte("event_date", X.todayStr())
      .order("event_date", { ascending: true }).order("start_time", { ascending: true, nullsFirst: true });
    var clubs = c.from("clubs").select("id, name, home_base, description, vehicle_focus, is_sample").order("name", { ascending: true });
    return Promise.all([acts, clubs]);
  }).then(function (rs) {
    if (rs[0].error) throw rs[0].error;
    var list = rs[0].data || [], upcoming = {};
    list.forEach(function (a) { upcoming[a.club_id] = (upcoming[a.club_id] || 0) + 1; });
    paintActs(list);
    if (rs[1].error) { dirBox.innerHTML = ""; console.error("club directory:", rs[1].error); return; }
    paintDir(rs[1].data || [], upcoming);
  }).catch(function (e) {
    console.error("club activities:", e);
    actBox.innerHTML = '<section class="card act-group"><p class="act-mini">Club activities could not be loaded right now. The verified clubs list below is unaffected.</p></section>';
  });
})();
