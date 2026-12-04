/* Trail Selection Guide data. Every trail lists where its difficulty and length come from.
   types: rock = rock crawling, trail = trail riding (ATV / UTV / OHV), overland = overland travel.
   lvl: 1 to 5 display scale. It is derived from the source's own rating (kept in diff.text) so trails from different rating systems can be compared at a glance.
   geo: key into TT_TRAIL_GEO (line from OpenStreetMap). geoNote says how much of the trail is mapped.
   pt: a single point (trailhead or park) used when no line is mapped; the guide and GPX say so.
   len.kind: "source" = length published by the source; "mapped" = length measured from the OpenStreetMap line. */
window.TT_TRAIL_GUIDE = (function () {
  var VO = { label: "Visit Ouray off-roading guide", url: "https://www.visitouray.com/off-roading" };
  var OO = { label: "Off Road Ouray trail status", url: "https://offroadouray.com/status/" };
  var BLM = { label: "BLM Alpine Loop Back Country Byway", url: "https://www.blm.gov/visit/alpine-loop-back-country-byway" };
  var CLASS = "Visit Ouray class scale: 1 easiest to 5 most difficult.";
  var OHV_CO = { label: "OHV rules: Hinsdale County Sheriff", url: "https://hinsdalecountysheriff.com/ohv-regulations" };
  var OHV_SJ = { label: "OHV rules: San Juan County", url: "https://sanjuancounty.colorado.gov/atv-regulations-map" };
  function rr4w(id) { return { label: "Red Rock 4-Wheelers trail page", url: "https://www.rr4w.com/trail-details.cfm?trailid=" + id }; }
  var RR = "Red Rock 4-Wheelers scale: 1 easiest to 10 hardest.";
  var SEASON_CO = "Colorado high passes are usually closed by snow from about October to June.";
  var LIST = [
    /* ---------------- Ouray / San Juans ---------------- */
    { id: "alpine-loop", partial: true, name: "Alpine Loop Back Country Byway", area: "ouray", types: ["overland", "trail"], diff: { text: "High-clearance 4x4 (BLM); Engineer and Cinnamon passes are Class 3 (Visit Ouray)", lvl: 3, scale: CLASS },
      len: { text: "63 mi byway (BLM)", kind: "source" }, geo: "alpine-loop", geoNote: "Mapped here: Silverton to Animas Forks to Cinnamon Pass to Lake City (37 mi of the 63). Add Engineer Pass to cover the Ouray side.",
      src: BLM, more: [OO, OHV_CO, OHV_SJ], season: "BLM best season: June to August. Off Road Ouray lists late June to mid-October.", status: "Closed as of Oct 18, 2026 (Off Road Ouray, rechecked Dec 4).", note: "Cell service is limited on most of the loop. Carry fuel, water, and offline maps." },
    { id: "engineer-pass", partial: true, name: "Engineer Pass", area: "ouray", types: ["overland", "trail"], diff: { text: "Class 3 (Visit Ouray), 12,980 ft", lvl: 3, scale: CLASS },
      len: { text: "22.5 mi (Off Road Ouray)", kind: "source" }, geo: "engineer", geoNote: "Mapped: Ouray to Capitol City side, 18.5 mi.",
      src: VO, more: [OO, OHV_CO], season: "Usually June to mid-October.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "The first trailhead south of Ouray has about 2 miles of very rocky road. Ouray bans OHVs in town, so unload at the Horseshoe Bend staging area." },
    { id: "cinnamon-pass", name: "Cinnamon Pass", area: "ouray", types: ["overland", "trail"], diff: { text: "Class 3 (Visit Ouray), 12,840 ft", lvl: 3, scale: CLASS },
      len: { text: "12.0 mi (Off Road Ouray)", kind: "source" }, geo: "cinnamon", geoNote: "Mapped: Lake Fork side to Animas Forks, 20.1 mi.",
      src: VO, more: [OO, OHV_CO, OHV_SJ], season: "Usually late June to mid-October.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "Visit Ouray calls the west slope treacherous." },
    { id: "imogene-pass", partial: true, name: "Imogene Pass", area: "ouray", types: ["overland"], diff: { text: "Class 4 (Visit Ouray), 13,114 ft", lvl: 4, scale: CLASS },
      len: { text: "11.6 mi (Off Road Ouray)", kind: "source" }, geo: "imogene", geoNote: "Mapped: 7.1 mi of the Ouray to Telluride crossing.",
      src: VO, more: [OO], season: "Usually July to September.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "One of the harder drives between Ouray and Telluride." },
    { id: "black-bear-pass", partial: true, name: "Black Bear Pass", area: "ouray", types: ["rock"], diff: { text: "Class 5 (Visit Ouray), 12,840 ft", lvl: 5, scale: CLASS },
      len: { text: "7.3 mi (Off Road Ouray)", kind: "source" }, geo: "black-bear", geoNote: "Mapped: 6.1 mi of the road.",
      src: VO, more: [OO], season: "Usually mid-July to September.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "Two-way from US 550 to the summit, then one-way only down to Telluride. Short wheelbase preferred." },
    { id: "poughkeepsie-gulch", name: "Poughkeepsie Gulch", area: "ouray", types: ["rock", "trail"], diff: { text: "Difficult, modified 4WD (Off Road Ouray)", lvl: 4, scale: "Off Road Ouray rating: Easy, Moderate, Difficult." },
      len: { text: "3.8 mi end to end (Off Road Ouray)", kind: "source" }, geo: "poughkeepsie", geoNote: "Mapped: 4.0 mi.",
      src: { label: "Off Road Ouray: Poughkeepsie Gulch", url: "https://offroadouray.com/trails/poughkeepsie-gulch/" }, more: [OO], season: "Usually July to September.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "Off Road Ouray says side-by-sides are allowed. The Wall at mile 2.5 is an optional obstacle that often needs a winch." },
    { id: "corkscrew-gulch", name: "Corkscrew Gulch", area: "ouray", types: ["overland"], diff: { text: "Class 3 (Visit Ouray), 12,220 ft", lvl: 3, scale: CLASS },
      len: { text: "4.5 mi (Off Road Ouray)", kind: "source" }, geo: "corkscrew", geoNote: "Mapped: 4.5 mi.",
      src: VO, more: [OO], season: "Usually July to September.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "Branches off US 550 in Ironton Park. The last switchbacks are steep and narrow." },
    { id: "yankee-boy-basin", name: "Yankee Boy Basin", area: "ouray", types: ["overland"], diff: { text: "Class 3 (Visit Ouray), 12,400 ft", lvl: 3, scale: CLASS },
      len: { text: "4.7 mi (Off Road Ouray)", kind: "source" }, geo: "yankee", geoNote: "Mapped: 4.7 mi.",
      src: VO, more: [OO], season: "Usually June to October.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "Reached by Camp Bird Road. High-clearance 4WD recommended." },
    { id: "ophir-pass", name: "Ophir Pass", area: "ouray", types: ["overland"], diff: { text: "Class 2 (Visit Ouray), 11,789 ft", lvl: 2, scale: CLASS },
      len: { text: "7.2 mi (Off Road Ouray)", kind: "source" }, geo: "ophir", geoNote: "Mapped: 7.0 mi.",
      src: VO, more: [OO], season: "Usually June to October.", status: "Closed as of Oct 18, 2026 (Off Road Ouray).", note: "The last leg is a shelf road cut into a talus slope." },
    { id: "last-dollar", name: "Last Dollar Road", area: "ouray", types: ["overland"], diff: { text: "Class 1 (Visit Ouray), 10,676 ft", lvl: 1, scale: CLASS },
      len: { text: "20.4 mi (Off Road Ouray)", kind: "source" }, geo: "last-dollar", geoNote: "Mapped: 15.4 mi. Visit Ouray's own drive description is 13 miles from the trail sign.",
      src: VO, more: [OO], season: "Usually June to October.", status: "Status unknown, last reported open Oct 18, 2026 (Off Road Ouray).", note: "Some of it is passable in a passenger vehicle but gets harder when wet." },

    /* ---------------- Moab ---------------- */
    { id: "hells-revenge", name: "Hell's Revenge", area: "moab", types: ["rock", "trail"], diff: { text: "RR4W rating 6 of 10, 35+ in. tires", lvl: 3, scale: RR },
      len: { text: "RR4W: 16 mi total, 12 off highway", kind: "source" }, geo: "hells-revenge", geoNote: "Mapped: 6.8 mi trail line.",
      src: rr4w(11), more: [{ label: "Grand County: Hell's Revenge", url: "https://www.grandcountyutah.gov/655/Hells-Revenge-44-Trail" }], season: "Check current trail status with the land manager.",
      note: "Grand County says ATVs and UTVs are allowed but ATVs are not recommended here. Non-residents need a Utah OHV permit and every operator needs a Utah OHV education certificate." },
    { id: "fins-and-things", name: "Fins N Things", area: "moab", types: ["rock", "trail"], diff: { text: "RR4W rating 4 of 10 (Grand County's page rates it differently, 5), 33+ in. tires", lvl: 2, scale: RR },
      len: { text: "RR4W: 25 mi total, 13 off highway", kind: "source" }, geo: "fins-things", geoNote: "Mapped: 6.4 mi trail line.",
      src: rr4w(9), more: [{ label: "Grand County: Fins & Things", url: "https://www.grandcountyutah.gov/647/Fins-Things-44-Trail" }], season: "Check current trail status with the land manager.",
      note: "ATVs and UTVs are allowed. Grand County says to skip the first section and enter at Diving Board Rock." },
    { id: "poison-spider", name: "Poison Spider Mesa", area: "moab", types: ["rock"], diff: { text: "RR4W rating 6 of 10, 35+ in. tires", lvl: 3, scale: RR },
      len: { text: "RR4W: 37 mi total, 16 off highway", kind: "source" }, geo: "poison-spider", geoNote: "Mapped: 8.9 mi trail line.",
      src: rr4w(24), more: [], season: "Check current trail status with the land manager.", note: ""},
    { id: "golden-spike", name: "Golden Spike", area: "moab", types: ["rock"], diff: { text: "RR4W rating 7 of 10, 35+ in. tires", lvl: 4, scale: RR },
      len: { text: "RR4W: 39 mi overall, 21 off highway", kind: "source" }, geo: "golden-spike", geoNote: "Mapped: 6.6 mi trail line.",
      src: rr4w(20), more: [], season: "Check current trail status with the land manager.", note: "" },
    { id: "moab-rim", name: "Moab Rim", area: "moab", types: ["rock"], diff: { text: "RR4W rating 7 of 10, 35+ in. tires", lvl: 4, scale: RR },
      len: { text: "RR4W: 14 mi total, 9 off highway", kind: "source" }, geo: "moab-rim", geoNote: "Mapped: 4.2 mi trail line.",
      src: rr4w(22), more: [], season: "Check current trail status with the land manager.", note: "" },
    { id: "chicken-corners", partial: true, name: "Chicken Corners", area: "moab", types: ["overland"], diff: { text: "RR4W rating 2 of 10, stock tires", lvl: 1, scale: RR },
      len: { text: "RR4W: 21 mi", kind: "source" }, geo: "chicken-corners", geoNote: "Mapped: 4.7 mi of the Kane Creek section.",
      src: rr4w(6), more: [], season: "Check current trail status with the land manager.", note: "" },
    { id: "lockhart-basin", partial: true, name: "Lockhart Basin", area: "moab", types: ["overland"], diff: { text: "RR4W rating 4 of 10, 33+ in. tires", lvl: 2, scale: RR },
      len: { text: "RR4W: 50 mi", kind: "source" }, geo: "lockhart", geoNote: "Mapped: 28.6 mi of Lockhart Basin Road.",
      src: rr4w(111), more: [], season: "Check current trail status with the land manager.", note: "Remote. Carry fuel, water, and recovery gear." },
    { id: "top-of-the-world", partial: true, name: "Top of the World", area: "moab", types: ["overland"], diff: { text: "RR4W rating 6 of 10, 35+ in. tires", lvl: 3, scale: RR },
      len: { text: "RR4W: 64 mi with 25 off pavement", kind: "source" }, geo: "top-of-the-world", geoNote: "Mapped: 10.6 mi of the dirt road.",
      src: rr4w(38), more: [], season: "Check current trail status with the land manager.", note: "" },

    /* ---------------- Palo Duro / Amarillo ---------------- */
    { id: "merus-park", name: "MERUS Adventure Park trail system", area: "paloduro", types: ["rock"], diff: { text: "Color tiers: Green beginner, Blue intermediate, Black and Purple advanced to extreme", lvl: null, scale: "MERUS color ratings." },
      len: { text: "68 mi of trails (per a MERUS press release)", kind: "source" }, pt: { lat: 34.9541, lon: -101.4687, label: "MERUS Adventure Park, Claude TX" },
      geoNote: "Park entrance only. No trail lines are mapped here.",
      src: { label: "MERUS off-roading", url: "https://merusadventure.com/off-roading/" }, more: [{ label: "MERUS trail maps", url: "https://merusadventure.com/maps/" }, { label: "MERUS 68-mile mapping release", url: "https://www.einpresswire.com/article/916649200/merus-adventure-park-maps-5-500-acres-at-sub-centimeter-precision-in-texas-wide-tech-partnership" }], season: "Check the park calendar; some days are reserved for events.",
      note: "Private park, full-size 4x4 only: no ATVs, UTVs, or motorcycles. Palo Duro Canyon State Park does not allow off-roading." },
    { id: "blue-creek", name: "Blue Creek OHV Area (Lake Meredith)", area: "paloduro", types: ["trail"], diff: { text: "Not rated by NPS", lvl: null, scale: "" },
      len: { text: "Not published; 133 acres of creek bed (NPS compendium)", kind: "source" }, pt: { lat: 35.7218, lon: -101.6628, label: "Blue Creek OHV Area (approximate)" },
      geoNote: "Access point only (approximate), reached from FM 1913. Riding is in the creek bed only.",
      src: { label: "NPS Lake Meredith: Off Road Vehicles", url: "https://www.nps.gov/lamr/planyourvisit/ohv-off-highway-vehicles.htm" }, more: [{ label: "TPWD Ride Texas", url: "https://tpwd.texas.gov/state-parks/texas-off-highway-program/where-to-ride-ohvs-in-texas" }], season: "Confirm conditions with the park: (806) 857-3151.",
      note: "ATVs, ROVs, motorcycles, and full-size OHVs. Needs a no-cost NPS ORV permit and a Texas OHV decal. Helmet and eye protection required; ATVs need a whip and flag." },
    { id: "rosita-flats", name: "Rosita Flats OHV Area (Lake Meredith)", area: "paloduro", types: ["trail"], diff: { text: "Not rated by NPS", lvl: null, scale: "" },
      len: { text: "Not published; about 355 acres of designated routes (NPS compendium)", kind: "source" }, pt: { lat: 35.4655, lon: -101.8519, label: "Rosita Flats OHV Area (approximate)" },
      geoNote: "Access point only (approximate), reached from US 87/287 along the Canadian River.",
      src: { label: "NPS Lake Meredith: Off Road Vehicles", url: "https://www.nps.gov/lamr/planyourvisit/ohv-off-highway-vehicles.htm" }, more: [{ label: "TPWD Ride Texas", url: "https://tpwd.texas.gov/state-parks/texas-off-highway-program/where-to-ride-ohvs-in-texas" }], season: "Confirm conditions with the park: (806) 857-3151.",
      note: "Stay below 3,000 ft elevation. Same permit, decal, and equipment rules as Blue Creek." },

    /* ---------------- Hot Springs ---------------- */
    { id: "hsorp-park", name: "Hot Springs Off-Road Park trail system", area: "hotsprings", types: ["rock", "trail"], diff: { text: "1 to 5 diamonds (4x4 rating); ATV and dirt bike ratings are on the park map", lvl: null, scale: "Park scale: 1 diamond novice, 5 diamonds experts only." },
      len: { text: "100+ mi of marked trails, 1,200 acres", kind: "source" }, pt: { lat: 34.5362, lon: -92.9669, label: "Hot Springs Off-Road Park, 2100 Mill Creek Rd" },
      geoNote: "Park entrance only. No trail lines are mapped here.",
      src: { label: "Hot Springs Off-Road Park: Our Trails", url: "https://hotspringsoffroadpark.com/our-trails/" }, more: [], season: "Open 7 days a week, 9 a.m. to dusk, year-round (park site).",
      note: "Trail pass required. ATVs and UTVs are permitted; check the park map for each trail's rating by vehicle." },
    { id: "hsorp-fun-run", name: "Fun Run (Badge of Honor)", area: "hotsprings", types: ["rock"], diff: { text: "Jeep Badge of Honor rating 5 to 7 (1 to 10 scale)", lvl: 4, scale: "Jeep Badge of Honor scale: 1 easiest to 10 hardest." },
      len: { text: "About 1 mi (0.97, third-party listing)", kind: "source" }, pt: { lat: 34.5362, lon: -92.9669, label: "Hot Springs Off-Road Park (trail start not mapped)" },
      geoNote: "Park entrance only. The trail line is not mapped here.",
      src: { label: "TrailsOffroad: Fun Run", url: "https://www.trailsoffroad.com/US/arkansas/trails/2638-fun-run-g3-hot-springs-orv-park" }, more: [{ label: "Hot Springs Off-Road Park", url: "https://hotspringsoffroadpark.com/our-trails/" }], season: "Park hours apply.", note: "The hardest of the park's current Badge of Honor trails on the hard lines." },
    { id: "hsorp-rubicon-ridge", name: "Rubicon Ridge (Badge of Honor)", area: "hotsprings", types: ["rock"], diff: { text: "Jeep Badge of Honor rating 3 to 6 (1 to 10 scale)", lvl: 3, scale: "Jeep Badge of Honor scale: 1 easiest to 10 hardest." },
      len: { text: "About 2 mi (1.99, third-party listing)", kind: "source" }, pt: { lat: 34.5362, lon: -92.9669, label: "Hot Springs Off-Road Park (trail start not mapped)" },
      geoNote: "Park entrance only. The trail line is not mapped here.",
      src: { label: "TrailsOffroad: Rubicon Ridge", url: "https://www.trailsoffroad.com/US/arkansas/trails/2635-rubicon-ridge-d1-hot-springs-orv-park" }, more: [{ label: "Hot Springs Off-Road Park", url: "https://hotspringsoffroadpark.com/our-trails/" }], season: "Park hours apply.", note: "Steep grades, loose gravel, and off-camber sections." }
  ];
  var TYPES = {
    rock: { label: "Rock crawling", short: "Rock" },
    trail: { label: "Trail riding (ATV / UTV / OHV)", short: "Trail riding" },
    overland: { label: "Overland", short: "Overland" }
  };
  var LEVEL = ["", "Easy", "Moderate", "Hard", "Very hard", "Extreme"];
  return { list: LIST, types: TYPES, levelLabel: LEVEL, seasonNote: SEASON_CO };
})();
