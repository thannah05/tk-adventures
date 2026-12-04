/* Clubs page: upcoming activities planned by clubs on TK Adventures (public, published only).
   Read with the public key; row level security returns published activities only. */
(function () {
  "use strict";
  var box = document.getElementById("club-live");
  var A = window.TT_AUTH;
  if (!box) return;
  if (!A || !A.enabled()) { box.hidden = true; return; }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function fmtDate(iso) { var p = String(iso).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }); }
  function fmtTime(t) { if (!t) return ""; var p = String(t).split(":"), hh = +p[0]; return (hh % 12 || 12) + ":" + (p[1] || "00") + " " + (hh < 12 ? "a.m." : "p.m."); }

  function card(a) {
    var club = a.clubs || {};
    var sample = a.is_sample || club.is_sample;
    var tags = '<span class="tag trail">Club activity</span>';
    if (a.difficulty) tags += '<span class="tag">' + esc(a.difficulty.charAt(0).toUpperCase() + a.difficulty.slice(1)) + "</span>";
    if (sample) tags += '<span class="tag sample">Sample data</span>';
    var rows = [];
    rows.push("<b>" + esc(fmtDate(a.event_date)) + (a.start_time ? " &middot; " + esc(fmtTime(a.start_time)) : "") + "</b>");
    if (a.meeting_point) rows.push("Meet: " + esc(a.meeting_point));
    if (a.destination) rows.push("Destination: " + esc(a.destination));
    if (a.trail) rows.push("Trail: " + esc(a.trail));
    var link = club.website_url ? '<div class="act-links"><a href="' + esc(club.website_url) + '" rel="noopener">Club site</a></div>' : "";
    return '<article class="act-item curated"><div class="act-item-body"><div class="act-item-top"><h3>' + esc(a.title) + "</h3></div>" +
      '<p class="act-info"><b>' + esc(club.name || "Club") + "</b>" + (club.home_base ? " &middot; " + esc(club.home_base) : "") + "</p>" +
      '<div class="act-tags">' + tags + "</div>" +
      '<p class="act-info">' + rows.join(" &middot; ") + "</p>" +
      (a.description ? '<p class="act-info">' + esc(a.description) + "</p>" : "") + link + "</div></article>";
  }

  function paint(list) {
    var h = '<section class="card act-group"><div class="card-head"><h2>Planned by clubs on TK Adventures</h2><span class="act-mini">' + list.length + " upcoming</span></div>" +
      '<p class="act-note">Activities posted by club presidents and sponsors who log in to TK Adventures. Dates and details come from the club, so confirm with the club before you go.</p>';
    h += list.length ? '<div class="act-list">' + list.map(card).join("") + "</div>"
      : '<p class="act-mini">No club has posted an upcoming activity yet. Club presidents and sponsors can plan activities from the Log in menu.</p>';
    box.innerHTML = h + "</section>";
  }

  box.innerHTML = '<section class="card act-group"><p class="act-mini">Loading club activities\u2026</p></section>';
  A.init().then(function (c) {
    return c.from("club_activities").select("*, clubs(name, home_base, website_url, is_sample)")
      .eq("status", "published").gte("event_date", todayStr())
      .order("event_date", { ascending: true }).order("start_time", { ascending: true, nullsFirst: true });
  }).then(function (res) {
    if (res.error) throw res.error;
    paint(res.data || []);
  }).catch(function (e) {
    console.error("club activities:", e);
    box.innerHTML = '<section class="card act-group"><p class="act-mini">Club activities could not be loaded right now. The verified clubs list below is unaffected.</p></section>';
  });
})();
