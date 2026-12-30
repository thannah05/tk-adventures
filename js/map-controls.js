/* TK Adventure Co.: compact map tools, map styles, and collapsible area overlays. */
(function () {
  "use strict";

  function start() {
    var workspace = document.getElementById("workspace");
    var stage = document.querySelector(".map-stage");
    var overlay = document.getElementById("overlay-bar");
    if (!workspace || !stage || !overlay) return;
    var pending = false;
    var mobileQuery = window.matchMedia("(max-width: 760px)");
    var STORE = "tk_area_overlays_mobile_open";

    function $(id) { return document.getElementById(id); }
    function visible(el) {
      if (!el || el.closest("[hidden]")) return false;
      var style = getComputedStyle(el);
      var rect = el.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    }
    function available(el) {
      if (!el || !el.isConnected) return false;
      for (var n = el; n && n !== stage; n = n.parentElement) {
        if (n.hidden || (n.style && (n.style.display === "none" || n.style.visibility === "hidden"))) return false;
      }
      return true;
    }
    function attr(el, name, value) {
      value = String(value);
      if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    }
    function hide(el, value) {
      if (el.hidden !== !!value) el.hidden = !!value;
    }
    function toggleClass(el, name, value) {
      if (el.classList.contains(name) !== !!value) el.classList.toggle(name, !!value);
    }
    function text(el, value) {
      if (el.textContent !== value) el.textContent = value;
    }
    function make(tag, cls, id) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (id) el.id = id;
      return el;
    }
    function icon(paths) {
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2.2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", paths);
      svg.appendChild(p);
      return svg;
    }
    var DOWN = "m6 9 6 6 6-6";
    var RIGHT = "m9 6 6 6-6 6";
    var LEFT = "m15 6-6 6 6 6";

    function createDropdown(opts) {
      var wrap = make("div", opts.wrapClass, opts.wrapId);
      var button = make("button", opts.buttonClass, opts.buttonId);
      button.type = "button";
      button.setAttribute("aria-haspopup", "menu");
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", opts.menuId);
      button.appendChild(icon(opts.icon));
      var label = make("span");
      label.textContent = opts.label;
      button.appendChild(label);
      button.appendChild(icon(DOWN));
      var menu = make("div", opts.menuClass, opts.menuId);
      menu.hidden = true;
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-labelledby", opts.buttonId);
      menu.tabIndex = -1;
      wrap.appendChild(button);
      wrap.appendChild(menu);
      stage.appendChild(wrap);
      hide(wrap, false);

      var d = { wrap: wrap, button: button, label: label, menu: menu };
      d.items = function () {
        return Array.prototype.filter.call(menu.querySelectorAll("button"), function (b) {
          return !b.disabled && !b.closest("[hidden]");
        });
      };
      d.focus = function (last) {
        var items = d.items();
        (last ? items[items.length - 1] : items[0] || menu).focus({ preventScroll: true });
        if (!last) menu.scrollTop = 0;
        else items.length && items[items.length - 1].scrollIntoView({ block: "nearest" });
      };
      d.close = function (restore) {
        if (menu.hidden) {
          if (restore) button.focus({ preventScroll: true });
          return;
        }
        hide(menu, true);
        attr(button, "aria-expanded", "false");
        if (restore) button.focus({ preventScroll: true });
      };
      d.open = function (last) {
        dropdowns.forEach(function (other) { if (other !== d) other.close(false); });
        if (opts.beforeOpen) opts.beforeOpen();
        sync();
        hide(menu, false);
        attr(button, "aria-expanded", "true");
        schedule();
        d.focus(last);
      };
      button.addEventListener("click", function () {
        if (menu.hidden) d.open(false);
        else d.close(true);
      });
      button.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          d.open(e.key === "ArrowUp");
        }
      });
      menu.addEventListener("keydown", function (e) {
        var items = d.items();
        var i = items.indexOf(document.activeElement);
        var next = -1;
        if (e.key === "ArrowDown") next = (i + 1) % items.length;
        else if (e.key === "ArrowUp") next = (i - 1 + items.length) % items.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = items.length - 1;
        else if (e.key === "Tab") {
          d.close(true);
          return;
        } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          var ch = e.key.toLowerCase();
          for (var k = 1; k <= items.length; k++) {
            var candidate = items[(i + k) % items.length];
            if (candidate.textContent.trim().toLowerCase().indexOf(ch) === 0) {
              candidate.focus();
              break;
            }
          }
          return;
        } else return;
        e.preventDefault();
        if (items[next]) items[next].focus();
      });
      dropdowns.push(d);
      return d;
    }

    var dropdowns = [];
    var submenu = false;
    var tools = createDropdown({
      wrapClass: "map-tools", wrapId: "map-tools",
      buttonClass: "map-tools-toggle", buttonId: "btn-map-tools",
      menuClass: "map-tools-menu", menuId: "map-tools-menu",
      label: "Tools",
      icon: "M4 7h16M4 17h16M8 4v6m8 4v6",
      beforeOpen: function () { submenu = false; }
    });

    var mainList = make("div");
    mainList.setAttribute("role", "none");
    var subList = make("div");
    subList.setAttribute("role", "none");
    subList.hidden = true;
    tools.menu.appendChild(mainList);
    tools.menu.appendChild(subList);

    function closeToolsForAction() {
      tools.close(true);
    }
    function activate(source) {
      if (!source || !available(source) || source.disabled) {
        sync();
        return;
      }
      closeToolsForAction();
      source.click();
      sync();
      schedule();
    }

    function menuItem(parent, key) {
      var b = make("button");
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute("role", "menuitem");
      b.setAttribute("data-tool", key);
      var label = make("span", "menu-label");
      var status = make("span", "menu-status");
      b.appendChild(label);
      b.appendChild(status);
      parent.appendChild(b);
      return { button: b, label: label, status: status, iconSource: null };
    }

    var definitions = [
      { key: "add", label: "Add to Map", source: function () { return $("btn-add-toggle"); } },
      { key: "drop-pin", label: "Drop Pin", source: function () { return $("btn-drop-pin"); } },
      { key: "suggest-pin", label: "Suggest a pin", source: function () { return $("btn-suggest-pin"); } },
      { key: "plan-event", label: "Plan an event", source: function () { return $("ep-launch-plan"); }, icon: "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2z" },
      { key: "save-camp", label: "Save camp spot", divider: true, source: function () { return $(mobileQuery.matches ? "btn-save-camp-spot-mobile" : "btn-save-camp-spot"); } },
      { key: "camp-spots", label: "My camp spots", toggle: true, source: function () { return $("btn-camp-spots-layer"); } },
      { key: "save-offline", label: "Save for offline", divider: true, source: function () { return $("btn-save-offline"); }, icon: "M12 3v12m-5-5 5 5 5-5M5 21h14" },
      { key: "export-gpx", label: "Export pins (GPX)", source: function () { return $("btn-export-gpx"); }, icon: "M12 21V9m-5 5 5-5 5 5M5 3h14" },
      { key: "offline-areas", label: "Offline areas", source: function () { return $("btn-offline-areas"); }, icon: "m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15" }
    ];

    definitions.forEach(function (def) {
      if (def.divider) {
        def.separator = make("div", "map-tools-divider");
        def.separator.setAttribute("role", "separator");
        mainList.appendChild(def.separator);
      }
      var item = menuItem(mainList, def.key);
      def.item = item;
      item.label.textContent = def.label;
      if (def.key === "add") {
        item.button.setAttribute("aria-haspopup", "true");
        item.button.setAttribute("aria-expanded", "false");
        var arrow = icon(RIGHT);
        arrow.classList.add("menu-arrow");
        item.button.appendChild(arrow);
      }
      if (def.toggle) item.button.setAttribute("role", "menuitemcheckbox");
      item.button.addEventListener("click", function () {
        if (def.key === "add") openSubmenu();
        else activate(def.source());
      });
    });

    var back = menuItem(subList, "back");
    back.label.textContent = "Back to Tools";
    back.button.insertBefore(icon(LEFT), back.label);
    back.button.addEventListener("click", function () { closeSubmenu(); });
    var subDivider = make("div", "map-tools-divider");
    subDivider.setAttribute("role", "separator");
    subList.appendChild(subDivider);

    var subItems = Array.prototype.map.call(document.querySelectorAll("#add-menu [data-add]"), function (source) {
      var item = menuItem(subList, "add-" + source.getAttribute("data-add"));
      var title = source.querySelector("b");
      item.label.textContent = title ? title.textContent : source.textContent.trim();
      var chip = source.querySelector(".add-chip-ico");
      if (chip) item.button.insertBefore(chip.cloneNode(true), item.label);
      item.source = source;
      item.button.addEventListener("click", function () {
        var toggle = $("btn-add-toggle");
        if (!available(toggle) || !item.source.isConnected || item.source.hidden || item.source.disabled) {
          sync();
          return;
        }
        closeToolsForAction();
        item.source.click();
        schedule();
      });
      return item;
    });

    function openSubmenu() {
      submenu = true;
      sync();
      tools.menu.removeAttribute("aria-labelledby");
      tools.menu.setAttribute("aria-label", "Add to Map");
      tools.focus(false);
      if (subItems[0] && !subItems[0].button.hidden) subItems[0].button.focus({ preventScroll: true });
    }
    function closeSubmenu() {
      submenu = false;
      sync();
      definitions[0].item.button.focus({ preventScroll: true });
    }
    tools.menu.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" && document.activeElement === definitions[0].item.button) {
        e.preventDefault();
        openSubmenu();
      } else if (e.key === "ArrowLeft" && submenu) {
        e.preventDefault();
        closeSubmenu();
      }
    });

    var basemap = stage.querySelector(".basemap-bar");
    var styles = null;
    var styleItems = [];
    if (basemap) {
      styles = createDropdown({
        wrapClass: "map-style-control", wrapId: "map-style-control",
        buttonClass: "map-style-toggle", buttonId: "btn-map-style",
        menuClass: "map-style-menu", menuId: "map-style-menu",
        label: "Street",
        icon: "m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"
      });
      styleItems = Array.prototype.map.call(basemap.querySelectorAll(".bm-btn"), function (source) {
        var is3d = source.id === "btn-3d-toggle";
        var item = menuItem(styles.menu, is3d ? "3d" : source.getAttribute("data-basemap"));
        item.label.textContent = is3d ? "3D terrain" : source.textContent.trim();
        item.button.setAttribute("role", is3d ? "menuitemcheckbox" : "menuitemradio");
        item.source = source;
        item.is3d = is3d;
        item.button.addEventListener("click", function () {
          styles.close(true);
          source.click();
          sync();
          schedule();
        });
        return item;
      });
      var note = $("offline-basemap-note");
      if (note) {
        var description = make("p", "map-style-note");
        description.textContent = note.textContent;
        styles.menu.appendChild(description);
      }
    }

    function sync() {
      var any = false;
      definitions.forEach(function (def) {
        var source = def.source();
        var item = def.item;
        var show = available(source);
        any = any || show;
        hide(item.button, !show);
        if (item.button.disabled !== !!(source && source.disabled)) item.button.disabled = !!(source && source.disabled);
        if (source && item.iconSource !== source) {
          var oldIcon = item.button.querySelector(".menu-icon");
          if (oldIcon) oldIcon.remove();
          var sourceIcon = source.querySelector("svg");
          var rendered;
          if (sourceIcon) {
            rendered = sourceIcon.cloneNode(true);
            rendered.setAttribute("aria-hidden", "true");
            rendered.setAttribute("focusable", "false");
          } else {
            rendered = icon(def.icon || "M12 5v14M5 12h14");
          }
          rendered.classList.add("menu-icon");
          item.button.insertBefore(rendered, item.label);
          item.iconSource = source;
        }
        if (def.toggle && source) {
          var on = source.getAttribute("aria-pressed") === "true";
          attr(item.button, "aria-checked", on ? "true" : "false");
          text(item.status, on ? "On" : "Off");
        } else if (def.key === "drop-pin" && source) {
          var active = source.getAttribute("aria-pressed") === "true" || source.classList.contains("active");
          text(item.status, active ? "Active" : "");
        }
      });

      // Hide separators that would appear at the beginning or repeat.
      var seen = false;
      var lastSeparator = null;
      Array.prototype.forEach.call(mainList.children, function (child) {
        if (child.getAttribute("role") === "separator") {
          hide(child, !seen || !!lastSeparator);
          if (!child.hidden) lastSeparator = child;
        } else if (!child.hidden) {
          seen = true;
          lastSeparator = null;
        }
      });
      if (lastSeparator) hide(lastSeparator, true);

      if (!tools.menu.hidden) {
        if (submenu && !available($("btn-add-toggle"))) submenu = false;
        if (!any) tools.close(false);
      }
      hide(mainList, submenu);
      hide(subList, !submenu);
      attr(definitions[0].item.button, "aria-expanded", submenu ? "true" : "false");
      if (!submenu) {
        attr(tools.menu, "aria-labelledby", "btn-map-tools");
        if (tools.menu.hasAttribute("aria-label")) tools.menu.removeAttribute("aria-label");
      }
      subItems.forEach(function (item) { hide(item.button, item.source.hidden || !item.source.isConnected); });
      hide(tools.wrap, !any);

      if (styles) {
        var current = "Street";
        var terrain = false;
        styleItems.forEach(function (item) {
          var on = item.source.getAttribute("aria-pressed") === "true" || item.source.classList.contains("on");
          attr(item.button, "aria-checked", on ? "true" : "false");
          text(item.status, on ? "✓" : "");
          hide(item.button, item.source.hidden);
          if (on && item.is3d) terrain = true;
          else if (on) current = item.source.textContent.trim();
        });
        var display = current + (terrain ? " · 3D" : "");
        text(styles.label, display);
        attr(styles.button, "aria-label", "Map style: " + display);
      }
    }

    /* Area overlays: collapsed by default on phones. */
    var STORE_DESKTOP = "tk_area_overlays_desktop_open";
    var mobileOverlayOpen = false;
    var desktopOverlayOpen = true;
    try {
      mobileOverlayOpen = window.localStorage.getItem(STORE) === "true";
      desktopOverlayOpen = window.localStorage.getItem(STORE_DESKTOP) !== "false";
    } catch (e) {}
    var head = overlay.querySelector(".overlay-bar-head");
    var content = make("div", "overlay-content", "overlay-content");
    while (head.nextSibling) content.appendChild(head.nextSibling);
    overlay.appendChild(content);

    var overlayToggle = make("button", "overlay-collapse-toggle", "btn-overlay-collapse");
    overlayToggle.type = "button";
    overlayToggle.setAttribute("aria-controls", "overlay-content");
    var overlayLabel = make("span");
    overlayToggle.appendChild(overlayLabel);
    overlayToggle.appendChild(icon(DOWN));
    head.insertBefore(overlayToggle, head.firstChild);

    function syncOverlay() {
      var mobile = mobileQuery.matches;
      var expanded = mobile ? mobileOverlayOpen : desktopOverlayOpen;
      toggleClass(overlay, "is-collapsed", !expanded);
      attr(overlayToggle, "aria-expanded", expanded ? "true" : "false");
      var guide = $("mobile-drawer-label");
      var match = guide && guide.textContent.match(/\(([\d,]+)\)/);
      text(overlayLabel, "Area overlays" + (match ? " (" + match[1] + ")" : ""));
    }
    overlayToggle.addEventListener("click", function () {
      var mobile = mobileQuery.matches;
      if (mobile) mobileOverlayOpen = !mobileOverlayOpen;
      else desktopOverlayOpen = !desktopOverlayOpen;
      try {
        window.localStorage.setItem(mobile ? STORE : STORE_DESKTOP,
          (mobile ? mobileOverlayOpen : desktopOverlayOpen) ? "true" : "false");
      } catch (e) {}
      syncOverlay();
      layout();
    });

    document.addEventListener("pointerdown", function (e) {
      dropdowns.forEach(function (d) {
        if (!d.menu.hidden && !d.wrap.contains(e.target)) d.close(false);
      });
    }, true);
    document.addEventListener("click", function (e) {
      dropdowns.forEach(function (d) {
        if (!d.menu.hidden && !d.wrap.contains(e.target)) d.close(false);
      });
    }, true);
    document.addEventListener("keydown", function (e) {
      var open = dropdowns.filter(function (d) { return !d.menu.hidden; });
      if (e.key === "Escape" && open.length) {
        e.preventDefault();
        e.stopImmediatePropagation();
        open.forEach(function (d) { d.close(true); });
      }
    }, true);
    document.addEventListener("focusin", function (e) {
      dropdowns.forEach(function (d) {
        if (!d.menu.hidden && !d.wrap.contains(e.target)) d.close(false);
      });
    });

    function setProperty(name, value) {
      if (stage.style.getPropertyValue(name) !== value) stage.style.setProperty(name, value);
    }
    function setTop(el, value) {
      if (el && el.style.top !== value) el.style.top = value;
    }

    function layout() {
      pending = false;
      sync();
      syncOverlay();
      var sr = stage.getBoundingClientRect();
      if (!sr.height) return;
      var mobile = mobileQuery.matches;

      if (styles && basemap) {
        // Keep the full switcher whenever it fits beside Tools; use one button when cramped.
        var compact = false;
        {
          var wasCompact = stage.classList.contains("compact-style");
          if (wasCompact) stage.classList.remove("compact-style");
          var tr = tools.wrap.getBoundingClientRect();
          var br = basemap.getBoundingClientRect();
          compact = visible(basemap) && ((visible(tools.wrap) && br.left < tr.right + 8) || br.left < sr.left + 8);
        }
        toggleClass(stage, "compact-style", compact);
        if (!compact) styles.close(false);
      }

      var live = $("live-pill");
      var badge = $("offline-badge");
      var statusTop = mobile ? 112 : 58;
      setTop(live, statusTop + "px");
      if (badge) {
        var badgeTop = statusTop;
        if (visible(live)) badgeTop = Math.ceil(live.getBoundingClientRect().bottom - sr.top + 4);
        setTop(badge, badgeTop + "px");
      }

      var offlineNote = $("offline-basemap-note");
      if (offlineNote) {
        var noteTop = statusTop;
        [live, badge].forEach(function (el) {
          if (visible(el)) noteTop = Math.max(noteTop, Math.ceil(el.getBoundingClientRect().bottom - sr.top + 4));
        });
        setTop(offlineNote, noteTop + "px");
      }

      var selectors = [
        "#offline-basemap-note",
        "#map-tools", "#map-style-control", "#add-control", ".basemap-bar",
        "#offline-actions", "#ep-launch", "#live-pill", "#offline-badge",
        ".maplibregl-ctrl-top-left .maplibregl-ctrl"
      ];
      var bottom = sr.top;
      stage.querySelectorAll(selectors.join(",")).forEach(function (el) {
        if (visible(el)) bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
      });

      var reserve = mobile ? 6 : 12;
      var drawer = stage.querySelector(".mobile-drawer-btn");
      stage.querySelectorAll(".maplibregl-ctrl-attrib").forEach(function (el) {
        if (visible(el)) reserve = Math.max(reserve, sr.bottom - el.getBoundingClientRect().top + 6);
      });
      toggleClass(stage, "overlays-only", !visible(drawer));
      if (visible(drawer) && !(mobile && overlay.classList.contains("is-collapsed"))) {
        reserve = Math.max(reserve, sr.bottom - drawer.getBoundingClientRect().top + 6);
      } else if (mobile && visible(drawer)) {
        reserve = Math.max(reserve, sr.bottom - drawer.getBoundingClientRect().bottom);
      }
      var availableHeight = Math.max(0, sr.bottom - reserve - bottom - 6);
      setProperty("--map-overlay-bottom", Math.ceil(reserve) + "px");
      setProperty("--map-overlay-max-height", Math.floor(availableHeight) + "px");

      var menuHeight = Math.max(100, Math.floor(sr.height - 66));
      setProperty("--map-menu-max-height", menuHeight + "px");

      var messageTop = Math.ceil(bottom - sr.top + 8);
      ["drop-hint", "offline-saved-panel"].forEach(function (id) { setTop($(id), messageTop + "px"); });
      var offlinePanel = $("offline-saved-panel");
      if (offlinePanel) {
        var panelHeight = Math.max(80, Math.floor(sr.height - messageTop - 8)) + "px";
        if (offlinePanel.style.maxHeight !== panelHeight) offlinePanel.style.maxHeight = panelHeight;
      }

      toggleClass(stage, "has-offline-badge", visible(badge));
    }

    function schedule() {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(layout);
    }

    workspace.classList.add("tools-enabled");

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
        if (target.closest("#map-tools, #map-style-control") && records[i].type === "attributes" &&
            !target.matches("#map-tools, #map-style-control")) continue;
        schedule();
        return;
      }
    }).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "style", "disabled", "aria-pressed"],
      characterData: false
    });

    var guideLabel = $("mobile-drawer-label");
    if (guideLabel) new MutationObserver(syncOverlay).observe(guideLabel, { childList: true, characterData: true, subtree: true });

    function syncConnection() {
      toggleClass(stage, "is-offline", !navigator.onLine);
      schedule();
    }
    window.addEventListener("online", syncConnection);
    window.addEventListener("offline", syncConnection);
    window.addEventListener("resize", schedule);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", schedule);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    syncConnection();
    layout();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
