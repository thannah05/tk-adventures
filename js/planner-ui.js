/* Planner phone layout: trip title first, then the trip settings in a collapsible "Trip settings" panel. */
(function () {
  "use strict";
  var mq = window.matchMedia("(max-width: 900px)");
  function init() {
    var shell = document.querySelector(".shell"), side = shell && shell.querySelector(".side"), main = shell && shell.querySelector(".main");
    var hero = main && main.querySelector(".hero-row"), card = side && side.querySelector(".side-card");
    if (!shell || !side || !hero || !card) return;
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "trip-settings-toggle"; btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", "trip-settings-body");
    var body = document.createElement("div"); body.id = "trip-settings-body"; body.className = "trip-settings-body";
    while (card.firstChild) body.appendChild(card.firstChild);
    card.appendChild(btn); card.appendChild(body);
    function label() {
      var d = document.getElementById("snap-dest");
      btn.innerHTML = '<span>Trip settings</span><span class="trip-settings-dest">' + (d ? d.textContent : "") + '</span><span class="trip-settings-chev" aria-hidden="true">' + (btn.getAttribute("aria-expanded") === "true" ? "&#9652;" : "&#9662;") + "</span>";
    }
    btn.addEventListener("click", function () { btn.setAttribute("aria-expanded", btn.getAttribute("aria-expanded") === "true" ? "false" : "true"); label(); });
    var snap = document.getElementById("snap-dest");
    if (snap && window.MutationObserver) new MutationObserver(label).observe(snap, { childList: true, characterData: true, subtree: true });
    function place() {
      if (mq.matches) { if (side.previousElementSibling !== hero) hero.parentNode.insertBefore(side, hero.nextSibling); card.classList.add("trip-settings"); }
      else { if (shell.firstElementChild !== side) shell.insertBefore(side, shell.firstElementChild); card.classList.remove("trip-settings"); }
    }
    label(); place();
    if (mq.addEventListener) mq.addEventListener("change", place); else mq.addListener(place);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
