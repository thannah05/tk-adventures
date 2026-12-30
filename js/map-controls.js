/* TK Adventure Co.: keep the open Area Overlays panel below the map controls. */
(function () {
  "use strict";

  function start() {
    var stage = document.querySelector(".map-stage");
    var overlay = document.getElementById("overlay-bar");
    if (!stage || !overlay) return;
    var pending = false;

    function visible(el) {
      if (!el || el.closest("[hidden]")) return false;
      var style = getComputedStyle(el);
      var rect = el.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    }

    function layout() {
      pending = false;
      var sr = stage.getBoundingClientRect();
      if (!sr.height) return;

      var selectors = [
        "#add-control", ".basemap-bar", "#offline-actions", "#ep-launch",
        "#live-pill", "#offline-badge",
        ".maplibregl-ctrl-top-left .maplibregl-ctrl"
      ];
      var bottom = sr.top;
      stage.querySelectorAll(selectors.join(",")).forEach(function (el) {
        if (visible(el)) bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
      });

      var reserve = window.matchMedia("(max-width: 760px)").matches ? 8 : 12;
      var drawer = stage.querySelector(".mobile-drawer-btn");
      if (visible(drawer)) {
        reserve = Math.max(reserve, sr.bottom - drawer.getBoundingClientRect().top + 6);
      }
      stage.querySelectorAll(".maplibregl-ctrl-attrib").forEach(function (el) {
        if (visible(el)) reserve = Math.max(reserve, sr.bottom - el.getBoundingClientRect().top + 6);
      });
      var available = Math.max(0, sr.bottom - reserve - bottom - 6);
      stage.style.setProperty("--map-overlay-bottom", Math.ceil(reserve) + "px");
      stage.style.setProperty("--map-overlay-max-height", Math.floor(available) + "px");

      var badge = document.getElementById("offline-badge");
      stage.classList.toggle("has-offline-badge", visible(badge));
    }

    function schedule() {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(layout);
    }

    var resize = window.ResizeObserver ? new ResizeObserver(schedule) : null;
    if (resize) {
      resize.observe(stage);
      resize.observe(overlay);
    }

    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var target = records[i].target;
        if (target.nodeType !== 1) continue;
        // Map tiles and markers do not affect the control layout.
        if (target.closest(".maplibregl-canvas-container, .maplibregl-marker, .maplibregl-popup")) continue;
        if (target.closest("#area-panel") || target.closest("#overlay-tiles")) continue;
        schedule();
        return;
      }
    }).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "class"],
      characterData: false
    });

    window.addEventListener("resize", schedule);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", schedule);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    layout();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
