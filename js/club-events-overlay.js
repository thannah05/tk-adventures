/* TK Adventure Co. V2 Phase 5: public Club Events overlay data.
   Loads published club_activities that have map coordinates, joined with their club's
   branding (logo, map color, rolling display window), using the public anon key so
   signed-out visitors and signed-in users alike see public club runs.
   Each event is kept only while it falls inside its club's rolling display window
   (local dates):  (end_date || event_date) >= today  AND  event_date <= today + event_window_days.
   Listens for "tk:club-events-changed" (dispatched by js/club-events.js after a club
   saves branding/window or adds, edits, publishes, unpublishes or deletes an event, and by
   js/master-admin.js after the master approves/suspends a club, removes a logo, or
   publishes, unpublishes or deletes an event). Events of clubs whose status is not
   'active' (pending / suspended) are never shown. */
(function () {
  "use strict";

  var CFG = window.TT_CONFIG || {};
  var URL_ = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var DEFAULT_COLOR = "#2563eb";
  var DEFAULT_WINDOW = 14;
  var CHANGED_EVENT = "tk:club-events-changed";

  var SELECT_BASE = "id,club_id,title,event_date,end_date,start_time,meeting_point,destination,trail,difficulty,description,status,lat,lon,state," +
    "clubs(id,name,status,logo_path,map_color,event_window_days,vehicle_focus,contact_link)";
  var SELECT = SELECT_BASE + ",visibility,capacity,rsvp_count,nearest_town,place_kind,place_name,place_key,min_tire_size,require_lockers,require_winch,trail_rating,gmrs_channel,gmrs_privacy,ham_frequency,ham_repeater";

  var DIFFICULTY_LABELS = { easy: "Easy", moderate: "Moderate", difficult: "Difficult", extreme: "Extreme" };
  var VEHICLE_LABELS = {
    jeep: "Jeep", overland: "Overland", truck_4x4: "4x4 Trucks", rock_crawling: "Rock Crawling",
    atv_utv: "ATV / UTV", mixed: "Mixed Off-Road", other: "Other"
  };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var SKIP_WORDS = { the: 1, of: 1, and: 1, "&": 1, a: 1 };

  var events = [];
  var loaded = false;
  var inflight = null;
  var seq = 0;
  var listeners = [];
  var lastError = null;

  function enabled() { return !!(URL_ && KEY); }

  /* ---------- local date helpers (YYYY-MM-DD strings compare correctly) ---------- */
  function localIso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseIso(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function addDaysIso(iso, days) {
    var d = parseIso(iso);
    if (!d) return iso;
    d.setDate(d.getDate() + days);
    return localIso(d);
  }
  function isoOnly(s) {
    var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s || ""));
    return m ? m[1] : "";
  }

  function inWindow(ev, windowDays, todayIso) {
    var start = isoOnly(ev.event_date);
    if (!start) return false;
    var end = isoOnly(ev.end_date) || start;
    var days = parseInt(windowDays, 10);
    if (!isFinite(days) || days < 1) days = DEFAULT_WINDOW;
    var horizon = addDaysIso(todayIso, days);
    return end >= todayIso && start <= horizon;
  }

  /* ---------- formatting ---------- */
  function fmtDay(iso, withYear) {
    var d = parseIso(iso);
    if (!d) return "";
    return DAYS[d.getDay()] + ", " + MONTHS[d.getMonth()] + " " + d.getDate() + (withYear ? ", " + d.getFullYear() : "");
  }
  function formatDateRange(startIso, endIso) {
    var s = isoOnly(startIso), e = isoOnly(endIso);
    if (!s) return "";
    if (!e || e === s) return fmtDay(s, true);
    var sd = parseIso(s), ed = parseIso(e);
    if (sd.getFullYear() === ed.getFullYear()) return fmtDay(s, false) + " \u2013 " + fmtDay(e, true);
    return fmtDay(s, true) + " \u2013 " + fmtDay(e, true);
  }
  function formatTime(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || ""));
    if (!m) return "";
    var h = +m[1], mm = m[2];
    var ap = h >= 12 ? "PM" : "AM";
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ":" + mm + " " + ap;
  }

  function clubInitials(name) {
    var words = String(name || "").trim().split(/\s+/).filter(function (w) {
      return w && !SKIP_WORDS[w.toLowerCase()] && /[a-z0-9]/i.test(w);
    });
    if (!words.length) return "TK";
    if (words.length === 1) {
      var one = words[0].replace(/[^a-z0-9]/gi, "");
      return (one.slice(0, 2) || "TK").toUpperCase();
    }
    return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
  }

  function logoUrl(path) {
    var p = String(path || "").trim();
    if (!p || !URL_) return "";
    if (/^(https?:\/\/|data:image\/)/i.test(p)) return p;
    return URL_ + "/storage/v1/object/public/club-logos/" + p.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  }

  function safeColor(c) {
    return /^#[0-9a-fA-F]{6}$/.test(String(c || "")) ? String(c).toLowerCase() : DEFAULT_COLOR;
  }
  function safeLink(u) {
    var s = String(u || "").trim();
    return /^(https?:\/\/|mailto:)/i.test(s) ? s : "";
  }

  function normalize(row, todayIso) {
    var club = row.clubs || {};
    if (Array.isArray(club)) club = club[0] || {};
    var lat = Number(row.lat), lon = Number(row.lon);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    if (row.status && row.status !== "published") return null;
    if (row.visibility && row.visibility !== "public") return null;
    // Defense in depth: pending or suspended clubs never appear on the public map
    // (RLS already hides them from non-members; master/members may still receive them).
    if (club.status && club.status !== "active") return null;
    var win = club.event_window_days;
    if (!inWindow(row, win, todayIso)) return null;

    var clubName = club.name || "Club";
    var color = safeColor(club.map_color);
    var dateText = formatDateRange(row.event_date, row.end_date);
    var diff = row.difficulty ? (DIFFICULTY_LABELS[row.difficulty] || row.difficulty) : "";
    var details = [dateText];
    if (diff) details.push(diff);
    if (row.meeting_point) details.push("Meet: " + row.meeting_point);

    return {
      id: "club-event:" + row.id,
      eventId: row.id,
      category: "club",
      isClubEvent: true,
      name: row.title || "Club event",
      subtype: clubName,
      clubId: row.club_id || club.id || "",
      clubName: clubName,
      clubLogoUrl: logoUrl(club.logo_path),
      clubInitials: clubInitials(clubName),
      clubColor: color,
      clubWindowDays: parseInt(win, 10) || DEFAULT_WINDOW,
      vehicleFocus: club.vehicle_focus ? (VEHICLE_LABELS[club.vehicle_focus] || club.vehicle_focus) : "",
      contactLink: safeLink(club.contact_link),
      eventDate: isoOnly(row.event_date),
      endDate: isoOnly(row.end_date),
      dateText: dateText,
      startTime: row.start_time || "",
      startTimeText: formatTime(row.start_time),
      meetingPoint: row.meeting_point || "",
      destination: row.destination || "",
      trail: row.trail || "",
      difficulty: row.difficulty || "",
      difficultyLabel: diff,
      description: row.description || "",
      state: row.state || "",
      lat: lat,
      lon: lon,
      distanceMi: 0,
      address: "",
      details: details,
      source: "Club event",
      visibility: row.visibility || "public",
      capacity: row.capacity != null ? row.capacity : null,
      rsvpCount: row.rsvp_count != null ? row.rsvp_count : 0,
      nearestTown: row.nearest_town || "",
      placeKind: row.place_kind || "",
      placeName: row.place_name || "",
      placeKey: row.place_key || "",
      minTireSize: row.min_tire_size || "",
      requireLockers: !!row.require_lockers,
      requireWinch: !!row.require_winch,
      trailRating: row.trail_rating != null ? row.trail_rating : null,
      gmrsChannel: row.gmrs_channel || "",
      gmrsPrivacy: row.gmrs_privacy || "",
      hamFrequency: row.ham_frequency || "",
      hamRepeater: row.ham_repeater || ""
    };
  }

  function fetchRows(select) {
    var q = URL_ + "/rest/v1/club_activities?select=" + encodeURIComponent(select || SELECT) +
      "&status=eq.published&lat=not.is.null&lon=not.is.null&order=event_date.asc&limit=1000";
    return fetch(q, {
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, Accept: "application/json" },
      cache: "no-store"
    }).then(function (res) {
      if (!res.ok) throw new Error("Club events request failed (" + res.status + ")");
      return res.json();
    });
  }

  function notify() {
    listeners.slice().forEach(function (fn) {
      try { fn(events.slice()); } catch (e) { console.error(e); }
    });
  }

  function refresh() {
    if (!enabled()) { loaded = true; events = []; return Promise.resolve(events); }
    var mySeq = ++seq;
    inflight = fetchRows(SELECT).catch(function () { return fetchRows(SELECT_BASE); }).then(function (rows) {
      if (mySeq !== seq) return events;
      var todayIso = localIso(new Date());
      events = (Array.isArray(rows) ? rows : []).map(function (r) { return normalize(r, todayIso); }).filter(Boolean);
      events.sort(function (a, b) { return a.eventDate < b.eventDate ? -1 : a.eventDate > b.eventDate ? 1 : String(a.name).localeCompare(String(b.name)); });
      loaded = true;
      lastError = null;
      notify();
      return events;
    }).catch(function (err) {
      if (mySeq !== seq) return events;
      lastError = err;
      loaded = true;
      console.warn("Club events overlay unavailable:", err && err.message ? err.message : err);
      notify();
      return events;
    });
    return inflight;
  }

  window.addEventListener(CHANGED_EVENT, function () { refresh(); });

  // Re-evaluate the rolling window when the tab becomes visible again (e.g. next day).
  var lastDay = localIso(new Date());
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") return;
    var d = localIso(new Date());
    if (d !== lastDay) { lastDay = d; refresh(); }
  });

  window.TK_CLUB_EVENTS = {
    enabled: enabled,
    refresh: refresh,
    list: function () { return events.slice(); },
    isLoaded: function () { return loaded; },
    lastError: function () { return lastError; },
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); },
    inWindow: inWindow,
    clubInitials: clubInitials,
    logoUrl: logoUrl,
    formatDateRange: formatDateRange,
    formatTime: formatTime,
    CHANGED_EVENT: CHANGED_EVENT
  };

  refresh();
})();
