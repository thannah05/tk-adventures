/* TK Adventure Co.: right-side icon column, Add and More menus, and Layers panel. */
(function () {
  "use strict";

  function start() {
    var workspace = document.getElementById("workspace");
    var stage = document.querySelector(".map-stage");
    if (!workspace || !stage) return;

    var mobileQuery = window.matchMedia("(max-width: 760px)");

    function $(id) { return document.getElementById(id); }
    function make(tag, cls, id) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (id) el.id = id;
      return el;
    }
    function icon(paths, extra) {
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2.2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      if (extra) svg.setAttribute("class", extra);
      var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", paths);
      svg.appendChild(p);
      return svg;
    }
    function available(el) {
      if (!el || !el.isConnected) return false;
      for (var n = el; n && n !== document.body; n = n.parentElement) {
        if (n.hidden) return false;
      }
      if (el.disabled) return false;
      var style = getComputedStyle(el);
      return style.display !== "none" || el.closest("#add-control, #offline-actions, #ep-launch, #overlay-bar");
    }
    function sourceShown(el) {
      if (!el || !el.isConnected || el.hidden) return false;
      var host = el.closest("#add-control, #offline-actions, #ep-launch, #overlay-bar");
      if (host && host.hidden) return false;
      return true;
    }

    var rail = make("div", "map-icon-rail", "map-icon-rail");
    rail.setAttribute("role", "toolbar");
    rail.setAttribute("aria-label", "Map controls");
    rail.setAttribute("aria-orientation", "vertical");
    stage.appendChild(rail);

    function placeNav() {
      var group = stage.querySelector(".maplibregl-ctrl-group");
      var near = stage.querySelector(".tk-near-me-ctrl");
      if (group && !rail.contains(group)) rail.insertBefore(group, rail.firstChild);
      if (near && !rail.contains(near)) {
        var layers = $("btn-map-layers");
        if (layers) rail.insertBefore(near, layers);
        else rail.appendChild(near);
      }
      var zin = stage.querySelector(".maplibregl-ctrl-zoom-in");
      var zout = stage.querySelector(".maplibregl-ctrl-zoom-out");
      var compass = stage.querySelector(".maplibregl-ctrl-compass");
      if (zin) { zin.setAttribute("aria-label", "Zoom in"); zin.title = "Zoom in"; }
      if (zout) { zout.setAttribute("aria-label", "Zoom out"); zout.title = "Zoom out"; }
      if (compass) { compass.setAttribute("aria-label", "Reset north"); compass.title = "Reset north"; }
      var nearBtn = $("btn-near-me");
      if (nearBtn) {
        nearBtn.setAttribute("aria-label", "Near me");
        if (!nearBtn.title) nearBtn.title = "Near me";
      }
    }

    function railButton(id, label, paths) {
      var b = make("button", "map-rail-btn", id);
      b.type = "button";
      b.setAttribute("aria-label", label);
      b.title = label;
      b.appendChild(icon(paths));
      rail.appendChild(b);
      return b;
    }

    placeNav();

    var layersBtn = railButton("btn-map-layers", "Layers", "m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5M3 16l9 5 9-5");
    layersBtn.setAttribute("aria-haspopup", "dialog");
    layersBtn.setAttribute("aria-expanded", "false");
    layersBtn.setAttribute("aria-controls", "map-layers-panel");

    var addBtn = railButton("btn-map-add", "Add", "M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z");
    var plus = icon("M12 7.2v5.2M9.4 9.8h5.2");
    addBtn.appendChild(plus);
    addBtn.setAttribute("aria-haspopup", "menu");
    addBtn.setAttribute("aria-expanded", "false");
    addBtn.setAttribute("aria-controls", "map-add-menu");

    var moreBtn = railButton("btn-map-more", "More", "M6 12h.01M12 12h.01M18 12h.01");
    moreBtn.querySelector("svg").setAttribute("stroke-width", "3.4");
    moreBtn.setAttribute("aria-haspopup", "menu");
    moreBtn.setAttribute("aria-expanded", "false");
    moreBtn.setAttribute("aria-controls", "map-more-menu");

    function menuShell(id, labelledBy) {
      var menu = make("div", "map-rail-menu", id);
      menu.hidden = true;
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-labelledby", labelledBy);
      menu.tabIndex = -1;
      stage.appendChild(menu);
      return menu;
    }
    var addMenu = menuShell("map-add-menu", "btn-map-add");
    var moreMenu = menuShell("map-more-menu", "btn-map-more");

    var addMain = make("div");
    addMain.setAttribute("role", "none");
    var addSub = make("div");
    addSub.setAttribute("role", "none");
    addSub.hidden = true;
    addMenu.appendChild(addMain);
    addMenu.appendChild(addSub);
    var submenu = false;

    function menuItem(parent, key, label) {
      var b = make("button");
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute("role", "menuitem");
      b.setAttribute("data-tool", key);
      var lab = make("span", "menu-label");
      lab.textContent = label;
      var status = make("span", "menu-status");
      b.appendChild(lab);
      b.appendChild(status);
      parent.appendChild(b);
      return { button: b, label: lab, status: status };
    }

    function copyIcon(source, button, before) {
      if (!source || button.querySelector(".menu-icon")) return;
      var src = source.querySelector("svg");
      var rendered = src ? src.cloneNode(true) : null;
      if (rendered) {
        rendered.setAttribute("aria-hidden", "true");
        rendered.classList.add("menu-icon");
        button.insertBefore(rendered, before);
      }
    }

    var addDefs = [
      { key: "drop-pin", label: "Drop Pin", source: function () { return $("btn-drop-pin"); } },
      { key: "add", label: "Add to Map", source: function () { return $("btn-add-toggle"); }, submenu: true },
      { key: "suggest-pin", label: "Suggest a pin", source: function () { return $("btn-suggest-pin"); } }
    ];
    addDefs.forEach(function (def) {
      def.item = menuItem(addMain, def.key, def.label);
      if (def.submenu) {
        def.item.button.setAttribute("aria-haspopup", "true");
        def.item.button.setAttribute("aria-expanded", "false");
        var arrow = icon("m9 6 6 6-6 6", "menu-arrow");
        def.item.button.appendChild(arrow);
      }
      def.item.button.addEventListener("click", function () {
        if (def.submenu) openSubmenu();
        else activate(def.source(), addBtn);
      });
    });

    var back = menuItem(addSub, "back", "Back");
    back.button.insertBefore(icon("m15 6-6 6 6 6"), back.label);
    back.button.addEventListener("click", function () { closeSubmenu(); });

    var subItems = Array.prototype.map.call(document.querySelectorAll("#add-menu [data-add]"), function (source) {
      var title = source.querySelector("b");
      var item = menuItem(addSub, "add-" + source.getAttribute("data-add"), title ? title.textContent : source.textContent.trim());
      var chip = source.querySelector(".add-chip-ico");
      if (chip) item.button.insertBefore(chip.cloneNode(true), item.label);
      item.source = source;
      item.button.addEventListener("click", function () {
        closeMenus(addBtn);
        source.click();
      });
      return item;
    });

    function isPremium() {
      var acct = window.TT_ACCOUNT;
      if (acct && acct.isMaster && acct.isMaster()) return true;
      if (window.TK_SAVED_AREAS && TK_SAVED_AREAS.isPremiumPlan) return !!TK_SAVED_AREAS.isPremiumPlan();
      return false;
    }

    var moreDefs = [
      { key: "plan-event", label: "Plan an event", source: function () { return $("ep-launch-plan"); } },
      { key: "save-offline", label: "Save for offline", source: function () { return $("btn-save-offline"); } },
      { key: "offline-areas", label: "Offline areas", source: function () { return $("btn-offline-areas"); } },
      { key: "export-gpx", label: "Export pins (GPX)", source: function () { return $("btn-export-gpx"); } },
      { key: "save-camp", label: "Save camp spot", premium: true, source: function () {
        return mobileQuery.matches ? ($("btn-save-camp-spot-mobile") || $("btn-save-camp-spot")) : ($("btn-save-camp-spot") || $("btn-save-camp-spot-mobile"));
      } },
      { key: "camp-spots", label: "My camp spots", toggle: true, source: function () { return $("btn-camp-spots-layer"); } }
    ];
    moreDefs.forEach(function (def) {
      def.item = menuItem(moreMenu, def.key, def.label);
      if (def.toggle) def.item.button.setAttribute("role", "menuitemcheckbox");
      def.item.button.addEventListener("click", function () {
        activate(def.source(), moreBtn);
      });
    });

    var panel = make("div", "map-layers-panel", "map-layers-panel");
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-labelledby", "map-layers-title");
    panel.tabIndex = -1;
    var head = make("div", "map-layers-head");
    var title = make("h2");
    title.id = "map-layers-title";
    title.textContent = "Layers";
    var closeBtn = make("button", "map-layers-close", "btn-map-layers-close");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close layers");
    closeBtn.textContent = "\u00d7";
    head.appendChild(title);
    head.appendChild(closeBtn);
    var body = make("div", "map-layers-body");
    var styleLabel = make("p", "map-layers-label");
    styleLabel.textContent = "Map style";
    body.appendChild(styleLabel);
    panel.appendChild(head);
    panel.appendChild(body);
    stage.appendChild(panel);

    var basemap = stage.querySelector(".basemap-bar");
    if (basemap) body.appendChild(basemap);
    var note = $("offline-basemap-note");
    if (note) {
      note.classList.add("map-style-note");
      body.appendChild(note);
    }
    var overlay = $("overlay-bar");
    var overlayLabel = make("p", "map-layers-label", "map-layers-overlays-label");
    overlayLabel.textContent = "Area overlays";
    if (overlay) {
      body.appendChild(overlayLabel);
      body.appendChild(overlay);
    }

    function visibleItems(menu) {
      return Array.prototype.filter.call(menu.querySelectorAll("button"), function (b) {
        return !b.disabled && !b.closest("[hidden]");
      });
    }

    function placeMenu(menu, anchor) {
      var sr = stage.getBoundingClientRect();
      var ar = anchor.getBoundingClientRect();
      menu.style.maxHeight = Math.max(120, Math.floor(sr.height - 16)) + "px";
      menu.style.overflowY = "auto";
      var top = Math.max(8, ar.top - sr.top);
      menu.style.right = Math.round(sr.right - ar.left + 8) + "px";
      menu.style.left = "auto";
      var mh = menu.getBoundingClientRect().height;
      if (top + mh > sr.height - 8) top = Math.max(8, sr.height - mh - 8);
      menu.style.top = Math.round(top) + "px";
    }

    function setExpanded(btn, open) {
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }

    function closeMenus(restore) {
      if (!addMenu.hidden) {
        addMenu.hidden = true;
        setExpanded(addBtn, false);
        submenu = false;
      }
      if (!moreMenu.hidden) {
        moreMenu.hidden = true;
        setExpanded(moreBtn, false);
      }
      if (restore && restore.focus) restore.focus({ preventScroll: true });
    }

    function closeLayers(restore) {
      if (panel.hidden) return;
      panel.hidden = true;
      setExpanded(layersBtn, false);
      if (restore) layersBtn.focus({ preventScroll: true });
    }

    function openMenu(menu, btn) {
      closeMenus(null);
      closeLayers(false);
      submenu = false;
      sync();
      menu.hidden = false;
      setExpanded(btn, true);
      placeMenu(menu, btn);
      var items = visibleItems(menu);
      (items[0] || menu).focus({ preventScroll: true });
    }

    function openLayers() {
      closeMenus(null);
      sync();
      panel.hidden = false;
      setExpanded(layersBtn, true);
      closeBtn.focus({ preventScroll: true });
    }

    function activate(source, restore) {
      if (!sourceShown(source)) { sync(); return; }
      closeMenus(restore);
      source.click();
      sync();
    }

    function openSubmenu() {
      submenu = true;
      sync();
      placeMenu(addMenu, addBtn);
      addMenu.setAttribute("aria-label", "Add to Map");
      var first = subItems.filter(function (item) { return !item.button.hidden; })[0];
      (first ? first.button : back.button).focus({ preventScroll: true });
    }
    function closeSubmenu() {
      submenu = false;
      sync();
      placeMenu(addMenu, addBtn);
      addDefs[1].item.button.focus({ preventScroll: true });
    }

    addBtn.addEventListener("click", function () {
      if (addMenu.hidden) openMenu(addMenu, addBtn);
      else closeMenus(addBtn);
    });
    moreBtn.addEventListener("click", function () {
      if (moreMenu.hidden) openMenu(moreMenu, moreBtn);
      else closeMenus(moreBtn);
    });
    layersBtn.addEventListener("click", function () {
      if (panel.hidden) openLayers();
      else closeLayers(true);
    });
    closeBtn.addEventListener("click", function () { closeLayers(true); });

    function onMenuKey(menu, e) {
      var items = visibleItems(menu);
      var i = items.indexOf(document.activeElement);
      var next = -1;
      if (e.key === "ArrowDown") next = (i + 1) % items.length;
      else if (e.key === "ArrowUp") next = (i - 1 + items.length) % items.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = items.length - 1;
      else if (e.key === "Tab") { closeMenus(null); return; }
      else return;
      e.preventDefault();
      if (items[next]) items[next].focus();
    }
    addMenu.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" && document.activeElement === addDefs[1].item.button) {
        e.preventDefault();
        openSubmenu();
        return;
      }
      if (e.key === "ArrowLeft" && submenu) {
        e.preventDefault();
        closeSubmenu();
        return;
      }
      onMenuKey(addMenu, e);
    });
    moreMenu.addEventListener("keydown", function (e) { onMenuKey(moreMenu, e); });

    [addBtn, moreBtn].forEach(function (btn) {
      btn.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          openMenu(btn === addBtn ? addMenu : moreMenu, btn);
        }
      });
    });

    document.addEventListener("pointerdown", function (e) {
      var t = e.target;
      if (!addMenu.hidden && !addMenu.contains(t) && !addBtn.contains(t)) closeMenus(null);
      if (!moreMenu.hidden && !moreMenu.contains(t) && !moreBtn.contains(t)) closeMenus(null);
      if (!panel.hidden && !panel.contains(t) && !layersBtn.contains(t)) closeLayers(false);
    }, true);

    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var any = !addMenu.hidden || !moreMenu.hidden || !panel.hidden;
      if (!any) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!addMenu.hidden) closeMenus(addBtn);
      else if (!moreMenu.hidden) closeMenus(moreBtn);
      else closeLayers(true);
    }, true);

    function syncLock(item, show) {
      var lock = item.button.querySelector(".menu-lock");
      if (show && !lock) {
        lock = icon("M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z", "menu-lock");
        item.button.appendChild(lock);
        item.button.setAttribute("aria-label", item.label.textContent + ", Premium");
      } else if (!show && lock) {
        lock.remove();
        item.button.removeAttribute("aria-label");
      }
    }

    function sync() {
      placeNav();
      addDefs.forEach(function (def) {
        var source = def.source();
        var show = sourceShown(source);
        def.item.button.hidden = !show;
        copyIcon(source, def.item.button, def.item.label);
      });
      moreDefs.forEach(function (def) {
        var source = def.source();
        var show = sourceShown(source);
        def.item.button.hidden = !show;
        copyIcon(source, def.item.button, def.item.label);
        if (def.toggle && source) {
          var on = source.getAttribute("aria-pressed") === "true";
          // Avoid rewriting unchanged DOM, which retriggers mutation observers.
          if (def.item.button.getAttribute("aria-checked") !== (on ? "true" : "false")) {
            def.item.button.setAttribute("aria-checked", on ? "true" : "false");
          }
          var statusText = on ? "On" : "Off";
          if (def.item.status.textContent !== statusText) def.item.status.textContent = statusText;
        }
        if (def.premium) syncLock(def.item, show && !isPremium());
      });
      addMain.hidden = submenu;
      addSub.hidden = !submenu;
      addDefs[1].item.button.setAttribute("aria-expanded", submenu ? "true" : "false");
      var overlayHidden = !overlay || overlay.hidden;
      overlayLabel.hidden = overlayHidden;
      var welcome = $("welcome-card");
      rail.hidden = !!(welcome && !welcome.hidden);
      if (rail.hidden) {
        closeMenus(null);
        closeLayers(false);
      }
    }

    var observer = new MutationObserver(function () {
      observer.disconnect();
      try { sync(); } finally {
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "aria-pressed", "disabled"] });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "aria-pressed", "disabled"] });
    window.addEventListener("resize", function () {
      if (!addMenu.hidden) placeMenu(addMenu, addBtn);
      if (!moreMenu.hidden) placeMenu(moreMenu, moreBtn);
      sync();
    });

    workspace.classList.add("rail-enabled");
    sync();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
