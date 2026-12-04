# TK Adventures (beta)

A static, in-browser trip planner for a sample off-road trip to **Ouray, Colorado**. There is no backend. Names, ratings, comments, and coordinates are sample data, not recommendations.

Live site: [https://thannah05.github.io/tk-adventures/](https://thannah05.github.io/tk-adventures/)

## What it does

- **Trip controls:** destination (Ouray only in this beta), activity toggles, trip length (weekend, week, or year), and trip mode.
- **Selectable stops:** tap the + on restaurants, breweries, stays, trails, activities, and Overland stops. A sticky bar keeps the selection, then **Add to trip** places those stops on the Activities itinerary. The same order is used for GPX waypoints. Selections are saved in this browser only.
- **Ouray trails map:** Leaflet map of the five headline Badge of Honor trails as colored lines, with start and end markers, popups, and a list that zooms to a trail. Approximate geometry is simplified from OpenStreetMap roads.
- **Weather:** a 7-day National Weather Service outlook is always visible, with a Current Weather accordion underneath (latest observation, or the hourly forecast if the observation is missing).
- **Results cards:** restaurants, breweries, lodging matched to your activities, a day-by-day plan, trails with a comments panel, and an Overland quick-stops card in Overland mode.
- **GPX export:** GPX 1.1 files built in the browser. Choose one multi-day file or one file per day (separate downloads or a ZIP), and Trails and Crawling or Overland mode.

> Safety: sample routes are approximate and **not for navigation**.

## Run it locally

Any static file server works. For example:

```
python3 -m http.server 8000
```

Then open http://localhost:8000/. (Opening `index.html` straight from disk mostly works too, but a local server is more reliable for maps and weather.)

## Put it on GitHub Pages

1. Create a new repository on GitHub and upload these files (or push this repo). `index.html` must be at the top level of the repository.
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, then **Save**.
4. After a minute your site is at `https://<your-username>.github.io/<repository-name>/`.

All paths in the site are relative, so it works under that sub-path without changes. The 404 page uses `/tk-adventures/` roots, which match this project’s GitHub Pages URL.

## Project layout

```
index.html        page markup
404.html          simple not-found page for GitHub Pages
css/style.css     styles
js/data.js        sample data (trails, lodging, restaurants, comments, quick stops)
js/trails-geo.js  simplified OpenStreetMap geometry for the five headline trails
js/gpx.js         GPX 1.1 builder
js/weather.js     National Weather Service fetch shared by the outlook and current card
js/app.js         app logic, map, selections, itinerary and comments
assets/           logo, favicon, apple-touch icon, Open Graph image, Engineer Pass header photos
vendor/           Leaflet 1.9.4 and JSZip 3.10.1 (bundled, no CDN needed)
```

The header uses a photograph of Engineer Pass behind the circular TK Adventures badge. White corners outside the logo circle are transparent so it sits cleanly on the photo.

## Credits and licenses

- Header photograph: [American Flag and Engineer Mountain at Engineer Pass](https://commons.wikimedia.org/wiki/File:Engineer_Mountain,_Pass.jpg) by Larry Lamsa, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Cropped and resized from the original.
- Trail lines and map data: (c) [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).
- Map tiles: OpenStreetMap; [OpenTopoMap](https://opentopomap.org) (CC BY-SA). Please follow the tile usage policies if you put this on a busy site.
- Weather: [National Weather Service](https://www.weather.gov/) public API.
- [Leaflet](https://leafletjs.com/) (BSD-2-Clause) and JSZip (MIT or GPLv3) are bundled under `vendor/`.
