/* TK Adventure Co. clubs: small helpers shared by clubs.html, club.html and the account portal.
   No dependencies. */
(function () {
  "use strict";
  var VEHICLE = [
    ["", "Not set"], ["jeep", "Jeep"], ["overland", "Overland"], ["atv_utv", "ATV / UTV"],
    ["rock_crawling", "Rock crawling"], ["truck_4x4", "4x4 trucks"], ["mixed", "Mixed / all rigs"], ["other", "Other"]
  ];
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function fmtDate(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return iso || "";
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function fmtTime(t) {
    if (!t) return "";
    var p = String(t).split(":"), hh = +p[0];
    return (hh % 12 || 12) + ":" + (p[1] || "00") + " " + (hh < 12 ? "a.m." : "p.m.");
  }
  function vehicleLabel(v) {
    for (var i = 0; i < VEHICLE.length; i++) if (VEHICLE[i][0] === v && v) return VEHICLE[i][1];
    return "";
  }
  /* Only http(s) and mailto links are ever rendered as links. */
  function safeLink(u) { return /^(https?:\/\/|mailto:)/i.test(String(u || "")) ? String(u) : ""; }
  function clubUrl(id) { return "club.html?id=" + encodeURIComponent(id); }
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

  /* One upcoming-activity card (html string). club = { id, name, home_base, website_url, is_sample }. */
  function activityCard(a, club, opts) {
    opts = opts || {};
    club = club || {};
    var sample = a.is_sample || club.is_sample;
    var tags = '<span class="tag trail">Club activity</span>';
    if (a.difficulty) tags += '<span class="tag">' + esc(cap(a.difficulty)) + "</span>";
    if (sample) tags += '<span class="tag sample">Sample data</span>';
    var rows = ["<b>" + esc(fmtDate(a.event_date)) + (a.start_time ? " &middot; " + esc(fmtTime(a.start_time)) : "") + "</b>"];
    if (a.meeting_point) rows.push("Meet: " + esc(a.meeting_point));
    if (a.destination) rows.push("Destination: " + esc(a.destination));
    if (a.trail) rows.push("Trail: " + esc(a.trail));
    var name = esc(club.name || "Club");
    var clubLine = '<p class="act-info"><b>' + (opts.noClubLink || !club.id ? name : '<a href="' + esc(clubUrl(club.id)) + '">' + name + "</a>") + "</b>" +
      (club.home_base ? " &middot; " + esc(club.home_base) : "") + "</p>";
    var links = [];
    if (!opts.noClubLink && club.id) links.push('<a href="' + esc(clubUrl(club.id)) + '">Club page</a>');
    if (safeLink(club.website_url)) links.push('<a href="' + esc(safeLink(club.website_url)) + '" rel="noopener nofollow">Club site</a>');
    return '<article class="act-item curated" id="act-' + esc(a.id || "") + '"><div class="act-item-body"><div class="act-item-top"><h3>' + esc(a.title) + "</h3></div>" +
      (opts.noClubLine ? "" : clubLine) +
      '<div class="act-tags">' + tags + "</div>" +
      '<p class="act-info">' + rows.join(" &middot; ") + "</p>" +
      (a.description ? '<p class="act-info">' + esc(a.description) + "</p>" : "") +
      (links.length && !opts.noLinks ? '<div class="act-links">' + links.join(" &middot; ") + "</div>" : "") + "</div></article>";
  }

  window.TT_CLUBX = {
    VEHICLE: VEHICLE, esc: esc, todayStr: todayStr, fmtDate: fmtDate, fmtTime: fmtTime,
    vehicleLabel: vehicleLabel, safeLink: safeLink, clubUrl: clubUrl, cap: cap, activityCard: activityCard,
    wantCreate: false
  };
})();
