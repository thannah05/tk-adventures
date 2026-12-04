/* Club Events section. Lists verified clubs and event organizers near the destination, with dated events after Dec 4, 2026. */
(function () {
  var X = window.TT_EXT, esc = X.esc;
  var FLOOR = "2026-12-05"; /* events must be after December 4, 2026 */
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function minDate() { var t = todayIso(); return t > FLOOR ? t : FLOOR; }
  function nearbyClubs(api) {
    var c = api.center(), r = api.radiusMi();
    return window.TT_CLUBS.list.map(function (cl) { return { cl: cl, mi: X.distMi(c, cl) }; })
      .filter(function (x) { return x.mi <= r; });
  }
  function upcoming(cl) {
    var min = minDate();
    return cl.events.filter(function (e) { return e.start >= min; }).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
  }
  function clubHtml(x) {
    var cl = x.cl, ev = upcoming(cl);
    var kindCls = cl.kind === "Club" ? "tag trail" : "tag";
    var h = '<article class="club"><div class="club-top"><h3>' + esc(cl.name) + '</h3><span class="' + kindCls + '">' + esc(cl.kind) + "</span></div>" +
      '<div class="why">' + esc(cl.where) + " &middot; " + Math.round(x.mi) + " mi from the destination</div>" +
      "<p>" + esc(cl.about) + "</p>";
    if (ev.length) {
      h += '<ul class="club-events">' + ev.map(function (e) {
        return "<li><b>" + esc(e.name) + "</b><span>" + esc(e.text) + "</span>" + (e.note ? "<em>" + esc(e.note) + "</em>" : "") + "</li>";
      }).join("") + "</ul>";
    } else {
      h += '<p class="club-none">No dated events posted yet. See the club site for 2027 dates.</p>';
    }
    (cl.pending || []).forEach(function (p) { h += '<p class="club-pend">' + esc(p) + "</p>"; });
    if (cl.note) h += '<p class="club-pend">' + esc(cl.note) + "</p>";
    h += '<div class="src club-links"><a href="' + esc(cl.url) + '" target="_blank" rel="noopener">Club site</a>';
    if (cl.datesUrl && cl.datesUrl !== cl.url) h += ' &middot; Dates from <a href="' + esc(cl.datesUrl) + '" target="_blank" rel="noopener">' + esc(cl.datesLabel || "event source") + "</a>";
    h += ' &middot; Checked ' + esc(window.TT_CLUBS.checked) + "</div></article>";
    return h;
  }
  X.register({
    name: "clubs",
    render: function (api) {
      var box = document.getElementById("clubs"); if (!box) return;
      var list = nearbyClubs(api);
      var sum = document.getElementById("clubs-sum");
      list.sort(function (a, b) {
        var ea = upcoming(a.cl)[0], eb = upcoming(b.cl)[0];
        if (ea && eb) return ea.start < eb.start ? -1 : 1;
        if (ea) return -1; if (eb) return 1;
        return a.mi - b.mi;
      });
      var n = 0; list.forEach(function (x) { n += upcoming(x.cl).length; });
      if (!list.length) {
        if (sum) sum.textContent = "None verified nearby";
        box.innerHTML = '<div class="empty">No verified clubs or club events within ' + api.radiusMi() + " mi of " + esc(api.destShort()) + ". We only list clubs whose events we could check against the club's own site or an event organizer's schedule. Researched areas: Ouray, Moab, Palo Duro and Amarillo, and Hot Springs.</div>";
        return;
      }
      if (sum) sum.textContent = list.length + (list.length === 1 ? " club" : " clubs") + " · " + n + (n === 1 ? " upcoming event" : " upcoming events");
      box.innerHTML = '<p class="club-intro">Listed within ' + api.radiusMi() + " mi of " + esc(api.destShort()) + ". Only dates published by the club or event organizer, after Dec 4, 2026. Event organizers and parks are labeled as such, not as clubs.</p>" + list.map(clubHtml).join("");
    }
  });
})();
