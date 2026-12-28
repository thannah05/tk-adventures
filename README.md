# TK Adventure Co. — GPX Area Map

A clean, fast, GPX-first web app for GitHub Pages (`https://thannah05.github.io/tk-adventures/`).

## What it does
- **Upload any `.gpx` file** (drag-and-drop anywhere on the page or click **Upload GPX**), or click **Sample GPX** to load the built-in Alpine Loop route.
- **Route display & stats**: Renders `<trk>`, `<rte>`, and `<wpt>` elements on an interactive Leaflet map (with **Street**, **Topo**, and **Satellite** basemaps) and shows distance, elevation gain/min/max (when present), and waypoint count.
- **Area Overlay Tiles**: Loads nearby OpenStreetMap places as fixed `0.25°` grid cells from the Supabase `map-cells` Edge Function, caches whole cells in IndexedDB, and filters overlay categories on the client. Direct Overpass is kept as a silent fallback if the function is unreachable. Interactive toggle tiles + a searchable **Everything in the Area** guide cover:
  1. **Camp sites**
  2. **Hiking trails** (including trail polylines & trailheads)
  3. **Fuel stops**
  4. **Food stops**
  5. **Emergency services**
  6. **Must-see sites**
  7. **OHV & Off-Road**, **Ham & NOAA radio**, and **Club Events**

Camp sites stay in the Camp sites overlay. Campgrounds, dispersed / backcountry camps, and RV parks use different map icons. OHV parks, off-road trails, and a small sourced list of Jeep Badge of Honor trails stay in the OHV overlay and also use distinct icons.
- **Existing Login System Preserved**: Keeps the existing Supabase authentication (`js/config.js`, `js/auth.js`, `js/account.js`, `css/account.css`) intact so existing accounts sign in and manage profiles seamlessly.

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
- `.github/workflows/outdoor-places-refresh.yml` — refresh every three days; live rows change only after a successful import

Named peaks are capped at 12 per 0.25° cell and named trail lines at 25 per cell so the database stays inside the free-tier size limit.

## Local testing
Serve the repo root with any static HTTP server:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080/`.
