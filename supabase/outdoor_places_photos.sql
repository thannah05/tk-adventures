-- TK Adventure Co.: compact must-see photo references.
-- Safe to run more than once. No table rewrite and no image bytes.
--
-- Photo refs live in the existing tags jsonb as tags.photo (Commons filename only).
-- The map hotlinks a thumbnail from Wikimedia at display time. Apply this file
-- only to refresh the table comment; the next outdoor-places import writes the
-- photo keys. Do not apply from CI automatically.

comment on table public.outdoor_places is
  'Pre-loaded US outdoor OSM places for the live map. Refreshed every three days. Public read; writes by service_role only. tags.photo holds a compact Wikimedia Commons filename when one was resolved at import time; image bytes are not stored.';
