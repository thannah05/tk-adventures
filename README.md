# TK Adventure Co. — GPX Area Map

A clean, fast, GPX-first web app for GitHub Pages (`https://thannah05.github.io/tk-adventures/`).

## What it does
- **Upload any `.gpx` file** (drag-and-drop anywhere on the page or click **Upload GPX**), or click **Sample GPX** to load the built-in Alpine Loop route.
- **Route display & stats**: Renders `<trk>`, `<rte>`, and `<wpt>` elements on an interactive Leaflet map (with **Street**, **Topo**, and **Satellite** basemaps) and shows distance, elevation gain/min/max (when present), and waypoint count.
- **6 Area Overlay Tiles**: Automatically fetches nearby OpenStreetMap Overpass data around the route (with multi-endpoint fallback and `sessionStorage` caching) and displays interactive toggle tiles + a searchable **Everything in the Area** guide for:
  1. **Camp sites**
  2. **Hiking trails** (including trail polylines & trailheads)
  3. **Fuel stops**
  4. **Food stops**
  5. **Emergency services**
  6. **Must-see sites**
- **Existing Login System Preserved**: Keeps the existing Supabase authentication (`js/config.js`, `js/auth.js`, `js/account.js`, `css/account.css`) intact so existing accounts sign in and manage profiles seamlessly.

## Local testing
Serve the repo root with any static HTTP server:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080/`.
