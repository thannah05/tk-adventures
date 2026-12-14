/* GPX upload and download limits by plan (Free / TK Adventure Co. Pro).
   Counting happens in Supabase (tk_gpx_record, security definer, per profile). No payment is taken anywhere. */
window.TT_LIMITS = (function () {
  "use strict";
  var CFG = window.TT_CONFIG || {};
  var A = window.TT_AUTH;
  var status = null; /* { tier, uploads_used, uploads_limit, downloads_used, downloads_limit } */
  var modal = null;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function signedIn() { return !!(A && A.enabled() && A.user()); }
  function rpc(name, args) {
    var c = A.client();
    return c.rpc(name, args || {}).then(function (res) { if (res.error) throw new Error(res.error.message || "request failed"); return res.data; });
  }
  function left(used, limit) { return limit == null ? "unlimited" : Math.max(0, limit - used) + " of " + limit + " left"; }

  function quotaText() {
    var fu = CFG.GPX_FREE_UPLOADS, fd = CFG.GPX_FREE_DOWNLOADS;
    if (!A || !A.enabled()) return "";
    if (!signedIn()) return "Sign in to download or upload GPX files. Free plan: " + fd + " download and " + fu + " upload; " + (CFG.PRO_NAME || "Pro") + ": unlimited.";
    if (!status) return "Checking your GPX allowance…";
    var plan = status.tier === "pro" ? (CFG.PRO_NAME || "Pro") : "Free plan";
    return plan + " · GPX downloads: " + left(status.downloads_used, status.downloads_limit) + " · uploads: " + left(status.uploads_used, status.uploads_limit);
  }
  /* While downloads need a login, say so on the download buttons. */
  var DL_SEL = "[data-ogpx],[data-okmz],[data-dl]";
  function labelButtons() {
    var need = !!(A && A.enabled()) && !signedIn();
    Array.prototype.forEach.call(document.querySelectorAll(DL_SEL), function (b) {
      if (b._baseLabel == null) b._baseLabel = b.textContent;
      var want = need && !/\(log in\)/.test(b._baseLabel) ? b._baseLabel + " (log in)" : b._baseLabel;
      if (b.textContent !== want) b.textContent = want;
    });
  }
  function paint() {
    labelButtons();
    Array.prototype.forEach.call(document.querySelectorAll("[data-gpx-quota]"), function (el) {
      el.textContent = quotaText();
      el.classList.toggle("is-low", !!status && status.tier !== "pro" && ((status.downloads_limit != null && status.downloads_used >= status.downloads_limit) || (status.uploads_limit != null && status.uploads_used >= status.uploads_limit)));
    });
  }
  function refresh() {
    if (!signedIn()) { status = null; paint(); return Promise.resolve(null); }
    return rpc("tk_gpx_status").then(function (s) { status = s; paint(); return s; }, function () { status = null; paint(); return null; });
  }

  function closeModal() { if (modal) { modal.remove(); modal = null; } }
  function openModal(title, bodyHtml, actions) {
    closeModal();
    modal = document.createElement("div");
    modal.className = "lim-overlay";
    modal.innerHTML = '<div class="lim-box" role="dialog" aria-modal="true" aria-labelledby="lim-title"><h2 id="lim-title">' + esc(title) + "</h2>" + bodyHtml + '<div class="lim-actions">' + actions + "</div></div>";
    modal.addEventListener("click", function (e) {
      if (e.target === modal || e.target.closest("[data-lim-close]")) closeModal();
      if (e.target.closest("[data-lim-login]")) { closeModal(); if (window.TT_ACCOUNT) TT_ACCOUNT.open(); }
    });
    document.body.appendChild(modal);
    var b = modal.querySelector("button"); if (b) b.focus();
  }
  function showSignIn(kind) {
    openModal("Sign in to " + (kind === "upload" ? "upload" : "download") + " a GPX file",
      "<p>GPX " + (kind === "upload" ? "uploads" : "downloads") + " are part of your TK Adventure Co. account. Signing in is free.</p>",
      '<button type="button" class="btn gold" data-lim-login="1">Log in</button><button type="button" class="btn alt" data-lim-close="1">Not now</button>');
  }
  function showUpgrade(kind, st) {
    var what = kind === "upload" ? "upload" : "download";
    var used = kind === "upload" ? st.uploads_used : st.downloads_used, lim = kind === "upload" ? st.uploads_limit : st.downloads_limit;
    openModal("You've used your free GPX " + what + (lim === 1 ? "" : "s"),
      "<p>The Free plan includes " + lim + " GPX " + what + (lim === 1 ? "" : "s") + " per profile, and you've used " + used + ".</p>" +
      '<div class="lim-pro"><b>' + esc(CFG.PRO_NAME || "TK Adventure Co. Pro") + '</b><span class="lim-price">' + esc(CFG.PRO_PRICE_TEXT || "Price coming soon") + "</span>" +
      "<p>Unlimited GPX uploads and downloads. Pro isn't available to buy yet, and no payment is taken.</p></div>",
      '<a class="btn alt" href="index.html#plans">See plans</a><button type="button" class="btn gold" data-lim-close="1">OK</button>');
  }

  /* Ask permission to do one upload/download. Resolves true when it may proceed (and has been counted). */
  function guard(kind, label) {
    if (!A || !A.enabled()) return Promise.resolve(true);   /* accounts switched off: nothing to enforce */
    return A.init().then(function () {
      if (!signedIn()) { showSignIn(kind); return false; }
      return rpc("tk_gpx_record", { p_kind: kind, p_label: label || null }).then(function (r) {
        status = r; paint();
        if (!r.ok) { showUpgrade(kind, r); return false; }
        return true;
      });
    }).catch(function (e) {
      openModal("Couldn't check your GPX allowance", "<p>" + esc(e.message || "Try again in a moment.") + "</p>", '<button type="button" class="btn gold" data-lim-close="1">OK</button>');
      return false;
    });
  }
  /* Check only (no count), so a bad upload doesn't use up the allowance. */
  function canUpload() {
    if (!A || !A.enabled()) return Promise.resolve(true);
    return A.init().then(function () {
      if (!signedIn()) { showSignIn("upload"); return false; }
      return rpc("tk_gpx_status").then(function (s) {
        status = s; paint();
        if (s.uploads_limit != null && s.uploads_used >= s.uploads_limit) { showUpgrade("upload", s); return false; }
        return true;
      });
    }).catch(function () { return true; });
  }

  if (window.MutationObserver) new MutationObserver(function () { labelButtons(); }).observe(document.documentElement, { childList: true, subtree: true });
  if (A) { A.onChange(function () { refresh(); }); document.addEventListener("DOMContentLoaded", function () { A.init().then(refresh, function () {}); paint(); }); }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); });
  return { guard: guard, canUpload: canUpload, refresh: refresh, paint: paint, status: function () { return status; } };
})();
