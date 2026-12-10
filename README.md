# TK Adventure Co. (beta)

A static, in-browser outdoors trip planner with an off-road core. The public homepage is at the site root; the planner lives at `planner.html`. Search a city or landmark, paste coordinates, or drop a pin on the map. Ouray, Colorado; Moab, Utah; Palo Duro Canyon (near Amarillo and Canyon, Texas); and Hot Springs, Arkansas use researched public listings checked on December 4, 2026. Other destinations load nearby places from OpenStreetMap, with Wikipedia or Wikidata as a fallback for parks, lakes, and named outdoor places when a list would otherwise be empty. Listings are a starting point, not recommendations, and routes are not for navigation.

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

Then open http://localhost:8000/ for the homepage, or http://localhost:8000/planner.html for the trip planner. (Opening the HTML files straight from disk mostly works too, but a local server is more reliable for maps, geocoding, and weather.)

## Put it on GitHub Pages

1. Create a new repository on GitHub and upload these files (or push this repo). `index.html` (the homepage) must be at the top level of the repository. The planner is `planner.html`.
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, then **Save**.
4. After a minute your site is at `https://<your-username>.github.io/<repository-name>/`.

All paths in the site are relative, so it works under that sub-path without changes. The 404 page uses `/tk-adventures/` roots, which match this project’s GitHub Pages URL.

## Project layout

```
index.html           marketing homepage (About, Contact, sponsored slots, destination cards)
planner.html         trip planner (previous site root). Old hashes and ?dest= links on / still redirect here
404.html             simple not-found page for GitHub Pages
css/style.css        planner styles and shared palette
css/home.css         homepage layout
js/home.js           homepage helpers (open the account panel from CTAs)
js/data.js           shared activity list and a mutable catalog
js/data-ouray.js     curated Ouray, CO listings
js/data-moab.js      curated Moab, UT listings
js/data-paloduro.js  curated Palo Duro Canyon / Amarillo listings
js/data-hotsprings.js  curated Hot Springs, AR listings
js/radius.js           50-mile search and 75-mile current-location radiuses
js/packs.js          pack registry and destination matching
js/config.js         optional GOOGLE_MAPS_KEY and Supabase URL / anon key (leave empty by default)
js/auth.js           Supabase sign-in wrapper (loads supabase-js only when keys are set)
js/account.js        account panel: profile, rig, preferences, saved itineraries
css/account.css      account panel styles
supabase/            schema.sql, seed_test_users.sql, apply.sh
js/dest.js           coordinate parser and Nominatim search / reverse geocode
js/wiki.js           Wikipedia and Wikidata fallback for parks, lakes, and named places
js/overpass.js       live OpenStreetMap lookup for other destinations (small per-section queries, several global mirrors)
js/ratings.js        optional Google Places (New) restaurant lookup
js/trails-geo.js     simplified OpenStreetMap geometry for Ouray Badge of Honor trails
js/gpx.js            GPX 1.1 builder
js/weather.js        National Weather Service fetch shared by the outlook and current card
js/app.js            app logic, map, selections, itinerary and comments
assets/              logo and wordmark, favicon, apple-touch icon, Open Graph image, header photos
vendor/              Leaflet 1.9.4 and JSZip 3.10.1 (bundled, no CDN needed)
```

The homepage header uses Tyler Hannah's Jeep photo under a dark shade, with the white TK Adventure Co. line-art logo (`assets/tk-adventure-co-logo-white-*.webp`) centered across it. Every page's top bar uses the compact white wordmark (`assets/tk-adventure-co-wordmark-white.png`). The favicon and app icon are a crop of the brush "TK" letters, and `assets/og-tk-adventure-co.jpg` is the social preview image.

Restaurant records include a hidden `featured` flag reserved for a future paid-placement model. The homepage has clearly labeled **Sponsored** placeholder slots; they do not name real brands.


## Setting up accounts (Supabase)

Accounts are optional. With `SUPABASE_URL` and `SUPABASE_ANON_KEY` empty in `js/config.js` (the default), the site shows no account button and loads no Supabase code. Fill them in and a **Log in** button appears in the header. Signed-in people get an account panel with a profile picture, display name, rig profile (make, model, year, lift, tire size, winch, lockers, skids, notes), activity preferences (off-road, overland, hiking, camping) and saved itineraries (save the current destination and selected stops, then load, rename or delete them).

> **TEST-ONLY PASSWORD.** The seeded test accounts all share the password `password1`. That is a shared, guessable, publicly documented password. **Change it or delete the accounts before real users join.** Delete them with `delete from auth.users where email like '%@tkadventures.test';` (their profile, rig, preferences and itineraries go with them), or set a new password for each in the Supabase dashboard (Authentication > Users).

### 1. Create the Supabase project (about 5 minutes, free plan is fine)

1. Sign up at [supabase.com](https://supabase.com) and click **New project**.
2. Name it `tk-adventures`, pick the region closest to you, and set a **database password**. Save that password somewhere safe. Supabase will not show it again.
3. Wait about two minutes for the project to finish starting.
4. Go to **Project Settings > API** and copy two values:
   - **Project URL**, like `https://abcdxyz.supabase.co`
   - **anon public** key (labelled *Publishable* on newer projects). This key is designed to be public.
5. Note the **project ref**: the `abcdxyz` part of the URL (also under Project Settings > General).
6. Open **Connect > Session pooler** and note the host, like `aws-1-us-east-2.pooler.supabase.com`.

Do **not** use the `service_role` key anywhere in this site, and never commit the database password.

### 2. Put the keys in `js/config.js`

```js
var SUPABASE_URL = "https://abcdxyz.supabase.co";
var SUPABASE_ANON_KEY = "your anon / publishable key";
```

Commit and push; GitHub Pages redeploys in a minute or so.

### 3. Create the tables, storage bucket and test users

```bash
export SUPABASE_DB_PASSWORD='your database password'
./supabase/apply.sh <project-ref> [pooler-host]
# example: ./supabase/apply.sh abcdxyz aws-1-us-east-2.pooler.supabase.com
```

`apply.sh` runs `supabase/schema.sql` then `supabase/seed_test_users.sql` with `psql` through the Supabase **session pooler** (port 5432, IPv4 friendly), so it works from IPv4-only networks. Supabase says the pooler host cannot be built from a region, so pass it as the second argument (or `SUPABASE_POOLER_HOST`). If you leave it out, the script probes the known pooler hosts until one accepts your project. Set `SKIP_SEED=1` to apply only the schema. Both files are idempotent, so you can run them again safely. You can also paste them into the Supabase **SQL Editor** instead.

What the files do:

- `supabase/schema.sql` creates `profiles`, `rigs`, `preferences` and `itineraries`, turns on row level security (every policy limits a user to their own rows, and signed-out visitors get no table access), and creates a private `avatars` storage bucket (2 MB limit, JPG/PNG/WebP, files at `{user_id}/...`) with owner-only policies.
- `supabase/seed_test_users.sql` creates the four test users directly in `auth.users` and `auth.identities` (bcrypt password, email pre-confirmed) plus their profile rows.

### 4. Sign in

Use the username or the email, either works (case and spaces are ignored; a username maps to `<letters and digits>@tkadventures.test`):

| Person | Username | Email |
| --- | --- | --- |
| Kim Ugh | `Kim Ugh` or `kimugh` | kimugh@tkadventures.test |
| Krys Overland | `Krys Overland` or `krysoverland` | krysoverland@tkadventures.test |
| Brian Guitar | `Brian Guitar` or `brianguitar` | brianguitar@tkadventures.test |
| Tyler Jeep | `Tyler Jeep` or `tylerjeep` | tylerjeep@tkadventures.test |
| Darin B | `Darin B` or `darinb` | darinb@tkadventures.test |
| Keila B | `Keila B` or `keilab` | keilab@tkadventures.test |

Password for all of them: `password1` (test only, see the warning above). There is no public sign-up form yet; add real people in **Authentication > Users** (or build sign-up once the test round is done). If you later turn on **Confirm email** and want real addresses, replace the synthetic `@tkadventures.test` emails first.

## Club logins (Supabase)

A login is personal, and a person can also hold a role in a club. A club **president** or **sponsor** plans and schedules that club's activities from the account portal (Log in, then **Your clubs**). Published activities appear at the top of `clubs.html`; the verified clubs list stays below them. Members can see their clubs and upcoming activities but cannot plan anything. The president can also add members by username and make someone a sponsor.

- `supabase/clubs.sql` creates `clubs`, `club_members` (roles president, sponsor, member) and `club_activities` (title, date, start time, meeting point, destination, trail, difficulty, description, published or draft), with RLS: published activities are public, drafts and all writes are limited to that club's officers, and membership changes go through president-only functions. Run it after `schema.sql` (it is idempotent).
- `supabase/seed_sample_club.sql` creates one **TEST-ONLY sample club**, "TK Test Jeep Club", with sample activities clearly marked as sample data: Tyler Jeep is president, Darin B is sponsor, Kim Ugh is a member. Delete it before real clubs go live: `delete from public.clubs where is_sample;`.
- New real clubs are created by the site owner in SQL (insert into `clubs`, then `club_members` for the president), so every club can be verified first. There is no public "create a club" form yet.
- Files: `js/club-manage.js` (account portal section), `js/club-live.js` (clubs page list), styles in `css/account.css` and `css/activity.css`.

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

## Club events, trail guide, camping, GPX import

- `js/data-clubs.js` – verified off-road clubs and organizers with dated events (each with a source link). Items we could not verify are listed in `dropped` and not shown.
- `js/data-trails.js`, `js/trail-geo.js` – Trail Selection Guide data and OpenStreetMap geometry (ODbL). Trails with only partial or point data are labeled that way.
- `js/data-camps.js` – researched campgrounds and dispersed areas (Ouray, Silverton, Lake City). Unstated amenities show as "unknown".
- `js/ext-core.js` – `TT_EXT` hub; `clubs.js`, `guide.js`, `camps.js`, `import.js` register on it.
- `import.js` parses an uploaded GPX in the browser (no onX connection) and looks up fuel, trailheads and campgrounds near the track via Overpass.
- `samples/alpine-loop-sample.gpx` – OSM-derived sample track, not an onX export.

## Club pages (Supabase)

Every club has a public page at `club.html?id=<club id>` (linked from the Clubs page directory and from each club activity card).

- **Anyone (signed out)** sees the club's details, its officers (display name and role only), member count, upcoming published activities, and past ones collapsed.
- **Any signed-in user** can start a club: log in, open the account menu (or press **Start a club** on `clubs.html`), fill in name, home area, vehicle focus, description and optional website/contact. They become the club's president.
- **Presidents and sponsors** can edit the club's details and plan, edit and delete activities (published or draft).
- **Presidents** can add members by username or email, change anyone's role (president, sponsor, member), remove members, and delete the club (the TK Test Jeep Club sample cannot be deleted from the site).
- **Members** can leave. A club always keeps at least one president: the last president cannot leave, be demoted or be removed until someone else is made president.

Everything above is enforced in the database, not just hidden in the page. To install on a Supabase project, run these in order (each is safe to re-run): `schema.sql`, `seed_test_users.sql`, `clubs.sql`, `club_pages.sql`, `seed_sample_club.sql`. `club_pages.sql` adds the `club_create`, `club_add_member`, `club_set_role`, `club_remove_member`, `club_leave`, `club_officers` and `club_member_count` functions and lets officers edit only the safe club columns. Looking people up by username or email happens inside `security definer` functions, so the `profiles` table is never exposed.


## Club join and notifications

Any signed-in user can join a club as a **member** (they cannot make themselves a sponsor or president). Use **Join club** on a club page, or the **My clubs** list in the account menu. Joining is enforced by the `club_join` function in `supabase/club_join_notify.sql`. Officers can still add, promote, and remove members the existing way, and any member can leave.

When a club president or sponsor **publishes** an activity (or changes the date or meeting place of a published one), every other member of that club gets an in-site notification. A bell appears in the header when you are signed in, with an unread count, links to the club page, and Mark read / Mark all read. Each person can only see and mark their own notifications (row level security). Email notifications are not sent yet (the site has no domain email); there is a hook comment in `tk_notify_club_activity()` for adding them later.

The club directory on `clubs.html` is a collapsible, scrollable list with a name-or-area filter. It starts open on desktop and collapsed on a phone.

## Overland safety, weather radio and repeaters

- **Hiking** now lives on the Overland page (hiking trails, trailheads, researched hikes). `hiking.html` redirects to `overland.html` and keeps `?q=&r=`. A saved planner interest of `hiking` is mapped to `overland` under the same `trailtrip.interests.v1` key.
- **Activities:** activity pages with several categories (Off-road, Overland) and the planner show one combined Activities card with the two closest per category and Show all / Show more.
- **Safety page** (`safety.html`, `js/page-safety.js`): hospitals and ERs, police and sheriff, fire and ranger stations, and nearest towns from OpenStreetMap, plus NOAA Weather Radio, ham and GMRS repeaters, and 911 and cell-coverage notes. For Overland trips it replaces the planner's Activities step.
- **Radio data** (`js/radio.js`, `data/radio/`): NOAA Weather Radio transmitters from the NWS station listing (public domain) and repeaters from Hearham.com's free public API. 100 mi radius, widened to 200 mi when few are closer, closest first, capped (6 weather radio, 25 ham, 10 GMRS). RepeaterBook is not used: since March 2026 its API needs an approved token and its terms forbid bulk copies and redistribution.
- **Monthly refresh:** `.github/workflows/radio-refresh.yml` runs `tools/fetch-radio.py` on the 3rd of each month (and on demand) and commits `data/radio/` only when it changed, with a change summary in the commit message.
