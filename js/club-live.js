/* Clubs page: upcoming activities planned by clubs on TK Adventure Co., plus the club directory.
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
    var h = '<section class="card act-group" data-fold="club-planned"' + (list.length ? ' data-fold-count="' + list.length + '"' : '') + '><div class="card-head"><h2>Planned by clubs on TK Adventure Co.</h2></div>' +
      '<p class="act-note">Activities posted by club presidents and sponsors who log in to TK Adventure Co. Dates and details come from the club, so confirm with the club before you go.</p>';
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
    var hay = esc(((c.name || "") + " " + (c.home_base || "")).toLowerCase());
    return '<article class="act-item curated" data-hay="' + hay + '"><div class="act-item-body"><div class="act-item-top"><h3><a href="' + esc(X.clubUrl(c.id)) + '">' + esc(c.name) + "</a></h3></div>" +
      (c.home_base ? '<p class="act-info">' + esc(c.home_base) + "</p>" : "") +
      (tags ? '<div class="act-tags">' + tags + "</div>" : "") +
      (desc ? '<p class="act-info">' + esc(desc) + "</p>" : "") +
      '<div class="act-links"><a href="' + esc(X.clubUrl(c.id)) + '">View club page</a> &middot; ' + n + " upcoming " + (n === 1 ? "activity" : "activities") + "</div></div></article>";
  }

  function paintDir(clubs, upcoming) {
    var openOnLoad = window.matchMedia("(min-width: 700px)").matches || location.hash === "#club-directory";
    var h = '<details class="card act-group club-dir" id="club-directory"' + (openOnLoad ? " open" : "") + ">" +
      '<summary class="club-dir-sum"><span>Club directory</span><span class="act-mini" id="club-dir-count">' + clubs.length + (clubs.length === 1 ? " club" : " clubs") + "</span></summary>" +
      '<p class="act-note">Clubs that run on TK Adventure Co. Each has a public page with its officers and upcoming activities. Anyone with an account can start or join one.</p>' +
      '<div class="club-dir-tools"><button type="button" class="btn" id="club-start">Start a club</button>' +
      (clubs.length ? '<label class="sr-only" for="club-dir-q">Filter clubs by name or area</label><input type="search" id="club-dir-q" class="club-dir-q" placeholder="Filter by name or area" />' : "") +
      "</div>";
    h += clubs.length ? '<div class="club-dir-list act-list" id="club-dir-list">' + clubs.map(function (c) { return dirCard(c, upcoming); }).join("") + "</div>"
      : '<p class="act-mini">No clubs yet. Start the first one.</p>';
    dirBox.innerHTML = h + "</details>";
    var b = document.getElementById("club-start");
    if (b) b.addEventListener("click", function () {
      X.wantCreate = true;
      if (window.TT_ACCOUNT && window.TT_ACCOUNT.open) window.TT_ACCOUNT.open();
      else if (document.getElementById("acct-btn")) document.getElementById("acct-btn").click();
    });
    var q = document.getElementById("club-dir-q");
    var list = document.getElementById("club-dir-list");
    var count = document.getElementById("club-dir-count");
    if (q && list) q.addEventListener("input", function () {
      var term = q.value.trim().toLowerCase(), shown = 0, cards = list.querySelectorAll(".act-item");
      for (var i = 0; i < cards.length; i++) {
        var on = !term || (cards[i].getAttribute("data-hay") || "").indexOf(term) >= 0;
        cards[i].hidden = !on;
        if (on) shown++;
      }
      if (count) count.textContent = term ? shown + " of " + cards.length : cards.length + (cards.length === 1 ? " club" : " clubs");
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
    /* Sample clubs (is_sample) are test data: keep them off the public Clubs page. Nothing is deleted. */
    var list = (rs[0].data || []).filter(function (a) { return !a.is_sample && !(a.clubs && a.clubs.is_sample); }), upcoming = {};
    list.forEach(function (a) { upcoming[a.club_id] = (upcoming[a.club_id] || 0) + 1; });
    paintActs(list);
    if (rs[1].error) { dirBox.innerHTML = ""; console.error("club directory:", rs[1].error); return; }
    paintDir((rs[1].data || []).filter(function (c) { return !c.is_sample; }), upcoming);
  }).catch(function (e) {
    console.error("club activities:", e);
    actBox.innerHTML = '<section class="card act-group"><p class="act-mini">Club activities could not be loaded right now. The verified clubs list below is unaffected.</p></section>';
  });
})();
