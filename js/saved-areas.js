/* TK Adventure Co. — saved areas (trip/area folders) for map favorites.
   Loads public.saved_areas, suggests an area from the place / map view, and
   enforces free vs premium limits in the UI. The database is the source of truth. */
(function () {
  "use strict";

  var A = window.TT_AUTH || null;
  var TABLE = "saved_areas";
  var DEFAULT_NAME = "My favorites";
  var FREE_AREAS = 3;
  var FREE_FAVS = 8;
  var PREMIUM_AREAS = 30;

  var areas = [];
  var status = null;
  var loadedFor = null;
  var loading = null;
  var listeners = [];
  var lastError = "";
  var supported = null; // null unknown, true/false after first load

  function db() { return A && A.client ? A.client() : null; }
  function uid() { var u = A && A.user ? A.user() : null; return u ? u.id : null; }
  function signedIn() { return !!uid(); }

  function missingRelation(err) {
    var m = String((err && (err.message || err.code || err.details)) || "");
    return /saved_areas|schema cache|does not exist|PGRST205|42P01/i.test(m);
  }

  function notify() {
    listeners.slice().forEach(function (fn) { try { fn(areas.slice(), status); } catch (e) { console.error(e); } });
  }

  function subscribe(fn) {
    if (typeof fn !== "function") return function () {};
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
  }

  function fallbackStatus() {
    return {
      plan: "free",
      premium: false,
      areas_used: areas.length,
      areas_limit: FREE_AREAS,
      favorites_per_area_limit: FREE_FAVS
    };
  }

  function currentStatus() { return status || fallbackStatus(); }

  function isPremiumPlan() {
    var s = currentStatus();
    return !!(s && (s.premium || s.plan === "premium"));
  }

  function areaLimit() {
    var s = currentStatus();
    return s.areas_limit == null ? null : Number(s.areas_limit);
  }
  function favLimit() {
    var s = currentStatus();
    return s.favorites_per_area_limit == null ? null : Number(s.favorites_per_area_limit);
  }

  function limitMessage(kind) {
    if (kind === "areas") {
      return isPremiumPlan()
        ? "Premium accounts can keep up to 30 saved areas."
        : "Free accounts can keep up to 3 saved areas. Premium raises that to 30.";
    }
    return isPremiumPlan()
      ? "This saved area is at its favorite limit."
      : "This area already has 8 favorites. Premium accounts can save unlimited favorites in an area.";
  }

  function friendlyDbError(err) {
    var m = String((err && err.message) || "");
    if (/up to 3 saved areas|up to 30 saved areas|8 favorites|favorite limit/i.test(m)) return m.replace(/^.*?:\s*/, "");
    if (/duplicate key|saved_areas_user_lower_name/i.test(m)) return "You already have a saved area with that name.";
    return m || "Could not update saved areas.";
  }

  function byName(a, b) {
    return String(a.name || "").localeCompare(String(b.name || ""), "en", { sensitivity: "base" });
  }

  function findArea(id) {
    var k = String(id || "");
    for (var i = 0; i < areas.length; i++) if (areas[i].id === k) return areas[i];
    return null;
  }

  function findAreaByName(name) {
    var n = String(name || "").trim().toLowerCase();
    if (!n) return null;
    for (var i = 0; i < areas.length; i++) {
      if (String(areas[i].name || "").trim().toLowerCase() === n) return areas[i];
    }
    return null;
  }

  function milesBetween(aLat, aLon, bLat, bLon) {
    var r = 3958.8;
    var dLat = (bLat - aLat) * Math.PI / 180;
    var dLon = (bLon - aLon) * Math.PI / 180;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * r * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function nearestArea(lat, lon, maxMiles) {
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var best = null, bestD = maxMiles;
    areas.forEach(function (a) {
      if (!isFinite(Number(a.lat)) || !isFinite(Number(a.lon))) return;
      var d = milesBetween(lat, lon, Number(a.lat), Number(a.lon));
      if (d <= bestD) { bestD = d; best = a; }
    });
    return best;
  }

  function mapCenter() {
    var map = window.TK_APP && TK_APP.map;
    if (!map || !map.getCenter) return null;
    var c = map.getCenter();
    if (!c) return null;
    var lat = Number(c.lat), lon = Number(c.lng != null ? c.lng : c.lon);
    return isFinite(lat) && isFinite(lon) ? { lat: lat, lon: lon } : null;
  }

  function areaNameFromLoc(loc) {
    loc = loc || {};
    var city = String(loc.city || "").trim();
    var state = String(loc.state || "").trim();
    if (city && state) return (city + ", " + state).slice(0, 80);
    if (city) return city.slice(0, 80);
    if (state && window.TK_FAVORITES && TK_FAVORITES.stateName) {
      var n = TK_FAVORITES.stateName(state);
      if (n && n !== "Other / Unknown") return n.slice(0, 80);
    }
    if (state) return state.slice(0, 80);
    var center = mapCenter();
    if (center) return ("Near " + center.lat.toFixed(2) + ", " + center.lon.toFixed(2)).slice(0, 80);
    return DEFAULT_NAME;
  }

  function resolveItemLoc(item) {
    item = item || {};
    var F = window.TK_FAVORITES;
    var p = F && F.resolveState ? F.resolveState(item) : Promise.resolve({ state: item.state || null, city: item.city || "" });
    return p.then(function (loc) {
      loc = loc || {};
      if (loc.city || loc.state) return loc;
      var center = mapCenter();
      if (!center || !F || !F.resolveState) return loc;
      return F.resolveState({ lat: center.lat, lon: center.lon }).then(function (mapLoc) {
        return mapLoc || loc;
      });
    });
  }

  function suggestArea(item) {
    return resolveItemLoc(item).then(function (loc) {
      var name = areaNameFromLoc(loc);
      var named = findAreaByName(name);
      var lat = Number(item && item.lat), lon = Number(item && item.lon);
      var near = nearestArea(lat, lon, 35);
      var area = named || near || null;
      return {
        name: area ? area.name : name,
        area: area,
        city: loc.city || "",
        state: loc.state || null,
        lat: isFinite(lat) ? lat : (mapCenter() && mapCenter().lat) || null,
        lon: isFinite(lon) ? lon : (mapCenter() && mapCenter().lon) || null,
        create: !area
      };
    });
  }

  function loadStatus() {
    var c = db();
    if (!c || !uid()) { status = null; return Promise.resolve(null); }
    return c.rpc("tk_saved_areas_status").then(function (res) {
      if (res.error) {
        if (missingRelation(res.error)) { supported = false; status = fallbackStatus(); return status; }
        status = fallbackStatus();
        return status;
      }
      status = res.data || fallbackStatus();
      return status;
    }, function () {
      status = fallbackStatus();
      return status;
    });
  }

  function load() {
    var id = uid();
    var c = db();
    if (!id || !c) {
      areas = []; loadedFor = null; status = null; notify();
      return Promise.resolve([]);
    }
    if (loading && loadedFor === id) return loading;
    loadedFor = id;
    loading = c.from(TABLE).select("*").eq("user_id", id).order("name", { ascending: true }).then(function (res) {
      if (uid() !== id) return areas;
      if (res.error) {
        if (missingRelation(res.error)) {
          supported = false;
          areas = [];
          lastError = "";
          status = fallbackStatus();
          notify();
          return areas;
        }
        lastError = res.error.message || "Could not load saved areas.";
        console.error("TK saved areas load:", res.error);
        notify();
        return areas;
      }
      supported = true;
      areas = (res.data || []).slice().sort(byName);
      lastError = "";
      return loadStatus().then(function () {
        notify();
        return areas;
      });
    }, function (e) {
      console.error("TK saved areas load:", e);
      notify();
      return areas;
    }).then(function (rows) {
      loading = null;
      return rows;
    }, function (e) {
      loading = null;
      throw e;
    });
    return loading;
  }

  function clear() {
    areas = [];
    status = null;
    loadedFor = null;
    loading = null;
    notify();
  }

  function onAuth() {
    var id = uid();
    if (!id) { if (areas.length || loadedFor) clear(); else notify(); return; }
    if (id !== loadedFor) load();
  }

  function createArea(opts) {
    opts = opts || {};
    var id = uid();
    var c = db();
    if (!id || !c) return Promise.reject(new Error("Sign in to save an area."));
    var name = String(opts.name || "").trim().slice(0, 80);
    if (!name) return Promise.reject(new Error("Enter a name for this saved area."));
    var existing = findAreaByName(name);
    if (existing) return Promise.resolve(existing);
    var cap = areaLimit();
    if (cap != null && areas.length >= cap) return Promise.reject(new Error(limitMessage("areas")));
    var row = {
      user_id: id,
      name: name,
      city: opts.city ? String(opts.city).slice(0, 120) : null,
      state: opts.state || null,
      lat: isFinite(Number(opts.lat)) ? Number(opts.lat) : null,
      lon: isFinite(Number(opts.lon)) ? Number(opts.lon) : null
    };
    return c.from(TABLE).insert(row).select().single().then(function (res) {
      if (res.error) throw new Error(friendlyDbError(res.error));
      areas = areas.filter(function (a) { return a.id !== res.data.id; });
      areas.push(res.data);
      areas.sort(byName);
      return loadStatus().then(function () { notify(); return res.data; });
    });
  }

  function renameArea(areaId, name) {
    var id = uid();
    var c = db();
    var area = findArea(areaId);
    name = String(name || "").trim().slice(0, 80);
    if (!id || !c) return Promise.reject(new Error("Sign in to rename a saved area."));
    if (!area) return Promise.reject(new Error("That saved area is no longer available."));
    if (!name) return Promise.reject(new Error("Enter a name for this saved area."));
    return c.from(TABLE).update({ name: name }).eq("id", area.id).eq("user_id", id).select().single().then(function (res) {
      if (res.error) throw new Error(friendlyDbError(res.error));
      areas = areas.map(function (a) { return a.id === area.id ? res.data : a; }).sort(byName);
      notify();
      return res.data;
    });
  }

  function deleteArea(areaId) {
    var id = uid();
    var c = db();
    var area = findArea(areaId);
    if (!id || !c) return Promise.reject(new Error("Sign in to delete a saved area."));
    if (!area) return Promise.resolve(false);
    return c.from(TABLE).delete().eq("id", area.id).eq("user_id", id).then(function (res) {
      if (res.error) throw new Error(friendlyDbError(res.error));
      areas = areas.filter(function (a) { return a.id !== area.id; });
      return loadStatus().then(function () {
        notify();
        if (window.TK_FAVORITES && TK_FAVORITES.reload) TK_FAVORITES.reload();
        return true;
      });
    });
  }

  function canAddFavorite(areaId, currentCount) {
    var cap = favLimit();
    if (cap == null) return { ok: true };
    if ((Number(currentCount) || 0) >= cap) return { ok: false, message: limitMessage("favorites") };
    return { ok: true };
  }

  function canCreateArea() {
    var cap = areaLimit();
    if (cap != null && areas.length >= cap) return { ok: false, message: limitMessage("areas") };
    return { ok: true };
  }

  /* Area picker used when saving a favorite. Resolves to { area } or { cancelled: true }. */
  function pickArea(item) {
    return load().then(function () {
      return suggestArea(item);
    }).then(function (sug) {
      return new Promise(function (resolve) {
        var existing = document.getElementById("sa-picker");
        if (existing) existing.remove();
        var wrap = document.createElement("div");
        wrap.id = "sa-picker";
        wrap.className = "sa-picker";
        wrap.setAttribute("role", "dialog");
        wrap.setAttribute("aria-modal", "true");
        wrap.setAttribute("aria-labelledby", "sa-picker-title");

        var card = document.createElement("div");
        card.className = "sa-picker-card";
        wrap.appendChild(card);

        var title = document.createElement("h3");
        title.id = "sa-picker-title";
        title.textContent = "Save to a saved area";
        card.appendChild(title);

        var hint = document.createElement("p");
        hint.className = "sa-picker-hint";
        hint.textContent = sug.area
          ? "This place looks like it belongs in " + sug.area.name + ". You can pick another area or create a new one."
          : "Suggested area: " + sug.name + ". You can rename it or pick an existing area.";
        card.appendChild(hint);

        var statusEl = document.createElement("p");
        statusEl.className = "sa-picker-status";
        statusEl.setAttribute("role", "status");

        var select = document.createElement("select");
        select.id = "sa-picker-area";
        select.className = "sa-picker-select";
        var createOpt = document.createElement("option");
        createOpt.value = "__new__";
        createOpt.textContent = "Create a new area";
        select.appendChild(createOpt);
        areas.forEach(function (a) {
          var o = document.createElement("option");
          o.value = a.id;
          o.textContent = a.name;
          select.appendChild(o);
        });
        select.value = sug.area ? sug.area.id : "__new__";

        var nameLab = document.createElement("label");
        nameLab.setAttribute("for", "sa-picker-name");
        nameLab.textContent = "New area name";
        var nameIn = document.createElement("input");
        nameIn.id = "sa-picker-name";
        nameIn.type = "text";
        nameIn.maxLength = 80;
        nameIn.value = sug.name;

        function syncCreate() {
          var creating = select.value === "__new__";
          nameLab.hidden = !creating;
          nameIn.hidden = !creating;
        }
        select.addEventListener("change", syncCreate);
        syncCreate();

        var plan = document.createElement("p");
        plan.className = "sa-picker-plan";
        var capA = areaLimit(), capF = favLimit();
        plan.textContent = isPremiumPlan()
          ? ("Premium · " + areas.length + (capA != null ? " of " + capA : "") + " saved areas")
          : ("Free · " + areas.length + " of " + (capA || FREE_AREAS) + " saved areas · up to " + (capF || FREE_FAVS) + " favorites each");

        var btns = document.createElement("div");
        btns.className = "sa-picker-btns";
        var cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "btn alt sm";
        cancel.textContent = "Cancel";
        var save = document.createElement("button");
        save.type = "button";
        save.className = "btn sm";
        save.textContent = "Save here";
        btns.appendChild(cancel);
        btns.appendChild(save);

        card.appendChild(labelWrap("Saved area", select));
        card.appendChild(nameLab);
        card.appendChild(nameIn);
        card.appendChild(plan);
        card.appendChild(statusEl);
        card.appendChild(btns);
        document.body.appendChild(wrap);
        (select.value === "__new__" ? nameIn : select).focus();

        function close(result) {
          wrap.remove();
          document.removeEventListener("keydown", onKey);
          resolve(result);
        }
        function onKey(e) {
          if (e.key === "Escape") { e.preventDefault(); close({ cancelled: true }); }
        }
        document.addEventListener("keydown", onKey);
        wrap.addEventListener("mousedown", function (e) { if (e.target === wrap) close({ cancelled: true }); });
        cancel.addEventListener("click", function () { close({ cancelled: true }); });
        save.addEventListener("click", function () {
          statusEl.textContent = "";
          statusEl.className = "sa-picker-status";
          if (select.value !== "__new__") {
            var chosen = findArea(select.value);
            if (!chosen) { statusEl.textContent = "Choose a saved area."; statusEl.className = "sa-picker-status err"; return; }
            close({ area: chosen });
            return;
          }
          var gate = canCreateArea();
          if (!gate.ok) {
            statusEl.textContent = gate.message;
            statusEl.className = "sa-picker-status err";
            return;
          }
          save.disabled = true;
          createArea({ name: nameIn.value, city: sug.city, state: sug.state, lat: sug.lat, lon: sug.lon }).then(function (area) {
            close({ area: area });
          }).catch(function (e) {
            save.disabled = false;
            statusEl.textContent = e.message || limitMessage("areas");
            statusEl.className = "sa-picker-status err";
          });
        });
      });
    });
  }

  function labelWrap(text, control) {
    var lab = document.createElement("label");
    lab.setAttribute("for", control.id);
    lab.textContent = text;
    var box = document.createElement("div");
    box.className = "sa-picker-field";
    box.appendChild(lab);
    box.appendChild(control);
    return box;
  }

  function start() {
    if (A && A.onChange) A.onChange(function () { setTimeout(onAuth, 0); });
    if (A && A.enabled && A.enabled() && A.init) A.init().then(onAuth).catch(function () {});
  }

  window.TK_SAVED_AREAS = {
    list: function () { return areas.slice(); },
    find: findArea,
    findByName: findAreaByName,
    status: currentStatus,
    isPremiumPlan: isPremiumPlan,
    areaLimit: areaLimit,
    favLimit: favLimit,
    limitMessage: limitMessage,
    canAddFavorite: canAddFavorite,
    canCreateArea: canCreateArea,
    load: load,
    reload: load,
    create: createArea,
    rename: renameArea,
    remove: deleteArea,
    suggest: suggestArea,
    pickArea: pickArea,
    subscribe: subscribe,
    supported: function () { return supported; },
    lastError: function () { return lastError; },
    signedIn: signedIn,
    DEFAULT_NAME: DEFAULT_NAME,
    FREE_AREAS: FREE_AREAS,
    FREE_FAVS: FREE_FAVS,
    PREMIUM_AREAS: PREMIUM_AREAS
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
