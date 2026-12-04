# TK Adventures (beta)

An off-road trip planner for **Ouray, Colorado**. This is a static website: plain HTML, CSS and JavaScript, with no build step and no backend. **All data is sample data.**

## What it does

- **Destination:** prefilled with "Ouray, CO". Any other place shows a friendly "beta: sample data for Ouray only" note.
- **Activity toggles:** Off-road trails, Hiking, Fishing, Scenic drives, Photography. Results update live.
- **Trip length:** Weekend, Week or Year changes the number of days and stops in the plan.
- **Badge of Honor map:** a real Leaflet map (OpenStreetMap, with OpenTopoMap as an option). Gold check pins are earned badges, outlined pins are not yet earned. The five headline trails are Poughkeepsie Gulch, Black Bear Pass, Engineer Pass, Cinnamon Pass and Imogene Pass.
- **Result cards:** Restaurants (top 5), Breweries, Stay (re-ranked by your toggles), Activities (day-by-day plan) and Trails & Badges. Each of these, plus Overland quick stops when that mode is on, is behind an expandable header with a short summary and a chevron.
- **Trail pages and comments:** click a trail card or map pin to open a detail panel with comments. Comments have a name, text, date and an optional skill level (Newbie, Novice, Intermediate, Experienced) you can filter by. Seeded comments are marked *Sample*. New comments are saved in your browser's `localStorage`, so they stay **on this device only**.
- **Overland mode:** adds a layer of quick stops (fuel, water, food, air-up, trash) and dispersed camping spots, on the map and in a card.
- **GPX export:** real GPX 1.1 files built in the browser. Choose one multi-day file or one file per day (as separate downloads or a ZIP), and Trails and Crawling or Overland mode.

> Safety: sample routes are approximate and **not for navigation**.

## Run it locally

Any static file server works. For example:

```
python3 -m http.server 8000
```

Then open http://localhost:8000/. (Opening `index.html` straight from disk mostly works too, but a local server is more reliable.)

## Put it on GitHub Pages

1. Create a new repository on GitHub and upload these files (or push this repo). `index.html` must be at the top level of the repository.
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, then **Save**.
4. After a minute your site is at `https://<your-username>.github.io/<repository-name>/`.

All paths in the site are relative, so it works under that sub-path without changes.

## Project layout

```
index.html        page markup
css/style.css     styles
js/data.js        sample data (trails, lodging, restaurants, comments, quick stops)
js/gpx.js         GPX 1.1 builder
js/app.js         app logic, Leaflet map, trail panels and comments
assets/           logo, favicon, apple-touch icon and Open Graph image
vendor/           Leaflet 1.9.4 and JSZip 3.10.1 (bundled, no CDN needed)
```

The header uses the circular TK Adventures badge on its own (the logo already includes the name). White corners outside the circle are transparent so it sits cleanly on the dark header.

## Credits and licenses

- Map tiles: (c) OpenStreetMap contributors; OpenTopoMap (CC-BY-SA). Please follow the tile usage policies if you put this on a busy site.
- Leaflet (BSD-2-Clause) and JSZip (MIT or GPLv3) are bundled under `vendor/`.
