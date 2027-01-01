// TK Adventure Co. — #19 First-visit tour (3 quick tips: Search, Save, Rate)
(function () {
  "use strict";

  var STORAGE_KEY = "tk_first_visit_tour_v1";
  var STEPS = [
    {
      id: "search",
      target: "#btn-map-layers",
      fallback: "#map-icon-rail",
      title: "1. Search & explore",
      body: "Use Layers on the icon rail to switch map styles and overlays, or search parks, trails, and cities in the Area Guide."
    },
    {
      id: "save",
      target: "#btn-map-more",
      fallback: "#map-icon-rail",
      title: "2. Save places & trips",
      body: "Open More on the icon rail for Saved Trips and Offline Areas, or tap Save on any park or trail card."
    },
    {
      id: "rate",
      target: "#btn-map-add",
      fallback: "#map-icon-rail",
      title: "3. Rate & add spots",
      body: "Tap any park or trail to leave a 1–10 rating, or use Add (+) on the icon rail to drop a pin or suggest a place."
    }
  ];

  var cardEl = null;
  var currentIdx = 0;
  var highlightedEl = null;
  var prevFocus = null;
  var active = false;

  function hasSeen() {
    try {
      return localStorage.getItem(STORAGE_KEY) === "done";
    } catch (_) {
      return false;
    }
  }

  function markSeen() {
    try {
      localStorage.setItem(STORAGE_KEY, "done");
    } catch (_) {}
  }

  function clearHighlight() {
    if (highlightedEl) {
      highlightedEl.classList.remove("fvt-target-highlight");
      highlightedEl = null;
    }
  }

  function findTarget(step) {
    var el = document.querySelector(step.target);
    if (el && el.offsetParent !== null) return el;
    el = document.querySelector(step.fallback);
    if (el && el.offsetParent !== null) return el;
    return null;
  }

  function positionCard(target) {
    if (!cardEl) return;
    var vw = window.innerWidth || 390;
    var vh = window.innerHeight || 667;
    var cw = Math.min(310, vw - 24);
    cardEl.style.width = cw + "px";
    var ch = cardEl.offsetHeight || 190;

    if (!target) {
      cardEl.style.left = Math.max(12, Math.round((vw - cw) / 2)) + "px";
      cardEl.style.top = Math.max(68, Math.round((vh - ch) / 2)) + "px";
      cardEl.setAttribute("data-arrow", "none");
      return;
    }

    var rect = target.getBoundingClientRect();
    var gap = 14;
    // Prefer placing the tooltip to the left of the right-side icon rail
    var left = rect.left - cw - gap;
    var arrow = "right";
    if (left < 12) {
      // If tight on narrow screens, place to the right or centered below/above
      if (rect.right + gap + cw <= vw - 12) {
        left = rect.right + gap;
        arrow = "left";
      } else {
        left = Math.max(12, Math.min(vw - cw - 12, rect.left - cw + rect.width));
        arrow = "none";
      }
    }
    var top = Math.round(rect.top + rect.height / 2 - ch / 2);
    // Keep clear of header (64px) and footer (48px)
    top = Math.max(68, Math.min(vh - ch - 52, top));

    cardEl.style.left = Math.round(left) + "px";
    cardEl.style.top = Math.round(top) + "px";
    cardEl.setAttribute("data-arrow", arrow);
    if (arrow === "right" || arrow === "left") {
      var arrowY = Math.max(22, Math.min(ch - 26, Math.round(rect.top + rect.height / 2 - top)));
      cardEl.style.setProperty("--fvt-arrow-y", arrowY + "px");
    }
  }

  function renderStep(idx) {
    if (!cardEl) return;
    currentIdx = Math.max(0, Math.min(STEPS.length - 1, idx));
    var step = STEPS[currentIdx];
    var isLast = currentIdx === STEPS.length - 1;

    clearHighlight();
    var target = findTarget(step);
    if (target) {
      target.classList.add("fvt-target-highlight");
      highlightedEl = target;
    }

    var dots = STEPS.map(function (_, i) {
      return '<span class="fvt-dot' + (i === currentIdx ? " is-active" : "") + '" aria-hidden="true"></span>';
    }).join("");

    cardEl.innerHTML =
      '<div class="fvt-top">' +
        '<span class="fvt-step-count">Tip ' + (currentIdx + 1) + " of " + STEPS.length + "</span>" +
        '<div class="fvt-dots">' + dots + "</div>" +
        '<button type="button" class="fvt-skip" aria-label="Skip tour">Skip</button>' +
      "</div>" +
      '<h3 class="fvt-title" id="fvt-title">' + step.title + "</h3>" +
      '<p class="fvt-body" id="fvt-body">' + step.body + "</p>" +
      '<div class="fvt-actions">' +
        (currentIdx > 0
          ? '<button type="button" class="fvt-btn fvt-back">Back</button>'
          : '<span></span>') +
        '<button type="button" class="fvt-btn fvt-next">' + (isLast ? "Done" : "Next") + "</button>" +
      "</div>";

    cardEl.querySelector(".fvt-skip").addEventListener("click", close);
    var backBtn = cardEl.querySelector(".fvt-back");
    if (backBtn) backBtn.addEventListener("click", function () { renderStep(currentIdx - 1); });
    var nextBtn = cardEl.querySelector(".fvt-next");
    nextBtn.addEventListener("click", function () {
      if (isLast) close();
      else renderStep(currentIdx + 1);
    });

    positionCard(target);
    nextBtn.focus({ preventScroll: true });
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowRight") {
      if (currentIdx < STEPS.length - 1) renderStep(currentIdx + 1);
    } else if (e.key === "ArrowLeft") {
      if (currentIdx > 0) renderStep(currentIdx - 1);
    }
  }

  function onResize() {
    if (!active || !cardEl) return;
    positionCard(findTarget(STEPS[currentIdx]));
  }

  function start(force) {
    if (active) return;
    if (!force && hasSeen()) return;
    prevFocus = document.activeElement;
    active = true;

    cardEl = document.createElement("aside");
    cardEl.id = "first-visit-tour";
    cardEl.className = "fvt-card";
    cardEl.setAttribute("role", "dialog");
    cardEl.setAttribute("aria-modal", "false");
    cardEl.setAttribute("aria-labelledby", "fvt-title");
    cardEl.setAttribute("aria-describedby", "fvt-body");
    document.body.appendChild(cardEl);

    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    renderStep(0);
  }

  function close() {
    if (!active) return;
    active = false;
    markSeen();
    clearHighlight();
    document.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("resize", onResize);
    if (cardEl) {
      cardEl.remove();
      cardEl = null;
    }
    if (prevFocus && typeof prevFocus.focus === "function" && document.body.contains(prevFocus)) {
      try { prevFocus.focus({ preventScroll: true }); } catch (_) {}
    }
    prevFocus = null;
  }

  function addMoreMenuEntry() {
    var menu = document.getElementById("map-more-menu");
    if (!menu || menu.querySelector("#btn-replay-tour")) return false;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-replay-tour";
    btn.className = "map-menu-item";
    btn.setAttribute("role", "menuitem");
    btn.textContent = "Quick tour";
    btn.addEventListener("click", function () {
      menu.hidden = true;
      var moreBtn = document.getElementById("btn-map-more");
      if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
      start(true);
    });
    menu.appendChild(btn);
    return true;
  }

  function welcomeIsVisible() {
    var w = document.getElementById("welcome-modal") || document.getElementById("btn-explore-welcome");
    if (!w) return false;
    if (w.hidden) return false;
    return w.offsetParent !== null;
  }

  function boot() {
    var tries = 0;
    var menuAdded = false;
    var timer = setInterval(function () {
      tries++;
      if (!menuAdded) menuAdded = addMoreMenuEntry();
      var railReady = !!document.getElementById("btn-map-layers");
      if (railReady && !welcomeIsVisible()) {
        clearInterval(timer);
        if (!hasSeen()) {
          setTimeout(function () { start(false); }, 350);
        }
        return;
      }
      if (tries > 120) clearInterval(timer);
    }, 250);
  }

  window.TK_TOUR = {
    start: function () { start(true); },
    close: close,
    hasSeen: hasSeen
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
