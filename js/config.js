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
