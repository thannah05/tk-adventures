/* Camping page: OpenStreetMap campgrounds plus researched camps (TT_CAMPS), with type and amenity filters.
   Amenities show only when the source (the managing agency, or an OpenStreetMap tag) states them. */
(function () {
  "use strict";
  var A = window.TT_ACT, P = window.TT_ACT_PAGES, esc = A.esc;
  var KINDS = { rv: "RV / hookups", tent: "Tent sites", dispersed: "Dispersed", public: "National Forest / BLM land" };
  var AMEN = [["showers", "Showers"], ["fire", "Fire pit / ring"], ["toilets", "Toilets"], ["water", "Potable water"], ["hookups", "Hookups"], ["dump", "Dump station"], ["tables", "Picnic tables"], ["pets", "Pets allowed"], ["reservable", "Reservable"], ["fcfs", "First come"]];
  var PUBLIC_RE = /forest service|usfs|national forest|bureau of land management|\bblm\b|national park service|army corps|corps of engineers/i;
  function yn(v) { if (v == null) return undefined; v = String(v).toLowerCase(); if (/^(yes|designated|hot|cold|permissive|leashed|customers|outside|inside)$/.test(v)) return true; if (/^no$/.test(v)) return false; return undefined; }
  /* OpenStreetMap tags -> the same amenity model the researched camps use */
  function osmAmen(t) {
    var a = {};
    var s = yn(t.shower); if (s !== undefined) a.showers = s;
    var f = yn(t.openfire); if (f === undefined) f = yn(t.fireplace); if (f === undefined) f = yn(t.bbq); if (f !== undefined) a.fire = f;
    var w = yn(t.drinking_water); if (w !== undefined) a.water = w;
    var d = yn(t.sanitary_dump_station); if (d !== undefined) a.dump = d;
    var tb = yn(t.picnic_table); if (tb !== undefined) a.tables = tb;
    var dg = yn(t.dog); if (dg !== undefined) a.pets = dg;
    if (t.toilets != null) {
      var ty = yn(t.toilets);
      if (ty === false) a.toilets = "none";
      else if (ty === true) { var disp = t["toilets:disposal"] || ""; a.toilets = /flush/.test(disp) ? "flush" : /pitlatrine|chemical|bucket/.test(disp) ? "vault" : "yes"; }
    }
    var pw = yn(t.power_supply); if (pw === true) a.hookups = "partial"; else if (pw === false) a.hookups = "none";
    if (t.reservation) { var r = t.reservation; a.book = /required|yes|recommended/.test(r) ? (/recommended/.test(r) ? "both" : "reservable") : (r === "no" ? "fcfs" : undefined); if (a.book === undefined) delete a.book; }
    return a;
  }
  function osmKinds(t) {
    var k = [];
    if (t.tourism === "caravan_site" || yn(t.caravans) === true || yn(t.motorhome) === true) k.push("rv");
    if (yn(t.tents) === true) k.push("tent");
    if (yn(t.backcountry) === true || /wildcamp|non_designated|dispersed/.test(t.camp_type || "") || yn(t.impromptu) === true || /dispersed/i.test(t.name || "")) k.push("dispersed");
    if (PUBLIC_RE.test((t.operator || "") + " " + (t.owner || "") + " " + (t["operator:type"] === "government" ? "" : ""))) k.push("public");
    return k;
  }
  function has(it, key) {
    var a = it.amen || {};
    switch (key) {
      case "toilets": return a.toilets == null ? "unk" : (a.toilets === "none" ? "no" : "yes");
      case "hookups": return a.hookups == null ? "unk" : (a.hookups === "none" ? "no" : "yes");
      case "reservable": return a.book == null ? "unk" : (a.book === "reservable" || a.book === "both" ? "yes" : "no");
      case "fcfs": return a.book == null ? "unk" : (a.book === "fcfs" || a.book === "both" ? "yes" : "no");
      default: return a[key] == null ? "unk" : (a[key] ? "yes" : "no");
    }
  }
  function pillText(it, key, st) {
    var a = it.amen || {};
    if (key === "toilets") return st === "unk" ? "Toilets: unknown" : a.toilets === "vault" ? "Vault / pit toilets" : a.toilets === "flush" ? "Flush toilets" : a.toilets === "none" ? "No toilets" : "Toilets";
    if (key === "hookups") return st === "unk" ? "Hookups: unknown" : a.hookups === "full" ? "Full hookups" : a.hookups === "partial" ? (it.curated ? "Partial hookups" : "Electric hookups") : "No hookups";
    if (key === "reservable") return a.book == null ? "Booking: unknown" : a.book === "reservable" ? "Reservable" : a.book === "fcfs" ? "First come, first served" : "Reservable + first come";
    var L = { showers: "Showers", fire: "Fire pit / ring", water: "Potable water", dump: "Dump station", tables: "Picnic tables", pets: "Pets allowed" }[key];
    return st === "unk" ? L + ": unknown" : st === "no" ? "No " + L.toLowerCase().replace("pets allowed", "pets") : L;
  }
  /* Only amenities the source states are shown as pills; unknown ones are summed up in one small line. */
  function pills(it) {
    var keys = ["reservable", "hookups", "toilets", "water", "showers", "fire", "tables", "dump", "pets"];
    var known = keys.filter(function (k) { return has(it, k) !== "unk"; });
    var h = known.map(function (k) { var st = has(it, k); return '<span class="ap ' + st + '">' + esc(pillText(it, k, st)) + "</span>"; }).join("");
    if (known.length < keys.length) h += '<span class="ap-note">' + (known.length ? "Other amenities not listed." : "Amenities not listed.") + "</span>";
    return h;
  }
  var F = { kinds: [], req: [] };
  try { var sv = JSON.parse(localStorage.getItem("trailtrip.actcamp.v1") || "null"); if (sv) F = { kinds: sv.kinds || [], req: sv.req || [] }; } catch (e) { /* ignore */ }
  function saveF() { try { localStorage.setItem("trailtrip.actcamp.v1", JSON.stringify(F)); } catch (e) { /* ignore */ } }
  function passes(it) {
    if (it.landOnly) return !F.req.length && (!F.kinds.length || F.kinds.indexOf("public") >= 0 || F.kinds.indexOf("dispersed") >= 0);
    if (F.kinds.length && !F.kinds.some(function (k) { return (it.kinds || []).indexOf(k) >= 0; })) return false;
    return F.req.every(function (r) { return has(it, r) === "yes"; });
  }
  function unknownHidden(items) {
    if (!F.req.length) return 0;
    return items.filter(function (it) {
      if (it.landOnly) return false;
      if (F.kinds.length && !F.kinds.some(function (k) { return (it.kinds || []).indexOf(k) >= 0; })) return false;
      var st = F.req.map(function (r) { return has(it, r); });
      return st.indexOf("no") < 0 && st.indexOf("unk") >= 0;
    }).length;
  }
  function tools() {
    var h = '<div class="act-chips" role="group" aria-label="Camp type"><span class="lab">Type</span>' + Object.keys(KINDS).map(function (k) {
      var on = F.kinds.indexOf(k) >= 0; return '<button type="button" class="act-chip' + (on ? " on" : "") + '" aria-pressed="' + on + '" data-ckind="' + k + '">' + esc(KINDS[k]) + "</button>";
    }).join("") + "</div>";
    h += '<div class="act-chips" role="group" aria-label="Amenities"><span class="lab">Must have</span>' + AMEN.map(function (a) {
      var on = F.req.indexOf(a[0]) >= 0; return '<button type="button" class="act-chip' + (on ? " on" : "") + '" aria-pressed="' + on + '" data-creq="' + a[0] + '">' + esc(a[1]) + "</button>";
    }).join("") + (F.kinds.length || F.req.length ? '<button type="button" class="text-link" data-cclear="1">Clear filters</button>' : "") + "</div>";
    return h;
  }
  function campInfo(it) {
    if (it.curated && it.rec) { var c = it.rec; return [c.what, c.mgr ? "Managed by " + c.mgr : "", c.fee ? "Fee: " + c.fee : "", c.season ? "Season: " + c.season : ""]; }
    var t = it.tags || {};
    return [t.operator ? "Operator: " + t.operator : "", t.fee ? "Fee (OSM): " + t.fee : "", t.capacity ? "Sites (OSM): " + t.capacity : "", t.opening_hours ? "Open (OSM): " + t.opening_hours : "", it.unnamed ? "No name in OpenStreetMap; often a single dispersed or informal site" : ""];
  }
  function campExtra(it) {
    if (it.landOnly) return "";
    var kinds = (it.kinds || []).map(function (k) { return '<span class="tag trail">' + esc(KINDS[k]) + "</span>"; }).join("");
    return (kinds ? '<div class="act-tags">' + kinds + "</div>" : "") + '<div class="ap-row">' + pills(it) + "</div>" +
      (it.curated && it.rec && it.rec.extra ? '<p class="act-info">' + esc(it.rec.extra) + "</p>" : "") +
      (it.curated && it.rec && it.rec.coordNote ? '<p class="act-mini">' + esc(it.rec.coordNote) + "</p>" : "");
  }
  function campLinks(it) {
    var l = [];
    if (it.curated && it.rec) { if (it.rec.src) l.push(it.rec.src); (it.rec.more || []).slice(0, 2).forEach(function (m) { l.push(m); }); }
    else if (it.src) l.push(it.src);
    return l.concat(P.commonLinks(it));
  }
  function curatedCamps(c, r) {
    var out = [], ids = {};
    (window.TT_CAMPS ? TT_CAMPS.list : []).forEach(function (x) {
      var mi = A.distMi(c, x); if (mi > r) return;
      ids[x.name.toLowerCase()] = 1;
      out.push({ id: "tc-" + x.id, name: x.name, kind: "Researched camp", lat: x.lat, lon: x.lon, mi: mi, curated: true, rec: x, kinds: x.kinds, amen: x.amen || {} });
    });
    A.packItems("CAMPS", c, r, function () { return "Researched camp"; }).forEach(function (p) {
      if (ids[p.name.toLowerCase()]) return;
      p.kinds = p.rec.kinds || []; p.amen = p.rec.amen || {}; p.rec = { what: p.rec.note, src: p.src, more: [] };
      out.push(p);
    });
    return out;
  }
  var campGroup = {
    key: "camps", label: "Campgrounds and camp sites", limit: 15,
    note: "Researched camps (gold) cite the managing agency. The rest come from OpenStreetMap (tourism=camp_site or caravan_site). Amenity pills appear only where the source states the amenity. Amenity filters only keep camps where the amenity is confirmed.",
    empty: "No campgrounds are mapped in OpenStreetMap", filteredEmpty: "No camps match these filters with confirmed amenities. Many camps have unknown amenities; clear a filter to see them.",
    loadingText: "Looking up campgrounds in OpenStreetMap…",
    tools: tools, filter: passes,
    load: function (c, r, ctx) {
      var cur = curatedCamps(c, r), names = {};
      cur.forEach(function (x) { names[x.name.toLowerCase()] = 1; });
      return P.stepped(c, r, [15, 30], 10, function (mi) {
        return P.osmQuery(ctx, ['nwr["tourism"~"^(camp_site|caravan_site)$"]'], c, mi, 500).then(function (j) {
          return ctx.toItems(j.elements, c, function (t) { return t.camp_site === "camp_pitch" ? null : (t.tourism === "caravan_site" ? "RV park / caravan site" : "Campground or camp site"); }, { keepUnnamed: true, unnamed: "Camp site (unnamed in OpenStreetMap)", maxMi: mi })
            .filter(function (it) { return !names[it.name.toLowerCase()]; })
            .map(function (it) { it.kinds = osmKinds(it.tags); it.amen = osmAmen(it.tags); return it; });
        });
      }).then(function (res) {
        res.items = cur.concat(res.items).sort(function (a, b) { return a.mi - b.mi; });
        return res;
      });
    },
    info: campInfo, extra: campExtra, links: campLinks,
    after: function (r) {
      var n = unknownHidden(r.items || []);
      return n ? '<p class="act-mini" style="margin-top:8px">' + n + " more camp" + (n > 1 ? "s" : "") + " might match, but the source does not say whether they have " + (F.req.length > 1 ? "these amenities" : "this amenity") + ", so they are hidden.</p>" : "";
    }
  };
  var landGroup = {
    key: "land", label: "National Forest and BLM land nearby", limit: 8,
    note: "Public land mapped in OpenStreetMap. Dispersed camping is often allowed on National Forest and BLM land, but rules, closures, and fire restrictions differ by unit, so check the managing office first. Distance is to the area's center point, so the nearest edge may be closer.",
    empty: "No National Forest, National Grassland, or BLM land is mapped", loadingText: "Looking up National Forest and BLM land…",
    filter: passes,
    load: function (c, r, ctx) {
      return P.osmQuery(ctx, ['relation["boundary"="protected_area"]["name"~"National Forest|National Grassland",i]', 'relation["boundary"="national_park"]["name"~"National Forest|National Grassland",i]', 'relation["boundary"="protected_area"]["operator"~"Bureau of Land Management",i]', 'relation["boundary"="protected_area"]["name"~"Bureau of Land Management|BLM",i]'], c, r, 60, 40).then(function (j) {
        var items = ctx.toItems(j.elements, c, function (t) { return /Bureau of Land Management|BLM/i.test((t.operator || "") + (t.name || "")) ? "BLM land" : /Grassland/i.test(t.name || "") ? "National Grassland" : "National Forest"; }, { maxMi: r * 1.6 });
        items.forEach(function (i) { i.landOnly = true; });
        return { items: items, within: r };
      });
    },
    info: function (it) { return [it.tags.operator ? "Managed by " + it.tags.operator : "", it.tags.protect_class ? "Protection class " + it.tags.protect_class : ""]; },
    links: function (it) { return (it.tags.website ? [{ label: "Managing office site", url: it.tags.website }] : []).concat([{ label: "OpenStreetMap", url: it.osm }, { label: "Directions to center point", url: A.dirUrl(it) }]); }
  };
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-ckind],[data-creq],[data-cclear]"); if (!t) return;
    if (t.dataset.ckind) { var k = t.dataset.ckind, i = F.kinds.indexOf(k); if (i >= 0) F.kinds.splice(i, 1); else F.kinds.push(k); }
    else if (t.dataset.creq) { var q = t.dataset.creq, j = F.req.indexOf(q); if (j >= 0) F.req.splice(j, 1); else F.req.push(q); }
    else F = { kinds: [], req: [] };
    saveF(); A.renderGroups(); A.drawMap();
  });
  P.camping = { id: "camping", essParkLabel: "Parks and trails", curatedNote: "researched camps that cite the managing agency", groups: [campGroup, landGroup] };
  P.campGroup = campGroup; P.campHas = has; P.campPills = pills;
})();
