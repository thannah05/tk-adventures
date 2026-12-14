/* Club events placeholder page: the verified clubs list (TT_CLUBS), sorted by distance when a place is searched. */
(function () {
  "use strict";
  var A = window.TT_ACT, esc = A.esc, C = window.TT_CLUBS;
  var FLOOR = "2026-12-05";
  function today() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function upcoming(cl) { var min = today() > FLOOR ? today() : FLOOR; return (cl.events || []).filter(function (e) { return e.start >= min; }).sort(function (a, b) { return a.start < b.start ? -1 : 1; }); }
  function clubItem(cl, c) { return { id: "club-" + cl.name.replace(/\W+/g, "-"), name: cl.name, kind: cl.kind, lat: cl.lat, lon: cl.lon, mi: c ? A.distMi(c, cl) : 0, curated: true, cl: cl }; }
  function extra(it) {
    var cl = it.cl, ev = upcoming(cl);
    var h = '<p class="act-info">' + esc(cl.where) + "</p><p class=\"act-info\">" + esc(cl.about) + "</p>";
    h += ev.length ? '<ul class="club-events">' + ev.map(function (e) { return "<li><b>" + esc(e.name) + "</b> <span>" + esc(e.text) + "</span>" + (e.note ? " <em>" + esc(e.note) + "</em>" : "") + "</li>"; }).join("") + "</ul>"
      : '<p class="act-mini">No dated events posted yet. See the club site for 2027 dates.</p>';
    (cl.pending || []).forEach(function (p) { h += '<p class="act-mini">' + esc(p) + "</p>"; });
    return h;
  }
  function links(it) {
    var cl = it.cl, l = [{ label: "Club site", url: cl.url }];
    if (cl.datesUrl && cl.datesUrl !== cl.url) l.push({ label: "Dates from " + (cl.datesLabel || "event source"), url: cl.datesUrl });
    return l;
  }
  var group = {
    key: "clubs", label: "Verified clubs and event organizers", limit: 50,
    note: "Only clubs and organizers whose events we checked against their own site or an organizer schedule (checked " + esc(C.checked) + "). Clubs farther than your radius are listed after the nearby ones.",
    empty: "No verified clubs",
    load: function (c, r) {
      var items = C.list.map(function (cl) { return clubItem(cl, c); }).sort(function (a, b) { return a.mi - b.mi; });
      var near = items.filter(function (i) { return i.mi <= r; }).length;
      return { items: items, within: r, countLabel: near + " within " + r + " mi, " + items.length + " listed" };
    },
    info: function (it) { return [it.mi > A.state.radius ? "Outside your " + A.state.radius + " mi radius" : ""]; },
    extra: extra, links: links
  };
  function noDest() {
    var items = C.list.map(function (cl) { return clubItem(cl, null); });
    var h = '<section class="card act-group"><div class="card-head"><h2>Verified clubs and event organizers</h2><span class="act-mini">' + items.length + ' listed</span></div><p class="act-note">' + group.note + "</p><div class=\"act-list\">";
    h += items.map(function (it) {
      return '<article class="act-item curated"><div class="act-item-body"><div class="act-item-top"><h3>' + esc(it.name) + '</h3></div><div class="act-tags"><span class="tag trail">' + esc(it.kind) + '</span></div>' + extra(it) + '<div class="act-links">' + links(it).map(A.link).join(" &middot; ") + "</div></div></article>";
    }).join("");
    return h + "</div></section>";
  }
  A.start({ id: "clubs", essParkLabel: "Parks and trails", curatedNote: "the verified clubs list", groups: [group], noDest: noDest });
  /* Club search links here as clubs.html?club=<id>: mark that verified club so it is easy to spot. */
  var want = new URLSearchParams(location.search).get("club");
  if (want) {
    var tries = 0;
    (function mark() {
      var el = document.querySelector('#act-results [data-id="club-' + want.replace(/[^\w-]/g, "") + '"]') ||
        Array.prototype.filter.call(document.querySelectorAll("#act-results .act-item"), function (a) { return a.querySelector("h3") && window.TT_CLUBS && TT_CLUBS.list.some(function (c) { return c.id === want && c.name === a.querySelector("h3").textContent; }); })[0];
      if (el) { el.classList.add("club-target"); try { el.scrollIntoView({ block: "center" }); } catch (e) { /* ignore */ } return; }
      if (++tries < 20) setTimeout(mark, 250);
    })();
  }
})();
