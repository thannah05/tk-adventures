/* Phone menu: the top navigation is hidden at 700 px and below, so add a menu button (☰) that opens it.
   On the homepage it also lists Safety. Works on every page that has a .top-bar with a nav. */
(function () {
  "use strict";
  function init() {
    var bar = document.querySelector(".top-bar");
    var nav = bar && bar.querySelector("nav.nav");
    if (!bar || !nav || bar.querySelector(".nav-toggle")) return;
    if (!nav.id) nav.id = "site-nav";
    if (!nav.querySelector('a[href^="safety.html"]')) {
      var a = document.createElement("a"); a.href = "safety.html"; a.textContent = "Safety";
      var clubs = nav.querySelector('a[href="clubs.html"]');
      if (clubs && clubs.nextSibling) nav.insertBefore(a, clubs.nextSibling); else nav.appendChild(a);
    }
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "nav-toggle"; btn.setAttribute("aria-controls", nav.id);
    btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-label", "Menu");
    btn.innerHTML = '<span aria-hidden="true">&#9776;</span><span class="nav-toggle-txt">Menu</span>';
    var right = bar.querySelector(".head-right");
    if (right) bar.insertBefore(btn, right); else bar.appendChild(btn);
    function set(open) {
      nav.classList.toggle("nav-open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.querySelector("span").innerHTML = open ? "&times;" : "&#9776;";
    }
    btn.addEventListener("click", function (e) { e.stopPropagation(); set(!nav.classList.contains("nav-open")); });
    document.addEventListener("click", function (e) { if (nav.classList.contains("nav-open") && !nav.contains(e.target)) set(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("nav-open")) { set(false); btn.focus(); } });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
