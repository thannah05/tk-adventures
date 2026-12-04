/* Named search and geolocation radiuses, in miles. Typed search, pins, and
   coordinates use SEARCH_MI. The current-location button uses GEO_MI. */
window.TT_RADIUS = {
  SEARCH_MI: 50,
  GEO_MI: 75,
  meters: function (mi) {
    var n = Number(mi);
    if (!isFinite(n) || n <= 0) n = window.TT_RADIUS.SEARCH_MI;
    return Math.round(n * 1609.344);
  },
  of: function (dest) {
    if (dest && isFinite(Number(dest.radiusMi)) && Number(dest.radiusMi) > 0) return Number(dest.radiusMi);
    return window.TT_RADIUS.SEARCH_MI;
  }
};
