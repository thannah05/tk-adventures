/* TK Adventures beta: SAMPLE DATA for Ouray, Colorado.
   Coordinates are approximate. Names of businesses are sample data, not recommendations. */
window.TT_DATA = (function () {
  var OURAY = { lat: 38.0228, lon: -107.6714 };

  var ACTIVITIES = [
    { id: "offroad", label: "Off-road trails", hint: "Passes & badge trails" },
    { id: "hiking", label: "Hiking", hint: "Falls, loops & basins" },
    { id: "fishing", label: "Fishing", hint: "River & reservoir" },
    { id: "scenic", label: "Scenic drives", hint: "Highways & overlooks" },
    { id: "photo", label: "Photography", hint: "Golden-hour spots" }
  ];

  /* Jeep Badge of Honor style trails. headline = one of the five main Badge of Honor trails out of Ouray.
     earned = sample state. */
  var TRAILS = [
    { id: "poughkeepsie", headline: true, name: "Poughkeepsie Gulch", lat: 37.9297, lon: -107.6219, elev: "12,200 ft", diff: "Expert", season: "Jul to Sep", earned: false, noCell: true, note: "Steep ledges and a tight gulch", blurb: "A narrow, rocky gulch climbing toward Poughkeepsie Pass with ledges, a waterfall crossing and tight turns. A stand-out among the Badge of Honor trails, and the one most people turn around on the first time.", months: [7, 9] },
    { id: "blackbear", headline: true, name: "Black Bear Pass", lat: 37.8992, lon: -107.7430, elev: "12,840 ft", diff: "Expert", season: "Jul to Sep", earned: false, noCell: true, note: "Shelf road, downhill one-way", blurb: "Runs one way, downhill from Red Mountain Pass toward Telluride, with an exposed shelf road and a famously tight switchback section above Ouray. Check snow and road reports before you commit.", months: [7, 9] },
    { id: "engineer", headline: true, name: "Engineer Pass", lat: 37.9742, lon: -107.5853, elev: "12,800 ft", diff: "Difficult", season: "Jul to Sep", earned: true, earnedOn: "Jul 2025", noCell: true, note: "Alpine Loop, no cell service", blurb: "The high-alpine spine of the Alpine Loop between Ouray and Lake City, passing mining ruins and wide tundra views. Expect long stretches with no cell service, so carry offline maps.", months: [7, 9] },
    { id: "cinnamon", headline: true, name: "Cinnamon Pass", lat: 37.9337, lon: -107.5381, elev: "12,640 ft", diff: "Moderate", season: "Jul to Sep", earned: true, earnedOn: "Jul 2025", noCell: true, note: "Alpine Loop, no cell service", blurb: "A friendlier Alpine Loop crossing from Animas Forks toward Lake City, often paired with Engineer Pass. Busy on summer weekends, so start early.", months: [7, 9] },
    { id: "imogene", headline: true, name: "Imogene Pass", lat: 37.9315, lon: -107.7352, elev: "13,114 ft", diff: "Difficult", season: "Jul to Sep", earned: true, earnedOn: "Aug 2025", noCell: true, note: "Ouray to Telluride, high alpine", blurb: "A classic old mining route over the 13,114 ft pass from Ouray to Telluride. Rocky steps near the top, snow that lingers into July, and some of the best views in the San Juans.", months: [7, 9] },
    { id: "corkscrew", headline: false, name: "Corkscrew Gulch", lat: 37.9266, lon: -107.6787, elev: "11,500 ft", diff: "Moderate", season: "Jun to Oct", earned: false, noCell: false, note: "Near Red Mountain Pass", blurb: "A shorter side trip off the Million Dollar Highway with tight switchbacks and a few loose sections. Not one of the headline five, but a handy half day.", months: [6, 10] },
    { id: "yankee", headline: false, name: "Yankee Boy Basin", lat: 37.9732, lon: -107.7383, elev: "11,400 ft", diff: "Easy", season: "Jul to Sep", earned: false, noCell: false, note: "Wildflowers & waterfalls", blurb: "A gentle basin below Mount Sneffels famous for July wildflowers and waterfalls. Not one of the headline five, but a good easy day.", months: [7, 9] }
  ];
  var HEADLINE = TRAILS.filter(function (t) { return t.headline; });

  /* SAMPLE comments only. Skill levels: Newbie, Novice, Intermediate, Experienced (all optional). */
  var SKILLS = ["Newbie", "Novice", "Intermediate", "Experienced"];
  var COMMENTS = {
    poughkeepsie: [
      { name: "Mara T.", date: "2026-08-19", skill: "Experienced", text: "Ledges near the upper switchbacks are tight and loose. A spotter was worth it. Go early, afternoon storms build fast." },
      { name: "Chris B.", date: "2026-07-30", skill: "Intermediate", text: "Turned around at the big ledge and no regrets. Gorgeous views of the basin though." },
      { name: "Jules W.", date: "2026-09-06", skill: "", text: "Water crossing was low in September and the flowers were mostly done. Plenty of room at the start to air down." }
    ],
    blackbear: [
      { name: "Sam K.", date: "2026-08-02", skill: "Experienced", text: "Only run it downhill from Red Mountain Pass. The shelf above Ouray is exposed, take it slow." },
      { name: "Priya N.", date: "2026-07-21", skill: "Intermediate", text: "A snowfield on the upper section lingered into July. Check conditions with the ranger office first." },
      { name: "Eli D.", date: "2026-09-12", skill: "Novice", text: "Watched from the overlook and it looked wild. Definitely not a first-trail trail." }
    ],
    engineer: [
      { name: "Tomas R.", date: "2026-08-09", skill: "Intermediate", text: "Great loop paired with Cinnamon. No cell service near the top, so download maps before you go." },
      { name: "Hannah L.", date: "2026-07-14", skill: "Novice", text: "Washboard but doable at a slow pace. Plenty of pullouts for meeting oncoming traffic." },
      { name: "Ben A.", date: "2026-09-01", skill: "Experienced", text: "The mining ruins along the way are worth the stop. Fill up on fuel in Ouray or Silverton." }
    ],
    cinnamon: [
      { name: "Dee F.", date: "2026-08-23", skill: "Newbie", text: "My first Alpine Loop day and the road was in good shape. Take your time and drink water at altitude." },
      { name: "Owen P.", date: "2026-07-27", skill: "Novice", text: "Beautiful but busy on weekends. Start early to beat the traffic near Animas Forks." },
      { name: "Rosa M.", date: "2026-09-15", skill: "Intermediate", text: "A light dusting of snow at the summit by mid-September. Pack layers." }
    ],
    imogene: [
      { name: "Kai S.", date: "2026-08-16", skill: "Intermediate", text: "Some rocky steps near the top, otherwise a classic. Stunning at sunrise." },
      { name: "Lena V.", date: "2026-07-08", skill: "Experienced", text: "Snow cornices hung on late into July this year. Wait for the road report." },
      { name: "Noah G.", date: "2026-09-03", skill: "Novice", text: "The Telluride side is smoother than the Ouray side. Long day, so bring snacks." }
    ],
    corkscrew: [
      { name: "Avery J.", date: "2026-08-11", skill: "Intermediate", text: "Quick half-day trip off the highway. A few loose sections but short." }
    ],
    yankee: [
      { name: "Maya C.", date: "2026-07-19", skill: "Newbie", text: "Wildflowers were at their peak. Easy drive and great photo stops." }
    ]
  };

  /* Activity items used to build the day-by-day plan. months = open season [from, to]. */
  var ITEMS = [];
  TRAILS.forEach(function (t) {
    ITEMS.push({ id: "t-" + t.id, act: "offroad", title: t.name, desc: t.diff + " · " + t.elev + ". " + t.note + (t.earned ? " Badge earned, revisit." : " Open badge to earn."), lat: t.lat, lon: t.lon, months: t.months, trail: t.id });
  });
  ITEMS = ITEMS.concat([
    { id: "h-box", act: "hiking", title: "Box Canyon Falls", desc: "Short walk to a 285 ft waterfall in a slot canyon.", lat: 38.0192, lon: -107.6786, months: [1, 12] },
    { id: "h-peri", act: "hiking", title: "Perimeter Trail", desc: "Loop above town with canyon views, about 6 miles.", lat: 38.0215, lon: -107.6725, months: [5, 11] },
    { id: "h-casc", act: "hiking", title: "Cascade Falls", desc: "Easy walk to falls on the edge of town.", lat: 38.0289, lon: -107.6684, months: [5, 11] },
    { id: "h-bear", act: "hiking", title: "Bear Creek Trail", desc: "Steady climb along a mining-era trail.", lat: 38.0005, lon: -107.6865, months: [6, 10] },
    { id: "h-yankee", act: "hiking", title: "Yankee Boy Basin wildflowers", desc: "Meadow walk below Mount Sneffels.", lat: 37.9732, lon: -107.7383, months: [7, 8] },
    { id: "f-ridg", act: "fishing", title: "Ridgway Reservoir shore", desc: "Trout and kokanee from the bank.", lat: 38.2380, lon: -107.7480, months: [4, 11] },
    { id: "f-river", act: "fishing", title: "Uncompahgre River at Ridgway", desc: "Wade-friendly riffles near town.", lat: 38.1590, lon: -107.7550, months: [4, 10] },
    { id: "f-silver", act: "fishing", title: "Silver Jack Reservoir", desc: "Quiet shoreline and mountain backdrop.", lat: 38.2000, lon: -107.5400, months: [6, 10] },
    { id: "s-mdh", act: "scenic", title: "Million Dollar Highway to Red Mountain Pass", desc: "US 550 switchbacks with huge drop-offs.", lat: 37.8928, lon: -107.7152, months: [1, 12] },
    { id: "s-dallas", act: "scenic", title: "Dallas Divide overlook", desc: "Sneffels Range panorama on CO 62.", lat: 38.0377, lon: -107.8950, months: [1, 12] },
    { id: "s-ridg", act: "scenic", title: "US 550 Ridgway to Ouray", desc: "Red-rock valley drive, easy pull-offs.", lat: 38.0950, lon: -107.7400, months: [1, 12] },
    { id: "p-sneffels", act: "photo", title: "Mount Sneffels from the divide", desc: "Best at sunrise with fresh snow.", lat: 38.0360, lon: -107.9020, months: [1, 12] },
    { id: "p-main", act: "photo", title: "Ouray Main Street, golden hour", desc: "Historic facades under the amphitheater.", lat: 38.0228, lon: -107.6714, months: [1, 12] },
    { id: "p-bearfalls", act: "photo", title: "Bear Creek Falls overlook", desc: "Roadside falls on the Million Dollar Highway.", lat: 37.9858, lon: -107.6858, months: [4, 11] },
    { id: "p-yankee", act: "photo", title: "Yankee Boy Basin blooms", desc: "Peak wildflower light in July.", lat: 37.9732, lon: -107.7383, months: [7, 8] }
  ]);

  var RESTAURANTS = [
    { id: "r1", name: "Bon Ton Restaurant", kind: "Northern Italian", note: "Historic cellar dining room", rating: 4.8, lat: 38.0226, lon: -107.6717 },
    { id: "r2", name: "Buen Tiempo", kind: "Mexican", note: "Patio margaritas after the trail", rating: 4.7, lat: 38.0230, lon: -107.6712 },
    { id: "r3", name: "The Outlaw", kind: "Steaks & game", note: "Hearty old-west supper", rating: 4.6, lat: 38.0224, lon: -107.6720 },
    { id: "r4", name: "Brickhouse 737", kind: "Seasonal plates", note: "Walkable from most lodging", rating: 4.5, lat: 38.0233, lon: -107.6716 },
    { id: "r5", name: "Sneffels Diner", kind: "Breakfast & burgers", note: "Early start before a pass", rating: 4.4, lat: 38.0221, lon: -107.6710 }
  ];

  var BREWERIES = [
    { id: "b1", name: "Ouray Brewery", town: "Ouray", note: "Rooftop pints with canyon views", rating: 4.7, lat: 38.0236, lon: -107.6715 },
    { id: "b2", name: "Colorado Boy Pizzeria & Brewery", town: "Ridgway", note: "Wood-fired pizza, house ales", rating: 4.6, lat: 38.1531, lon: -107.7568 },
    { id: "b3", name: "Alchemist Taproom", town: "Ouray", note: "Small-batch taps near Main", rating: 4.4, lat: 38.0221, lon: -107.6720 },
    { id: "b4", name: "Ridgway Rail Taproom", town: "Ridgway", note: "Patio, fire pit, dog friendly", rating: 4.3, lat: 38.1522, lon: -107.7570 }
  ];

  /* w = fit weights per activity (0 to 4). */
  var LODGING = [
    { id: "box", name: "Box Canyon Lodge & Hot Springs", area: "Ouray", price: "$$$", tags: ["Hot springs on-site", "Walk to trails", "Mountain views"], w: { offroad: 1, hiking: 3, fishing: 0, scenic: 2, photo: 3 }, ext: false, lat: 38.0198, lon: -107.6749 },
    { id: "riverside", name: "Riverside RV & Cabins", area: "Ouray", price: "$$", tags: ["Trailer parking", "Rig wash", "River access"], w: { offroad: 3, hiking: 1, fishing: 3, scenic: 1, photo: 1 }, ext: true, lat: 38.0105, lon: -107.6705 },
    { id: "campbird", name: "Camp Bird Road Cabins", area: "Ouray", price: "$$", tags: ["Trailhead access", "Trailer parking", "Rig wash"], w: { offroad: 4, hiking: 2, fishing: 0, scenic: 1, photo: 3 }, ext: true, lat: 38.0095, lon: -107.7035 },
    { id: "twin", name: "Twin Peaks Lodge & Hot Springs", area: "Ouray", price: "$$", tags: ["Hot springs on-site", "Rig wash nearby", "Walk to dining"], w: { offroad: 2, hiking: 2, fishing: 0, scenic: 2, photo: 1 }, ext: false, lat: 38.0243, lon: -107.6745 },
    { id: "ridgway", name: "Ridgway Riverfront Cabins", area: "Ridgway", price: "$$", tags: ["River access", "Full kitchen", "Extended-stay rates"], w: { offroad: 0, hiking: 1, fishing: 4, scenic: 3, photo: 3 }, ext: true, lat: 38.1528, lon: -107.7561 },
    { id: "redmtn", name: "Red Mountain Basecamp RV", area: "Ironton Park", price: "$", tags: ["Trailer parking", "Trailhead access", "Rig wash"], w: { offroad: 4, hiking: 2, fishing: 0, scenic: 2, photo: 2 }, ext: true, lat: 37.9590, lon: -107.6900 }
  ];

  /* Overland layer: quick stops and dispersed camping (all sample). */
  var QUICKSTOPS = [
    { id: "q-f1", type: "fuel", name: "Ouray Fuel Stop", note: "Regular, diesel, propane swap", lat: 38.0262, lon: -107.6705 },
    { id: "q-f2", type: "fuel", name: "Ridgway Gas & Go", note: "Last cheap fuel north of the passes", lat: 38.1532, lon: -107.7545 },
    { id: "q-f3", type: "fuel", name: "Silverton Fuel", note: "Closest fuel for the Alpine Loop south side", lat: 37.8128, lon: -107.6641 },
    { id: "q-w1", type: "water", name: "Ouray Visitor Center fill", note: "Potable water, bring your own hose", lat: 38.0240, lon: -107.6712 },
    { id: "q-w2", type: "water", name: "Ridgway State Park fill station", note: "RV-friendly spigot", lat: 38.2260, lon: -107.7540 },
    { id: "q-w3", type: "water", name: "Silverton public tap", note: "Seasonal, check before you go", lat: 37.8120, lon: -107.6640 },
    { id: "q-e1", type: "food", name: "Trailhead Coffee & Burritos", note: "Grab-and-go breakfast", lat: 38.0230, lon: -107.6725 },
    { id: "q-e2", type: "food", name: "Ridgway Bakery Window", note: "Pastries and sandwiches", lat: 38.1527, lon: -107.7566 },
    { id: "q-e3", type: "food", name: "Camp Bird Road Food Truck", note: "Seasonal, lunch only", lat: 38.0150, lon: -107.7000 },
    { id: "q-a1", type: "air", name: "Camp Bird Rd air-up pullout", note: "Wide gravel, room for trailers", lat: 38.0100, lon: -107.7010 },
    { id: "q-a2", type: "air", name: "Corkscrew air-down pullout", note: "Air down before the gulch", lat: 37.9330, lon: -107.6850 },
    { id: "q-t1", type: "trash", name: "Ouray County trash dump", note: "Bag drop, small fee", lat: 38.0450, lon: -107.6800 },
    { id: "q-t2", type: "trash", name: "Ridgway trash drop", note: "Public bins by the rail yard", lat: 38.1500, lon: -107.7600 }
  ];

  var CAMPS = [
    { id: "c-alp", type: "camp", name: "Dispersed spot near the Alpine Loop", note: "Flat pullout below Engineer Pass, no services", lat: 37.9840, lon: -107.6200 },
    { id: "c-361", type: "camp", name: "Primitive camp by Ouray County Road 361", note: "Spacious pad, good for trailers", lat: 38.0910, lon: -107.7700 },
    { id: "c-cin", type: "camp", name: "Cinnamon Pass dispersed area", note: "Wind exposed, great stars", lat: 37.9400, lon: -107.5600 },
    { id: "c-yank", type: "camp", name: "Yankee Boy primitive sites", note: "First come, first served", lat: 37.9770, lon: -107.7350 }
  ];

  var TYPE_LABEL = { fuel: "Fuel", water: "Water refill", food: "Food stop", air: "Air-up spot", trash: "Trash dump", camp: "Dispersed camping" };

  return { OURAY: OURAY, ACTIVITIES: ACTIVITIES, TRAILS: TRAILS, HEADLINE: HEADLINE, SKILLS: SKILLS, COMMENTS: COMMENTS, ITEMS: ITEMS, RESTAURANTS: RESTAURANTS, BREWERIES: BREWERIES, LODGING: LODGING, QUICKSTOPS: QUICKSTOPS, CAMPS: CAMPS, TYPE_LABEL: TYPE_LABEL };
})();
