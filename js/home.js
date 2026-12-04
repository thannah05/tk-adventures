/* Homepage helpers: open the existing account panel from hero CTAs. */
(function () {
  "use strict";
  function openAccount(e) {
    if (e) e.preventDefault();
    if (window.TT_ACCOUNT && typeof TT_ACCOUNT.open === "function") {
      TT_ACCOUNT.open();
      return;
    }
    var btn = document.getElementById("acct-btn");
    if (btn && !btn.disabled) btn.click();
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-acct-open]");
    if (t) openAccount(e);
  });
})();
