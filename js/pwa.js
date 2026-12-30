/* TK Adventure Co. — PWA install, service worker updates, and Add to Home Screen hint. */
(function () {
  "use strict";

  var DISMISS_KEY = "tk_pwa_install_dismissed_v1";
  var deferredPrompt = null;
  var refreshing = false;

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
  }

  function isIos() {
    var ua = window.navigator.userAgent || "";
    var iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return iOS && !window.MSStream;
  }

  function isIosSafari() {
    if (!isIos()) return false;
    var ua = window.navigator.userAgent || "";
    return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  }

  function dismissed() {
    try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch (e) { return false; }
  }

  function setDismissed() {
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch (e) {}
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function showUpdateBar(reg) {
    if (document.getElementById("pwa-update-bar")) return;
    var bar = el("div", "pwa-update-bar");
    bar.id = "pwa-update-bar";
    bar.setAttribute("role", "status");
    bar.appendChild(el("span", "", "A new version of TK Adventure Co. is ready."));
    var btn = el("button", "btn sm gold", "Reload to update");
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
    });
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  function registerWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("./sw.js").then(function (reg) {
      if (reg.waiting) showUpdateBar(reg);
      reg.addEventListener("updatefound", function () {
        var worker = reg.installing;
        if (!worker) return;
        worker.addEventListener("statechange", function () {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            showUpdateBar(reg);
          }
        });
      });
    }).catch(function (err) {
      console.warn("TK service worker:", err);
    });

    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  function hideHint() {
    var hint = document.getElementById("pwa-install-hint");
    if (hint) hint.hidden = true;
  }

  function showHint(mode) {
    if (isStandalone() || dismissed()) return;
    var hint = document.getElementById("pwa-install-hint");
    if (!hint) {
      hint = el("aside", "pwa-install-hint");
      hint.id = "pwa-install-hint";
      hint.setAttribute("role", "dialog");
      hint.setAttribute("aria-labelledby", "pwa-install-title");
      var footer = document.querySelector(".app-footer");
      if (footer && footer.parentNode) footer.parentNode.insertBefore(hint, footer);
      else document.body.appendChild(hint);
    }
    hint.hidden = false;
    hint.textContent = "";
    var title = el("h2", "", mode === "ios" ? "Add to Home Screen" : "Install app");
    title.id = "pwa-install-title";
    hint.appendChild(title);
    var copy = el("p", "");
    if (mode === "ios") {
      copy.textContent = "On iPhone or iPad, tap Share, then Add to Home Screen. Installing keeps saved offline areas from being cleared by Safari after about 7 days of non-use.";
    } else {
      copy.textContent = "Install TK Adventure Co. to keep saved trail areas available offline. Installed apps are less likely to have offline maps cleared after a week of non-use.";
    }
    hint.appendChild(copy);
    var actions = el("div", "pwa-install-actions");
    if (mode !== "ios" && deferredPrompt) {
      var install = el("button", "btn sm gold", "Install app");
      install.type = "button";
      install.id = "btn-pwa-install";
      install.addEventListener("click", function () {
        var promptEvent = deferredPrompt;
        deferredPrompt = null;
        if (!promptEvent) return;
        promptEvent.prompt();
        promptEvent.userChoice.then(function () { hideHint(); setDismissed(); }).catch(function () {});
      });
      actions.appendChild(install);
    }
    var later = el("button", "btn alt sm", "Not now");
    later.type = "button";
    later.addEventListener("click", function () { hideHint(); setDismissed(); });
    actions.appendChild(later);
    hint.appendChild(actions);
  }

  function maybeHint() {
    if (isStandalone() || dismissed()) return;
    if (isIosSafari() || isIos()) {
      showHint("ios");
      return;
    }
    if (deferredPrompt) showHint("chrome");
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    maybeHint();
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    hideHint();
    setDismissed();
  });

  function start() {
    registerWorker();
    setTimeout(maybeHint, 1800);
  }

  window.TK_PWA = {
    isStandalone: isStandalone,
    isIos: isIos,
    showHint: maybeHint
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
