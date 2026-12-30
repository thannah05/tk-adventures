# TK Adventure Co. — GPX Area Map

A clean, fast, GPX-first web app for GitHub Pages (`https://thannah05.github.io/tk-adventures/`) and `https://tkadventureco.com`.

## What it does
- **Upload any `.gpx` file** (drag-and-drop anywhere on the page or click **Upload GPX**), or click **Sample GPX** to load the built-in Alpine Loop route.
- **Route display & stats**: Renders `<trk>`, `<rte>`, and `<wpt>` elements on an interactive MapLibre map (with **Street**, **Topo**, and **Satellite** basemaps) and shows distance, elevation gain/min/max (when present), and waypoint count.
- **Area Overlay Tiles**: Loads nearby OpenStreetMap places as fixed `0.25°` grid cells from the Supabase `map-cells` Edge Function, caches whole cells in IndexedDB, and filters overlay categories on the client. Direct Overpass is kept as a silent fallback if the function is unreachable. Interactive toggle tiles + a searchable **Everything in the Area** guide cover:
  1. **Camp sites**
  2. **Hiking trails** (including trail polylines & trailheads)
  3. **Fuel stops**
  4. **Food stops**
  5. **Emergency services**
  6. **Must-see sites**
  7. **OHV & Off-Road**, **Ham & NOAA radio**, and **Club Events**

Camp sites stay in the Camp sites overlay. Campgrounds, dispersed / backcountry camps, and RV parks use different map icons. OHV parks, off-road trails, and a small sourced list of Jeep Badge of Honor trails stay in the OHV overlay and also use distinct icons. Restaurants and repair shops stay in the Points of Interest overlay: restaurants keep the fork-and-knife icon, and repair shops use a wrench. Must-see sites stay in the Must-see overlay: peaks use a mountain with a snowcap, overlooks use binoculars, and waterfalls use a water drop. Other must-see kinds keep the star icon.
- **Accounts**: Public sign-up with email confirmation, plus the existing Supabase login (`js/config.js`, `js/auth.js`, `js/account.js`, `css/account.css`). New accounts default to the Research (`individual`) type. Master and club approval stay unchanged.

## Public site files
GitHub Pages currently deploys from the `main` branch root. `_config.yml` excludes `supabase/`, `tools/`, workflows, and other non-site files so they are not downloadable. `.github/workflows/pages.yml` publishes the same allowlist if Pages is switched to GitHub Actions. `tools/copy-site-files.sh` copies that allowlist for other hosts. `.htaccess` blocks those paths on the Apache custom-domain copy.

The public allowlist includes `privacy.html`, `terms.html`, and `css/legal.css`. Those pages use relative links so they work at the custom-domain root and under `/tk-adventures/`.

## Map cell cache (Supabase)
Fuel stops, restaurants, and repair shops still load from `POST /functions/v1/map-cells` on the TKA project. Source files:
- `supabase/map_cells.sql` — `public.map_cells` table, RLS, and hit-counter RPC
- `supabase/functions/map-cells/index.ts` — Edge Function (`verify_jwt: false`)

The browser stores whole cells (`"x:y"`) in IndexedDB and never persists cells marked `retry`.

## Pre-loaded outdoor places (Supabase)
Camp sites, hiking trailheads/trails, OHV, emergency, and must-see places are stored nationwide in `public.outdoor_places` so the first view is instant anywhere in the US. The map reads them with `outdoor_places_for_cells`. If that table is empty or unreachable, those categories fall back to the map-cells cache and then Overpass.

Source files:
- `supabase/outdoor_places.sql` — tables, RLS, read RPC, and atomic import commit
- `tools/import-outdoor-places.py` — Geofabrik extract → classify → thin peaks/trails → upload
- `.github/workflows/outdoor-places-refresh.yml` — daily cron; skips unless data is at least 72 hours old; writes through the Supabase session pooler with `SUPABASE_DB_PASSWORD`
- `supabase/outdoor_places_fast_import.sql` — marks staging UNLOGGED and keeps the swapped live table LOGGED. Apply before the next refresh. The importer also does this itself.

Named peaks are capped at 12 per 0.25° cell and named trail lines at 25 per cell so the database stays inside the free-tier size limit.

Must-see popups show a real place photo when one can be resolved from the OSM `image` / `wikimedia_commons` tags or Wikidata P18. The importer stores only the Commons filename in `tags.photo` (no image bytes). The map hotlinks a ~400px thumbnail from Wikimedia at display time and credits the Commons file page. Lookup results are cached in GitHub Actions so the 3-day refresh does not re-query every Wikidata ID.

## Custom places
The master account can add published pins from Master Admin → Places. Apply `supabase/custom_places.sql` first. The map loads those pins per grid cell and does not store them in the 3-day outdoor-places cache.

## Pin suggestions
Signed-in users can suggest a US pin from the live map with **Suggest a pin**. Apply `supabase/place_suggestions.sql` after `custom_places.sql`. Suggestions stay pending until the master account approves them in Master Admin → Places. Submitters can see their own pending suggestions. The public map never shows pending rows.

## Accounts
Apply `supabase/public_signup.sql` so new users get a Research profile. In Supabase Auth, enable sign-ups, keep Confirm email on, and allow redirects back to `https://tkadventureco.com`, `https://www.tkadventureco.com`, and `https://thannah05.github.io/tk-adventures/`. Sign-up requires the visitor to confirm they are 18 or older.

Self-serve account deletion lives in `supabase/delete_account.sql`. Apply that file in the SQL editor after the other account tables. Do not apply it from the app. The site first checks `public.tk_account_delete_guard()`, removes the user's `avatars` files through the Storage API, then calls `public.delete_my_account()`. That function deletes only the signed-in user and does not delete `storage.objects` rows. Ratings and suggested pins stay with the user reference cleared.

## Saved areas and premium
Favorites live in **saved areas** (trip/area folders). Apply `supabase/saved_areas.sql` after `favorites.sql`, `account_types.sql`, and `master_admin.sql`. Until that file is applied, the site keeps the previous state-by-state favorites list.

- Free accounts: 3 saved areas, 8 favorites per area.
- Premium accounts: 30 saved areas, unlimited favorites per area.
- Master and club accounts use the premium limits even when the premium flag is off.
- The master turns `profiles.premium` on or off from Account → Premium access. Signed-in users cannot change the flag. Billing can set the same column later through the service role (`premium_source = 'billing'`).

Limits are enforced in the database with triggers, not only in the UI. Existing favorites are grouped into auto-named areas by city and state, or into **My favorites**.

## Private camp spots
Premium members can save private camp spots from **Save camp spot**, a long-press / right-click on the map, the Drop Pin dialog, or **Near me**. Apply `supabase/private_camp_spots.sql` after `saved_areas.sql`, `delete_account.sql`, `visitor_stats.sql`, and `event_planner.sql`. Do not apply it from the app.

- Only the owner can read a spot. Other users, signed-out visitors, and the master moderation views never load this table.
- Insert and edit require premium (`profiles.premium`, or master / club account type, matching saved-area plan rules).
- If premium lapses, the owner can still read and delete their spots. They cannot add or edit until premium is restored.
- Spots appear on a **My camp spots** map layer and in Account → My camp spots. They are included in Save for offline and in GPX export for the signed-in owner.
- Free accounts see a Premium feature prompt. Payments are not live yet.
- `delete_my_account()` removes the owner’s private camp spots. The live definition is the `event_planner.sql` body plus that extra delete.

Test-user passwords are not stored in the repo. Seed them with `SEED_TEST_PASSWORD`. The sample club seed no longer recreates **TK Test Jeep Club**.

## Offline maps and installable app
The site is a Progressive Web App (`manifest.webmanifest`, `sw.js`). Paths stay relative so the service worker scope works at `https://thannah05.github.io/tk-adventures/` and later at `https://tkadventureco.com/`.

**Save for offline** downloads, for the current map view:
- Street vector tiles from [OpenFreeMap](https://openfreemap.org/) (offline downloads allowed: at most 3,000 tiles and 50 MB per user-started download, 4 parallel requests).
- Topo raster tiles from USGS The National Map (public domain).
- Overlay data for that box (outdoor places, fuel/restaurants/repair cells, OHV/GPX/radio files, park logos when available).

Satellite (Esri World Imagery) and 3D terrain stay online-only. The Street fallback that uses `tile.openstreetmap.org` is online-only because OSM forbids bulk/offline tile download.

**Export pins (GPX)** writes a waypoints-only `.gpx` of the pins currently shown (active overlay filters), or of favorites in a saved area.

Safari may clear script-written storage after about 7 days of non-use. Installing the app (or Add to Home Screen on iOS) keeps saved areas more reliably. The app also calls `navigator.storage.persist()`.

## Visitor stats
Anonymous daily traffic counts live in `supabase/visitor_stats.sql`. Apply that file in the SQL editor after `schema.sql` and `account_types.sql`. Do not apply it from the app. The browser calls `tk_record_visit` and `tk_record_event`. Only the master account can read totals, from Account → Visitor stats. The counter stores no cookies, IP addresses, or raw visitor IDs, and it skips counting when Do Not Track or Global Privacy Control is on.

## Local testing
Serve the repo root with any static HTTP server:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080/`. Service workers need `http://localhost` or HTTPS.
