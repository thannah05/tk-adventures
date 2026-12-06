/* Extension hub. New sections (club events, trail guide, camping, GPX import) register here.
   app.js calls init once, render after each main render, and gpx when it builds files. */
window.TT_EXT = (function () {
  var mods = [], api = null;
  function safe(name, fn) { try { return fn(); } catch (err) { console.error("TK Adventure Co.: " + name + " failed", err); } }
  function register(m) { mods.push(m); }
  function init(a) { api = a; mods.forEach(function (m) { if (m.init) safe(m.name + " init", function () { m.init(a); }); }); }
  function render(ctx) { mods.forEach(function (m) { if (m.render) safe(m.name + " render", function () { m.render(api, ctx); }); }); }
  function gpx(ctx) {
    var out = [];
    mods.forEach(function (m) {
      if (!m.gpx) return;
      var p = safe(m.name + " gpx", function () { return m.gpx(api, ctx); });
      if (p) out = out.concat(p);
    });
    return out;
  }
  var KM_MI = 0.621371;
  function distMi(a, b) { return window.TT_GPX.distKm(a, b) * KM_MI; }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function link(o, cls) { return o && o.url ? '<a href="' + esc(o.url) + '" target="_blank" rel="noopener"' + (cls ? ' class="' + cls + '"' : "") + ">" + esc(o.label || o.url) + "</a>" : ""; }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('.nav a[href^="#"]');
    if (!a) return;
    var t = document.getElementById(a.getAttribute("href").slice(1));
    if (t && t.tagName === "DETAILS") t.open = true;
  });
  return { register: register, init: init, render: render, gpx: gpx, distMi: distMi, esc: esc, link: link, camps: null, nightTools: function () { return ""; } };
})();
