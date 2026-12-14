/* Shared collapsible sections (TT_FOLD). One component for every results page.
   It upgrades section headers that a page already renders into accessible toggle buttons
   (aria-expanded + aria-controls, chevron, keyboard via native <button>). It also adds
   "Expand all" / "Collapse all" controls at the top of each results area.

   Usage in markup:
     <section class="card" data-fold="essentials"> ... <div class="card-head"><h2>Title</h2></div> ... </section>
     data-fold-key            keep open on phones (otherwise phones open only the first section)
     data-fold-mobile="closed" start closed on phones even if first
     data-fold-head=".sel"     header element, if not the usual .card-head / .act-cat-head / .wx-head / .wxh-head / h3
     data-fold-count="25"      count shown in the header as "Title (25)"
     <div data-fold-bar="Label">  where the Expand all / Collapse all controls go
   Planner <details class="acc"> cards are managed too (desktop open, phones first + keyed open).
   A collapsed section keeps its content in the DOM, so it still loads data and keeps its Retry / Show more buttons. */
window.TT_FOLD = (function () {
  "use strict";
  var MQ = "(max-width: 700px)";
  var mq = window.matchMedia ? window.matchMedia(MQ) : { matches: false };
  var prefs = {};          /* id -> user's own choice (true = open) */
  var seq = 0;
  var HEAD = ".card-head, .act-cat-head, .wx-head, .wxh-head, h3";
  var CHEV = '<svg class="tt-fold-chevron" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5 10 12.5 15 7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var scheduled = false, busy = false;

  function isPhone() { return !!mq.matches; }
  function folds() { return Array.prototype.slice.call(document.querySelectorAll("[data-fold]")); }
  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }

  /* ---------- markup upgrade ---------- */
  function upgrade(sec) {
    if (sec._ttf && ((sec._ttf.body && sec.contains(sec._ttf.body) && sec.contains(sec._ttf.btn)))) return;
    sec._ttf = null; /* content was replaced by the page: upgrade again, keeping the user's choice */
    var id = sec.getAttribute("data-fold");
    var headSel = sec.getAttribute("data-fold-head");
    var head = null, title = null;
    if (headSel) { head = sec.querySelector(headSel); title = head && (head.matches("h2,h3,h4") ? head : head.querySelector("h2,h3,h4")); }
    else {
      var kids = Array.prototype.slice.call(sec.children);
      for (var i = 0; i < kids.length && !head; i++) {
        var k = kids[i];
        if (k.matches(HEAD)) { head = k; title = k.matches("h2,h3,h4") ? k : k.querySelector("h2,h3,h4"); }
        else { var inner = k.querySelector(":scope > .wx-head, :scope > .wxh-head, :scope > .card-head"); if (inner) { head = inner; title = inner.querySelector("h2,h3,h4"); } }
      }
    }
    if (!head || !title) return; /* no header yet (still loading): try again on the next change */
    /* Move everything after the header (inside the section) into one body element. */
    var body = document.createElement("div");
    body.className = "tt-fold-body";
    body.id = "ttf-body-" + (++seq);
    var after = [];
    var node = head;
    while (node && node !== sec) {
      var s = node.nextSibling;
      while (s) { after.push(s); s = s.nextSibling; }
      node = node.parentNode;
    }
    after.forEach(function (x) { body.appendChild(x); });
    sec.appendChild(body);
    /* Turn the title into a toggle button that fills the header. */
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tt-fold-btn";
    btn.setAttribute("aria-controls", body.id);
    var txt = document.createElement("span");
    txt.className = "tt-fold-title";
    while (title.firstChild) txt.appendChild(title.firstChild);
    btn.appendChild(txt);
    btn.insertAdjacentHTML("beforeend", CHEV);
    title.appendChild(btn);
    head.classList.add("tt-fold-head");
    sec.classList.add("tt-fold");
    sec._ttf = { btn: btn, body: body, head: head, id: id };
    apply(sec);
  }

  function countText(sec) {
    var c = sec.getAttribute("data-fold-count");
    if (c != null && c !== "") return c;
    var auto = sec.getAttribute("data-fold-count-sel");
    if (auto) return String(sec.querySelectorAll(auto).length);
    return null;
  }
  function paintCount(sec) {
    var f = sec._ttf; if (!f || f.skip) return;
    var c = countText(sec);
    var el = f.btn.querySelector(".tt-fold-count");
    if (c == null) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("span"); el.className = "tt-fold-count"; f.btn.insertBefore(el, f.btn.querySelector(".tt-fold-chevron")); }
    if (el.textContent !== "(" + c + ")") el.textContent = "(" + c + ")";
  }

  function defaultOpen(sec, indexAmongTop) {
    if (!isPhone()) return true;
    if (sec.parentElement && sec.parentElement.closest("[data-fold], details.acc")) return true; /* nested subsections (categories, radio columns) stay open */
    if (sec.hasAttribute("data-fold-mobile")) return sec.getAttribute("data-fold-mobile") !== "closed";
    if (sec.hasAttribute("data-fold-key")) return true;
    return indexAmongTop === 0;
  }
  function topLevelFolds() {
    return folds().filter(function (s) { return visible(s) && s.getAttribute("data-fold-mobile") !== "closed" && !s.parentElement.closest("[data-fold]"); });
  }
  function apply(sec) {
    var f = sec._ttf; if (!f || f.skip) return;
    var id = f.id, open;
    if (Object.prototype.hasOwnProperty.call(prefs, id)) open = prefs[id];
    else open = defaultOpen(sec, topLevelFolds().indexOf(sec));
    f.btn.setAttribute("aria-expanded", String(open));
    sec.classList.toggle("tt-fold-closed", !open);
    if (body_hidden(f.body) !== !open) f.body.hidden = !open;
    paintCount(sec);
  }
  function body_hidden(b) { return b.hidden; }

  /* Planner <details class="acc"> cards: same defaults, same Expand/Collapse all. */
  function detailsCards() { return Array.prototype.slice.call(document.querySelectorAll("details.acc")).filter(function (d) { return !d.hidden; }); }
  function detailsDefault(d, i) {
    if (!isPhone()) return d.getAttribute("data-fold-desktop") !== "closed";
    if (d.hasAttribute("data-fold-key")) return true;
    return i === 0;
  }
  var detailsSeen = {};   /* details id -> was visible last time */
  var detailsMq = null;
  function applyDetails() {
    var phone = isPhone();
    var flipped = detailsMq !== null && detailsMq !== phone;
    detailsMq = phone;
    detailsCards().forEach(function (d, i) {
      var id = "details:" + d.id;
      var wasVisible = !!detailsSeen[id];
      detailsSeen[id] = true;
      var open;
      if (Object.prototype.hasOwnProperty.call(prefs, id)) open = prefs[id];
      else if (!wasVisible || flipped) open = detailsDefault(d, i);
      else return;
      if (d.open !== open) { d._ttfAuto = true; d.open = open; }
    });
    Array.prototype.forEach.call(document.querySelectorAll("details.acc"), function (d) {
      if (d.hidden) detailsSeen["details:" + d.id] = false;
      var sum = d.querySelector(":scope > summary");
      if (sum && sum.getAttribute("aria-expanded") !== String(d.open)) sum.setAttribute("aria-expanded", String(d.open));
    });
  }

  /* ---------- Expand all / Collapse all ---------- */
  function bars() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-fold-bar]"), function (slot) {
      if (slot._ttfBar) { slot.hidden = !folds().some(visible) && !detailsCards().length; return; }
      slot._ttfBar = true;
      slot.classList.add("tt-fold-bar");
      slot.setAttribute("role", "group");
      var label = slot.getAttribute("data-fold-bar");
      if (label) slot.setAttribute("aria-label", label + ": expand or collapse sections");
      slot.innerHTML = '<span class="tt-fold-bar-label">' + (label || "Sections") + '</span>' +
        '<button type="button" class="tt-fold-bar-btn" data-fold-all="open">Expand all</button>' +
        '<button type="button" class="tt-fold-bar-btn" data-fold-all="close">Collapse all</button>';
    });
  }
  function setAll(open) {
    folds().forEach(function (s) { if (s._ttf && !s._ttf.skip) prefs[s._ttf.id] = open; });
    detailsCards().forEach(function (d) { prefs["details:" + d.id] = open; });
    refresh();
  }

  function refresh() {
    busy = true;
    folds().forEach(function (s) { upgrade(s); apply(s); });
    bars();
    applyDetails();
    busy = false;
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    (window.requestAnimationFrame || setTimeout)(function () { scheduled = false; refresh(); });
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest(".tt-fold-btn, [data-fold-all]");
    if (!t) return;
    if (t.hasAttribute("data-fold-all")) { setAll(t.getAttribute("data-fold-all") === "open"); return; }
    var sec = t.closest("[data-fold]"); if (!sec || !sec._ttf) return;
    var open = t.getAttribute("aria-expanded") !== "true";
    prefs[sec._ttf.id] = open;
    apply(sec);
  });
  document.addEventListener("toggle", function (e) {
    var d = e.target;
    if (!d.matches || !d.matches("details.acc")) return;
    if (d._ttfAuto) { d._ttfAuto = false; return; }
    if (d.hidden) return; /* the planner closes cards it hides; not a user choice */
    prefs["details:" + d.id] = d.open;
  }, true);

  function start() {
    refresh();
    if (window.MutationObserver) new MutationObserver(function () { if (!busy) schedule(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-fold-count"] });
    var onMq = function () { refresh(); };
    if (mq.addEventListener) mq.addEventListener("change", onMq); else if (mq.addListener) mq.addListener(onMq);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  return { refresh: refresh, setAll: setAll, isPhone: isPhone };
})();
