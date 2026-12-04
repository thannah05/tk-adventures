/* Curated Palo Duro Canyon / Amarillo, TX pack. Listings checked on December 4, 2026.
   featured: reserved for a future paid-placement model. Do not surface sponsored UI until that program exists. */
window.TT_PACK_PALODURO = (function () {
  var CHECKED = "December 4, 2026";
  /* Four confirmed 3.5+ restaurants in the park / Canyon area. Do not invent a fifth. */
  var RESTAURANTS = [
    { id: "pr-sadmonkey", name: "Sad Monkey Mercantile", kind: "American", note: "Just outside Palo Duro Canyon State Park", lat: 34.9840, lon: -101.7028, rating: 4.7, ratingCount: 487, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "pr-feldman", name: "Feldman's Wrong Way Diner", kind: "American", note: "Canyon, TX", lat: 34.9802, lon: -101.9180, rating: 4.6, ratingCount: 2085, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "pr-trading", name: "Palo Duro Trading Post", kind: "Cafe & store", note: "11450 Park Road 5, inside the state park", lat: 34.9847, lon: -101.7020, rating: 4.6, ratingCount: 900, ratingSource: "Google", ratingChecked: CHECKED, url: "https://tpwd.texas.gov/state-parks/palo-duro-canyon", featured: false },
    { id: "pr-joetaco", name: "Joe Taco", kind: "Mexican", note: "Canyon, TX", lat: 34.9795, lon: -101.9250, rating: 4.5, ratingCount: 1230, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false }
  ];
  /* Three confirmed breweries. Do not pad. */
  var BREWERIES = [
    { id: "pb-tascosa", name: "Old Tascosa Brewery", town: "Amarillo", note: "Amarillo, TX", lat: 35.2070, lon: -101.8313, rating: 4.8, ratingCount: 66, ratingSource: "Google", ratingChecked: CHECKED, url: "" },
    { id: "pb-pondaseta", name: "Pondaseta Brewing Co. (Canyon taproom)", town: "Canyon", note: "1001 2nd Ave, Canyon", lat: 34.982326, lon: -101.935482, rating: 4.7, ratingCount: 213, ratingSource: "Google", ratingChecked: CHECKED, url: "https://www.pondaseta.com/" },
    { id: "pb-sixcar", name: "Six Car Pub & Brewery", town: "Amarillo", note: "Amarillo, TX", lat: 35.1860, lon: -101.8440, rating: 4.4, ratingCount: 916, ratingSource: "Google", ratingChecked: CHECKED, url: "" }
  ];
  var LODGING = [
    { id: "pl-rim", name: "Palo Duro Canyon State Park cabins and glamping", area: "Inside the park", price: "", tags: ["State park", "Cabins", "Glamping"], w: { offroad: 1, hiking: 4, fishing: 1, scenic: 4, photo: 4 }, ext: true, lat: 34.9847, lon: -101.7020, url: "https://tpwd.texas.gov/state-parks/palo-duro-canyon", source: "Texas Parks and Wildlife", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pl-bw", name: "Best Western Palo Duro Canyon Inn & Suites", area: "Canyon", price: "", tags: ["Hotel"], w: { offroad: 2, hiking: 3, fishing: 1, scenic: 2, photo: 2 }, ext: false, lat: 34.9790, lon: -101.9095, url: "https://www.bestwestern.com/", source: "Best Western / public listing", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pl-hampton", name: "Hampton Inn & Suites Canyon", area: "Canyon", price: "", tags: ["Hotel"], w: { offroad: 2, hiking: 3, fishing: 1, scenic: 2, photo: 2 }, ext: false, lat: 34.9780, lon: -101.9070, url: "https://www.hilton.com/", source: "Hilton / public listing", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pl-doves", name: "Dove's Rest Cabins", area: "Near the park", price: "", tags: ["Cabins"], w: { offroad: 2, hiking: 4, fishing: 1, scenic: 4, photo: 3 }, ext: false, lat: 34.9520, lon: -101.6680, url: "", source: "Public listing, 10500 Lighthouse Trl", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" }
  ];
  var TRAILS = [
    { id: "pd-lighthouse", headline: true, name: "Lighthouse Trail", lat: 34.9508, lon: -101.6825, elev: "2,800 ft", diff: "Moderate", season: "Year-round; very hot in summer", badge: null, noCell: false, note: "2.8 miles one way to the Lighthouse formation", blurb: "The park's signature hike, 2.8 miles one way (about 5.6 miles round trip) to the Lighthouse hoodoo. Official TPWD trail.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Palo Duro Canyon State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pd-rockgarden", headline: true, name: "Rock Garden Trail", lat: 34.9580, lon: -101.6700, elev: "2,900 ft", diff: "Difficult", season: "Year-round; very hot in summer", badge: null, noCell: false, note: "2.5 miles, official park trail", blurb: "TPWD lists this 2.5-mile trail as difficult, climbing through boulder fields on the canyon wall.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Palo Duro Canyon State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pd-ccc", headline: true, name: "CCC Trail", lat: 34.9845, lon: -101.7018, elev: "3,400 ft", diff: "Difficult", season: "Year-round; very hot in summer", badge: null, noCell: false, note: "1.4 miles, rim to canyon floor", blurb: "Historic Civilian Conservation Corps trail, 1.4 miles, listed as difficult by TPWD, linking the rim and the canyon floor.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Palo Duro Canyon State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pd-pioneer", headline: true, name: "Pioneer Nature Trail", lat: 34.9830, lon: -101.7000, elev: "3,400 ft", diff: "Easy", season: "Year-round", badge: null, noCell: false, note: "Short interpretive walk near park facilities", blurb: "Official short nature trail in Palo Duro Canyon State Park.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Palo Duro Canyon State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pd-givens", headline: true, name: "Givens, Spicer & Lowry Trail", lat: 34.9520, lon: -101.6900, elev: "2,800 ft", diff: "Moderate", season: "Year-round; very hot in summer", badge: null, noCell: false, note: "Official park trail in the lower canyon", blurb: "Named official trail in Palo Duro Canyon State Park. Confirm current conditions and trailhead parking with TPWD.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Palo Duro Canyon State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pd-haynes", headline: true, name: "Haynes Ridge Overlook Trail", lat: 34.4160, lon: -101.0530, elev: "3,100 ft", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "Caprock Canyons State Park, about 70–90 miles from Palo Duro", blurb: "Official trail to a ridge overlook at Caprock Canyons State Park, within the panhandle pack radius.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Caprock Canyons State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/caprock-canyons" },
    { id: "pd-eaglepoint", headline: true, name: "Eagle Point Trail", lat: 34.4100, lon: -101.0600, elev: "2,900 ft", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "Caprock Canyons State Park", blurb: "Official Caprock Canyons trail. Confirm current maps with TPWD.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Caprock Canyons State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/caprock-canyons" },
    { id: "pd-canyonrim", headline: true, name: "Canyon Rim Trail", lat: 34.4180, lon: -101.0560, elev: "3,100 ft", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "Caprock Canyons State Park", blurb: "Official rim trail at Caprock Canyons State Park.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Caprock Canyons State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/caprock-canyons" },
    { id: "pd-clarity", headline: true, name: "Caprock Canyons Trailway / Clarity Tunnel", lat: 34.4500, lon: -101.1800, elev: "2,800 ft", diff: "Easy to moderate", season: "Year-round", badge: null, noCell: false, note: "Historic rail-trail tunnel, known for a seasonal bat colony", blurb: "Segment of the Caprock Canyons Trailway at Clarity Tunnel. Official TPWD site; watch for seasonal wildlife closures.", months: [1, 12], act: "hiking", source: "Texas Parks and Wildlife, Caprock Canyons Trailway", sourceUrl: "https://tpwd.texas.gov/state-parks/caprock-canyons-trailway" },
    { id: "pd-merus", headline: true, name: "MERUS Adventure Park", lat: 34.9544189, lon: -101.4686016, elev: "3,200 ft", diff: "Varies by route", season: "Year-round; confirm park hours", badge: null, noCell: false, note: "Private 4WD park near Claude, TX; ATVs and SxS not allowed", blurb: "The verified panhandle OHV / 4WD park within this pack's radius, at 4510 County Road 9, Claude. Palo Duro Canyon State Park itself does not allow off-roading.", months: [1, 12], act: "offroad", source: "MERUS Adventure Park", sourceUrl: "https://www.merusadventurepark.com/" }
  ];
  var ITEMS = [
    { id: "pa-lighthouse", act: "photo", title: "Lighthouse formation", desc: "The park's signature hoodoo, reached on the official Lighthouse Trail.", lat: 34.9508, lon: -101.6825, months: [1, 12], trail: "pd-lighthouse", source: "Texas Parks and Wildlife", url: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pa-scenic", act: "scenic", title: "Palo Duro Canyon overlooks", desc: "Rim and canyon-floor views inside the state park. Entrance fee required.", lat: 34.9847, lon: -101.7020, months: [1, 12], source: "Texas Parks and Wildlife", url: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "pa-caprock", act: "scenic", title: "Caprock Canyons State Park", desc: "Red-canyon park about 70 to 90 miles southeast, also home to a bison herd.", lat: 34.4160, lon: -101.0530, months: [1, 12], source: "Texas Parks and Wildlife", url: "https://tpwd.texas.gov/state-parks/caprock-canyons" }
  ];
  TRAILS.forEach(function (t) {
    ITEMS.unshift({ id: "pt-" + t.id, act: t.act, title: t.name, desc: t.diff + ". " + t.note, lat: t.lat, lon: t.lon, months: t.months, trail: t.id, source: t.source, url: t.sourceUrl });
  });
  var QUICKSTOPS = [
    { id: "pq-f1", type: "fuel", name: "Canyon, TX fuel (US 87 / 4th Ave)", note: "Fill in Canyon or Amarillo before entering the park; limited services inside", lat: 34.9802, lon: -101.9180 }
  ];
  var CAMPS = [
    { id: "pc-park", type: "camp", name: "Palo Duro Canyon State Park campgrounds", note: "TPWD developed and primitive sites; reserve through Texas State Parks", lat: 34.9847, lon: -101.7020 }
  ];

  var OFFROAD = [
    { id: "po-merus", name: "MERUS Adventure Park", kind: "4WD park", note: "Private 4WD park at 4510 County Road 9, Claude. ATVs and SxS are not allowed. Palo Duro Canyon State Park itself does not allow off-roading.", lat: 34.9544189, lon: -101.4686016, url: "https://www.merusadventurepark.com/", source: "MERUS Adventure Park", sourceUrl: "https://www.merusadventurepark.com/" }
  ];
  var STATE_PARKS = [
    { id: "psp-paloduro", name: "Palo Duro Canyon State Park", kind: "State park", note: "Texas state park in the canyon east of Canyon. Hiking, camping, and scenic drives; no off-roading in the park. Entrance fee.", lat: 34.9847, lon: -101.7020, url: "https://tpwd.texas.gov/state-parks/palo-duro-canyon", source: "Texas Parks and Wildlife", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" },
    { id: "psp-caprock", name: "Caprock Canyons State Park & Trailway", kind: "State park", note: "Texas state park near Quitaque, about 52 miles from Palo Duro Canyon, so it appears inside a 75-mile current-location radius but not a 50-mile search from the canyon.", lat: 34.4445119, lon: -101.0534766, url: "https://tpwd.texas.gov/state-parks/caprock-canyons", source: "Texas Parks and Wildlife", sourceUrl: "https://tpwd.texas.gov/state-parks/caprock-canyons" }
  ];
  var NATIONAL_PARKS = [
    { id: "pnp-alibates", name: "Alibates Flint Quarries National Monument", kind: "National monument", note: "Texas's first national monument, about 41 miles north of Palo Duro Canyon. Ranger-led tours may require a reservation.", lat: 35.58222, lon: -101.67342, url: "https://www.nps.gov/alfl/", source: "NPS Alibates Flint Quarries", sourceUrl: "https://www.nps.gov/alfl/" },
    { id: "pnp-meredith", name: "Lake Meredith National Recreation Area", kind: "National recreation area", note: "NPS recreation area on Lake Meredith near Fritch, about 45 miles from Palo Duro Canyon, with boating, fishing, and camping.", lat: 35.639132, lon: -101.60472, url: "https://www.nps.gov/lamr/", source: "NPS Lake Meredith National Recreation Area", sourceUrl: "https://www.nps.gov/lamr/" }
  ];
  var LAKES = [
    { id: "plk-meredith", name: "Lake Meredith", kind: "Lake / fishing", note: "Reservoir inside Lake Meredith National Recreation Area, north of Amarillo. Confirm licenses and boat ramp status.", lat: 35.639132, lon: -101.60472, url: "https://www.nps.gov/lamr/", source: "NPS Lake Meredith National Recreation Area", sourceUrl: "https://www.nps.gov/lamr/" }
  ];
  var HIKING_AREAS = [
    { id: "ph-lighthouse", name: "Lighthouse Trail", kind: "Hiking area", note: "The park's signature hike, 2.8 miles one way to the Lighthouse hoodoo.", lat: 34.9508, lon: -101.6825, url: "https://tpwd.texas.gov/state-parks/palo-duro-canyon", source: "Texas Parks and Wildlife, Palo Duro Canyon State Park", sourceUrl: "https://tpwd.texas.gov/state-parks/palo-duro-canyon" }
  ];
  return {
    id: "paloduro",
    label: "Palo Duro Canyon",
    name: "Palo Duro Canyon",
    state: "TX",
    region: "Texas Panhandle",
    center: { lat: 34.9847, lon: -101.7020 },
    radiusMi: 90,
    aliases: ["palo duro", "palo duro canyon", "amarillo", "canyon", "caprock", "caprock canyons", "claude"],
    timezone: "America/Chicago",
    curated: true,
    sourceLabel: "Curated public listings",
    sourceNote: "Listings for Palo Duro Canyon, Canyon, Amarillo, and Caprock Canyons were checked against official and public sources on December 4, 2026. The state park does not allow off-roading. Coordinates are approximate.",
    checked: CHECKED,
    trailsTitle: "Trails nearby",
    badgeProgram: null,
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
    trailsGeo: {}
  };
})();
