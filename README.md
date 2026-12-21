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
- **Existing Login System Preserved**: Keeps the existing Supabase authentication (`js/config.js`, `js/auth.js`, `js/account.js`, `css/account.css`) intact so existing accounts sign in and manage profiles seamlessly.

## Map cell cache (Supabase)
The live map reads OSM places from `POST /functions/v1/map-cells` on the TKA project. Source files:
- `supabase/map_cells.sql` — `public.map_cells` table, RLS, and hit-counter RPC
- `supabase/functions/map-cells/index.ts` — Edge Function (`verify_jwt: false`)

The browser stores whole cells (`"x:y"`) in IndexedDB and never persists cells marked `retry`.

## Local testing
Serve the repo root with any static HTTP server:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080/`.
