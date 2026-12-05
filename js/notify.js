/* In-site club event notifications. Loaded by js/account.js when accounts are on.
   Each signed-in user sees only their own rows (RLS). Email is not sent yet. */
(function () {
  "use strict";
  var A = window.TT_AUTH;
  if (!A || !A.enabled()) return;

  var wrap = null, btn = null, badge = null, panel = null, listEl = null, poll = 0;
  var items = [];
  var open = false;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function db() { return A.client(); }
  function unread() { return items.filter(function (n) { return !n.read_at; }).length; }

  function hrefOf(n) {
    var u = "club.html?id=" + encodeURIComponent(n.club_id || "");
    if (n.activity_id) u += "#act-" + encodeURIComponent(n.activity_id);
    return u;
  }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso), now = new Date(), diff = (now - d) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return Math.floor(diff / 60) + " min ago";
    if (diff < 86400) return Math.floor(diff / 3600) + " hr ago";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }

  function paintBadge() {
    if (!badge || !btn) return;
    var n = unread();
    badge.textContent = n > 9 ? "9+" : String(n);
    badge.hidden = n === 0;
    btn.setAttribute("aria-label", n ? "Notifications, " + n + " unread" : "Notifications");
    wrap.classList.toggle("has-unread", n > 0);
  }

  function paintList() {
    if (!listEl) return;
    if (!items.length) {
      listEl.innerHTML = '<p class="ntf-empty">No notifications yet. You\'ll see one here when a club you\'re in posts an activity.</p>';
      return;
    }
    listEl.innerHTML = items.map(function (n) {
      return '<a class="ntf-item' + (n.read_at ? "" : " unread") + '" href="' + esc(hrefOf(n)) + '" data-id="' + esc(n.id) + '">' +
        "<b>" + esc(n.title) + "</b>" +
        (n.body ? "<span>" + esc(n.body) + "</span>" : "") +
        '<time>' + esc(when(n.created_at)) + "</time></a>";
    }).join("");
  }

  function load() {
    if (!A.user() || !db()) return Promise.resolve();
    return db().from("notifications").select("id, kind, title, body, club_id, activity_id, read_at, created_at")
      .order("created_at", { ascending: false }).limit(30)
      .then(function (res) {
        if (res.error) throw res.error;
        items = res.data || [];
        paintBadge();
        if (open) paintList();
      })
      .catch(function (e) { console.error("notifications:", e); });
  }

  function markRead(id) {
    var n = items.filter(function (x) { return x.id === id; })[0];
    if (!n || n.read_at) return Promise.resolve();
    n.read_at = new Date().toISOString();
    paintBadge(); paintList();
    return db().from("notifications").update({ read_at: n.read_at }).eq("id", id).then(function (res) {
      if (res.error) { n.read_at = null; paintBadge(); paintList(); }
    });
  }
  function markAll() {
    var now = new Date().toISOString();
    items.forEach(function (n) { if (!n.read_at) n.read_at = now; });
    paintBadge(); paintList();
    return db().from("notifications").update({ read_at: now }).is("read_at", null).then(function (res) {
      if (res.error) return load();
    });
  }

  function placePanel() {
    if (!panel || !btn) return;
    var r = btn.getBoundingClientRect();
    var w = Math.min(340, window.innerWidth - 16);
    var left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    panel.style.left = left + "px";
    panel.style.top = Math.min(r.bottom + 8, window.innerHeight - 80) + "px";
    panel.style.width = w + "px";
  }

  function setOpen(on) {
    open = !!on;
    if (!panel) return;
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) { paintList(); placePanel(); load(); }
  }

  function mount() {
    var host = document.querySelector(".head-right");
    if (!host || wrap) return;
    wrap = document.createElement("div");
    wrap.className = "ntf-wrap";
    wrap.hidden = true;
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ntf-btn";
    btn.id = "ntf-btn";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "ntf-panel");
    btn.setAttribute("aria-label", "Notifications");
    btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5"/><path d="M9 17a3 3 0 0 0 6 0"/></svg>';
    badge = document.createElement("span");
    badge.className = "ntf-badge";
    badge.hidden = true;
    btn.appendChild(badge);
    wrap.appendChild(btn);

    panel = document.createElement("div");
    panel.id = "ntf-panel";
    panel.className = "ntf-panel";
    panel.hidden = true;
    panel.setAttribute("role", "menu");
    panel.innerHTML = '<div class="ntf-head"><b>Notifications</b><button type="button" class="text-link" id="ntf-all">Mark all read</button></div>';
    listEl = document.createElement("div");
    listEl.className = "ntf-list";
    panel.appendChild(listEl);
    document.body.appendChild(panel);

    var acct = document.getElementById("acct-btn");
    if (acct && acct.parentNode === host) host.insertBefore(wrap, acct);
    else host.appendChild(wrap);

    btn.addEventListener("click", function (e) { e.stopPropagation(); setOpen(!open); });
    panel.addEventListener("click", function (e) {
      var all = e.target.closest("#ntf-all");
      if (all) { e.preventDefault(); markAll(); return; }
      var a = e.target.closest("a.ntf-item");
      if (!a || !a.getAttribute("data-id")) return;
      var go = a.getAttribute("href");
      /* Mark read first, then go. A plain navigation can cancel the update. */
      if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        markRead(a.getAttribute("data-id")).then(function () { location.href = go; });
      } else {
        markRead(a.getAttribute("data-id"));
      }
    });
    document.addEventListener("click", function (e) {
      if (open && !panel.contains(e.target) && !wrap.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && open) { setOpen(false); btn.focus(); } });
    window.addEventListener("resize", function () { if (open) placePanel(); });
  }

  function startPoll() {
    if (poll) clearInterval(poll);
    poll = setInterval(function () { if (A.user()) load(); }, 45000);
  }

  function onAuth() {
    if (!wrap) mount();
    if (!wrap) return;
    if (A.user()) {
      wrap.hidden = false;
      load();
      startPoll();
    } else {
      wrap.hidden = true;
      items = [];
      paintBadge();
      setOpen(false);
      if (poll) { clearInterval(poll); poll = 0; }
    }
  }

  function boot() {
    mount();
    A.onChange(onAuth);
    A.init().then(onAuth).catch(function (e) { console.error("notifications:", e); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
