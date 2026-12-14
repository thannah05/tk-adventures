/* Overland camping. In overland mode the Stay section becomes Camping: stays are tagged by type and filtered by amenity.
   Only amenities a manager's page states are shown as yes or no. Everything else reads "unknown". */
(function () {
  var X = window.TT_EXT, esc = X.esc;
  var CAMP_KEY = "trailtrip.camp.v1";
  var CD = window.TT_CAMPS;
  var api = null, lastBase = null, titleOrig = null;
  var FILTERS = [
    { key: "showers", label: "Showers" }, { key: "fire", label: "Fire pits / rings" }, { key: "toilets", label: "Toilets" },
    { key: "water", label: "Potable water" }, { key: "hookups", label: "Hookups" }, { key: "dump", label: "Dump station" },
    { key: "tables", label: "Picnic tables" }, { key: "reservable", label: "Reservable" }, { key: "fcfs", label: "First come" }, { key: "pets", label: "Pets allowed" }
  ];
  function load() {
    try { var o = JSON.parse(localStorage.getItem(CAMP_KEY) || "{}"); return { kinds: o.kinds || [], req: o.req || [] }; } catch (e) { return { kinds: [], req: [] }; }
  }
  function save() { try { localStorage.setItem(CAMP_KEY, JSON.stringify({ kinds: api.state.campKinds, req: api.state.campReq })); } catch (e) { /* ignore */ } }
  function active() { return api && api.state.mode === "overland"; }

  /* tri-state: "yes", "no", "unk" */
  function has(c, key) {
    var a = c.amen || {};
    switch (key) {
      case "toilets": return a.toilets == null ? "unk" : (a.toilets === "none" ? "no" : "yes");
      case "hookups": return a.hookups == null ? "unk" : (a.hookups === "none" ? "no" : "yes");
      case "reservable": return a.book == null ? "unk" : (a.book === "reservable" || a.book === "both" ? "yes" : "no");
      case "fcfs": return a.book == null ? "unk" : (a.book === "fcfs" || a.book === "both" ? "yes" : "no");
      default: return a[key] == null ? "unk" : (a[key] ? "yes" : "no");
    }
  }
  function kindOk(c) {
    var k = api.state.campKinds;
    if (!k.length) return true;
    return (c.kinds || []).some(function (x) { return k.indexOf(x) >= 0; });
  }
  function amenOk(c) { return api.state.campReq.every(function (r) { return has(c, r) === "yes"; }); }
  function all() { return (api.D.CAMPS || []).slice().sort(function (a, b) { return X.distMi(api.center(), a) - X.distMi(api.center(), b); }); }
  function filtered() { return all().filter(function (c) { return kindOk(c) && amenOk(c); }); }
  function hiddenUnknown() {
    return all().filter(function (c) {
      if (!kindOk(c) || amenOk(c)) return false;
      var st = api.state.campReq.map(function (r) { return has(c, r); });
      return st.indexOf("no") < 0 && st.indexOf("unk") >= 0;
    }).length;
  }
  function byId(id) { var l = api.D.CAMPS || []; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function autoCamp() { var f = filtered(); return f[0] || null; }
  function startCamp() {
    var s = api.state.start;
    if (s && s !== "auto") { var c = byId(s); if (c) return c; }
    return autoCamp();
  }
  function nightCamp(i) {
    var id = api.state.nightCamp && api.state.nightCamp[i];
    return (id && byId(id)) || startCamp();
  }
  function kindsLabel(c) { return (c.kinds || []).map(function (k) { return CD.kinds[k]; }).join(", "); }
  function pill(c, key) {
    var a = c.amen || {}, st = has(c, key), t;
    var L = {
      showers: ["Showers", "No showers", "Showers: unknown"], fire: ["Fire pit or ring", "No fire pit", "Fire pit: unknown"],
      water: ["Potable water", "No potable water", "Water: unknown"], dump: ["Dump station", "No dump station", "Dump station: unknown"],
      tables: ["Picnic tables", "No picnic tables", "Tables: unknown"], pets: ["Pets allowed", "Pets not allowed", "Pets: unknown"]
    };
    if (key === "toilets") t = st === "unk" ? "Toilets: unknown" : (a.toilets === "vault" ? "Vault toilets" : a.toilets === "flush" ? "Flush toilets" : a.toilets === "none" ? "No toilets" : "Restrooms");
    else if (key === "hookups") t = st === "unk" ? "Hookups: unknown" : (a.hookups === "full" ? "Full hookups" : a.hookups === "partial" ? "Partial hookups" : "No hookups");
    else if (key === "book") t = a.book == null ? "Booking: unknown" : (a.book === "reservable" ? "Reservable" : a.book === "fcfs" ? "First come, first served" : "Reservable + first come");
    else t = L[key][st === "yes" ? 0 : st === "no" ? 1 : 2];
    var cls = key === "book" ? (a.book == null ? "unk" : "yes") : st;
    return '<span class="ap ' + cls + '">' + esc(t) + "</span>";
  }
  var PILL_KEYS = ["book", "hookups", "toilets", "water", "showers", "fire", "tables", "dump", "pets"];
  function pills(c) {
    if (!c.kinds) return '<span class="ap unk">Amenities not researched for this camp yet</span>';
    /* Show only amenities the camp's page states; unknown ones become one small line. */
    var known = PILL_KEYS.filter(function (k) { return k === "book" ? (c.amen || {}).book != null : has(c, k) !== "unk"; });
    return known.map(function (k) { return pill(c, k); }).join("") + (known.length < PILL_KEYS.length ? '<span class="ap-note">' + (known.length ? "Other amenities not listed." : "Amenities not listed.") + "</span>" : "");
  }
  function summary(c) {
    if (!c || !c.kinds) return "";
    var a = c.amen || {}, known = [], unk = [];
    [["showers", "showers"], ["fire", "fire pit/ring"], ["water", "potable water"], ["dump", "dump station"], ["tables", "picnic tables"], ["pets", "pets allowed"]].forEach(function (p) {
      var st = has(c, p[0]); if (st === "yes") known.push(p[1]); else if (st === "no") known.push("no " + p[1]); else unk.push(p[1]);
    });
    if (a.toilets) known.push(a.toilets === "none" ? "no toilets" : (a.toilets === "yes" ? "restrooms" : a.toilets + " toilets")); else unk.push("toilets");
    if (a.hookups) known.push(a.hookups === "none" ? "no hookups" : a.hookups + " hookups"); else unk.push("hookups");
    if (a.book) known.push(a.book === "fcfs" ? "first come, first served" : a.book === "both" ? "reservable + first come" : "reservable"); else unk.push("booking");
    return "Camp type: " + kindsLabel(c) + ". " + (c.mgr ? "Managed by " + c.mgr + ". " : "") + (known.length ? "Confirmed: " + known.join(", ") + ". " : "") + (unk.length ? "Unknown: " + unk.join(", ") + ". " : "") + (c.fee ? "Fee: " + c.fee + ". " : "") + (c.season ? "Season: " + c.season + ". " : "") + "Source: " + c.src.url;
  }
  function chip(group, key, label, on) {
    return '<button type="button" class="gt-chip' + (on ? " on" : "") + '" data-camp-' + group + '="' + key + '" aria-pressed="' + on + '">' + esc(label) + "</button>";
  }
  function campCard(c) {
    var key = "camp:" + c.id, isStart = !!(api.base() && api.base().id === c.id);
    var src = c.src ? '<div class="src">Source: ' + X.link(c.src) + ((c.more || []).length ? " &middot; Also: " + c.more.map(function (m) { return X.link(m); }).join(" &middot; ") : "") + " &middot; Checked " + esc(CD.checked) + "</div>" : "";
    var tags = (c.kinds || []).map(function (k) { return '<span class="camp-kind k-' + k + '">' + esc(CD.kinds[k]) + "</span>"; }).join("");
    var mi = X.distMi(api.center(), c);
    return '<div class="camp' + (isStart ? " best" : "") + (api.isPicked(key) ? " is-picked" : "") + '" data-camp="' + c.id + '">' + api.pickBtn(key) +
      '<div><div class="top-row"><div class="place">' + esc(c.name) + "</div>" + (isStart ? '<span class="rank">Route start</span>' : "") + "</div>" +
      '<div class="why">' + esc(c.mgr || "") + (c.mgr ? " &middot; " : "") + Math.round(mi) + " mi away" + (c.fee ? " &middot; " + esc(c.fee) : "") + (c.season ? " &middot; " + esc(c.season) : "") + '</div><div class="tags">' + tags + "</div>" +
      '<div class="ap-row">' + pills(c) + "</div>" +
      (c.extra ? '<p class="camp-extra">' + esc(c.extra) + "</p>" : (c.note ? '<p class="camp-extra">' + esc(c.note) + "</p>" : "")) +
      (c.coordNote ? '<p class="camp-coord">' + esc(c.coordNote) + "</p>" : "") +
      '<div class="camp-actions"><button type="button" class="btn sm' + (isStart ? " gold" : " alt") + '" data-camp-start="' + c.id + '">' + (isStart ? "Starting here" : "Start route here") + "</button></div>" + src + "</div></div>";
  }
  function renderCamping(ranked) {
    if (!active()) return false;
    var list = all();
    var f = filtered(), box = document.getElementById("stay");
    var sum = "Camping · " + f.length + (f.length === 1 ? " camp" : " camps") + (api.state.campKinds.length || api.state.campReq.length ? " match" : " nearby");
    api.setSum("stay-sum", list.length ? sum : "None listed");
    if (!list.length) {
      box.innerHTML = '<div class="empty">No camps are listed within ' + api.radiusMi() + " mi of " + esc(api.destShort()) + ". Camping is researched for the Ouray, Silverton, and Lake City area so far. Switch off Overland mode to see lodging.</div>";
      return true;
    }
    var h = '<p class="camp-intro">Overland mode replaces hotels with camps. Your route starts at the camp marked <b>Route start</b>, and the camps you add become waypoints. Amenities appear only where the camp&rsquo;s own page states them; everything else says unknown.</p>';
    h += '<div class="camp-filter"><span class="field-label">Camp type</span><div class="gt-chips">' + Object.keys(CD.kinds).map(function (k) { return chip("kind", k, CD.kinds[k], api.state.campKinds.indexOf(k) >= 0); }).join("") + "</div>" +
      '<span class="field-label">Amenities needed</span><div class="gt-chips">' + FILTERS.map(function (x) { return chip("req", x.key, x.label, api.state.campReq.indexOf(x.key) >= 0); }).join("") +
      ((api.state.campKinds.length || api.state.campReq.length) ? '<button type="button" class="gt-chip clear" data-camp-clear="1">Clear filters</button>' : "") + "</div></div>";
    var hu = hiddenUnknown();
    if (api.state.campReq.length && hu) h += '<p class="camp-hidden">' + hu + (hu === 1 ? " camp is" : " camps are") + " hidden because the amenity is not confirmed on its page (unknown, not a no).</p>";
    if (!f.length) h += '<div class="empty">No camps match every filter. Clear a filter to see more.</div>';
    else h += f.map(campCard).join("");
    box.innerHTML = h;
    return true;
  }
  function nightTools(slot) {
    if (!active() || slot.night == null) return "";
    var cur = slot.camp, opts = filtered();
    if (cur && opts.indexOf(cur) < 0) opts = [cur].concat(opts);
    if (!cur) return "";
    return '<div class="night-tools"><div class="ap-row">' + pills(cur) + '</div><label>Camp for this night <select class="select" data-night="' + slot.night + '">' +
      opts.map(function (c) { return '<option value="' + c.id + '"' + (c.id === cur.id ? " selected" : "") + ">" + esc(c.name) + " (" + esc(kindsLabel(c) || "type unknown") + ")</option>"; }).join("") + "</select></label>" +
      '<span class="night-hint">Uses the amenity filters in Camping. Add more camps with the + button.</span></div>';
  }
  X.camps = { active: active, autoCamp: autoCamp, nightCamp: nightCamp, summary: summary, kindsLabel: kindsLabel, has: has };
  X.nightTools = nightTools;
  X.renderCamping = renderCamping;
  X.register({
    name: "camps",
    init: function (a) {
      api = a;
      var s = load(); a.state.campKinds = s.kinds; a.state.campReq = s.req; a.state.nightCamp = {};
      var stay = document.getElementById("stay");
      stay.addEventListener("click", function (e) {
        var t;
        if (!active()) return;
        if ((t = e.target.closest("[data-camp-kind]"))) { var k = t.getAttribute("data-camp-kind"), i = a.state.campKinds.indexOf(k); if (i >= 0) a.state.campKinds.splice(i, 1); else a.state.campKinds.push(k); save(); a.rerender(); return; }
        if ((t = e.target.closest("[data-camp-req]"))) { var r = t.getAttribute("data-camp-req"), j = a.state.campReq.indexOf(r); if (j >= 0) a.state.campReq.splice(j, 1); else a.state.campReq.push(r); save(); a.rerender(); return; }
        if (e.target.closest("[data-camp-clear]")) { a.state.campKinds = []; a.state.campReq = []; save(); a.rerender(); return; }
        if ((t = e.target.closest("[data-camp-start]"))) { a.state.start = t.getAttribute("data-camp-start"); a.rerender(); }
      });
      document.getElementById("plan").addEventListener("change", function (e) {
        var s2 = e.target.closest("[data-night]");
        if (!s2) return;
        a.state.nightCamp[s2.getAttribute("data-night")] = s2.value; a.rerender();
      });
    },
    render: function (a, ctx) {
      lastBase = ctx.base;
      var t = document.querySelector("#stay-card .acc-title");
      if (t) { if (titleOrig == null) titleOrig = t.textContent; t.textContent = active() ? "Camping" : titleOrig; }
    }
  });
})();
