// TK Adventure Co. — #20 Glove-friendly / sunlight mode
(function () {
  "use strict";

  var STORAGE_KEY = "tk_sunlight_mode_v1";
  var CLASS_NAME = "tk-sunlight-mode";

  function isEnabled() {
    try {
      return localStorage.getItem(STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function applyState(on) {
    var val = !!on;
    document.documentElement.classList.toggle(CLASS_NAME, val);
    if (document.body) document.body.classList.toggle(CLASS_NAME, val);
    syncControls(val);
  }

  function setEnabled(on) {
    var val = !!on;
    try {
      localStorage.setItem(STORAGE_KEY, val ? "1" : "0");
    } catch (_) {}
    applyState(val);
  }

  function toggle() {
    setEnabled(!isEnabled());
  }

  function syncControls(on) {
    var moreBtn = document.getElementById("btn-sunlight-mode");
    if (moreBtn) {
      moreBtn.setAttribute("aria-checked", on ? "true" : "false");
      var badge = moreBtn.querySelector(".sm-state-badge");
      if (badge) badge.textContent = on ? "ON" : "OFF";
    }
    var acctCb = document.getElementById("acct-sunlight-toggle");
    if (acctCb && acctCb.checked !== on) {
      acctCb.checked = on;
    }
  }

  function addMoreMenuToggle() {
    var menu = document.getElementById("map-more-menu");
    if (!menu || menu.querySelector("#btn-sunlight-mode")) return false;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-sunlight-mode";
    btn.className = "map-menu-item sm-menu-toggle";
    btn.setAttribute("role", "menuitemcheckbox");
    btn.setAttribute("aria-checked", isEnabled() ? "true" : "false");
    btn.innerHTML =
      '<span>Glove / Sunlight mode</span>' +
      '<span class="sm-state-badge">' + (isEnabled() ? "ON" : "OFF") + "</span>";
    btn.addEventListener("click", function () {
      toggle();
    });
    menu.insertBefore(btn, menu.firstChild);
    return true;
  }

  function registerAccountToggle() {
    if (!window.TT_ACCOUNT || typeof window.TT_ACCOUNT.registerSection !== "function") return false;
    if (window.TT_ACCOUNT.__smRegistered) return true;
    window.TT_ACCOUNT.__smRegistered = true;
    window.TT_ACCOUNT.registerSection(function (body) {
      var sec = document.createElement("div");
      sec.className = "acct-sec sm-acct-sec";
      var on = isEnabled();
      sec.innerHTML =
        '<h4>Display &amp; trail controls</h4>' +
        '<label class="sm-acct-row" for="acct-sunlight-toggle">' +
          '<span class="sm-acct-copy">' +
            '<strong>Glove / Sunlight mode</strong>' +
            '<small>56px+ tap targets and high-contrast outdoor theme</small>' +
          "</span>" +
          '<input type="checkbox" id="acct-sunlight-toggle"' + (on ? " checked" : "") + ">" +
        "</label>";
      body.appendChild(sec);
      var cb = sec.querySelector("#acct-sunlight-toggle");
      if (cb) {
        cb.addEventListener("change", function () {
          setEnabled(cb.checked);
        });
      }
    });
    return true;
  }

  // Apply immediately to avoid flash of unstyled mode
  applyState(isEnabled());

  function boot() {
    applyState(isEnabled());
    registerAccountToggle();
    if (!addMoreMenuToggle()) {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        registerAccountToggle();
        if (addMoreMenuToggle() || tries > 60) clearInterval(t);
      }, 150);
    }
  }

  window.TK_SUNLIGHT = {
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    toggle: toggle
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
