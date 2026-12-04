/* Researched camping near the Alpine Loop, Engineer Pass, and Cinnamon Pass (Ouray, Silverton, Lake City).
   Researched and checked on December 4, 2026 against the manager's own page or Recreation.gov where one exists.
   kinds: rv = RV sites with hookups, tent = non-RV tent or small-camper sites, dispersed = dispersed camping, public = on National Forest or BLM land.
   amen: only facts the cited source states. A missing key means "unknown", and the site shows it as unknown.
     showers, fire (fire pit or ring), water (potable), dump, tables, pets: true | false
     toilets: "vault" | "flush" | "yes" (restrooms, type not stated) | "none"
     hookups: "full" | "partial" | "none"
     book: "reservable" | "fcfs" (first come, first served) | "both"
   Coordinates come from the manager's page, or from OpenStreetMap when the manager lists none (coordNote says which).
   Dispersed entries are area reference points, not exact sites. */
window.TT_CAMPS = (function () {
  var VO = { label: "Visit Ouray: Camping", url: "https://www.visitouray.com/camp" };
  var OSM = "Coordinates from OpenStreetMap.";
  function c(o) {
    o.type = "camp";
    o.note = o.what;
    return o;
  }
  var LIST = [
    c({ id: "c-amphitheater", name: "Amphitheater Campground", what: "35 sites, USFS (Ouray Ranger District), 2 miles from Ouray", kinds: ["tent", "rv", "public"], mgr: "US Forest Service", lat: 38.0244, lon: -107.6627, coordNote: "Coordinates from the USFS page.",
      amen: { toilets: "vault", water: true, tables: true, fire: true, hookups: "none", book: "both" }, fee: "$28 per night, $14 per extra vehicle", season: "May 23 to Oct 7, weather permitting",
      extra: "Some sites are reservable on Recreation.gov; the first-come sites are booked in person. RVs up to 35 ft fit sites 3 to 15 (per Visit Ouray and Recreation.gov).", src: { label: "USFS: Amphitheater Campground", url: "https://www.fs.usda.gov/r02/gmug/recreation/amphitheater-campground-ouray-rd" }, more: [{ label: "Recreation.gov", url: "https://www.recreation.gov/camping/campgrounds/232275" }] }),
    c({ id: "c-thistledown", name: "Thistledown Campground", what: "USFS campground on Camp Bird Road side of Ouray", kinds: ["tent", "public"], mgr: "US Forest Service", lat: 37.9933, lon: -107.7007, coordNote: OSM,
      amen: {}, fee: "", season: "",
      extra: "Visit Ouray describes tent sites. No amenity list was found on an official page, so amenities are unknown.", src: VO, more: [] }),
    c({ id: "c-angel-creek", name: "Angel Creek Campground", what: "USFS campground, tent and RV sites, near Ouray", kinds: ["tent", "rv", "public"], mgr: "US Forest Service", lat: 38.0044, lon: -107.6932, coordNote: OSM,
      amen: {}, fee: "", season: "",
      extra: "Visit Ouray describes tent and RV camping along Angel Creek. Hookups and other amenities are not stated, so they are unknown.", src: VO, more: [] }),
    c({ id: "c-mill-creek", name: "Mill Creek Campground", what: "22 sites, BLM, 14 miles southwest of Lake City on the Alpine Loop", kinds: ["tent", "rv", "public"], mgr: "Bureau of Land Management", lat: 37.9073, lon: -107.3928, coordNote: "Coordinates from the BLM and Recreation.gov listing.",
      amen: { toilets: "vault", water: true, tables: true, fire: true, hookups: "none", book: "both" }, fee: "$20 per night", season: "June to September",
      extra: "13 sites are reservable on Recreation.gov (Memorial Day to Sep 30) and 9 are first come. Hand-pump water and bear-proof food boxes.", src: { label: "BLM: Mill Creek Campground", url: "https://www.blm.gov/visit/mill-creek-campground-co" }, more: [{ label: "Recreation.gov", url: "https://www.recreation.gov/camping/campgrounds/271727" }] }),
    c({ id: "c-williams-creek", name: "Williams Creek Campground", what: "23 sites, USFS, near Lake City", kinds: ["tent", "rv", "public"], mgr: "US Forest Service", lat: 37.9216, lon: -107.3329, coordNote: "Coordinates from the USFS page.",
      amen: { toilets: "vault", water: true, fire: true, book: "fcfs" }, fee: "$20 per night, $10 per extra vehicle", season: "",
      extra: "Tables, hookups, and pets are not stated on the page, so they are unknown.", src: { label: "USFS: Williams Creek Campground", url: "https://www.fs.usda.gov/r02/gmug/recreation/williams-creek-campground-gunnison-rd" }, more: [{ label: "Recreation.gov", url: "https://www.recreation.gov/camping/poi/10165746" }] }),
    c({ id: "c-wupperman", name: "Wupperman Campground", what: "Hinsdale County campground on Lake San Cristobal, first come", kinds: ["tent", "rv"], mgr: "Hinsdale County", lat: 37.961, lon: -107.2921, coordNote: OSM,
      amen: { toilets: "vault", water: true, tables: true, fire: true, dump: true, hookups: "none", pets: true, book: "fcfs" }, fee: "$20 per night (the county page; lakecity.com has listed $15). Dump station $20, campers only", season: "",
      extra: "No reservations. Pets must be leashed or confined.", src: { label: "Hinsdale County: Wupperman Campground", url: "https://hinsdalecounty.colorado.gov/recreation-campground-boatdock" }, more: [{ label: "Wupperman rules (PDF)", url: "https://hinsdalecounty.colorado.gov/sites/g/files/lrnvjt1826/files/documents/Wupperman%20Rules%202026.pdf" }] }),
    c({ id: "c-south-mineral", name: "South Mineral Campground", what: "26 sites, San Juan National Forest, about 6 miles west of Silverton on Forest Rd 585", kinds: ["tent", "public"], mgr: "US Forest Service", lat: 37.8056, lon: -107.7751, coordNote: "Coordinates from the USFS page.",
      amen: { pets: true, book: "fcfs" }, fee: "$40 per night, up to 8 people per site", season: "Late May to September",
      extra: "All sites are first come. Dogs must be leashed. The page lists no toilets or water, so those are unknown.", src: { label: "USFS: South Mineral Campground", url: "https://www.fs.usda.gov/r02/sanjuan/recreation/south-mineral-campground" }, more: [] }),
    c({ id: "c-anvil", name: "Anvil Designated Camping Area (Forest Rd 585)", what: "USFS designated dispersed camping near South Mineral Creek", kinds: ["dispersed", "tent", "public"], mgr: "US Forest Service", lat: 37.8212, lon: -107.7196, coordNote: OSM + " Area reference point.",
      amen: {}, fee: "", season: "",
      extra: "USFS: dispersed camping along Forest Rd 585 is allowed only in designated areas (Anvil, Bear, Sultan). Do not camp within 100 ft of water. Very busy.", src: { label: "USFS: South Mineral Campground page (designated areas)", url: "https://www.fs.usda.gov/r02/sanjuan/recreation/south-mineral-campground" }, more: [] }),
    c({ id: "c-sultan", name: "Sultan Designated Camping Area (Forest Rd 585)", what: "USFS designated dispersed camping near South Mineral Creek", kinds: ["dispersed", "tent", "public"], mgr: "US Forest Service", lat: 37.821, lon: -107.7199, coordNote: OSM + " Area reference point.",
      amen: {}, fee: "", season: "",
      extra: "Same rules as Anvil: designated areas only, 100 ft from water.", src: { label: "USFS: South Mineral Campground page (designated areas)", url: "https://www.fs.usda.gov/r02/sanjuan/recreation/south-mineral-campground" }, more: [] }),
    c({ id: "c-burrows-park", name: "Alpine Loop dispersed camping, Burrows Park area", what: "Dispersed sites along the Alpine Loop between Capitol City and Animas Forks", kinds: ["dispersed", "tent", "public"], mgr: "BLM / US Forest Service (land status mixed)", lat: 37.9367, lon: -107.4608, coordNote: OSM + " Area reference point; sites are scattered.",
      amen: {}, fee: "", season: "",
      extra: "BLM brochure: no camping or campfires within 800 ft of Animas Forks Historic Site or within 150 ft of historic buildings; not all land is public. Visit Ouray's BLM summary: dispersed stays are generally limited to 14 days in 28. No facilities are listed.", src: { label: "BLM: Alpine Loop Back Country Byway", url: "https://www.blm.gov/visit/alpine-loop-back-country-byway" }, more: [{ label: "BLM Alpine Loop brochure (PDF)", url: "https://www.blm.gov/sites/default/files/docs/2023-03/2023_Alpine%20Loop%20Brochure.pdf" }, VO] }),
    c({ id: "c-cunningham", name: "Cunningham Gulch dispersed camping (BLM)", what: "Dispersed sites near Silverton, tagged as BLM in OpenStreetMap", kinds: ["dispersed", "tent", "public"], mgr: "BLM (per OpenStreetMap)", lat: 37.7933, lon: -107.5778, coordNote: OSM + " Center of six mapped sites.",
      amen: {}, fee: "", season: "",
      extra: "The managing agency comes from OpenStreetMap only. Confirm with the BLM Gunnison Field Office, 970-642-4940. No facilities are listed.", src: { label: "BLM: Alpine Loop Back Country Byway", url: "https://www.blm.gov/visit/alpine-loop-back-country-byway" }, more: [] }),
    c({ id: "c-koa", name: "Ouray KOA Holiday", what: "RV (up to 50 amp) and tent sites, 225 CR 23, Ridgway, about 10 miles north of Ouray", kinds: ["rv", "tent"], mgr: "Private (KOA)", lat: 38.0807, lon: -107.7065, coordNote: OSM,
      amen: { fire: true, tables: true, hookups: "full", pets: true, book: "reservable" }, fee: "", season: "Opens May 1",
      extra: "Tent sites have a gravel pad, fire pit, and picnic table per KOA. Dog park and pet-friendly areas. Showers are not stated for the campground itself.", src: { label: "Ouray KOA Holiday", url: "https://koa.com/campgrounds/ouray/" }, more: [VO] }),
    c({ id: "c-4j", name: "4J+1+1 RV Park & Campground", what: "58 RV and 10 tent sites in Ouray", kinds: ["rv", "tent"], mgr: "Private", lat: 38.025, lon: -107.6744, coordNote: OSM,
      amen: { showers: true, toilets: "yes", hookups: "full", pets: true, book: "reservable" }, fee: "RV $64 to $80, tent $46 to $52 (two people)", season: "May 1 to Oct 15",
      extra: "45 sites with full hookups, 22 with 50 amp. Reservations by phone, 970-325-4418.", src: { label: "4J+1+1 RV Park: Camp Sites", url: "https://www.4jrvpark.com/camp-sites/" }, more: [VO] }),
    c({ id: "c-riverside", name: "Ouray Riverside Resort RV Park", what: "Riverfront RV sites with full hookups, north of Ouray", kinds: ["rv"], mgr: "Private", lat: 38.0365, lon: -107.6712, coordNote: "Approximate, near the 1700 N Main St RV entrance.",
      amen: { hookups: "full", pets: true, book: "reservable" }, fee: "", season: "Open year-round",
      extra: "Riverfront sites with water, sewer, and 20/30/50 amp electric, for rigs up to 45 ft. Other amenities are not itemized, so they are unknown.", src: { label: "Ouray Riverside Resort: RV Park", url: "https://www.ourayriversideresort.com/rvpark" }, more: [VO] }),
    c({ id: "c-silver-summit", name: "Silver Summit RV Park", what: "RV park in Silverton with Jeep rentals", kinds: ["rv"], mgr: "Private", lat: 37.8054, lon: -107.6668, coordNote: OSM,
      amen: { hookups: "full", book: "reservable" }, fee: "", season: "",
      extra: "All spaces have water, electric (20, 30, 50 amp), and sewer. Free Wi-Fi. Other amenities are unknown.", src: { label: "Silver Summit RV Park", url: "https://www.silversummitrvpark.com/" }, more: [] }),
    c({ id: "c-silverton-lakes", name: "Silverton Lakes RV Park", what: "Full-service RV sites and tent camping, 2100 Kendall St, Silverton", kinds: ["rv", "tent"], mgr: "Private", lat: 37.8165, lon: -107.6531, coordNote: OSM,
      amen: { showers: true, toilets: "yes", tables: true, hookups: "full", book: "reservable" }, fee: "", season: "",
      extra: "30/50 amp, water and sewer at most sites. Bathhouses and laundry. Sells out in July and August.", src: { label: "Silverton Lakes RV Park", url: "https://www.silvertonlakes.com/rv-sites" }, more: [] }),
    c({ id: "c-molas", name: "Molas Lake Park & Campground", what: "62 sites, 5 miles south of Silverton on US 550", kinds: ["tent", "rv"], mgr: "Town of Silverton / San Juan County", lat: 37.7498, lon: -107.6816, coordNote: OSM,
      amen: { showers: true, toilets: "vault", water: true, tables: true, hookups: "none", dump: false, pets: true }, fee: "", season: "",
      extra: "Hot showers $5. Potable water at the office. No hookups; the nearest dump station is in Silverton. Leashed pets welcome. ATVs and OHVs are not allowed at Molas Lake.", src: { label: "Molas Lake Park and Campground", url: "https://www.molaslake.com/" }, more: [] }),
    c({ id: "c-elkhorn", name: "Elkhorn RV Resort", what: "23 full-hookup RV sites at the edge of Lake City", kinds: ["rv"], mgr: "Private", lat: 38.0348, lon: -107.3158, coordNote: OSM,
      amen: { showers: true, toilets: "yes", water: true, fire: true, tables: true, hookups: "full", pets: true, book: "reservable" }, fee: "", season: "",
      extra: "30/50 amp, water and sewer. Bathhouse, laundry, community fire pit. Pet-friendly RV sites.", src: { label: "Elkhorn RV Resort", url: "https://www.elkhornrvresort.com/" }, more: [] }),
    c({ id: "c-grizzly", name: "Grizzly RT RV Park", what: "6 large full-hookup RV sites on CR 30 near Lake City", kinds: ["rv"], mgr: "Private", lat: 37.9032, lon: -107.4096, coordNote: OSM,
      amen: { hookups: "full", book: "reservable" }, fee: "", season: "",
      extra: "50 amp full hookups. Other amenities are not stated on the site, so they are unknown.", src: { label: "Grizzly RT RV Park", url: "https://www.grizzlyrtrvpark.com/" }, more: [] })
  ];
  var KINDS = {
    rv: "RV hookups",
    tent: "Tent sites",
    dispersed: "Dispersed",
    public: "National Forest / BLM land"
  };
  var AMEN = [
    { key: "showers", label: "Showers", bool: true },
    { key: "fire", label: "Fire pit / ring", bool: true },
    { key: "toilets", label: "Toilets", bool: false },
    { key: "water", label: "Potable water", bool: true },
    { key: "hookups", label: "Hookups", bool: false },
    { key: "dump", label: "Dump station", bool: true },
    { key: "tables", label: "Picnic tables", bool: true },
    { key: "pets", label: "Pets allowed", bool: true },
    { key: "book", label: "Booking", bool: false }
  ];
  return { list: LIST, kinds: KINDS, amenities: AMEN, checked: "December 4, 2026" };
})();
