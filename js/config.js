/* Optional Google Maps JavaScript API key for live restaurant ratings.
   Leave this empty to use researched ratings on curated destinations, or
   unrated OpenStreetMap listings elsewhere. See the README for setup steps.
   The exact name is GOOGLE_MAPS_KEY. */
var GOOGLE_MAPS_KEY = "";
window.TT_CONFIG = window.TT_CONFIG || {};
window.TT_CONFIG.GOOGLE_MAPS_KEY = GOOGLE_MAPS_KEY;

/* Supabase accounts (optional). Leave both empty to keep accounts switched off:
   the live site then shows no account button and loads no Supabase code.
   Fill in from Supabase > Project Settings > API (the anon / publishable key is safe
   to publish; never put the service_role key or the database password here).
   See the README section "Setting up accounts (Supabase)". */
var SUPABASE_URL = "https://wzfiregeeecuymziwjji.supabase.co";
var SUPABASE_ANON_KEY = "sb_publishable_NnGT8BfNynXJK38dlLyvJw_geN0gWWn";
window.TT_CONFIG.SUPABASE_URL = SUPABASE_URL;
window.TT_CONFIG.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;

/* Shared OSM grid-cell cache (supabase/functions/map-cells). No auth header is required.
   forceFunctionRegion keeps the function next to the us-west-2 database. */
window.TT_CONFIG.MAP_CELLS_URL = SUPABASE_URL
  ? (SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/map-cells?forceFunctionRegion=us-west-2")
  : "";

/* Pre-loaded US outdoor places (camp, hiking, OHV, emergency, must-see). */
window.TT_CONFIG.OUTDOOR_PLACES_RPC = SUPABASE_URL
  ? (SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/outdoor_places_for_cells")
  : "";

/* Master-curated custom places. Loaded per grid cell; not stored in the outdoor cache. */
window.TT_CONFIG.CUSTOM_PLACES_RPC = SUPABASE_URL
  ? (SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/custom_places_for_cells")
  : "";

/* GPX limits by plan. The database (supabase/gpx_limits.sql, table tk_plan_limits) is the source of truth for enforcement;
   these two numbers are only the fallback text shown when the database cannot be reached.
   To change the free plan limits, change both here and the free row in tk_plan_limits. */
window.TT_CONFIG.GPX_FREE_UPLOADS = 3;
window.TT_CONFIG.GPX_FREE_DOWNLOADS = 3;
window.TT_CONFIG.PRO_NAME = "TK Adventure Co. Pro";
window.TT_CONFIG.PRO_PRICE_TEXT = "Price coming soon";
