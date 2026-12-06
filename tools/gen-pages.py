#!/usr/bin/env python3
"""Generates the activity pages (offroad, overland, hiking, camping, clubs) from one template.
Run from the repo root: python3 tools/gen-pages.py"""
PAGES = [
  ("offroad", "Off-road", "Off-road parks and 4x4 trails", "ATV and off-road parks and 4x4 trails near your search, with the closest gas, food, and parks.",
   "Off-road parks, ATV and OHV areas, and 4x4 trails near",
   "Results come from OpenStreetMap and the TK Adventure Co. researched trail guide. onX Offroad and Trails Offroad have no public API, so we do not pull their data; each result has links to open the spot in onX Offroad or search Trails Offroad yourself. Always check land manager rules, vehicle requirements, and closures before you ride.",
   ["js/data-trails.js", "js/trail-geo.js", "js/page-offroad.js"]),
  ("overland", "Overland", "Overland routes and camps", "Multi-day overland routes, camps along the way, and a GPX from your camp through each route.",
   "Overland routes and camps near",
   "Researched routes (Alpine Loop, Engineer Pass, Cinnamon Pass, Moab and more) use OpenStreetMap line geometry and cite their sources. Unpaved backroads come straight from OpenStreetMap. The GPX joins routes with straight connector lines that are not road directions.",
   ["js/data-trails.js", "js/trail-geo.js", "js/data-camps.js", "js/page-camping.js", "js/page-overland.js"]),
  ("hiking", "Hiking", "Hiking trails nearby", "The closest hiking trails and trailheads to your search, plus gas, food, and parks.",
   "Hiking trails closest to",
   "Trails come from OpenStreetMap, closest first, plus researched hikes for Ouray, Moab, Palo Duro, and Hot Springs. Check the managing agency for closures and conditions.",
   ["js/page-hiking.js"]),
  ("camping", "Camping", "Campgrounds and dispersed camping", "Campgrounds, RV parks, tent and dispersed sites, and National Forest and BLM land, with amenity filters.",
   "Campgrounds and dispersed camping near",
   "Campgrounds come from OpenStreetMap and from researched camps (Ouray, Silverton, Lake City) that cite the managing agency. An amenity shows only when the source states it; everything else says unknown. Dispersed camping rules vary by forest and BLM field office, so check with them before you go.",
   ["js/data-camps.js", "js/page-camping.js", "js/page-camping-run.js"]),
  ("clubs", "Clubs", "Club events", "Verified off-road and outdoors clubs near the researched areas, with dated upcoming events.",
   "Club events near",
   "This page is a placeholder while the Club Events design is decided. It lists the clubs and event organizers we verified for Ouray, Moab, Palo Duro and Amarillo, and Hot Springs, each with a source for its dates.",
   ["js/data-clubs.js", "js/page-clubs.js"]),
]
NAV = [("./", "Home"), ("planner.html", "Plan"), ("offroad.html", "Off-road"), ("overland.html", "Overland"), ("hiking.html", "Hiking"), ("camping.html", "Camping"), ("clubs.html", "Clubs")]

TPL = open("tools/page-template.html").read()
for pid, short, title, desc, h1, honest, scripts in PAGES:
    nav = "\n".join('        <a%s href="%s">%s</a>' % (' class="active" aria-current="page"' if h == pid + ".html" else "", h, t) for h, t in NAV)
    tabs = "\n".join('    <a%s href="%s">%s</a>' % (' class="on" aria-current="page"' if h == pid + ".html" else "", h, t) for h, t in NAV[2:])
    extra = "\n".join('  <script src="%s"></script>' % s for s in scripts)
    out = (TPL.replace("{{ID}}", pid).replace("{{SHORT}}", short).replace("{{TITLE}}", title).replace("{{DESC}}", desc)
           .replace("{{H1}}", h1).replace("{{HONEST}}", honest).replace("{{NAV}}", nav).replace("{{TABS}}", tabs).replace("{{SCRIPTS}}", extra))
    if pid == "clubs":
        out = out.replace("<!--SEARCHMODE-->", '<p class="act-placeholder"><b>Placeholder page.</b> Club Events is waiting on direction from Tyler. Until then it shows the verified clubs list below. Search a place to sort clubs by distance, or leave it empty to see every verified club.</p>')
    open(pid + ".html", "w").write(out)
    print("wrote", pid + ".html")
