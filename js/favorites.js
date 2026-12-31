/* TK Adventure Co. — saved map favorites, organized into saved areas.
   - Syncs the signed-in user's rows from public.favorites (Supabase, own-row RLS) through TT_AUTH.
   - Each favorite belongs to a saved area (js/saved-areas.js). If that table is not
     migrated yet, the list falls back to the previous state-by-state grouping.
   - Saving a place asks the user to pick or create an area, with a suggested name
     from the place location or the current map view.
   - Renders Saved areas in the account panel and the Favorites view in the side panel. */
(function () {
  "use strict";

  var A = window.TT_AUTH || null;
  var TABLE = "favorites";
  var UNKNOWN = "Other / Unknown";

  var STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
    CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
    HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
    KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
    MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
    NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
    NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
    OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
    WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico"
  };
  var NAME_TO_CODE = {};
  Object.keys(STATES).forEach(function (c) { NAME_TO_CODE[STATES[c].toLowerCase()] = c; });
  var NAME_RE = new RegExp("\\b(" + Object.keys(NAME_TO_CODE).sort(function (a, b) { return b.length - a.length; })
    .map(function (n) { return n.replace(/\s+/g, "\\s+"); }).join("|") + ")\\b", "i");

  var rows = [];            // favorites for the signed-in user
  var loadedFor = null;     // user id rows belong to
  var loading = null;
  var listeners = [];
  var pending = {};         // item_key -> true while a save/remove is in flight
  var lastError = "";

  /* ---------- helpers ---------- */
  function db() { return A && A.client ? A.client() : null; }
  function uid() { var u = A && A.user ? A.user() : null; return u ? u.id : null; }
  function signedIn() { return !!uid(); }
  function accountsOn() { return !!(A && A.enabled && A.enabled()); }

  function normCode(v) {
    var s = String(v || "").trim().toUpperCase();
    return s.length === 2 && STATES[s] ? s : null;
  }
  function stateName(code) { return code && STATES[code] ? STATES[code] : UNKNOWN; }

  /* Parse a 2-letter code or a full state name out of free text. */
  function parseStateText(text) {
    var s = String(text || "").trim();
    if (!s) return null;
    var direct = normCode(s);
    if (direct) return direct;
    var lower = s.toLowerCase();
    if (NAME_TO_CODE[lower]) return NAME_TO_CODE[lower];
    // "Bridgeport, TX 76426" / "..., TX" / "TX 76426"
    var parts = s.split(/[,\n]/);
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i].trim().replace(/\b\d{5}(-\d{4})?\b/g, "").replace(/\b(usa|united states)\b/i, "").trim();
      if (!p) continue;
      var c = normCode(p);
      if (c) return c;
      if (NAME_TO_CODE[p.toLowerCase()]) return NAME_TO_CODE[p.toLowerCase()];
    }
    var m = NAME_RE.exec(s);
    if (m) return NAME_TO_CODE[m[1].toLowerCase().replace(/\s+/g, " ")];
    // Trailing " TX" after a city with no comma ("Bridgeport TX")
    var t = /\s([A-Z]{2})(\s+\d{5}(-\d{4})?)?\s*$/.exec(s);
    if (t && STATES[t[1]]) return t[1];
    return null;
  }

  function addrState(item) {
    if (!item) return "";
    if (item.addrState) return item.addrState;
    if (item["addr:state"]) return item["addr:state"];
    if (item.tags && item.tags["addr:state"]) return item.tags["addr:state"];
    if (item.media && item.media["addr:state"]) return item.media["addr:state"];
    return "";
  }

  function photonReverse(lat, lon) {
    if (typeof fetch !== "function" || !isFinite(lat) || !isFinite(lon)) return Promise.resolve(null);
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);
    return fetch("https://photon.komoot.io/reverse?lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lon),
      ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var feats = (j && j.features) || [];
        for (var i = 0; i < feats.length; i++) {
          var p = feats[i].properties || {};
          if (p.countrycode && String(p.countrycode).toUpperCase() !== "US") return { state: null, city: p.city || p.name || "" };
          var st = normCode(p.state) || parseStateText(p.state);
          if (st) return { state: st, city: p.city || p.town || p.village || p.county || "" };
        }
        return null;
      })
      .catch(function () { return null; })
      .then(function (res) { clearTimeout(timer); return res; });
  }

  /* 4-step U.S. state resolution. Resolves to { state: "TX"|null, city: "" }. */
  function resolveState(item) {
    item = item || {};
    var city = String(item.city || "").trim();
    var s1 = normCode(item.state);
    if (s1) return Promise.resolve({ state: s1, city: city });
    var cands = [item.state, item.stateName, addrState(item), item.address];
    for (var i = 0; i < cands.length; i++) {
      var c = parseStateText(cands[i]);
      if (c) return Promise.resolve({ state: c, city: city });
    }
    return photonReverse(Number(item.lat), Number(item.lon)).then(function (r) {
      return { state: r && r.state ? r.state : null, city: city || (r && r.city) || "" };
    });
  }

  function buildItemKey(item) {
    if (!item) return "";
    if (item.item_key) return String(item.item_key);
    var id = item.id != null ? String(item.id) : "";
    var lat = Number(item.lat), lon = Number(item.lon);
    var xy = (isFinite(lat) ? lat.toFixed(5) : "x") + "," + (isFinite(lon) ? lon.toFixed(5) : "y");
    // GPX start/end/waypoint ids repeat across files, so anchor them to coordinates.
    if (/^gpx:/i.test(id)) return id + "@" + xy;
    if (id) return id;
    return (item.category || "place") + ":" + xy + ":" + String(item.name || "").toLowerCase();
  }

  function canFavorite(item) {
    return !!item && item.category !== "radio" && isFinite(Number(item.lat)) && isFinite(Number(item.lon));
  }

  function findRow(idOrKey) {
    var k = String(idOrKey || "");
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === k || rows[i].item_key === k) return rows[i];
    }
    return null;
  }
  function isFavorite(itemKey) { return signedIn() && !!findRow(itemKey); }

  function snapshotOf(item) {
    var snap = {};
    ["id", "name", "category", "poiKind", "campKind", "ohvKind", "mustseeKind", "placeKind", "subtype", "badgeText", "accentColor", "accentBg", "accentIcon",
      "address", "website", "phone", "hours", "description", "note", "operator", "fee", "access", "source",
      "state", "stateName", "city", "region", "photoUrl", "photoCredit", "photoCreditUrl", "osmUrl",
      "isUserPlace", "userPlaceId", "userPlaceType",
      /* V2 Phase 5 club event fields so a saved club run reopens with its club layout */
      "isClubEvent", "clubId", "clubName", "clubLogoUrl", "clubInitials", "clubColor", "vehicleFocus", "contactLink",
      "eventDate", "endDate", "dateText", "startTime", "startTimeText", "meetingPoint", "destination", "trail",
      "difficulty", "difficultyLabel"].forEach(function (k) {
      var v = item[k];
      if (v == null || v === "" || (Array.isArray(v) && !v.length)) return;
      snap[k] = v;
    });
    if (item.vehicles && item.vehicles.length) snap.vehicles = item.vehicles.slice(0, 12);
    if (item.specs && item.specs.length) snap.specs = item.specs.slice(0, 20);
    if (item.media && typeof item.media === "object") {
      var m = {};
      Object.keys(item.media).forEach(function (k) { if (item.media[k]) m[k] = item.media[k]; });
      if (Object.keys(m).length) snap.media = m;
    }
    snap.lat = Number(item.lat);
    snap.lon = Number(item.lon);
    return snap;
  }

  function notify() {
    listeners.slice().forEach(function (fn) { try { fn(rows.slice()); } catch (e) { console.error(e); } });
  }

  /* ---------- sync ---------- */
  function load() {
    var id = uid();
    var c = db();
    if (!id || !c) { rows = []; loadedFor = null; notify(); return Promise.resolve([]); }
    if (loading && loadedFor === id) return loading;
    loadedFor = id;
    var areasP = window.TK_SAVED_AREAS && TK_SAVED_AREAS.load ? TK_SAVED_AREAS.load() : Promise.resolve([]);
    loading = Promise.all([
      c.from(TABLE).select("*").eq("user_id", id).order("created_at", { ascending: false }),
      areasP
    ]).then(function (pair) {
      var res = pair[0];
      loading = null;
      if (uid() !== id) return rows; // signed out / switched while loading
      if (res.error) { lastError = res.error.message || "Could not load favorites."; console.error("TK favorites load:", res.error); notify(); return rows; }
      rows = res.data || [];
      lastError = "";
      notify();
      return rows;
    }, function (e) {
      loading = null;
      console.error("TK favorites load:", e);
      notify();
      return rows;
    });
    return loading;
  }

  function clear() {
    rows = [];
    loadedFor = null;
    loading = null;
    pending = {};
    notify();
  }

  function onAuth() {
    var id = uid();
    if (!id) { if (rows.length || loadedFor) clear(); else notify(); return; }
    if (id !== loadedFor) load();
  }

  /* ---------- mutations ---------- */
  function openSignIn() {
    if (window.TT_ACCOUNT && TT_ACCOUNT.open) { TT_ACCOUNT.open(); return true; }
    return false;
  }

  function areasEnabled() {
    var SA = window.TK_SAVED_AREAS;
    return !!(SA && SA.supported && SA.supported() === true);
  }

  function favoritesInArea(areaId) {
    return rows.filter(function (r) { return r.area_id === areaId; });
  }

  function addFavorite(item, area) {
    var id = uid();
    var c = db();
    if (!id || !c) return Promise.reject(new Error("Sign in to save favorites."));
    var key = buildItemKey(item);
    var SA = window.TK_SAVED_AREAS;
    if (area && SA && SA.canAddFavorite) {
      var gate = SA.canAddFavorite(area.id, favoritesInArea(area.id).length);
      if (!gate.ok) return Promise.reject(new Error(gate.message));
    }
    return resolveState(item).then(function (loc) {
      var row = {
        user_id: id,
        item_key: key,
        category: String(item.category || "place").slice(0, 60),
        name: String(item.name || "Saved place").slice(0, 300),
        lat: Number(item.lat),
        lon: Number(item.lon),
        state: loc.state,
        city: loc.city ? String(loc.city).slice(0, 120) : null,
        snapshot: snapshotOf(item),
        note: item.note ? String(item.note).slice(0, 1000) : null
      };
      if (area && area.id) row.area_id = area.id;
      return c.from(TABLE).upsert(row, { onConflict: "user_id,item_key" }).select().single().then(function (res) {
        if (res.error) throw res.error;
        if (uid() !== id) return res.data;
        rows = rows.filter(function (r) { return r.item_key !== key; });
        rows.unshift(res.data);
        notify();
        return res.data;
      });
    });
  }

  function removeFavorite(idOrKey) {
    var id = uid();
    var c = db();
    var row = findRow(idOrKey);
    if (!id || !c) return Promise.reject(new Error("Sign in to manage favorites."));
    if (!row) return Promise.resolve(false);
    return c.from(TABLE).delete().eq("id", row.id).eq("user_id", id).then(function (res) {
      if (res.error) throw res.error;
      rows = rows.filter(function (r) { return r.id !== row.id; });
      notify();
      return true;
    });
  }

  /* Resolves to { saved: bool, needsSignIn: bool, row?, error? } */
  function toggleFavorite(item) {
    if (!canFavorite(item)) return Promise.resolve({ saved: false, error: "This place can't be saved." });
    if (!accountsOn()) return Promise.resolve({ saved: false, error: "Accounts are unavailable right now." });
    if (!signedIn()) { openSignIn(); return Promise.resolve({ saved: false, needsSignIn: true }); }
    var key = buildItemKey(item);
    if (pending[key]) return Promise.resolve({ saved: isFavorite(key), busy: true });
    pending[key] = true;
    var wasSaved = isFavorite(key);
    var p;
    if (wasSaved) {
      p = removeFavorite(key).then(function () { return { saved: false }; });
    } else if (window.TK_SAVED_AREAS && TK_SAVED_AREAS.load) {
      p = TK_SAVED_AREAS.load().then(function () {
        if (!areasEnabled() || !TK_SAVED_AREAS.pickArea) {
          return addFavorite(item).then(function (row) { return { saved: true, row: row }; });
        }
        return TK_SAVED_AREAS.pickArea(item).then(function (choice) {
          if (!choice || choice.cancelled) return { saved: false, cancelled: true };
          return addFavorite(item, choice.area).then(function (row) {
            return { saved: true, row: row, area: choice.area };
          });
        });
      });
    } else {
      p = addFavorite(item).then(function (row) { return { saved: true, row: row }; });
    }
    return p.catch(function (e) {
      console.error("TK favorites toggle:", e);
      var msg = (e && e.message) || "Could not update favorites.";
      if (window.TK_SAVED_AREAS && /saved areas|favorites in an area|favorite limit/i.test(msg)) {
        msg = msg.replace(/^.*?:\s*/, "");
      }
      return { saved: isFavorite(key), error: msg };
    }).then(function (res) { delete pending[key]; return res; });
  }

  function byName(a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "en", { sensitivity: "base" }); }

  function getGroupedByState() {
    var groups = {};
    rows.forEach(function (r) {
      var code = normCode(r.state) || "";
      (groups[code] = groups[code] || []).push(r);
    });
    var out = Object.keys(groups).map(function (code) {
      return { state: code || null, name: stateName(code), count: groups[code].length, items: groups[code].slice().sort(byName) };
    });
    out.sort(function (a, b) {
      if (!a.state) return 1;
      if (!b.state) return -1;
      return a.name.localeCompare(b.name, "en");
    });
    return out;
  }

  function getGroupedByArea() {
    var SA = window.TK_SAVED_AREAS;
    if (!areasEnabled() || !SA) return getGroupedByState();
    var areas = SA.list();
    var byId = {};
    areas.forEach(function (a) { byId[a.id] = { area: a, id: a.id, name: a.name, items: [] }; });
    var orphan = { area: null, id: "", name: "My favorites", items: [] };
    rows.forEach(function (r) {
      if (r.area_id && byId[r.area_id]) byId[r.area_id].items.push(r);
      else orphan.items.push(r);
    });
    var out = areas.map(function (a) {
      var g = byId[a.id];
      g.items.sort(byName);
      g.count = g.items.length;
      return g;
    });
    if (orphan.items.length) {
      orphan.items.sort(byName);
      orphan.count = orphan.items.length;
      out.push(orphan);
    }
    return out;
  }

  function subscribe(fn) {
    if (typeof fn !== "function") return function () {};
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
  }

  /* ---------- presentation helpers ---------- */
  var CAT_LABELS = { ohv: "OHV & Off-Road", camp: "Camp site", hiking: "Hiking", fuel: "Fuel", poi: "Point of interest",
    emergency: "Emergency", mustsee: "Must-see", radio: "Radio", club: "Club Event", user: "Your place", gpx: "GPX point" };
  function categoryLabel(r) {
    var s = r.snapshot || {};
    if (s.subtype) return s.subtype;
    return CAT_LABELS[r.category] || r.category || "Place";
  }
  function metaText(r) {
    var bits = [];
    if (r.city) bits.push(r.city);
    bits.push(categoryLabel(r));
    return bits.join(" · ");
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  /* Rebuild a modal item from a stored favorite (used when the live place is not loaded). */
  function modalItemFromRow(r) {
    var s = Object.assign({}, r.snapshot || {});
    s.id = s.id || r.item_key;
    s.item_key = r.item_key;
    s.name = r.name;
    s.category = s.category || r.category || "mustsee";
    s.lat = Number(r.lat);
    s.lon = Number(r.lon);
    if (!s.city && r.city) s.city = r.city;
    if (!s.state && r.state) s.state = r.state;
    if (s.isUserPlace) { s.isUserPlace = false; } // the original pin may no longer exist
    if (!s.badgeText) s.badgeText = categoryLabel(r) + (r.state ? " · " + r.state : "");
    if (!s.media) s.media = {};
    return s;
  }

  function showOnMap(r) {
    if (window.TT_ACCOUNT && TT_ACCOUNT.close) TT_ACCOUNT.close();
    if (window.TK_APP && TK_APP.showFavorite) TK_APP.showFavorite(r, modalItemFromRow(r));
    else if (window.TK_ITEM_MODAL) TK_ITEM_MODAL.open(modalItemFromRow(r));
  }

  function openAreaOnMap(group) {
    if (window.TT_ACCOUNT && TT_ACCOUNT.close) TT_ACCOUNT.close();
    if (window.TK_APP && TK_APP.showSavedArea) TK_APP.showSavedArea(group.area || group, group.items || []);
    if (window.TK_FAVORITES && TK_FAVORITES.showSideView) {
      openAreaId = group.id || null;
      TK_FAVORITES.showSideView("favorites");
    }
  }

  /* ---------- grouped list rendering (shared by account panel + side panel) ---------- */
  var collapsed = {}; // group key -> true
  var openAreaId = null;
  var renamingId = null;
  var confirmDeleteId = null;

  function planHint() {
    var SA = window.TK_SAVED_AREAS;
    if (!SA || !areasEnabled()) return "Parks and places you saved from the map, grouped by state.";
    var st = SA.status();
    var used = SA.list().length;
    if (SA.isPremiumPlan()) {
      return "Premium · " + used + (st.areas_limit != null ? " of " + st.areas_limit : "") + " saved areas. Open an area to fly the map there.";
    }
    return "Free · " + used + " of " + (st.areas_limit || 3) + " saved areas, up to " + (st.favorites_per_area_limit || 8) + " favorites each. Premium keeps more.";
  }

  function renderFavoriteItem(r) {
    var li = el("li", "fav-item");
    li.setAttribute("data-fav-key", r.item_key);
    var main = el("div", "fav-item-main");
    var nameRow = el("div", "fav-item-name");
    var snap = r.snapshot || {};
    if (snap.accentIcon) {
      var ico = el("span", "fav-item-ico");
      ico.setAttribute("aria-hidden", "true");
      ico.style.setProperty("--c", snap.accentColor || "#334155");
      ico.innerHTML = snap.accentIcon;
      nameRow.appendChild(ico);
    }
    nameRow.appendChild(el("b", "", r.name));
    main.appendChild(nameRow);
    main.appendChild(el("span", "", metaText(r)));
    if (window.TT_STATUS) {
      var warn = window.TT_STATUS.warningHtml({
        id: (r.snapshot && r.snapshot.id) || r.item_key,
        name: r.name,
        lat: r.lat,
        lon: r.lon
      });
      if (warn) {
        var warnWrap = el("div", "");
        warnWrap.innerHTML = warn;
        if (warnWrap.firstChild) main.appendChild(warnWrap.firstChild);
      }
    }
    li.appendChild(main);
    var btns = el("div", "fav-item-btns");
    var show = el("button", "btn sm", "Show on map");
    show.type = "button";
    show.setAttribute("aria-label", "Show " + r.name + " on map");
    show.addEventListener("click", function () { showOnMap(r); });
    var rm = el("button", "btn alt sm danger", "Remove");
    rm.type = "button";
    rm.setAttribute("aria-label", "Remove " + r.name + " from favorites");
    rm.addEventListener("click", function () {
      rm.disabled = true;
      removeFavorite(r.id).catch(function (e) {
        rm.disabled = false;
        rm.textContent = "Retry";
        console.error("TK favorites remove:", e);
      });
    });
    btns.appendChild(show);
    btns.appendChild(rm);
    li.appendChild(btns);
    return li;
  }

  function renderAreaTools(group, host) {
    var SA = window.TK_SAVED_AREAS;
    if (!SA || !group.area) return;
    var tools = el("div", "sa-area-tools");
    if (renamingId === group.id) {
      var inp = el("input", "sa-rename-input");
      inp.type = "text";
      inp.maxLength = 80;
      inp.value = group.name;
      inp.setAttribute("aria-label", "Rename " + group.name);
      var save = el("button", "btn sm", "Save name");
      save.type = "button";
      save.addEventListener("click", function () {
        save.disabled = true;
        SA.rename(group.id, inp.value).then(function () {
          renamingId = null;
        }).catch(function (e) {
          save.disabled = false;
          alert(e.message || "Could not rename that area.");
        });
      });
      var cancel = el("button", "btn alt sm", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", function () { renamingId = null; notify(); });
      tools.appendChild(inp);
      tools.appendChild(save);
      tools.appendChild(cancel);
    } else if (confirmDeleteId === group.id) {
      tools.appendChild(el("span", "sa-confirm-text", "Delete this area and its favorites?"));
      var yes = el("button", "btn sm danger armed", "Yes, delete");
      yes.type = "button";
      yes.addEventListener("click", function () {
        yes.disabled = true;
        SA.remove(group.id).then(function () {
          confirmDeleteId = null;
          if (openAreaId === group.id) openAreaId = null;
        }).catch(function (e) {
          yes.disabled = false;
          alert(e.message || "Could not delete that area.");
        });
      });
      var no = el("button", "btn alt sm", "Cancel");
      no.type = "button";
      no.addEventListener("click", function () { confirmDeleteId = null; notify(); });
      tools.appendChild(yes);
      tools.appendChild(no);
    } else {
      var openBtn = el("button", "btn sm", "Open on map");
      openBtn.type = "button";
      openBtn.addEventListener("click", function () { openAreaOnMap(group); });
      var ren = el("button", "btn alt sm", "Rename");
      ren.type = "button";
      ren.addEventListener("click", function () { renamingId = group.id; confirmDeleteId = null; notify(); });
      var del = el("button", "btn alt sm danger", "Delete");
      del.type = "button";
      del.addEventListener("click", function () { confirmDeleteId = group.id; renamingId = null; notify(); });
      tools.appendChild(openBtn);
      tools.appendChild(ren);
      tools.appendChild(del);
      var off = el("button", "btn alt sm", "Save for offline");
      off.type = "button";
      off.setAttribute("data-offline-area", group.id);
      off.setAttribute("data-offline-name", group.name || "Saved area");
      var area = group.area || {};
      if (isFinite(Number(area.lat))) off.setAttribute("data-lat", String(area.lat));
      if (isFinite(Number(area.lon))) off.setAttribute("data-lon", String(area.lon));
      var exp = el("button", "btn alt sm", "Export pins (GPX)");
      exp.type = "button";
      exp.addEventListener("click", function () {
        if (window.TK_APP && TK_APP.showSavedArea) TK_APP.showSavedArea(group.area || group, group.items || []);
        setTimeout(function () {
          if (window.TK_GPX_EXPORT) TK_GPX_EXPORT.openDialog({ name: group.name, savedAreaId: group.id });
        }, 700);
      });
      tools.appendChild(off);
      tools.appendChild(exp);
    }
    host.appendChild(tools);
  }

  function renderGroups(host, opts) {
    opts = opts || {};
    host.textContent = "";
    if (!accountsOn()) {
      host.appendChild(el("p", "fav-empty", "Accounts are unavailable right now."));
      return;
    }
    if (!signedIn()) {
      var box = el("div", "fav-signin");
      box.appendChild(el("p", "fav-empty", areasEnabled()
        ? "Sign in to keep favorites in saved areas such as Moab or Bridgeport."
        : "Sign in to see the parks and places you've saved, grouped by state."));
      var b = el("button", "btn sm gold", "Sign in");
      b.type = "button";
      b.addEventListener("click", openSignIn);
      box.appendChild(b);
      host.appendChild(box);
      return;
    }
    if (lastError && !rows.length) {
      host.appendChild(el("p", "fav-empty fav-err", "Could not load your favorites. " + lastError));
      return;
    }
    var grouped = areasEnabled();
    var groups = grouped ? getGroupedByArea() : getGroupedByState();
    if (opts.areaId) groups = groups.filter(function (g) { return g.id === opts.areaId; });
    if (!groups.length) {
      host.appendChild(el("p", "fav-empty", grouped
        ? "No saved areas yet. Click any park or place on the map, then tap ♡ Save and choose an area."
        : "No favorites yet. Click any park or place on the map, then tap ♡ Save to keep it here."));
      return;
    }
    groups.forEach(function (g) {
      var key = (opts.scope || "") + ":" + (g.id || g.state || g.name || "_");
      var det = el("details", "fav-state");
      det.open = opts.areaId ? true : !collapsed[key];
      det.setAttribute("data-state", g.state || "");
      if (g.id) det.setAttribute("data-area-id", g.id);
      det.addEventListener("toggle", function () { collapsed[key] = !det.open; });
      var sum = el("summary", "fav-state-head");
      sum.appendChild(el("span", "fav-state-name", g.name));
      sum.appendChild(el("span", "fav-state-count", String(g.count || (g.items && g.items.length) || 0)));
      det.appendChild(sum);
      if (grouped && opts.scope === "acct") renderAreaTools(g, det);
      var ul = el("ul", "fav-list");
      (g.items || []).forEach(function (r) { ul.appendChild(renderFavoriteItem(r)); });
      if (!(g.items || []).length) ul.appendChild(el("li", "fav-empty", "No favorites in this area yet."));
      det.appendChild(ul);
      host.appendChild(det);
    });
  }

  /* Account panel section */
  function accountSection() {
    var sec = el("section", "acct-sec fav-sec");
    sec.id = "acct-favorites";
    var grouped = areasEnabled();
    var h3 = el("h3", "", grouped ? "Saved areas" : "My Favorites");
    var count = el("span", "fav-total", String(grouped && window.TK_SAVED_AREAS ? TK_SAVED_AREAS.list().length : rows.length));
    h3.appendChild(count);
    sec.appendChild(h3);
    sec.appendChild(el("p", "acct-hint", planHint()));
    if (grouped && signedIn() && window.TK_SAVED_AREAS) {
      var createRow = el("div", "sa-create-row");
      var nameIn = el("input", "sa-create-name");
      nameIn.type = "text";
      nameIn.maxLength = 80;
      nameIn.placeholder = "New area name, like Moab";
      nameIn.setAttribute("aria-label", "New saved area name");
      var addBtn = el("button", "btn sm", "Add area");
      addBtn.type = "button";
      var msg = el("p", "acct-status sa-create-msg");
      msg.setAttribute("role", "status");
      addBtn.addEventListener("click", function () {
        msg.textContent = "";
        msg.className = "acct-status sa-create-msg";
        var gate = TK_SAVED_AREAS.canCreateArea();
        if (!gate.ok) {
          msg.textContent = gate.message;
          msg.className = "acct-status sa-create-msg err";
          return;
        }
        addBtn.disabled = true;
        TK_SAVED_AREAS.create({ name: nameIn.value }).then(function () {
          nameIn.value = "";
        }).catch(function (e) {
          msg.textContent = e.message || TK_SAVED_AREAS.limitMessage("areas");
          msg.className = "acct-status sa-create-msg err";
        }).then(function () { addBtn.disabled = false; });
      });
      createRow.appendChild(nameIn);
      createRow.appendChild(addBtn);
      sec.appendChild(createRow);
      sec.appendChild(msg);
    }
    var host = el("div", "fav-groups");
    sec.appendChild(host);
    renderGroups(host, { scope: "acct" });
    return sec;
  }

  /* ---------- side panel Favorites view ---------- */
  var sideView = "places";
  var sideHost = null;

  function setupSidePanel() {
    var panel = document.getElementById("area-panel");
    if (!panel || document.getElementById("panel-view-tabs")) return;
    var tabs = el("div", "panel-view-tabs");
    tabs.id = "panel-view-tabs";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Side panel view");
    var tPlaces = el("button", "panel-view-tab on", "Places");
    tPlaces.type = "button"; tPlaces.id = "tab-places";
    tPlaces.setAttribute("role", "tab"); tPlaces.setAttribute("aria-selected", "true");
    var tFav = el("button", "panel-view-tab", "♡ Favorites");
    tFav.type = "button"; tFav.id = "tab-favorites";
    tFav.setAttribute("role", "tab"); tFav.setAttribute("aria-selected", "false");
    var badge = el("span", "panel-view-count", "");
    badge.id = "tab-favorites-count";
    badge.hidden = true;
    tFav.appendChild(badge);
    tabs.appendChild(tPlaces);
    tabs.appendChild(tFav);
    sideHost = el("div", "panel-favorites");
    sideHost.id = "panel-favorites";
    sideHost.hidden = true;
    var head = el("div", "panel-favorites-head");
    head.appendChild(el("span", "", "My Favorites"));
    head.appendChild(el("span", "fav-side-sub", "Saved areas"));
    sideHost.appendChild(head);
    var groups = el("div", "fav-groups");
    groups.id = "panel-favorites-groups";
    sideHost.appendChild(groups);
    panel.insertBefore(tabs, panel.firstChild);
    panel.appendChild(sideHost);
    tPlaces.addEventListener("click", function () { setSideView("places"); });
    tFav.addEventListener("click", function () { setSideView("favorites"); });
    paintSide();
  }

  function setSideView(view) {
    sideView = view === "favorites" ? "favorites" : "places";
    var panel = document.getElementById("area-panel");
    if (!panel) return;
    if (sideView === "favorites") {
      panel.hidden = false;
      var mdb = document.getElementById("mobile-drawer-btn");
      if (mdb) mdb.hidden = false;
      panel.classList.add("open");
      if (window.TK_APP && TK_APP.map && TK_APP.map.invalidateSize) setTimeout(function () { TK_APP.map.invalidateSize(); }, 30);
    }
    paintSide();
  }

  function paintSide() {
    var panel = document.getElementById("area-panel");
    if (!panel || !sideHost) return;
    var fav = sideView === "favorites";
    panel.classList.toggle("show-favorites", fav);
    sideHost.hidden = !fav;
    var tp = document.getElementById("tab-places"), tf = document.getElementById("tab-favorites");
    if (tp) { tp.classList.toggle("on", !fav); tp.setAttribute("aria-selected", String(!fav)); }
    if (tf) { tf.classList.toggle("on", fav); tf.setAttribute("aria-selected", String(fav)); }
    var badge = document.getElementById("tab-favorites-count");
    if (badge) {
      badge.hidden = !(signedIn() && rows.length);
      badge.textContent = String(rows.length);
    }
    var sub = sideHost.querySelector(".fav-side-sub");
    if (sub) sub.textContent = areasEnabled() ? "Saved areas" : "Grouped by state";
    renderGroups(document.getElementById("panel-favorites-groups"), { scope: "side", areaId: openAreaId });
    if (openAreaId && areasEnabled()) {
      var back = document.getElementById("sa-side-back");
      if (!back) {
        back = el("button", "btn alt sm sa-side-back", "All saved areas");
        back.type = "button";
        back.id = "sa-side-back";
        back.addEventListener("click", function () { openAreaId = null; paintSide(); });
        sideHost.insertBefore(back, document.getElementById("panel-favorites-groups"));
      }
      back.hidden = false;
    } else {
      var existing = document.getElementById("sa-side-back");
      if (existing) existing.hidden = true;
    }
  }

  /* ---------- modal Save button sync ---------- */
  function syncModalButtons() {
    var btns = document.querySelectorAll(".im-fav-btn");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var saved = isFavorite(b.getAttribute("data-fav-key"));
      b.classList.toggle("saved", saved);
      if (b.getAttribute("aria-pressed") !== String(saved)) b.setAttribute("aria-pressed", String(saved));
      var lbl = b.querySelector(".im-fav-label");
      if (lbl && lbl.textContent !== (saved ? "Saved" : "Save")) lbl.textContent = saved ? "Saved" : "Save";
      var ico = b.querySelector(".im-fav-ico");
      if (ico && ico.textContent !== (saved ? "♥" : "♡")) ico.textContent = saved ? "♥" : "♡";
      b.title = saved ? "Remove from saved areas" : (signedIn() ? "Save to a saved area" : "Sign in to save favorites");
    }
  }

  var lastSig = null;
  function onChange() {
    syncModalButtons();
    paintSide();
    // Refresh the account panel's My Favorites only when the saved set actually changed.
    var areaSig = window.TK_SAVED_AREAS ? TK_SAVED_AREAS.list().map(function (a) { return a.id + ":" + a.name; }).sort().join(",") : "";
    var sig = (uid() || "") + "|" + rows.map(function (r) { return r.id + ":" + (r.area_id || ""); }).sort().join(",") + "|" + areaSig + "|" + lastError + "|" + (renamingId || "") + "|" + (confirmDeleteId || "");
    if (sig !== lastSig) {
      lastSig = sig;
      if (window.TT_ACCOUNT && TT_ACCOUNT.refresh) TT_ACCOUNT.refresh();
    }
  }

  function start() {
    setupSidePanel();
    subscribe(onChange);
    if (window.TK_SAVED_AREAS && TK_SAVED_AREAS.subscribe) TK_SAVED_AREAS.subscribe(onChange);
    window.addEventListener("tk:status-ready", onChange);
    if (A && A.onChange) A.onChange(function () { setTimeout(onAuth, 0); });
    if (accountsOn() && A.init) A.init().then(onAuth).catch(function () {});
    if (window.TT_ACCOUNT && TT_ACCOUNT.registerSection) TT_ACCOUNT.registerSection(accountSection);
    // Keep modal buttons in sync when the modal re-renders its content.
    var stage = document.querySelector(".map-stage") || document.body;
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(function () { syncModalButtons(); }).observe(stage, { childList: true, subtree: true });
    }
  }

  window.TK_FAVORITES = {
    buildItemKey: buildItemKey,
    canFavorite: canFavorite,
    isFavorite: isFavorite,
    toggleFavorite: toggleFavorite,
    addFavorite: addFavorite,
    removeFavorite: removeFavorite,
    getGroupedByState: getGroupedByState,
    getGroupedByArea: getGroupedByArea,
    list: function () { return rows.slice(); },
    favoritesInArea: favoritesInArea,
    reload: load,
    resolveState: resolveState,
    parseStateText: parseStateText,
    stateName: stateName,
    signedIn: signedIn,
    subscribe: subscribe,
    showSideView: setSideView,
    modalItemFromRow: modalItemFromRow,
    syncModalButtons: syncModalButtons
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
