/* Curated Hot Springs, AR pack. Listings checked against public sources on December 4, 2026.
   featured: reserved for a future paid-placement model. Do not surface sponsored UI until that program exists. */
window.TT_PACK_HOTSPRINGS = (function () {
  var CHECKED = "December 4, 2026";
  var RESTAURANTS = [
    { id: "hsr-morrisons", name: "Morrison's Fried Pies", kind: "Pie shop", note: "1333 Albert Pike Rd, Hot Springs", lat: 34.4940446, lon: -93.0795242, rating: 4.9, ratingCount: 332, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-goat", name: "The GOAT", kind: "Mediterranean", note: "228 Cornerstone Blvd, Hot Springs", lat: 34.46039, lon: -93.05999, rating: 4.8, ratingCount: 1381, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-maeposas", name: "Maeposas", kind: "Italian", note: "420 Malvern Ave, Hot Springs", lat: 34.5075320, lon: -93.0509292, rating: 4.8, ratingCount: 249, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-vault", name: "VAULT", kind: "American", note: "723 Central Ave #100, Hot Springs", lat: 34.5095715, lon: -93.0539008, rating: 4.7, ratingCount: 1207, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-pancake", name: "The Pancake Shop", kind: "Breakfast", note: "216 Central Ave, Hot Springs", lat: 34.5172196, lon: -93.0542221, rating: 4.6, ratingCount: 2559, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-rockys", name: "Rocky's Corner", kind: "Pizza", note: "2600 Central Ave, Hot Springs", lat: 34.48478, lon: -93.05975, rating: 4.6, ratingCount: 3079, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-porterhouse", name: "The Porterhouse", kind: "Steakhouse", note: "707 Central Ave, Hot Springs", lat: 34.5101842, lon: -93.0539108, rating: 4.4, ratingCount: 1678, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false },
    { id: "hsr-steinhaus", name: "Steinhaus Keller", kind: "German", note: "801 Central Ave #15, Hot Springs", lat: 34.5088, lon: -93.0539, rating: 4.4, ratingCount: 2481, ratingSource: "Google", ratingChecked: CHECKED, url: "", featured: false }
  ];
  var BREWERIES = [
    { id: "hsb-sqzbx", name: "SQZBX Pizza Joint & Brewery", town: "Hot Springs", note: "236 Ouachita Ave, Hot Springs", lat: 34.50721, lon: -93.05629, rating: 4.6, ratingCount: 1411, ratingSource: "Google", ratingChecked: CHECKED, url: "https://sqzbx.com/" },
    { id: "hsb-superior", name: "Superior Bathhouse Brewery", town: "Hot Springs", note: "329 Central Ave, in the historic Superior Bathhouse", lat: 34.51487, lon: -93.05335, rating: 4.4, ratingCount: 2128, ratingSource: "Google", ratingChecked: CHECKED, url: "https://www.superiorbathhouse.com/" },
    { id: "hsb-bubbas", name: "Bubba's Brews (Lake Hamilton)", town: "Hot Springs", note: "1252 Airport Rd, Hot Springs", lat: 34.4881441, lon: -93.0906458, rating: 4.2, ratingCount: null, ratingSource: "Google", ratingChecked: CHECKED, url: "https://bubbabrews.org/" }
  ];
  var LODGING = [
    { id: "hsl-arlington", name: "The Arlington Resort Hotel & Spa", area: "Downtown / Bathhouse Row", price: "", tags: ["Historic hotel", "Thermal baths"], w: { offroad: 1, hiking: 3, fishing: 1, scenic: 3, photo: 3 }, ext: false, lat: 34.5169675, lon: -93.0524896, url: "https://www.arlingtonhotel.com/", source: "arlingtonhotel.com", sourceUrl: "https://www.arlingtonhotel.com/" },
    { id: "hsl-hale", name: "Hotel Hale", area: "Bathhouse Row", price: "", tags: ["Historic bathhouse", "Suites"], w: { offroad: 1, hiking: 3, fishing: 1, scenic: 3, photo: 3 }, ext: false, lat: 34.5145163, lon: -93.0533724, url: "https://www.hotelhale.com/", source: "hotelhale.com", sourceUrl: "https://www.hotelhale.com/" },
    { id: "hsl-waters", name: "The Waters Hotel", area: "Downtown / Central Avenue", price: "", tags: ["Historic hotel", "Downtown"], w: { offroad: 1, hiking: 3, fishing: 1, scenic: 3, photo: 2 }, ext: false, lat: 34.5148433, lon: -93.0537731, url: "https://thewatershs.com/", source: "thewatershs.com", sourceUrl: "https://thewatershs.com/" },
    { id: "hsl-gulpha", name: "Gulpha Gorge Campground", area: "Hot Springs National Park", price: "", tags: ["NPS campground", "Trail access"], w: { offroad: 1, hiking: 4, fishing: 1, scenic: 3, photo: 3 }, ext: true, lat: 34.5244601, lon: -93.0365240, url: "https://www.nps.gov/hosp/planyourvisit/campground.htm", source: "National Park Service", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/campground.htm" }
  ];
  var TRAILS = [
    { id: "hs-promenade", headline: true, name: "Grand Promenade", lat: 34.5145, lon: -93.0534, elev: "619–717 ft", diff: "Easy", season: "Year-round", badge: null, noCell: false, note: "0.5-mile paved National Recreation Trail above Bathhouse Row", blurb: "Official NPS trail and the downtown entry to many Hot Springs and North Mountain trails, with access from Reserve Street, Fountain Street, Stephen's Balustrade, and behind Fordyce Bathhouse.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm" },
    { id: "hs-peak", headline: true, name: "Peak Trail", lat: 34.5172768, lon: -93.0462177, elev: "644–1,044 ft", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "0.6 mile one way to Hot Springs Mountain Tower", blurb: "Official NPS trail from the Grand Promenade up to Hot Springs Mountain Tower. The start is paved, then turns to gravel, with a typical grade of about 12.6 percent.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/directions-to-trails.htm" },
    { id: "hs-hsmountain", headline: true, name: "Hot Springs Mountain Trail", lat: 34.5172768, lon: -93.0462177, elev: "952–994 ft", diff: "Easy", season: "Year-round", badge: null, noCell: false, note: "1.7-mile loop around the mountain top", blurb: "Official NPS easy stroll around the top of Hot Springs Mountain, with several scenic overlooks near the tower.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm" },
    { id: "hs-gulpha", headline: true, name: "Gulpha Gorge Trail", lat: 34.5244601, lon: -93.0365240, elev: "530–968 ft", diff: "Difficult", season: "Year-round", badge: null, noCell: false, note: "0.6 mile, steep climb from the campground", blurb: "Official NPS trail connecting Gulpha Gorge Campground to other park trails. The westbound climb from the campground is steep, with a typical grade of about 13.8 percent.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/directions-to-trails.htm" },
    { id: "hs-goatrock", headline: true, name: "Goat Rock Trail", lat: 34.5244601, lon: -93.0365240, elev: "886–1,067 ft", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "1.1 miles; access from North Mountain Overlook or Gulpha Gorge", blurb: "Official NPS trail. The park notes limited parking at the North Mountain Overlook, with the trailhead south of the parking area, and access also via the Gulpha Gorge Trail from the campground. Coordinates here mark the Gulpha Gorge Campground access.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/directions-to-trails.htm" },
    { id: "hs-oertel", headline: true, name: "Oertel Trail", lat: 34.5145, lon: -93.0534, elev: "670–863 ft", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "1.4 miles from the Grand Promenade; formerly Dead Chief Trail", blurb: "Official NPS trail reached from Stephen's Balustrade and the Grand Promenade. The park notes that some older maps still label it Dead Chief Trail.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm" },
    { id: "hs-sunset", headline: true, name: "Sunset Trail", lat: 34.5244601, lon: -93.0365240, elev: "", diff: "Difficult", season: "Year-round", badge: null, noCell: false, note: "About 10 miles one way, or a 13–17 mile loop", blurb: "The longest official trail in Hot Springs National Park, often split into West Mountain, Sugarloaf Mountain, and Stonebridge Road sections. The Stonebridge section reaches Gulpha Gorge Campground, used here as an access point. Follow orange blazes and stay on the maintained trail.", months: [1, 12], act: "hiking", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/trails.htm" },
    { id: "hs-northwoods", headline: true, name: "Northwoods Trails", lat: 34.5357488, lon: -93.0633206, elev: "", diff: "Easy to difficult", season: "Year-round", badge: null, noCell: false, note: "Municipal trail system; Waterworks area access off Pineland Drive", blurb: "The city and Visit Hot Springs describe Northwoods as a local trail system with several trailheads, including the Waterworks area at 300 Pineland Drive. Confirm current maps and allowed uses before you go.", months: [1, 12], act: "hiking", source: "Visit Hot Springs", sourceUrl: "https://www.hotsprings.org/maps/northwoods/" },
    { id: "hs-caddobend", headline: true, name: "Caddo Bend Trail", lat: 34.6180258, lon: -93.1800403, elev: "", diff: "Moderate", season: "Year-round", badge: null, noCell: false, note: "About 4 miles at Lake Ouachita State Park", blurb: "Official Arkansas State Parks trail around the Point 50 peninsula at Lake Ouachita State Park, reached from the park (5451 Mountain Pine Rd). Coordinates mark the state park.", months: [1, 12], act: "hiking", source: "Arkansas State Parks, Lake Ouachita State Park", sourceUrl: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park" },
    { id: "hs-wolfpen", headline: true, name: "Wolf Pen Gap OHV Trails", lat: 34.452467, lon: -94.027031, elev: "", diff: "Varies by route", season: "Seasonal; typically early March through October 31, plus listed holidays", badge: null, noCell: true, note: "Ouachita National Forest OHV complex near Mena, about 55 miles west of Hot Springs", blurb: "Official USFS Wolf Pen Gap Trail Complex in the Ouachita National Forest, Mena-Oden Ranger District. The Forest Service lists 34.452467, -94.027031 and four trailheads (West, South, East, North). Routes can close after heavy rain; confirm hours with the district office. This area is outside a 50-mile radius of downtown Hot Springs and inside a 75-mile radius.", months: [3, 10], act: "offroad", source: "USFS Ouachita National Forest", sourceUrl: "https://www.fs.usda.gov/r08/ouachita/recreation/wolf-pen-gap" }
  ];
  var ITEMS = [
    { id: "hsa-bathhouse", act: "scenic", title: "Bathhouse Row and Fordyce Bathhouse Visitor Center", desc: "The park visitor center in the historic Fordyce Bathhouse, on the downtown row of bathhouses.", lat: 34.5145, lon: -93.0534, months: [1, 12], source: "NPS Hot Springs National Park", url: "https://www.nps.gov/hosp/index.htm" },
    { id: "hsa-tower", act: "photo", title: "Hot Springs Mountain Tower", desc: "Observation tower on Hot Springs Mountain, reached by park road or the Peak Trail.", lat: 34.5172768, lon: -93.0462177, months: [1, 12], trail: "hs-peak", source: "NPS Hot Springs National Park", url: "https://www.nps.gov/hosp/planyourvisit/directions-to-trails.htm" },
    { id: "hsa-garvan", act: "scenic", title: "Garvan Woodland Gardens", desc: "Botanical garden on Lake Hamilton, operated with the University of Arkansas.", lat: 34.4362156, lon: -93.0483125, months: [1, 12], source: "Garvan Woodland Gardens", url: "https://garvangardens.org/" },
    { id: "hsa-ouachita", act: "fishing", title: "Lake Ouachita State Park", desc: "Arkansas state park on Lake Ouachita, with hiking, camping, and fishing access.", lat: 34.6180258, lon: -93.1800403, months: [1, 12], trail: "hs-caddobend", source: "Arkansas State Parks", url: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park" }
  ];
  TRAILS.forEach(function (t) {
    ITEMS.unshift({ id: "hst-" + t.id, act: t.act, title: t.name, desc: (t.diff ? t.diff + ". " : "") + t.note, lat: t.lat, lon: t.lon, months: t.months, trail: t.id, source: t.source, url: t.sourceUrl });
  });
  var QUICKSTOPS = [
    { id: "hsq-f1", type: "fuel", name: "Central Avenue / US 70 fuel", note: "Several stations along Central Avenue and US 70 in town; fill before heading into the national forest", lat: 34.5038, lon: -93.0552 }
  ];
  var CAMPS = [
    { id: "hsc-gulpha", type: "camp", name: "Gulpha Gorge Campground", note: "National Park Service campground with trail access", lat: 34.5244601, lon: -93.0365240 }
  ];

  var OFFROAD = [
    { id: "ho-wolfpen", name: "Wolf Pen Gap OHV Trails", kind: "OHV area", note: "Official USFS OHV complex in the Ouachita National Forest near Mena, about 55 miles west of Hot Springs. Seasonal; typically early March through October 31, plus listed holidays. Appears inside a 75-mile current-location radius, not a 50-mile search from downtown.", lat: 34.452467, lon: -94.027031, url: "https://www.fs.usda.gov/r08/ouachita/recreation/wolf-pen-gap", source: "USFS Ouachita National Forest", sourceUrl: "https://www.fs.usda.gov/r08/ouachita/recreation/wolf-pen-gap" }
  ];
  var STATE_PARKS = [
    { id: "hsp-catherine", name: "Lake Catherine State Park", kind: "State park", note: "Arkansas state park on Lake Catherine, about 9 miles from Hot Springs, at 1200 Catherine Park Road.", lat: 34.4379216, lon: -92.9179984, url: "https://www.arkansasstateparks.com/parks/lake-catherine-state-park", source: "Arkansas State Parks", sourceUrl: "https://www.arkansasstateparks.com/parks/lake-catherine-state-park" },
    { id: "hsp-ouachita", name: "Lake Ouachita State Park", kind: "State park", note: "Arkansas state park on Lake Ouachita at 5451 Mountain Pine Road, about 10 miles from Hot Springs.", lat: 34.6180258, lon: -93.1800403, url: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park", source: "Arkansas State Parks", sourceUrl: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park" },
    { id: "hsp-degray", name: "DeGray Lake Resort State Park", kind: "State park", note: "Arkansas state park and resort on DeGray Lake, about 19 miles south of Hot Springs.", lat: 34.2457469, lon: -93.1479064, url: "https://www.arkansasstateparks.com/parks/degray-lake-resort-state-park", source: "Arkansas State Parks", sourceUrl: "https://www.arkansasstateparks.com/parks/degray-lake-resort-state-park" },
    { id: "hsp-petitjean", name: "Petit Jean State Park", kind: "State park", note: "Arkansas's first state park, about 44 miles northeast of Hot Springs.", lat: 35.1289589, lon: -92.9194190, url: "https://www.arkansasstateparks.com/parks/petit-jean-state-park", source: "Arkansas State Parks", sourceUrl: "https://www.arkansasstateparks.com/parks/petit-jean-state-park" }
  ];
  var NATIONAL_PARKS = [
    { id: "hnp-hotsprings", name: "Hot Springs National Park", kind: "National park", note: "National park in downtown Hot Springs, including Bathhouse Row and the surrounding mountain trails.", lat: 34.5136, lon: -93.0535, url: "https://www.nps.gov/hosp/", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/" },
    { id: "hnp-ouachita", name: "Ouachita National Forest", kind: "National forest", note: "National forest west of Hot Springs, including the Wolf Pen Gap OHV complex and many hiking trails.", lat: 34.5038, lon: -93.4, url: "https://www.fs.usda.gov/r08/ouachita", source: "USFS Ouachita National Forest", sourceUrl: "https://www.fs.usda.gov/r08/ouachita" }
  ];
  var LAKES = [
    { id: "hlk-hamilton", name: "Lake Hamilton", kind: "Lake / fishing", note: "Public reservoir on the southern edge of Hot Springs, used for boating and fishing. Confirm licenses and access points.", lat: 34.425335, lon: -93.088864, url: "https://www.hotsprings.org/", source: "Visit Hot Springs", sourceUrl: "https://www.hotsprings.org/" },
    { id: "hlk-catherine", name: "Lake Catherine", kind: "Lake / fishing", note: "Reservoir at Lake Catherine State Park, about 9 miles from Hot Springs, with a marina and fishing access.", lat: 34.4379216, lon: -92.9179984, url: "https://www.arkansasstateparks.com/parks/lake-catherine-state-park", source: "Arkansas State Parks", sourceUrl: "https://www.arkansasstateparks.com/parks/lake-catherine-state-park" },
    { id: "hlk-ouachita", name: "Lake Ouachita", kind: "Lake / fishing", note: "Arkansas's largest lake, reached from Lake Ouachita State Park and surrounding public lands.", lat: 34.6180258, lon: -93.1800403, url: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park", source: "Arkansas State Parks", sourceUrl: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park" }
  ];
  var HIKING_AREAS = [
    { id: "hh-sunset", name: "Sunset Trail", kind: "Hiking area", note: "The longest official trail in Hot Springs National Park, often split into West Mountain, Sugarloaf Mountain, and Stonebridge Road sections.", lat: 34.5244601, lon: -93.0365240, url: "https://www.nps.gov/hosp/planyourvisit/trails.htm", source: "NPS Hot Springs National Park", sourceUrl: "https://www.nps.gov/hosp/planyourvisit/trails.htm" },
    { id: "hh-northwoods", name: "Northwoods Trails", kind: "Hiking area", note: "Municipal trail system, including the Waterworks area at 300 Pineland Drive.", lat: 34.5357488, lon: -93.0633206, url: "https://www.hotsprings.org/maps/northwoods/", source: "Visit Hot Springs", sourceUrl: "https://www.hotsprings.org/maps/northwoods/" },
    { id: "hh-caddobend", name: "Caddo Bend Trail", kind: "Hiking area", note: "About 4 miles at Lake Ouachita State Park, around the Point 50 peninsula.", lat: 34.6180258, lon: -93.1800403, url: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park", source: "Arkansas State Parks, Lake Ouachita State Park", sourceUrl: "https://www.arkansasstateparks.com/parks/lake-ouachita-state-park" }
  ];
  return {
    id: "hotsprings",
    label: "Hot Springs",
    name: "Hot Springs",
    state: "AR",
    region: "Garland County, Arkansas",
    center: { lat: 34.5038, lon: -93.0552 },
    radiusMi: 75,
    aliases: ["hot springs", "hot springs ar", "hot springs arkansas", "hot springs national park"],
    timezone: "America/Chicago",
    curated: true,
    sourceLabel: "Curated public listings",
    sourceNote: "Listings for Hot Springs and Hot Springs National Park were checked against official and public sources on December 4, 2026. They are a starting point, not recommendations. Coordinates are approximate.",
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
