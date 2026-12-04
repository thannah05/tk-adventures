/* Curated Moab, UT pack. Listings checked against public sources on December 4, 2026.
   featured: reserved for a future paid-placement model. Do not surface sponsored UI until that program exists. */
window.TT_PACK_MOAB = (function () {
  var CHECKED = "December 4, 2026";
  var RESTAURANTS = [
    { id: "mr-desert", name: "Desert Bistro", kind: "American", note: "36 S 100 W, Moab", lat: 38.5728, lon: -109.5526, rating: 4.7, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "https://desertbistro.com/", featured: false },
    { id: "mr-brokenoar", name: "The Broken Oar", kind: "American", note: "53 W 400 N, Moab", lat: 38.5783, lon: -109.5518, rating: 4.6, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "https://thebrokenoarmoab.com/", featured: false },
    { id: "mr-sweet", name: "Sweet Cravings Bakery + Bistro", kind: "Bakery & bistro", note: "397 N Main St, Moab", lat: 38.5782, lon: -109.5497, rating: 4.6, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "mr-milts", name: "Milt's Stop & Eat", kind: "Burgers", note: "356 S Mill Creek Dr, Moab", lat: 38.5675, lon: -109.5460, rating: 4.5, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "mr-jailhouse", name: "Jailhouse Cafe", kind: "Breakfast", note: "101 N Main St, Moab", lat: 38.5738, lon: -109.5498, rating: 4.4, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "mr-sabaku", name: "Sabaku Sushi", kind: "Sushi", note: "90 E Center St, Moab", lat: 38.5731, lon: -109.5485, rating: 4.4, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "mr-antica", name: "Antica Forma", kind: "Pizza", note: "267 N Main St, Moab", lat: 38.5760, lon: -109.5498, rating: 4.3, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "https://anticaforma.com/", featured: false },
    { id: "mr-sunset", name: "Sunset Grill", kind: "American", note: "900 N Hwy 191, Moab", lat: 38.5865, lon: -109.5508, rating: 4.0, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false }
  ];
  /* Only two confirmed breweries in the Moab area within about 100 miles. Do not pad. */
  var BREWERIES = [
    { id: "mb-proper", name: "Proper Brewing & Burger Co.", town: "Moab", note: "1393 N Hwy 191, Moab", lat: 38.59372, lon: -109.56727, rating: 4.2, ratingCount: 1142, ratingSource: "Google", ratingChecked: CHECKED, url: "" },
    { id: "mb-moab", name: "Moab Brewery", town: "Moab", note: "686 S Main St, Moab", lat: 38.56259, lon: -109.54970, rating: 4.1, ratingCount: 3471, ratingSource: "Google", ratingChecked: CHECKED, url: "https://themoabbrewery.com/" }
  ];
  var LODGING = [
    { id: "ml-redcliffs", name: "Red Cliffs Lodge", area: "Colorado River, Hwy 128", price: "", tags: ["River", "Ranch"], w: { offroad: 2, hiking: 2, fishing: 2, scenic: 4, photo: 4 }, ext: false, lat: 38.6115, lon: -109.4030, url: "https://www.redcliffslodge.com/moab/", source: "redcliffslodge.com", sourceUrl: "https://www.redcliffslodge.com/moab/" },
    { id: "ml-gonzo", name: "The Gonzo Inn", area: "Moab", price: "", tags: ["Downtown", "Pool"], w: { offroad: 2, hiking: 3, fishing: 1, scenic: 3, photo: 2 }, ext: false, lat: 38.5730, lon: -109.5525, url: "https://gonzoinn.com/", source: "gonzoinn.com", sourceUrl: "https://gonzoinn.com/" },
    { id: "ml-undercanvas", name: "Under Canvas Moab", area: "Moab", price: "", tags: ["Glamping", "Canvas tents"], w: { offroad: 2, hiking: 3, fishing: 1, scenic: 4, photo: 4 }, ext: true, lat: 38.5410, lon: -109.6540, url: "https://www.undercanvas.com/camps/moab/", source: "undercanvas.com", sourceUrl: "https://www.undercanvas.com/camps/moab/" },
    { id: "ml-valleyrv", name: "Moab Valley RV Resort & Campground", area: "Moab", price: "", tags: ["RV park", "Campground"], w: { offroad: 3, hiking: 2, fishing: 1, scenic: 2, photo: 1 }, ext: true, lat: 38.6085, lon: -109.5810, url: "https://www.moabvalleyrv.com/", source: "moabvalleyrv.com", sourceUrl: "https://www.moabvalleyrv.com/" },
    { id: "ml-sorrel", name: "Sorrel River Ranch Resort & Spa", area: "Colorado River, Hwy 128", price: "", tags: ["Ranch", "River"], w: { offroad: 1, hiking: 2, fishing: 2, scenic: 4, photo: 4 }, ext: false, lat: 38.6270, lon: -109.3650, url: "https://www.sorrelriver.com/", source: "sorrelriver.com", sourceUrl: "https://www.sorrelriver.com/" }
  ];
  var TRAILS = [
    { id: "moab-hellsrevenge", headline: true, name: "Hell's Revenge", lat: 38.575317, lon: -109.522583, elev: "4,600 ft", diff: "Difficult", season: "Year-round, avoid wet slickrock", badge: null, noCell: false, note: "Sand Flats Recreation Area, BLM", blurb: "BLM Sand Flats 4x4 route on Moab slickrock, with steep climbs and off-camber ledges. High-clearance 4WD required.", months: [1, 12], act: "offroad", source: "BLM Moab / Sand Flats Recreation Area", sourceUrl: "https://www.blm.gov/programs/recreation/recreation-activities/utah/sand-flats-recreation-area" },
    { id: "moab-fins", headline: true, name: "Fins & Things", lat: 38.58035, lon: -109.49941, elev: "4,800 ft", diff: "Moderate to difficult", season: "Year-round, avoid wet slickrock", badge: null, noCell: false, note: "Sand Flats Recreation Area, BLM", blurb: "Slickrock fins and sandy washes in Sand Flats Recreation Area east of Moab. High-clearance 4WD.", months: [1, 12], act: "offroad", source: "BLM Moab / Sand Flats Recreation Area", sourceUrl: "https://www.blm.gov/programs/recreation/recreation-activities/utah/sand-flats-recreation-area" },
    { id: "moab-poisonspider", headline: true, name: "Poison Spider Mesa", lat: 38.533508, lon: -109.607605, elev: "4,600 ft", diff: "Difficult", season: "Year-round, avoid wet slickrock", badge: null, noCell: false, note: "BLM trailhead off UT 279 (Potash Road)", blurb: "BLM 4x4 route west of Moab with slickrock, ledges, and mesa-top views of the Colorado River corridor.", months: [1, 12], act: "offroad", source: "BLM Moab Field Office", sourceUrl: "https://www.blm.gov/office/moab-field-office" },
    { id: "moab-goldenspike", headline: true, name: "Golden Spike", lat: 38.56167, lon: -109.59621, elev: "4,700 ft", diff: "Difficult", season: "Year-round, avoid wet slickrock", badge: null, noCell: false, note: "Often linked with Poison Spider Mesa", blurb: "Technical slickrock 4x4 route on the mesa west of Moab, commonly run with Poison Spider Mesa.", months: [1, 12], act: "offroad", source: "BLM Moab Field Office", sourceUrl: "https://www.blm.gov/office/moab-field-office" },
    { id: "moab-gemini", headline: true, name: "Gemini Bridges", lat: 38.573224, lon: -109.792506, elev: "6,000 ft", diff: "Easy to moderate", season: "Year-round", badge: null, noCell: false, note: "BLM, dual natural bridges", blurb: "BLM road to a pair of natural rock bridges west of Moab. The bridges themselves are reached on foot from the parking area.", months: [1, 12], act: "offroad", source: "BLM Moab Field Office", sourceUrl: "https://www.blm.gov/visit/gemini-bridges" },
    { id: "moab-elephanthill", headline: true, name: "Elephant Hill", lat: 38.14194, lon: -109.82639, elev: "5,100 ft", diff: "Difficult", season: "Spring and fall preferred", badge: null, noCell: true, note: "Canyonlands National Park, Needles District", blurb: "NPS technical 4x4 route in the Needles District. Permit and high-clearance 4WD required; check current park conditions.", months: [3, 11], act: "offroad", source: "NPS Canyonlands National Park", sourceUrl: "https://www.nps.gov/cany/planyourvisit/needlesroads.htm" },
    { id: "moab-moabrim", headline: true, name: "Moab Rim", lat: 38.558716, lon: -109.583191, elev: "4,600 ft", diff: "Difficult", season: "Year-round, avoid wet slickrock", badge: null, noCell: false, note: "Trailhead near Kane Creek Road", blurb: "Steep slickrock climb from the Colorado River corridor onto the rim south of Moab. High-clearance 4WD.", months: [1, 12], act: "offroad", source: "BLM Moab Field Office", sourceUrl: "https://www.blm.gov/office/moab-field-office" },
    { id: "moab-shafer", headline: true, name: "Shafer Trail", lat: 38.4703, lon: -109.8115, elev: "6,000 ft", diff: "Moderate", season: "Year-round; check NPS and BLM closures", badge: null, noCell: false, note: "Canyonlands Island in the Sky to Potash Road", blurb: "Historic switchback road linking the Island in the Sky mesa with the Colorado River / Potash Road. Unpaved, high-clearance recommended. Confirm NPS and BLM access.", months: [1, 12], act: "offroad", source: "NPS Canyonlands / BLM", sourceUrl: "https://www.nps.gov/cany/planyourvisit/islandintheskyroads.htm" },
    { id: "moab-topoftheworld", headline: true, name: "Top of the World", lat: 38.647, lon: -109.305, elev: "7,000 ft", diff: "Difficult", season: "Spring to fall", badge: null, noCell: true, note: "La Sal Mountains foothills east of Moab", blurb: "High overlook route in the La Sal foothills east of Moab, with a steep, rocky climb to a canyon overlook.", months: [4, 11], act: "offroad", source: "BLM Moab Field Office", sourceUrl: "https://www.blm.gov/office/moab-field-office" },
    { id: "moab-onioncreek", headline: true, name: "Onion Creek / Highway 128", lat: 38.721, lon: -109.264, elev: "4,400 ft", diff: "Easy to moderate", season: "Year-round; do not enter in flash-flood conditions", badge: null, noCell: false, note: "Scenic byway and canyon road northeast of Moab", blurb: "Scenic drive along the Colorado River on UT 128 with the Onion Creek road climbing through a narrow red-rock canyon. Watch for flash floods.", months: [1, 12], act: "offroad", source: "BLM / UDOT scenic byway", sourceUrl: "https://www.visitutah.com/places-to-go/cities-and-towns/moab" }
  ];
  var ITEMS = [
    { id: "ma-arches", act: "hiking", title: "Arches National Park", desc: "Short walks to iconic sandstone arches north of Moab. Entrance fee and timed entry may apply.", lat: 38.6166, lon: -109.6190, months: [1, 12], source: "NPS Arches National Park", url: "https://www.nps.gov/arch/index.htm" },
    { id: "ma-canyonlands", act: "scenic", title: "Canyonlands Island in the Sky", desc: "Mesa-top overlooks of the Green and Colorado rivers, about 30 miles from Moab.", lat: 38.4590, lon: -109.8210, months: [1, 12], source: "NPS Canyonlands National Park", url: "https://www.nps.gov/cany/index.htm" },
    { id: "ma-deadhorse", act: "scenic", title: "Dead Horse Point State Park", desc: "Colorado River gooseneck overlook west of Moab. Utah state park entrance fee.", lat: 38.4697, lon: -109.7412, months: [1, 12], source: "Utah State Parks", url: "https://stateparks.utah.gov/parks/dead-horse/" },
    { id: "ma-fisher", act: "photo", title: "Fisher Towers", desc: "Towers along UT 128 northeast of Moab, with a day hike from the BLM trailhead.", lat: 38.7250, lon: -109.3080, months: [1, 12], source: "BLM Moab Field Office", url: "https://www.blm.gov/office/moab-field-office" },
    { id: "ma-slickrock", act: "hiking", title: "Slickrock Bike Trail", desc: "Famous Moab slickrock loop in Sand Flats Recreation Area, used by mountain bikes and hikers.", lat: 38.5810, lon: -109.5210, months: [1, 12], source: "BLM Sand Flats Recreation Area", url: "https://www.blm.gov/programs/recreation/recreation-activities/utah/sand-flats-recreation-area" },
    { id: "ma-river", act: "fishing", title: "Colorado River along Highway 128", desc: "Public river access along the scenic byway east of Moab. Confirm licenses and seasonal rules.", lat: 38.6100, lon: -109.4300, months: [4, 11], source: "Utah Division of Wildlife Resources", url: "https://wildlife.utah.gov/" }
  ];
  TRAILS.forEach(function (t) {
    ITEMS.unshift({ id: "mt-" + t.id, act: t.act, title: t.name, desc: t.diff + ". " + t.note, lat: t.lat, lon: t.lon, months: t.months, trail: t.id, source: t.source, url: t.sourceUrl });
  });
  var QUICKSTOPS = [
    { id: "mq-f1", type: "fuel", name: "Moab Main Street fuel (Hwy 191)", note: "Several stations on US 191 in town; fill before remote trails", lat: 38.5733, lon: -109.5498 },
    { id: "mq-a1", type: "air", name: "Sand Flats entrance area", note: "Common air-down area before Hell's Revenge and Fins & Things", lat: 38.5750, lon: -109.5230 }
  ];
  var CAMPS = [
    { id: "mc-valley", type: "camp", name: "Moab Valley RV Resort & Campground", note: "Full-service RV and tent sites at the north edge of Moab", lat: 38.6085, lon: -109.5810 }
  ];

  var OFFROAD = [
    { id: "mo-sandflats", name: "Sand Flats Recreation Area", kind: "OHV area", note: "BLM and Grand County recreation area east of Moab, with jeep trails including Hell's Revenge and Fins & Things, plus the Slickrock Bike Trail. Entry fee.", lat: 38.5750, lon: -109.5230, url: "https://www.blm.gov/visit/sand-flats-recreation-area", source: "BLM Sand Flats Recreation Area", sourceUrl: "https://www.blm.gov/visit/sand-flats-recreation-area" }
  ];
  var STATE_PARKS = [
    { id: "msp-deadhorse", name: "Dead Horse Point State Park", kind: "State park", note: "Utah state park with Colorado River gooseneck overlooks, about 13 miles from Moab. State park entrance fee.", lat: 38.4697, lon: -109.7412, url: "https://stateparks.utah.gov/parks/dead-horse/", source: "Utah State Parks", sourceUrl: "https://stateparks.utah.gov/parks/dead-horse/" }
  ];
  var NATIONAL_PARKS = [
    { id: "mnp-arches", name: "Arches National Park", kind: "National park", note: "National park north of Moab. Entrance fee and timed entry may apply.", lat: 38.6166, lon: -109.6190, url: "https://www.nps.gov/arch/", source: "NPS Arches National Park", sourceUrl: "https://www.nps.gov/arch/" },
    { id: "mnp-canyonlands", name: "Canyonlands National Park (Island in the Sky)", kind: "National park", note: "Island in the Sky district mesa overlooks, about 17 miles from Moab. Entrance fee may apply.", lat: 38.4590, lon: -109.8210, url: "https://www.nps.gov/cany/", source: "NPS Canyonlands National Park", sourceUrl: "https://www.nps.gov/cany/" },
    { id: "mnp-mantilasal", name: "Manti-La Sal National Forest", kind: "National forest", note: "National forest in the La Sal Mountains east of Moab, with high-country roads and trails.", lat: 38.55, lon: -109.25, url: "https://www.fs.usda.gov/r04/mantilasal", source: "USFS Manti-La Sal National Forest", sourceUrl: "https://www.fs.usda.gov/r04/mantilasal" }
  ];
  var LAKES = [
    { id: "mlk-kens", name: "Ken's Lake Recreation Site", kind: "Lake / fishing", note: "BLM reservoir about 10 miles south of Moab. Non-motorized or electric-motor boating; fishing is popular. No drinking water at the campground.", lat: 38.475098, lon: -109.426819, url: "https://www.blm.gov/visit/kens-lake-recreation-site", source: "BLM Ken's Lake Recreation Site", sourceUrl: "https://www.blm.gov/visit/kens-lake-recreation-site" }
  ];
  var HIKING_AREAS = [
    { id: "mh-arches", name: "Arches National Park trails", kind: "Hiking area", note: "Official park trails to arches and viewpoints north of Moab. Timed entry may apply.", lat: 38.6166, lon: -109.6190, url: "https://www.nps.gov/arch/planyourvisit/trails.htm", source: "NPS Arches National Park", sourceUrl: "https://www.nps.gov/arch/planyourvisit/trails.htm" },
    { id: "mh-corona", name: "Corona Arch Trail", kind: "Hiking area", note: "BLM day hike to Corona and Bowtie arches, a few miles from Moab along the Colorado River corridor.", lat: 38.5799336, lon: -109.6200602, url: "https://www.blm.gov/visit/corona-arch-trail", source: "BLM Corona Arch Trail", sourceUrl: "https://www.blm.gov/visit/corona-arch-trail" },
    { id: "mh-slickrock", name: "Slickrock Bike Trail", kind: "Hiking area", note: "Famous slickrock loop in Sand Flats Recreation Area, used by mountain bikes and hikers.", lat: 38.5810, lon: -109.5210, url: "https://www.blm.gov/visit/sand-flats-recreation-area", source: "BLM Sand Flats Recreation Area", sourceUrl: "https://www.blm.gov/visit/sand-flats-recreation-area" },
    { id: "mh-fisher", name: "Fisher Towers Trail", kind: "Hiking area", note: "BLM day hike to the Fisher Towers along UT 128 northeast of Moab.", lat: 38.7250, lon: -109.3080, url: "https://www.blm.gov/office/moab-field-office", source: "BLM Moab Field Office", sourceUrl: "https://www.blm.gov/office/moab-field-office" }
  ];
  return {
    id: "moab",
    label: "Moab",
    name: "Moab",
    state: "UT",
    region: "Grand County, Utah",
    center: { lat: 38.5733, lon: -109.5498 },
    radiusMi: 80,
    aliases: ["moab"],
    timezone: "America/Denver",
    curated: true,
    sourceLabel: "Curated public listings",
    sourceNote: "Listings for the Moab area were checked against official and public sources on December 4, 2026. They are a starting point, not recommendations. Coordinates are approximate trailheads or addresses.",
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
