#!/usr/bin/env python3
"""Generates the activity pages (offroad, overland, camping, safety) from one template.
clubs.html started from this template but is now hand-maintained (club-live), so it is not regenerated;
edit its nav by hand. hiking.html is a redirect to overland.html (Hiking was folded into Overland).
Run from the repo root: python3 tools/gen-pages.py"""
PAGES = [
  ("offroad", "Off-road", "Off-road parks and 4x4 trails", "ATV and off-road parks and 4x4 trails near your search, with the closest gas, food, and parks.",
   "Off-road parks, ATV and OHV areas, and 4x4 trails near",
   "Results come from OpenStreetMap and the TK Adventure Co. researched trail guide. onX Offroad and Trails Offroad have no public API, so we do not pull their data; each result has links to open the spot in onX Offroad or search Trails Offroad yourself. Always check land manager rules, vehicle requirements, and closures before you ride.",
   ["js/data-trails.js", "js/trail-geo.js", "js/page-offroad.js"]),
  ("overland", "Overland", "Overland routes, hikes and camps", "Multi-day overland routes, hiking trails and trailheads, camps along the way, weather radio and repeaters, and a GPX from your camp through each route.",
   "Overland routes, hikes and camps near",
   "Researched routes (Alpine Loop, Engineer Pass, Cinnamon Pass, Moab and more) use OpenStreetMap line geometry and cite their sources. Unpaved backroads, hiking trails and trailheads come straight from OpenStreetMap. The GPX joins routes with straight connector lines that are not road directions.",
   ["js/data-trails.js", "js/trail-geo.js", "js/data-camps.js", "js/page-camping.js", "js/radio.js", "js/page-overland.js"]),
  ("camping", "Camping", "Campgrounds and dispersed camping", "Campgrounds, RV parks, tent and dispersed sites, and National Forest and BLM land, with amenity filters.",
   "Campgrounds and dispersed camping near",
   "Campgrounds come from OpenStreetMap and from researched camps (Ouray, Silverton, Lake City) that cite the managing agency. An amenity shows only when the source states it; everything else says unknown. Dispersed camping rules vary by forest and BLM field office, so check with them before you go.",
   ["js/data-camps.js", "js/page-camping.js", "js/page-camping-run.js"]),
  ("safety", "Safety", "Safety and emergency services", "Hospitals and ERs, police and sheriff, fire and ranger stations, nearest towns, NOAA Weather Radio, and ham and GMRS repeaters near your overland trip.",
   "Safety and emergency services near",
   "Emergency services and towns come from OpenStreetMap, which can be incomplete in rural areas; call ahead and do not rely on one source. Weather radio comes from the National Weather Service listing and repeaters from Hearham.com, both refreshed monthly. In an emergency, call 911.",
   ["js/radio.js", "js/page-safety.js"]),
  ("clubs", "Clubs", "Club events", "Verified off-road and outdoors clubs near the researched areas, with dated upcoming events.",
   "Club events near",
   "This page is a placeholder while the Club Events design is decided. It lists the clubs and event organizers we verified for Ouray, Moab, Palo Duro and Amarillo, and Hot Springs, each with a source for its dates.",
   ["js/data-clubs.js", "js/page-clubs.js"]),
]
NAV = [("./", "Home"), ("planner.html", "Plan"), ("offroad.html", "Off-road"), ("overland.html", "Overland"), ("camping.html", "Camping"), ("clubs.html", "Clubs")]

AFTER = {
  "overland": """    <section class="card ov-soon" id="ov-gpx-soon" data-fold="gpx-soon" aria-labelledby="ov-soon-h">
      <div class="card-head"><h2 id="ov-soon-h">GPX library</h2><span class="tag gold">Coming soon</span></div>
      <p class="act-note">Sharing tracks is on the way. These are previews and do not work yet; the route builder above already makes a GPX of the routes you pick.</p>
      <div class="ov-soon-grid">
        <div class="ov-soon-card" aria-disabled="true">
          <h3>Upload a GPX <span class="soon-badge">Coming soon</span></h3>
          <p>Add a track you drove so others can see the route, with your notes on conditions.</p>
          <label class="sr-only" for="ov-up-file">GPX file (coming soon)</label>
          <input id="ov-up-file" type="file" accept=".gpx" disabled />
          <button type="button" class="btn alt" disabled>Upload GPX &middot; Coming soon</button>
        </div>
        <div class="ov-soon-card" aria-disabled="true">
          <h3>Download GPX tracks <span class="soon-badge">Coming soon</span></h3>
          <p>Browse and download overland tracks shared for this area, ready for onX, Gaia or your GPS.</p>
          <button type="button" class="btn alt" disabled>Download GPX &middot; Coming soon</button>
        </div>
      </div>
    </section>

    <section class="card ov-safety-cta">
      <div><h2>Next: safety and emergency services</h2><p>Hospitals and ERs, police and sheriff, fire and ranger stations, nearest towns, weather radio and repeaters for this area.</p></div>
      <a class="btn" id="ov-safety-link" href="safety.html">Open the safety plan</a>
    </section>

    <section class="card act-radio" id="act-radio" data-fold="radio" aria-label="Weather radio, repeaters and emergency" hidden></section>
""",
  "safety": """    <section class="card act-radio" id="act-radio" data-fold="radio" aria-label="Weather radio and repeaters" hidden></section>
    <section class="card safety-notes-card" id="safety-notes" data-fold="safety-notes" aria-label="911 and cell coverage notes"></section>
""",
}

TPL = open("tools/page-template.html").read()
for pid, short, title, desc, h1, honest, scripts in PAGES:
    nav = "\n".join('        <a%s href="%s">%s</a>' % (' class="active" aria-current="page"' if h == pid + ".html" else "", h, t) for h, t in NAV)
    tabs = "\n".join('    <a%s href="%s">%s</a>' % (' class="on" aria-current="page"' if h == pid + ".html" else "", h, t) for h, t in NAV[2:])
    extra = "\n".join('  <script src="%s"></script>' % s for s in scripts)
    out = (TPL.replace("{{ID}}", pid).replace("{{SHORT}}", short).replace("{{TITLE}}", title).replace("{{DESC}}", desc)
           .replace("{{H1}}", h1).replace("{{HONEST}}", honest).replace("{{NAV}}", nav).replace("{{TABS}}", tabs).replace("{{SCRIPTS}}", extra))
    if pid == "clubs":
        continue  # hand-maintained now; see the docstring
    out = out.replace("<!--AFTERRESULTS-->", AFTER.get(pid, ""))
    if pid == "clubs":
        out = out.replace("<!--SEARCHMODE-->", '<p class="act-placeholder"><b>Placeholder page.</b> Club Events is waiting on direction from Tyler. Until then it shows the verified clubs list below. Search a place to sort clubs by distance, or leave it empty to see every verified club.</p>')
    open(pid + ".html", "w").write(out)
    print("wrote", pid + ".html")
