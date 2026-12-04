# TK Adventures (beta)

A static, in-browser outdoors trip planner with an off-road core. There is no backend. Search a city or landmark, paste coordinates, or drop a pin on the map. Ouray, Colorado; Moab, Utah; Palo Duro Canyon (near Amarillo and Canyon, Texas); and Hot Springs, Arkansas use researched public listings checked on December 4, 2026. Other destinations load nearby places from OpenStreetMap, with Wikipedia or Wikidata as a fallback for parks, lakes, and named outdoor places when a list would otherwise be empty. Listings are a starting point, not recommendations, and routes are not for navigation.

Live site: [https://thannah05.github.io/tk-adventures/](https://thannah05.github.io/tk-adventures/)

## What it does

- **Destination search:** type a place name (“Ouray”, “Moab Utah”, “Palo Duro Canyon”, “Hot Springs, Arkansas”), a city and state, decimal or DMS coordinates, or use **Drop a pin** and click, tap, or long-press the map. Typed searches, pins, and coordinates show places within **50 miles**. **Use my current location** (also called Reset to current location) asks the browser for your position and uses a **75-mile** radius. The last destination is remembered in this browser. A small **Ouray, CO demo** link restores the default Ouray pack.
- **Trip controls:** activity toggles, trip length (weekend, week, or year), and trip mode (Trails and Crawling or Overland).
- **Selectable stops:** tap the + on restaurants, breweries, stays, trails, off-road and ATV parks, state parks, national parks, lakes and fishing spots, hiking areas, activities, and Overland stops. A sticky bar keeps the selection, then **Add to trip** places those stops on the Activities itinerary in the same order used for GPX waypoints. Selections are saved in this browser only.
- **Trails map:** a Leaflet map of researched or OpenStreetMap trails, with coordinates, popups, and a list that zooms to a trail. Ouray includes simplified OpenStreetMap geometry for the five Jeep Badge of Honor routes. Badge labels are used only where that program is real; elsewhere the list shows difficulty and source.
- **Weather:** a 7-day National Weather Service outlook for the chosen point, with a Current Weather accordion underneath (latest observation, or the hourly forecast if the observation is missing). NWS coverage is for the United States.
- **Results cards:** restaurants (a 3.5-star-or-higher researched pool, with five shown at random and a Shuffle control; OpenStreetMap results are labeled unrated unless a Google key is configured), breweries, lodging, a day-by-day plan, trails with a comments panel, five outdoors lists (off-road and ATV parks, state parks, national parks, lakes and fishing spots, and hiking trails and areas), and Overland quick stops in Overland mode. Each card includes a “Data checked” date. Comments are stored on this device only and are not pre-seeded. If an OpenStreetMap list cannot be reached, that section shows a Retry button instead of blanking the rest of the page.
- **GPX export:** GPX 1.1 files built in the browser. Choose one multi-day file or one file per day (separate downloads or a ZIP).

> Safety: routes are approximate and **not for navigation**. Verify roads, closures, weather, and land-use rules before you go.

## Run it locally

Any static file server works. For example:

```
python3 -m http.server 8000
```

Then open http://localhost:8000/. (Opening `index.html` straight from disk mostly works too, but a local server is more reliable for maps, geocoding, and weather.)

## Put it on GitHub Pages

1. Create a new repository on GitHub and upload these files (or push this repo). `index.html` must be at the top level of the repository.
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, then **Save**.
4. After a minute your site is at `https://<your-username>.github.io/<repository-name>/`.

All paths in the site are relative, so it works under that sub-path without changes. The 404 page uses `/tk-adventures/` roots, which match this project’s GitHub Pages URL.

## Project layout

```
index.html           page markup
404.html             simple not-found page for GitHub Pages
css/style.css        styles
js/data.js           shared activity list and a mutable catalog
js/data-ouray.js     curated Ouray, CO listings
js/data-moab.js      curated Moab, UT listings
js/data-paloduro.js  curated Palo Duro Canyon / Amarillo listings
js/data-hotsprings.js  curated Hot Springs, AR listings
js/radius.js           50-mile search and 75-mile current-location radiuses
js/packs.js          pack registry and destination matching
js/config.js         optional GOOGLE_MAPS_KEY for restaurant ratings (leave empty by default)
js/dest.js           coordinate parser and Nominatim search / reverse geocode
js/wiki.js           Wikipedia and Wikidata fallback for parks, lakes, and named places
js/overpass.js       live OpenStreetMap lookup for other destinations (small per-section queries, several global mirrors)
js/ratings.js        optional Google Places (New) restaurant lookup
js/trails-geo.js     simplified OpenStreetMap geometry for Ouray Badge of Honor trails
js/gpx.js            GPX 1.1 builder
js/weather.js        National Weather Service fetch shared by the outlook and current card
js/app.js            app logic, map, selections, itinerary and comments
assets/              logo, favicon, apple-touch icon, Open Graph image, Engineer Pass header photos
vendor/              Leaflet 1.9.4 and JSZip 3.10.1 (bundled, no CDN needed)
```

The header uses a photograph of Engineer Pass behind the circular TK Adventures badge. White corners outside the logo circle are transparent so it sits cleanly on the photo.

Restaurant records include a hidden `featured` flag reserved for a future paid-placement model. The site does not show sponsored placement yet.


## Optional Google restaurant ratings

The site can show Google ratings for restaurants when you add a Maps JavaScript API key. Leave the key empty to keep using researched ratings on curated destinations, or unrated OpenStreetMap listings elsewhere. The site never invents star ratings.

1. In Google Cloud, create a project (or pick an existing one) and enable **Maps JavaScript API** and **Places API (New)**.
2. Create an API key. Restrict it to HTTP referrers, including `https://thannah05.github.io/*`. If you test on your computer, you can also add `http://localhost:8000/*`.
3. Set a daily quota of about 30 requests so an unexpected loop cannot run up a bill. The restaurant search uses `Place.searchNearby` with a rating field, which is an Enterprise SKU (Google currently includes 1,000 of these a month in the free allotment).
4. Open `js/config.js` and set `GOOGLE_MAPS_KEY` to that key, for example `GOOGLE_MAPS_KEY = "your-key-here";`. Keep the name exactly `GOOGLE_MAPS_KEY`.

The Maps JavaScript API loads only when that key is not empty. The site makes one nearby search per destination (`includedPrimaryTypes: restaurant`, `maxResultCount: 20`, and only the fields `displayName`, `rating`, `userRatingCount`, `location`, and `googleMapsURI`). Results are cached in this browser for 7 days, keyed by a rounded latitude and longitude. The list is filtered to a rating of 3.5 or higher, five places are shown at random, and Google attribution is displayed. If the request fails, the site falls back silently to the unrated OpenStreetMap list, or to the curated list when a researched pack is active.

## Credits and licenses

- Header photograph: [American Flag and Engineer Mountain at Engineer Pass](https://commons.wikimedia.org/wiki/File:Engineer_Mountain,_Pass.jpg) by Larry Lamsa, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/). Cropped and resized from the original.
- Trail lines, map data, Nominatim, and Overpass: (c) [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).
- Map tiles: OpenStreetMap; [OpenTopoMap](https://opentopomap.org) (CC BY-SA). Please follow the tile usage policies if you put this on a busy site.
- Weather: [National Weather Service](https://www.weather.gov/) public API.
- Optional restaurant ratings: [Google Maps Platform / Places API (New)](https://developers.google.com/maps/documentation/javascript/place-get-started), only when a key is set in `js/config.js`.
- Fallback place names: [Wikipedia](https://www.wikipedia.org/) and [Wikidata](https://www.wikidata.org/).
- [Leaflet](https://leafletjs.com/) (BSD-2-Clause) and JSZip (MIT or GPLv3) are bundled under `vendor/`.
