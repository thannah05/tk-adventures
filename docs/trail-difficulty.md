# Off-road trail difficulty

TK Adventure Co. shows a **1–10 estimate** on in-scope off-road trails, plus community ratings from signed-in users. The estimate is labeled **Est. N/10** in the trail popup. It is a baseline from available data, not a promise about current conditions.

## What is in scope

The site already treats these as off-road trails:

- `data/ohv-parks.json` entries that `classifyOhvKind` marks as trails (272 of 824 catalog rows).
- Live `outdoor_places` / OSM OHV rows classified as trails or OHV trailheads (25 of 253 live OHV rows at the 2026-12-29 import).
- The sourced Jeep Badge of Honor list in `data/boh-trails.json` (9 trails).
- Master-added custom places with kind `ohv_trail` or `boh`.

A trail is **in scope** when it is one of those trails and it is **not** inside a dedicated OHV park.

In-park rules:

- Dedicated parks are catalog kinds `Motocross Park`, `ATV / UTV Park`, `Off-Road Park`, and `SVRA`, plus names that say OHV / ORV / off-road / motocross park, plus OSM `leisure=offroad_park`.
- A trail pin within **1.25 miles** of a dedicated park point is treated as in-park. Catalog data has no park polygons, so this radius is the stand-in.
- Generic catalog rows such as `OHV Area` or `BLM / USFS OHV` are public riding areas, not enclosed parks. Nearby public-land trails stay in scope.
- Hidden Falls Adventure Park is the exception for this trial. Its named trails are rated even though they sit inside the park.

In-park trails outside that exception show **Not rated**. Park pins themselves do not get a trail rating.

### Current counts

| Set | Count | In scope |
| --- | ---: | --- |
| Catalog trails (`classifyOhvKind` = trail) | 272 | 270 after dropping 2 pins within 1.25 mi of a dedicated park (`Elbe Hills ORV Park Trailhead`, and an `ORV Trail System` pin near `Motocross Track`) |
| Live outdoor OHV trails / trailheads | 25 | those whose coordinates are not inside a dedicated park radius |
| Badge of Honor trails | 9 | 9, all public-land routes in the sourced list |
| Hidden Falls official named trails | 38 | 38, trial exception |
| Hidden Falls OSM-only named tracks | 7 | shown on the map; official rating unknown |

The live outdoor count can change on the next OSM import. The popup decides scope from the place in front of the user, using the same rules.

## Baseline estimate

The score starts at **3** for a public-land trail with no harder tag, then adds:

| Signal | Adjustment |
| --- | --- |
| Jeep Badge of Honor published range | Use the **top** of the published range. Imogene Pass and Black Bear Pass are published 4–6, so the estimate is 6. |
| Hidden Falls official diamonds | 1→2, 2→4, 3→6, 4→8, 5→10 |
| OSM `4wd_only=yes` or 4x4 in the name | +2 |
| OSM `tracktype` grade2 / 3 / 4 / 5 | +1 / +2 / +3 / +4 |
| OSM `smoothness` bad / horrible | +1 / +2 |
| Rocky, mud, or sand `surface` | +1 |
| `sac_scale` mountain / demanding / alpine | +1 / +2 / +3 |
| `mtb:scale` or `difficulty` | +1 to +3 |
| Name or notes mention pass, gulch, rim, slickrock, or ledge | +2 |
| Notes mention rock crawl, shelf road, or extreme | +2 |

The result is clamped to 1–10.

Live outdoor places currently store only a short OSM tag list (`surface`, `sac_scale`, and similar). `4wd_only`, `tracktype`, `smoothness`, `mtb:scale`, and `difficulty` are added to the importer keep-list for the next refresh. Until that refresh, catalog trails mostly use name, operator, kind, and published Badge of Honor ranges.

Hidden Falls official ratings are the diamond counts on the park’s [Full Size Trail Map PDF](https://www.hiddenfallsadventurepark.com/_files/ugd/ed99b8_1c6812d552fb42f3a9477a29bf3ecaee.pdf). The park website says some ratings no longer match current conditions after flooding, and Wet & Wild is temporarily closed. Where OpenStreetMap name tags disagree with the official map, the official map wins and the CSV notes the disagreement.

## Park ratings and restrooms

Signed-in users can also rate an OHV / off-road park overall from 1 to 10. A vehicle is optional for a park rating. The same one-row-per-user rule, RLS, and shared 30-writes-per-day limit apply.

Parks can also get a restroom rating from 1 to 10, or **N/A / no facilities**. The popup and the park list card show a small toilet badge with the average above the icon. The badge stays hidden until at least one numeric restroom rating exists. N/A votes do not change that average.

Any normal signed-in account can submit trail, park, and restroom ratings, including the confirmed test account `krysoverland@tkadventures.test`. The policies check `auth.uid()` only.

## Community ratings

Signed-in users can save one rating per trail, edit it later, and attach a date driven plus an optional note of up to 280 characters. A saved vehicle is required: year, make, model, lift height, tire size, front and rear lockers, skid plates or sliders, winch, and optional other mods.

The popup shows the estimate, the community average, the rating count, and **Rate this trail**. A signed-out click opens sign-in.

Database rules in `supabase/trail_ratings.sql`:

- Users read and write only their own trail ratings, park ratings, restroom ratings, and vehicles.
- The public sees only an aggregate average and count.
- 30 rating writes per user per rolling 24 hours.
- Master can list ratings and hide or restore them.

Apply that SQL file before merge. This change does not apply it to the live database.

## Planned vehicle-adjusted ratings

Raw ratings stay stored as submitted. Each vehicle and each rating snapshot stores `capability_tier` (`stock`, `mild`, `moderate`, `built`) and `capability_score` (0–100) from lift, tire diameter, lockers, skids, and winch.

A later reviewer job can:

1. Read raw ratings and the snapshotted vehicle class.
2. Shift a rating toward a common baseline. A stock crossover that calls a trail an 8 is not the same observation as a built Jeep that calls the same trail a 5.
3. Write class averages into `trail_rating_adjusted` (`trail_key`, `vehicle_class`, `adjusted_avg`, `rating_count`).
4. Let the popup show a real-world rating for the viewer’s vehicle class, while still showing the raw community average.

That job is not built yet. The empty `trail_rating_adjusted` table is the landing place for it.
