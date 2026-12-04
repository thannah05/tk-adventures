/* Shared activity list and a mutable catalog that the active pack or OpenStreetMap fill at runtime.
   featured on restaurant records is reserved for a future paid-placement model and must not surface sponsored UI yet. */
window.TT_DATA = (function () {
  var ACTIVITIES = [
    { id: "offroad", label: "Off-road trails", hint: "Passes, parks & 4x4 routes" },
    { id: "hiking", label: "Hiking", hint: "Trails, falls & overlooks" },
    { id: "fishing", label: "Fishing", hint: "Rivers, lakes & reservoirs" },
    { id: "scenic", label: "Scenic drives", hint: "Highways & overlooks" },
    { id: "photo", label: "Photography", hint: "Golden-hour spots" }
  ];
  var SKILLS = ["Newbie", "Novice", "Intermediate", "Experienced"];
  var TYPE_LABEL = { fuel: "Fuel", water: "Water refill", food: "Food stop", air: "Air-up spot", trash: "Trash dump", camp: "Camping" };
  return {
    OURAY: { lat: 38.0228, lon: -107.6714 },
    ACTIVITIES: ACTIVITIES,
    SKILLS: SKILLS,
    TYPE_LABEL: TYPE_LABEL,
    TRAILS: [],
    HEADLINE: [],
    COMMENTS: {},
    ITEMS: [],
    RESTAURANTS: [],
    BREWERIES: [],
    LODGING: [],
    QUICKSTOPS: [],
    CAMPS: [],
    OFFROAD: [],
    STATE_PARKS: [],
    NATIONAL_PARKS: [],
    LAKES: [],
    HIKING_AREAS: [],
    curated: true,
    sourceLabel: "",
    sourceNote: "",
    checked: "December 4, 2026",
    trailsTitle: "Trails & Badges",
    badgeProgram: null,
    packId: "ouray"
  };
})();
