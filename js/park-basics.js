// TK Adventure Co. — #18 Park basics at a glance
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cleanStr(v) {
    if (v == null) return "";
    return String(v).trim();
  }

  function extractBasics(item) {
    var t = (item && item.tags && typeof item.tags === "object") ? item.tags : {};

    // 1. Hours (opening_hours / hours only)
    var hoursRaw = cleanStr(item.hours || t.opening_hours);
    var hours = hoursRaw || null;

    // 2. Day-pass fee (charge / fee only)
    var chargeRaw = cleanStr(t.charge || item.charge);
    var feeRaw = cleanStr(item.fee || t.fee);
    var fee = null;
    if (chargeRaw) {
      fee = chargeRaw;
    } else if (feeRaw) {
      var fl = feeRaw.toLowerCase();
      if (fl === "yes") fee = "Fee required";
      else if (fl === "no") fee = "Free";
      else fee = feeRaw;
    }

    // 3. Permits needed (permit tag or access=permit only)
    var permitTag = cleanStr(t.permit || item.permit);
    var accessRaw = cleanStr(item.access || t.access);
    var permit = null;
    if (permitTag) {
      var pl = permitTag.toLowerCase();
      if (pl === "yes") permit = "Permit required";
      else if (pl === "no") permit = "No permit required";
      else permit = permitTag;
    } else if (accessRaw && /permit/i.test(accessRaw)) {
      permit = "Permit required";
    }

    // 4. Camping availability (structured camping OSM tags only)
    var campSite = cleanStr(t.camp_site || item.camp_site).toLowerCase();
    var campingTag = cleanStr(t.camping || item.camping).toLowerCase();
    var tents = cleanStr(t.tents || item.tents).toLowerCase();
    var caravans = cleanStr(t.caravans || item.caravans).toLowerCase();
    var camping = null;
    var campParts = [];
    if (tents === "yes") campParts.push("Tents");
    if (caravans === "yes") campParts.push("RV / Trailers");
    if (campParts.length) {
      camping = campParts.join(" · ");
    } else if (campingTag === "yes" || campSite === "yes" || campSite === "basic" || campSite === "serviced" || campSite === "standard" || campSite === "deluxe" || campSite === "designated") {
      camping = campSite && campSite !== "yes" ? ("Available (" + campSite + ")") : "Available";
    } else if (campingTag === "no" || (tents === "no" && caravans === "no")) {
      camping = "Not allowed";
    }

    return {
      hours: hours,
      fee: fee,
      permit: permit,
      camping: camping
    };
  }

  function isParkPopup(item) {
    if (!item) return false;
    return item.category === "ohv" || !!item.ohvKind;
  }

  function mountBasics(item) {
    if (!isParkPopup(item)) return;
    var modal = document.getElementById("item-modal");
    if (!modal || modal.hidden) return;
    var body = modal.querySelector(".im-body");
    if (!body) return;

    var prev = body.querySelector(".pb-grid");
    if (prev) prev.remove();

    var b = extractBasics(item);
    var cells = [
      { label: "Hours",   val: b.hours },
      { label: "Fee",     val: b.fee },
      { label: "Permits", val: b.permit },
      { label: "Camping", val: b.camping }
    ];

    var grid = document.createElement("div");
    grid.className = "pb-grid";
    grid.setAttribute("aria-label", "Park basics at a glance");
    grid.innerHTML = cells.map(function (c) {
      var missing = !c.val;
      return (
        '<div class="pb-cell' + (missing ? " is-missing" : "") + '">' +
          '<div class="pb-label">' + esc(c.label) + "</div>" +
          '<div class="pb-val">' + esc(c.val || "Not listed") + "</div>" +
        "</div>"
      );
    }).join("");

    var titleEl = body.querySelector(".im-title");
    if (titleEl && titleEl.nextSibling) {
      body.insertBefore(grid, titleEl.nextSibling);
    } else if (titleEl) {
      body.appendChild(grid);
    } else {
      body.insertBefore(grid, body.firstChild);
    }
  }

  function hookModal() {
    if (!window.TK_ITEM_MODAL || typeof window.TK_ITEM_MODAL.open !== "function") return false;
    if (window.TK_ITEM_MODAL.__pbHooked) return true;
    var orig = window.TK_ITEM_MODAL.open;
    window.TK_ITEM_MODAL.open = function (item, opts) {
      var ret = orig.apply(this, arguments);
      setTimeout(function () {
        try { mountBasics(item); } catch (_) {}
      }, 0);
      return ret;
    };
    window.TK_ITEM_MODAL.__pbHooked = true;
    return true;
  }

  function boot() {
    if (!hookModal()) {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        if (hookModal() || tries > 40) clearInterval(t);
      }, 150);
    }
  }

  window.TK_PARK_BASICS = {
    extractBasics: extractBasics,
    mountBasics: mountBasics
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
