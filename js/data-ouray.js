/* Curated Ouray, CO pack. Every listing was checked against public sources on December 4, 2026.
   No invented businesses. Comments are not seeded.
   featured: reserved for a future paid-placement model. Do not surface sponsored UI until that program exists. */
window.TT_PACK_OURAY = (function () {
  var CHECKED = "December 4, 2026";
  var RESTAURANTS = [
    { id: "or-smokehouse", name: "The Smokehouse at Ouray Riverside Resort", kind: "American", note: "1700 Main St, Ouray", lat: 38.0365, lon: -107.6712, rating: 4.8, ratingCount: 1708, ratingSource: "Google", ratingChecked: CHECKED, url: "https://www.ourayriversideinn.com/", featured: false },
    { id: "or-brickhouse", name: "Brickhouse 737", kind: "American", note: "737 Main St, Ouray", lat: 38.02467, lon: -107.67102, rating: 4.7, ratingCount: 1123, ratingSource: "Google", ratingChecked: CHECKED, url: "https://brickhouse737.com/", featured: false },
    { id: "or-maggies", name: "Maggie's Kitchen", kind: "Burgers", note: "705 Main St, Ouray", lat: 38.02423, lon: -107.67127, rating: 4.6, ratingCount: 1488, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "or-mimexico", name: "Mi Mexico Family Mexican Restaurant", kind: "Mexican", note: "118 7th Ave, Ouray", lat: 38.0239, lon: -107.6726, rating: 4.5, ratingCount: 931, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "or-taste", name: "Taste Ouray", kind: "American", note: "636 Main St, Ouray", lat: 38.0234, lon: -107.6715, rating: 4.5, ratingCount: 89, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "or-western", name: "The Western Saloon & Grill", kind: "American", note: "210 7th Ave, Ouray", lat: 38.0233, lon: -107.6731, rating: 4.4, ratingCount: 118, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "or-outlaw", name: "Outlaw Restaurant", kind: "Steakhouse", note: "610 Main St, Ouray", lat: 38.02306, lon: -107.67170, rating: 4.3, ratingCount: 1214, ratingSource: "Google", ratingChecked: CHECKED, url: "https://outlawrestaurant.com/", featured: false },
    { id: "or-thai", name: "Thai Chili Restaurant", kind: "Thai", note: "740 Main St, Ouray", lat: 38.0248, lon: -107.6710, rating: 4.2, ratingCount: 1000, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "or-goldbelt", name: "Gold Belt Bar & Grill", kind: "Bar & grill", note: "800 Main St, Ouray", lat: 38.0253, lon: -107.6712, rating: 4.0, ratingCount: 2307, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false }
  ];
  var BREWERIES = [
    { id: "ob-telluride", name: "Telluride Brewing Company", town: "Telluride", note: "156 Society Dr, Telluride", lat: 37.9318, lon: -107.8514, rating: 4.7, ratingCount: 235, ratingSource: "Google", ratingChecked: CHECKED, url: "https://www.telluridebrewingco.com/" },
    { id: "ob-ouray", name: "Ouray Brewery", town: "Ouray", note: "607 Main St, Ouray", lat: 38.02294, lon: -107.67125, rating: 4.4, ratingCount: 1625, ratingSource: "Google", ratingChecked: CHECKED, url: "https://www.ouraybrewery.com/" },
    { id: "ob-coloradoboy", name: "Colorado Boy Pub & Brewery", town: "Ridgway", note: "602 Clinton St, Ridgway", lat: 38.1524, lon: -107.7590, rating: 4.4, ratingCount: 314, ratingSource: "Google", ratingChecked: CHECKED, url: "https://coloradoboy.com/" },
    { id: "ob-smuggler", name: "Smuggler Union Restaurant & Brewery", town: "Telluride", note: "225 S Pine St, Telluride", lat: 37.9370, lon: -107.8118, rating: 4.3, ratingCount: 1439, ratingSource: "Google", ratingChecked: CHECKED, url: "https://www.smugglerunion.com/" },
    { id: "ob-house", name: "Ouray House Brewery", town: "Ouray", note: "703 Main St, Ouray", lat: 38.02423, lon: -107.67127, rating: 3.8, ratingCount: 117, ratingSource: "Google", ratingChecked: CHECKED, url: "" }
  ];
  var LODGING = [
    { id: "ol-box", name: "Box Canyon Lodge & Hot Springs", area: "Ouray", price: "", tags: ["Hot springs", "Historic lodge"], w: { offroad: 2, hiking: 4, fishing: 1, scenic: 3, photo: 3 }, ext: false, lat: 38.0198, lon: -107.6749, url: "https://boxcanyonouray.com/", source: "Visit Ouray / boxcanyonouray.com", sourceUrl: "https://www.visitouray.com/lodging-in-town" },
    { id: "ol-twin", name: "Twin Peaks Lodge & Hot Springs", area: "Ouray", price: "", tags: ["Hot springs", "Walk to downtown"], w: { offroad: 2, hiking: 3, fishing: 1, scenic: 3, photo: 2 }, ext: false, lat: 38.0245, lon: -107.6744, url: "https://twinpeakslodging.com/", source: "Visit Ouray / twinpeakslodging.com", sourceUrl: "https://www.visitouray.com/lodging-in-town" },
    { id: "ol-beaumont", name: "Beaumont Hotel & Spa", area: "Ouray", price: "", tags: ["Historic hotel", "Downtown"], w: { offroad: 1, hiking: 3, fishing: 1, scenic: 3, photo: 3 }, ext: false, lat: 38.0222, lon: -107.6717, url: "https://beaumonthotel.com/", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/lodging-in-town" },
    { id: "ol-riverside", name: "Ouray Riverside Resort", area: "Ouray", price: "", tags: ["RV sites", "Cabins", "River"], w: { offroad: 3, hiking: 2, fishing: 3, scenic: 2, photo: 1 }, ext: true, lat: 38.0365, lon: -107.6712, url: "https://www.ourayriversideinn.com/", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/lodging-in-town" },
    { id: "ol-4j", name: "4J+1+1 RV Park & Campground", area: "Ouray", price: "", tags: ["RV park", "Tent sites"], w: { offroad: 3, hiking: 2, fishing: 1, scenic: 2, photo: 1 }, ext: true, lat: 38.0256, lon: -107.6758, url: "https://www.4jrvpark.com/", source: "Visit Ouray / 4jrvpark.com", sourceUrl: "https://www.visitouray.com/lodging-in-town" },
    { id: "ol-timber", name: "Timber Ridge Lodge", area: "Ouray", price: "", tags: ["Riverwalk", "Walk to town"], w: { offroad: 2, hiking: 3, fishing: 2, scenic: 2, photo: 2 }, ext: false, lat: 38.0334, lon: -107.6714, url: "", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/lodging-in-town" }
  ];
  /* Badge of Honor is a real Jeep program label on these five Ouray-area trails only. */
  var TRAILS = [
    { id: "poughkeepsie", headline: true, name: "Poughkeepsie Gulch", lat: 37.9297, lon: -107.6219, elev: "12,200 ft", diff: "Expert", season: "Jul to Sep", badge: "Jeep Badge of Honor", noCell: true, note: "Steep ledges and a tight gulch", blurb: "A narrow, rocky gulch with ledges and tight turns. Visit Ouray and local outfitters treat this as an expert route; many rental contracts prohibit it.", months: [7, 9], act: "offroad", source: "Visit Ouray / FunTreks", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "blackbear", headline: true, name: "Black Bear Pass", lat: 37.8992, lon: -107.7430, elev: "12,840 ft", diff: "Expert", season: "Jul to Sep", badge: "Jeep Badge of Honor", noCell: true, note: "Shelf road, downhill one-way on the Telluride side", blurb: "USFS Black Bear Pass Road #648. The Telluride descent through the Steps is one-way downhill and recommended only for high-clearance, short-wheelbase 4WD.", months: [7, 9], act: "offroad", source: "USFS GMUG / Visit Ouray", sourceUrl: "https://www.fs.usda.gov/r02/gmug/recreation/black-bear-pass-road-648" },
    { id: "engineer", headline: true, name: "Engineer Pass", lat: 37.9742, lon: -107.5853, elev: "12,800 ft", diff: "Difficult", season: "Jul to Sep", badge: "Jeep Badge of Honor", noCell: true, note: "Alpine Loop, long stretches without cell service", blurb: "High-alpine Alpine Loop crossing between the Ouray/Animas Forks side and Lake City. Visit Ouray notes rocky sections on the Ouray approach.", months: [7, 9], act: "offroad", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "cinnamon", headline: true, name: "Cinnamon Pass", lat: 37.9337, lon: -107.5381, elev: "12,640 ft", diff: "Moderate", season: "Jul to Sep", badge: "Jeep Badge of Honor", noCell: true, note: "Alpine Loop via Animas Forks", blurb: "Alpine Loop crossing from Animas Forks toward Lake City. Visit Ouray rates the west side as Class 3.", months: [7, 9], act: "offroad", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "imogene", headline: true, name: "Imogene Pass", lat: 37.9315, lon: -107.7352, elev: "13,114 ft", diff: "Difficult", season: "Jul to Sep", badge: "Jeep Badge of Honor", noCell: true, note: "Ouray to Telluride via Camp Bird Road", blurb: "High mining-era pass between Ouray and Telluride. Visit Ouray rates it Class 4.5, with a rough climb from Camp Bird Road.", months: [7, 9], act: "offroad", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "corkscrew", headline: true, name: "Corkscrew Gulch", lat: 37.9266, lon: -107.6787, elev: "12,217 ft", diff: "Moderate", season: "Jun to Oct", badge: null, noCell: false, note: "Ironton Park off US 550", blurb: "Branches east of US 550 in Ironton Park, about eight miles south of Ouray, with switchbacks to a red-soil summit.", months: [6, 10], act: "offroad", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "yankee", headline: true, name: "Yankee Boy Basin", lat: 37.9732, lon: -107.7383, elev: "11,400 ft", diff: "Easy to moderate", season: "Jul to Sep", badge: null, noCell: false, note: "Camp Bird Road to Mount Sneffels", blurb: "Follow Camp Bird Road into the basin below Mount Sneffels. Visit Ouray notes the last miles can be steep and rough; mid-summer wildflowers are a draw.", months: [7, 9], act: "offroad", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "ophir", headline: true, name: "Ophir Pass", lat: 37.8503, lon: -107.7740, elev: "11,789 ft", diff: "Easy", season: "Jun to Oct", badge: null, noCell: false, note: "US 550 to Highway 145", blurb: "Visit Ouray describes this as a Class 2 pass connecting US 550 south of Ouray with Highway 145 near Ophir, including a talus shelf road.", months: [6, 10], act: "offroad", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/off-roading" },
    { id: "boxcanyon", headline: false, name: "Box Canyon Falls", lat: 38.0192, lon: -107.6786, elev: "7,800 ft", diff: "Easy", season: "Year-round", badge: null, noCell: false, note: "Short walk to a slot-canyon waterfall", blurb: "City of Ouray park at the box canyon on the south edge of town, with a short walk to the falls.", months: [1, 12], act: "hiking", source: "City of Ouray / Visit Ouray", sourceUrl: "https://www.visitouray.com/hiking" },
    { id: "perimeter", headline: false, name: "Ouray Perimeter Trail", lat: 38.0228, lon: -107.6735, elev: "7,800–9,600 ft", diff: "Moderate", season: "May to Nov", badge: null, noCell: false, note: "Loop above town, about 5.6 miles", blurb: "Ouray Trails Group describes a 5.6-mile loop with about 1,800 feet of elevation gain, often started near the visitor center on US 550.", months: [5, 11], act: "hiking", source: "Ouray Trails Group", sourceUrl: "https://ouraytrails.org/city-ouray-trails/perimeter-trail/" },
    { id: "cascade", headline: false, name: "Cascade Falls", lat: 38.0289, lon: -107.6684, elev: "7,900 ft", diff: "Easy", season: "May to Nov", badge: null, noCell: false, note: "Short walk from Cascade Falls Park", blurb: "Reached from 8th Avenue to Cascade Falls Park, then a short steep walk to the falls, per the City of Ouray.", months: [5, 11], act: "hiking", source: "City of Ouray", sourceUrl: "https://www.cityofouray.com/city_offices/city_resources/cascade_waterfalls.php" },
    { id: "bearcreek", headline: false, name: "Bear Creek Trail", lat: 38.0005, lon: -107.6865, elev: "8,500 ft", diff: "Moderate", season: "Jun to Oct", badge: null, noCell: false, note: "Trailhead about 2.5 miles south on US 550", blurb: "Visit Ouray places the trailhead about 2.4 to 2.5 miles south of town on US 550, along a historic mining-era path.", months: [6, 10], act: "hiking", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/hiking" },
    { id: "icelake", headline: false, name: "Ice Lake Trail", lat: 37.8075, lon: -107.7740, elev: "12,257 ft", diff: "Difficult", season: "Jul to Sep", badge: null, noCell: false, note: "Near Silverton, USFS Trail #505", blurb: "San Juan National Forest Ice Lake Trail, reached from Ouray via US 550 and County Road 7 / FR 585.", months: [7, 9], act: "hiking", source: "USFS San Juan National Forest", sourceUrl: "https://www.fs.usda.gov/r02/sanjuan/recreation/trails/ice-lake-trail" }
  ];
  var ITEMS = [
    { id: "h-box", act: "hiking", title: "Box Canyon Falls", desc: "Short walk to the waterfall in the box canyon on the edge of town.", lat: 38.0192, lon: -107.6786, months: [1, 12], trail: "boxcanyon", source: "Visit Ouray", url: "https://www.visitouray.com/hiking" },
    { id: "h-peri", act: "hiking", title: "Ouray Perimeter Trail", desc: "Loop above town with canyon views, about 5.6 miles.", lat: 38.0228, lon: -107.6735, months: [5, 11], trail: "perimeter", source: "Ouray Trails Group", url: "https://ouraytrails.org/city-ouray-trails/perimeter-trail/" },
    { id: "h-casc", act: "hiking", title: "Cascade Falls", desc: "Short steep walk from Cascade Falls Park at the end of 8th Avenue.", lat: 38.0289, lon: -107.6684, months: [5, 11], trail: "cascade", source: "City of Ouray", url: "https://www.cityofouray.com/city_offices/city_resources/cascade_waterfalls.php" },
    { id: "h-bear", act: "hiking", title: "Bear Creek Trail", desc: "Mining-era trail starting south of town on US 550.", lat: 38.0005, lon: -107.6865, months: [6, 10], trail: "bearcreek", source: "Visit Ouray", url: "https://www.visitouray.com/hiking" },
    { id: "h-ice", act: "hiking", title: "Ice Lake Trail", desc: "High alpine lakes west of Silverton, USFS Trail #505.", lat: 37.8075, lon: -107.7740, months: [7, 9], trail: "icelake", source: "USFS San Juan National Forest", url: "https://www.fs.usda.gov/r02/sanjuan/recreation/trails/ice-lake-trail" },
    { id: "s-mdh", act: "scenic", title: "Million Dollar Highway to Red Mountain Pass", desc: "US 550 south of Ouray, with steep drop-offs and mining-era views.", lat: 37.8986, lon: -107.7120, months: [1, 12], source: "CDOT / Visit Ouray", url: "https://www.visitouray.com/" },
    { id: "s-dallas", act: "scenic", title: "Dallas Divide overlook", desc: "Sneffels Range view from CO 62 west of Ridgway.", lat: 38.1495, lon: -107.8920, months: [1, 12], source: "CDOT / public overlook on CO 62", url: "https://www.visitouray.com/" },
    { id: "p-yankee", act: "photo", title: "Yankee Boy Basin wildflowers", desc: "High basin below Mount Sneffels, typically at peak in July.", lat: 37.9732, lon: -107.7383, months: [7, 8], trail: "yankee", source: "Visit Ouray", url: "https://www.visitouray.com/off-roading" },
    { id: "p-main", act: "photo", title: "Ouray Main Street", desc: "Historic downtown under the amphitheater of peaks, especially at golden hour.", lat: 38.0228, lon: -107.6714, months: [1, 12], source: "Visit Ouray", url: "https://www.visitouray.com/" },
    { id: "f-ridg", act: "fishing", title: "Ridgway State Park", desc: "Ridgway Reservoir and Uncompahgre River access, Colorado Parks and Wildlife.", lat: 38.2380, lon: -107.7480, months: [4, 11], source: "Colorado Parks and Wildlife", url: "https://cpw.state.co.us/state-parks/ridgway-state-park" }
  ];
  TRAILS.filter(function (t) { return t.act === "offroad"; }).forEach(function (t) {
    ITEMS.unshift({ id: "t-" + t.id, act: "offroad", title: t.name, desc: t.diff + (t.badge ? " · " + t.badge : "") + ". " + t.note, lat: t.lat, lon: t.lon, months: t.months, trail: t.id, source: t.source, url: t.sourceUrl });
  });
  var QUICKSTOPS = [
    { id: "q-f1", type: "fuel", name: "Ouray 550 Convenience (north Main / US 550)", note: "Fuel along US 550 in Ouray; confirm hours before a long loop", lat: 38.0262, lon: -107.6705 },
    { id: "q-w1", type: "water", name: "Ouray town water fill (public parks)", note: "Use posted public water in town; do not fill from creeks", lat: 38.0228, lon: -107.6714 },
    { id: "q-a1", type: "air", name: "Camp Bird Road pullout", note: "Wide gravel used to air down before Yankee Boy and Imogene", lat: 38.0100, lon: -107.7010 }
  ];
  var CAMPS = [
    { id: "c-4j", type: "camp", name: "4J+1+1 RV Park & Campground", note: "In-town RV and tent sites, seasonal", lat: 38.0256, lon: -107.6758 },
    { id: "c-riverside", type: "camp", name: "Ouray Riverside Resort RV Park", note: "Full-hookup RV sites north of town", lat: 38.0365, lon: -107.6712 }
  ];

  var OFFROAD = [
    { id: "oo-alpine", name: "Alpine Loop National Backcountry Byway", kind: "OHV / 4x4 byway", note: "BLM and USFS high-country loop between Ouray, Silverton, and Lake City. Seasonal; many segments are 4WD.", lat: 37.95, lon: -107.55, url: "https://www.visitouray.com/off-roading", source: "Visit Ouray / BLM", sourceUrl: "https://www.visitouray.com/off-roading" }
  ];
  var STATE_PARKS = [
    { id: "osp-ridgway", name: "Ridgway State Park", kind: "State park", note: "Colorado Parks and Wildlife park on Ridgway Reservoir, about 14 miles north of Ouray, at 28555 Highway 550.", lat: 38.212439, lon: -107.733944, url: "https://cpw.state.co.us/state-parks/ridgway-state-park", source: "Colorado Parks and Wildlife", sourceUrl: "https://cpw.state.co.us/state-parks/ridgway-state-park" }
  ];
  var NATIONAL_PARKS = [
    { id: "onp-uncompahgre", name: "Uncompahgre National Forest", kind: "National forest", note: "Ouray sits in the Grand Mesa, Uncompahgre and Gunnison National Forests. Confirm current road and trail status with USFS.", lat: 38.0228, lon: -107.6714, url: "https://www.fs.usda.gov/r02/gmug", source: "USFS GMUG", sourceUrl: "https://www.fs.usda.gov/r02/gmug" },
    { id: "onp-sanjuan", name: "San Juan National Forest", kind: "National forest", note: "National forest south of Ouray toward Silverton, including Ice Lake and other high-country trails.", lat: 37.8119, lon: -107.6645, url: "https://www.fs.usda.gov/r02/sanjuan", source: "USFS San Juan National Forest", sourceUrl: "https://www.fs.usda.gov/r02/sanjuan" },
    { id: "onp-blackcanyon", name: "Black Canyon of the Gunnison National Park", kind: "National park", note: "South Rim visitor area, about 37 miles north of Ouray. Entrance fee may apply.", lat: 38.5548, lon: -107.6866, url: "https://www.nps.gov/blca/", source: "NPS Black Canyon of the Gunnison", sourceUrl: "https://www.nps.gov/blca/" },
    { id: "onp-curecanti", name: "Curecanti National Recreation Area", kind: "National recreation area", note: "NPS recreation area on Blue Mesa and nearby reservoirs, about 34 miles from Ouray.", lat: 38.4524429, lon: -107.3694713, url: "https://www.nps.gov/cure/", source: "NPS Curecanti National Recreation Area", sourceUrl: "https://www.nps.gov/cure/" }
  ];
  var LAKES = [
    { id: "olk-ridgway", name: "Ridgway Reservoir", kind: "Lake / fishing", note: "Reservoir inside Ridgway State Park, with boating and fishing access through Colorado Parks and Wildlife.", lat: 38.23, lon: -107.75, url: "https://cpw.state.co.us/state-parks/ridgway-state-park", source: "Colorado Parks and Wildlife", sourceUrl: "https://cpw.state.co.us/state-parks/ridgway-state-park" },
    { id: "olk-sancristobal", name: "Lake San Cristobal", kind: "Lake / fishing", note: "Natural lake near Lake City, about 21 miles from Ouray, along the Alpine Loop approach.", lat: 37.9710396, lon: -107.2901803, url: "https://www.visitouray.com/off-roading", source: "Visit Ouray / Hinsdale County area listing", sourceUrl: "https://www.visitouray.com/off-roading" }
  ];
  var HIKING_AREAS = [
    { id: "oh-perimeter", name: "Ouray Perimeter Trail", kind: "Hiking area", note: "About 5.6 miles around town, often started near the visitor center.", lat: 38.0228, lon: -107.6735, url: "https://ouraytrails.org/city-ouray-trails/perimeter-trail/", source: "Ouray Trails Group", sourceUrl: "https://ouraytrails.org/city-ouray-trails/perimeter-trail/" },
    { id: "oh-box", name: "Box Canyon Falls Park", kind: "Hiking area", note: "City of Ouray park with a short walk to the waterfall on the south edge of town.", lat: 38.0192, lon: -107.6786, url: "https://www.visitouray.com/hiking", source: "City of Ouray / Visit Ouray", sourceUrl: "https://www.visitouray.com/hiking" },
    { id: "oh-cascade", name: "Cascade Falls Park", kind: "Hiking area", note: "Short walk from Cascade Falls Park at the east end of 8th Avenue.", lat: 38.0289, lon: -107.6684, url: "https://www.cityofouray.com/city_offices/city_resources/cascade_waterfalls.php", source: "City of Ouray", sourceUrl: "https://www.cityofouray.com/city_offices/city_resources/cascade_waterfalls.php" },
    { id: "oh-icelake", name: "Ice Lake Trail", kind: "Hiking area", note: "San Juan National Forest Trail #505 near Silverton, a steep alpine hike.", lat: 37.8075, lon: -107.7740, url: "https://www.fs.usda.gov/r02/sanjuan/recreation/trails/ice-lake-trail", source: "USFS San Juan National Forest", sourceUrl: "https://www.fs.usda.gov/r02/sanjuan/recreation/trails/ice-lake-trail" },
    { id: "oh-bearcreek", name: "Bear Creek Trail", kind: "Hiking area", note: "Trailhead about 2.5 miles south of Ouray on US 550.", lat: 38.0005, lon: -107.6865, url: "https://www.visitouray.com/hiking", source: "Visit Ouray", sourceUrl: "https://www.visitouray.com/hiking" }
  ];
  return {
    id: "ouray",
    label: "Ouray",
    name: "Ouray",
    state: "CO",
    region: "Ouray County, Colorado",
    center: { lat: 38.0228, lon: -107.6714 },
    radiusMi: 80,
    aliases: ["ouray", "ridgway", "silverton"],
    timezone: "America/Denver",
    curated: true,
    sourceLabel: "Curated public listings",
    sourceNote: "Listings for the Ouray area were checked against official and public sources on December 4, 2026. They are a starting point, not recommendations. Coordinates are approximate.",
    checked: CHECKED,
    trailsTitle: "Trails & Badges",
    badgeProgram: "Jeep Badge of Honor",
    RESTAURANTS: RESTAURANTS,
    BREWERIES: BREWERIES,
    LODGING: LODGING,
    TRAILS: TRAILS,
    HEADLINE: TRAILS.filter(function (t) { return t.headline; }),
    ITEMS: ITEMS,
    QUICKSTOPS: QUICKSTOPS,
    CAMPS: CAMPS,
    OFFROAD: OFFROAD,
    STATE_PARKS: STATE_PARKS,
    NATIONAL_PARKS: NATIONAL_PARKS,
    LAKES: LAKES,
    HIKING_AREAS: HIKING_AREAS,
    COMMENTS: {},
    trailsGeo: null
  };
})();
