#!/usr/bin/env python3
"""Build data/ohv-parks.json: verified nationwide U.S. OHV & Off-Road Parks dataset.

Combines:
  1. OpenStreetMap (ODbL) via QLever OSM Planet SPARQL (https://qlever.dev/api/osm-planet)
  2. U.S. Forest Service Enterprise Data Warehouse (EDW_RecreationOpportunities_01)
  3. Curated verified U.S. OHV destinations from pre-reset tk-adventures (f7c3a7c)

Filters strictly to the 50 U.S. states + DC using point-in-polygon state boundaries,
removes non-park businesses/junk, merges & deduplicates by proximity and name, and
writes compact JSON to data/ohv-parks.json.

Usage: python3 tools/build-ohv-parks.py
"""
import html
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "ohv-parks.json")
UA = "tk-adventures-ohv-builder/1.0 (https://github.com/thannah05/tk-adventures)"

US_STATES_URL = "https://raw.githubusercontent.com/PublicaMundi/MappingAPI/master/data/geojson/us-states.json"
US_STATES_CACHE = "/tmp/us-states.json"

STATE_NAME_TO_CODE = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR",
    "California": "CA", "Colorado": "CO", "Connecticut": "CT", "Delaware": "DE",
    "District of Columbia": "DC", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI",
    "Idaho": "ID", "Illinois": "IL", "Indiana": "IN", "Iowa": "IA",
    "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME",
    "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN",
    "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE",
    "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM",
    "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH",
    "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA", "Rhode Island": "RI",
    "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX",
    "Utah": "UT", "Vermont": "VT", "Virginia": "VA", "Washington": "WA",
    "West Virginia": "WV", "Wisconsin": "WI", "Wyoming": "WY",
}
VALID_STATE_CODES = set(STATE_NAME_TO_CODE.values())

# Curated verified US OHV destinations carried forward from pre-reset tk-adventures (f7c3a7c)
CURATED_PRE_RESET = [
    {
        "id": "tk-merus",
        "name": "MERUS Adventure Park",
        "lat": 34.95442,
        "lon": -101.46860,
        "state": "TX",
        "city": "Claude",
        "kind": "Off-Road Park",
        "operator": "MERUS Adventure",
        "vehicles": ["4x4", "UTV"],
        "website": "https://merusadventure.com/",
        "fee": "yes",
        "description": "5,500-acre private off-road and overlanding park on the eastern rim of Palo Duro Canyon with guided and self-guided 4x4 trails from green to extreme.",
        "source": "TK Adventures (verified)",
    },
    {
        "id": "tk-sandflats",
        "name": "Sand Flats Recreation Area",
        "lat": 38.57540,
        "lon": -109.51220,
        "state": "UT",
        "city": "Moab",
        "kind": "OHV Area",
        "operator": "Grand County / BLM",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.grandcountyutah.net/287/Sand-Flats-Recreation-Area",
        "fee": "yes",
        "description": "Iconic slickrock OHV recreation area east of Moab, home to Hell's Revenge and Fins & Things 4x4 trails.",
        "wikipedia": "en:Sand Flats Recreation Area",
        "source": "TK Adventures (verified)",
    },
    {
        "id": "tk-alpine-loop",
        "name": "Alpine Loop National Backcountry Byway",
        "lat": 37.97360,
        "lon": -107.58480,
        "state": "CO",
        "city": "Ouray / Silverton / Lake City",
        "kind": "ORV Trail System",
        "operator": "BLM / USFS",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.blm.gov/visit/alpine-loop-back-country-byway",
        "fee": "no",
        "description": "65-mile high-altitude 4x4 and OHV backcountry byway crossing Engineer Pass (12,800 ft) and Cinnamon Pass (12,640 ft) in the San Juan Mountains.",
        "wikipedia": "en:Alpine Loop National Backcountry Byway",
        "source": "TK Adventures (verified)",
    },
]

QL_QUERY = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?lat ?lon ?leisure ?sport ?highway ?landuse ?boundary ?operator ?website ?phone ?fee ?access ?description ?wikipedia ?wikidata ?image ?commons ?state ?city ?atv ?mveh ?wd4 WHERE {
  ?s osmkey:name ?name .
  {
    ?s osmkey:sport ?sport . FILTER(?sport IN ("motocross","atv","4x4","offroad","off_road"))
  } UNION {
    ?s osmkey:leisure "offroad_park" .
  } UNION {
    ?s osmkey:leisure "track" ; osmkey:sport ?sport . FILTER(CONTAINS(LCASE(?sport), "dirt") || CONTAINS(LCASE(?sport), "offroad") || CONTAINS(LCASE(?sport), "atv") || CONTAINS(LCASE(?sport), "motocross"))
  } UNION {
    ?s osmkey:motor_vehicle "designated" ; osmkey:leisure ?leisure .
  } UNION {
    ?s osmkey:name ?name . FILTER(REGEX(?name, "OHV|ORV|Off.?Road|Offroad|Off-Highway|ATV|Motocross|Riding Area|SVRA|UTV|Dirt Bike|4x4|Sand Dunes|Mud Park", "i"))
    { ?s osmkey:leisure ?leisure } UNION { ?s osmkey:landuse ?landuse } UNION { ?s osmkey:boundary ?boundary } UNION { ?s osmkey:sport ?sport } UNION { ?s osmkey:tourism "attraction" }
  }
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?gw . BIND(geof:centroid(?gw) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat > 18.5 && ?lat < 71.5 && ?lon > -179.5 && ?lon < -66.5)
  OPTIONAL { ?s osmkey:leisure ?leisure }
  OPTIONAL { ?s osmkey:sport ?sport }
  OPTIONAL { ?s osmkey:highway ?highway }
  OPTIONAL { ?s osmkey:landuse ?landuse }
  OPTIONAL { ?s osmkey:boundary ?boundary }
  OPTIONAL { ?s osmkey:operator ?operator }
  OPTIONAL { ?s osmkey:website ?website }
  OPTIONAL { ?s osmkey:phone ?phone }
  OPTIONAL { ?s osmkey:fee ?fee }
  OPTIONAL { ?s osmkey:access ?access }
  OPTIONAL { ?s osmkey:description ?description }
  OPTIONAL { ?s osmkey:wikipedia ?wikipedia }
  OPTIONAL { ?s osmkey:wikidata ?wikidata }
  OPTIONAL { ?s osmkey:image ?image }
  OPTIONAL { ?s osmkey:wikimedia_commons ?commons }
  OPTIONAL { ?s <https://www.openstreetmap.org/wiki/Key:addr:state> ?state }
  OPTIONAL { ?s <https://www.openstreetmap.org/wiki/Key:addr:city> ?city }
  OPTIONAL { ?s osmkey:atv ?atv }
  OPTIONAL { ?s osmkey:motor_vehicle ?mveh }
  OPTIONAL { ?s osmkey:4wd_only ?wd4 }
}'''

OFF_NAME_RE = re.compile(
    r"\b(ATV|OHV|ORV|SVRA|UTV|MX|4x4)\b|Off[- ]?Road|Offroad|Off[- ]?Highway|Motocross|Dirt Bike|Riding Area|Mud Park",
    re.I,
)
OFF_AREA_RE = re.compile(
    r"\b(OHV|ORV|SVRA)\b|Off[- ]?Highway|Off[- ]?Road|Riding Area|Vehicular Recreation",
    re.I,
)
NOT_PARK_RE = re.compile(
    r"\b(repair|sales|rentals?|wholesale|tours?|shop|store|tire|parts|service|building|church|"
    r"dealer(ship)?|school|academy|ballet|karate|gym|fitness|crossfit|golf|country club|"
    r"rc\b|r/c|radio control|remote control|slot car|model|hobby|quarry|cemetery|funeral|"
    r"apartments?|condos?|storage|auto body|towing|car wash|gas station|motel|hotel|barber|"
    r"museum|library|hospital|clinic|bank|pharmacy|brewery|winery|restaurant|pizza|grill|"
    r"pump track|pool|statue|station|pick-up|drop-off|central office|district park|recreation center|visitor center|katv|orvis|corvallis|norvell|torvalds|forville)\b|^drive a\b",
    re.I,
)


def fetch_json(url, timeout=60):
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def load_us_states():
    if os.path.exists(US_STATES_CACHE):
        with open(US_STATES_CACHE) as f:
            gj = json.load(f)
    else:
        gj = fetch_json(US_STATES_URL, timeout=30)
        with open(US_STATES_CACHE, "w") as f:
            json.dump(gj, f)
    states = []
    for feat in gj.get("features", []):
        name = (feat.get("properties") or {}).get("name", "")
        code = STATE_NAME_TO_CODE.get(name)
        if not code:
            continue
        geom = feat.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates") or []
        polys = [coords] if gtype == "Polygon" else coords if gtype == "MultiPolygon" else []
        # Precompute bbox per polygon for fast rejection
        poly_boxes = []
        for poly in polys:
            if not poly or not poly[0]:
                continue
            ring = poly[0]
            xs = [pt[0] for pt in ring]
            ys = [pt[1] for pt in ring]
            poly_boxes.append((min(xs), max(xs), min(ys), max(ys), poly))
        if poly_boxes:
            states.append((code, poly_boxes))
    return states


def point_in_ring(lon, lat, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def find_us_state(lat, lon, states):
    # Quick exact check
    for code, poly_boxes in states:
        for minx, maxx, miny, maxy, poly in poly_boxes:
            if minx <= lon <= maxx and miny <= lat <= maxy:
                if point_in_ring(lon, lat, poly[0]):
                    # Exclude holes
                    in_hole = any(point_in_ring(lon, lat, hole) for hole in poly[1:])
                    if not in_hole:
                        return code
    # Coastal tolerance (~4 miles) for beach/dune OHV areas right on the shoreline (e.g. Pismo/Oceano Dunes)
    for dlat, dlon in [(0.05, 0), (-0.05, 0), (0, 0.05), (0, -0.05)]:
        tlat, tlon = lat + dlat, lon + dlon
        for code, poly_boxes in states:
            for minx, maxx, miny, maxy, poly in poly_boxes:
                if minx <= tlon <= maxx and miny <= tlat <= maxy:
                    if point_in_ring(tlon, tlat, poly[0]):
                        return code
    return None


def hav(a, b, c, d):
    p = math.radians
    x = math.sin(p(c - a) / 2) ** 2 + math.cos(p(a)) * math.cos(p(c)) * math.sin(p(d - b) / 2) ** 2
    return 2 * 3958.8 * math.asin(min(1.0, math.sqrt(x)))


def clean_html(text):
    if not text:
        return ""
    s = re.sub(r"<!--.*?-->", " ", str(text), flags=re.S)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > 280:
        s = s[:277].rsplit(" ", 1)[0] + "..."
    return s


def norm_name(name):
    s = re.sub(r"[^a-z0-9]+", " ", (name or "").lower()).strip()
    s = re.sub(r"\b(the|park|area|recreation|recreational|state|vehicular|svra|ohv|orv|off|highway|vehicle|road|offroad|trail|system|special|management|open|shared|use)\b", "", s)
    return re.sub(r"\s+", " ", s).strip() or (name or "").lower().strip()


def match_osm(t):
    s = (t.get("sport") or "").lower()
    n = t.get("name") or ""
    if not n or NOT_PARK_RE.search(n):
        return False
    if t.get("landuse") in ("quarry", "cemetery", "industrial", "commercial", "residential", "retail", "reservoir"):
        return False
    if t.get("highway") and not t.get("leisure") and not re.search(r"motocross|atv|4x4|offroad|off_road", s):
        return False
    if re.search(r"\b(bmx|karting|cycling|bicycle|running|horse|equestrian|rc|skateboard|roller|karate|dance|soccer|baseball|tennis|golf)\b", s):
        if not re.search(r"motocross|atv|4x4|offroad|off_road", s):
            return False
    if t.get("leisure") == "offroad_park":
        return True
    if re.search(r"\b(motocross|atv|4x4|offroad|off_road)\b", s):
        return True
    if t.get("leisure") == "track" and "dirt" in s and not re.search(r"speedway|oval|nascar|sprint|stock", n, re.I):
        return True
    if t.get("leisure") == "nature_reserve" or t.get("boundary") == "protected_area":
        return bool(OFF_AREA_RE.search(n))
    if t.get("leisure") in ("park", "sports_centre", "recreation_ground") or t.get("landuse") == "recreation_ground":
        return bool(OFF_NAME_RE.search(n))
    return bool(OFF_AREA_RE.search(n)) and not t.get("highway")


def classify_osm_kind(t):
    s = (t.get("sport") or "").lower()
    n = t.get("name") or ""
    if re.search(r"\bSVRA\b|State Vehicular Recreation", n, re.I):
        return "SVRA"
    if re.search(r"Sand Dunes|Dunes\b", n, re.I):
        return "Sand Dunes"
    if "motocross" in s or re.search(r"motocross|\bMX\b", n, re.I):
        return "Motocross Park"
    if re.search(r"\b(OHV|ORV)\b|Off[- ]?Highway|Riding Area", n, re.I):
        if re.search(r"trail(s|head|\s+system)", n, re.I):
            return "ORV Trail System"
        return "OHV Area"
    if re.search(r"\b(atv|utv)\b", s) or re.search(r"\b(ATV|UTV)\b", n, re.I):
        return "ATV / UTV Park"
    if t.get("leisure") == "offroad_park" or re.search(r"4x4|offroad|off_road", s) or re.search(r"4x4|jeep|off[- ]?road|mud park", n, re.I):
        return "Off-Road Park"
    return "OHV Area"


def infer_vehicles(t, kind_label, name):
    v = []
    s = (t.get("sport") or "").lower()
    n = (name or "").lower()
    if t.get("4wd_only") == "yes" or "4x4" in s or "4x4" in n or "jeep" in n or kind_label in ("Off-Road Park", "SVRA", "OHV Area", "Sand Dunes"):
        v.append("4x4")
    if t.get("atv") in ("yes", "designated") or "atv" in s or "atv" in n or kind_label in ("ATV / UTV Park", "OHV Area", "SVRA", "ORV Trail System", "Sand Dunes"):
        v.append("ATV")
    if "utv" in s or "utv" in n or "sxs" in n or kind_label in ("ATV / UTV Park", "OHV Area", "SVRA", "Off-Road Park", "Sand Dunes"):
        v.append("UTV")
    if "motocross" in s or "motocross" in n or "dirt bike" in n or re.search(r"\bmx\b", n) or kind_label in ("Motocross Park", "OHV Area", "SVRA", "ORV Trail System", "Sand Dunes"):
        v.append("Dirt Bike")
    return v or ["4x4", "ATV", "UTV"]



QL_SUPP = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?lat ?lon ?leisure ?sport ?landuse ?boundary ?operator ?website ?phone ?fee ?access ?description ?wikipedia ?wikidata ?image ?commons ?state ?city WHERE {
  ?s osmkey:name ?name .
  FILTER(REGEX(?name, "State Vehicular Recreation Area|Vehicular Recreation Area|Windrock Park|Hatfield-McCoy|Rausch Creek Off|Hidden Falls Adventure|Barnwell Mountain|Little Sahara|Imperial Sand Dunes|St\\\\. Anthony Sand Dunes|Sand Hollow State Park|Anthracite Outdoor Adventure|Brimstone Recreation|Redbird State Riding|Badin Lake.*OHV|Southern Missouri Off|Hot Springs Off|Tuttle Creek ORV|Oceano Dunes|Ocotillo Wells|Prairie City SVRA|Carnegie.*Vehicular|Clay Pit.*Vehicular|Heber Dunes|Mammoth Bar|Dumont Dunes|El Mirage.*OHV|Jawbone Canyon|Dove Springs OHV|Spangler Hills|Stoddard Valley|Superstition Mountain.*OHV|Knolls.*OHV|Five Mile Pass|Swing Arm City|Caineville|Turkey Bay OHV|Brushy Mountain Motor|Carolina Adventure World|Durhamtown|Iron Mountain Resort|Gulches ORV|Croom Motorcycle|Hardrock.*Off|Lazy Springs|Trees Ranch|General Sam's|Northwest OHV|Katemcy|Wolf Caves|Escondido Draw|Haspin Acres|Interlake State Recreation|Rocks and Valleys|Bundy Hill Off|Holly Oaks ORV|The Mounds ORV|Iron Range OHV|Sand Mountain Recreation", "i"))
  { ?s osmkey:leisure ?leisure } UNION { ?s osmkey:landuse ?landuse } UNION { ?s osmkey:boundary ?boundary } UNION { ?s osmkey:tourism ?t } UNION { ?s osmkey:sport ?sport } UNION { ?s osmkey:operator ?operator }
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?gw . BIND(geof:centroid(?gw) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat > 18.5 && ?lat < 71.5 && ?lon > -179.5 && ?lon < -66.5)
  OPTIONAL { ?s osmkey:leisure ?leisure }
  OPTIONAL { ?s osmkey:sport ?sport }
  OPTIONAL { ?s osmkey:landuse ?landuse }
  OPTIONAL { ?s osmkey:boundary ?boundary }
  OPTIONAL { ?s osmkey:operator ?operator }
  OPTIONAL { ?s osmkey:website ?website }
  OPTIONAL { ?s osmkey:phone ?phone }
  OPTIONAL { ?s osmkey:fee ?fee }
  OPTIONAL { ?s osmkey:access ?access }
  OPTIONAL { ?s osmkey:description ?description }
  OPTIONAL { ?s osmkey:wikipedia ?wikipedia }
  OPTIONAL { ?s osmkey:wikidata ?wikidata }
  OPTIONAL { ?s osmkey:image ?image }
  OPTIONAL { ?s osmkey:wikimedia_commons ?commons }
  OPTIONAL { ?s <https://www.openstreetmap.org/wiki/Key:addr:state> ?state }
  OPTIONAL { ?s <https://www.openstreetmap.org/wiki/Key:addr:city> ?city }
}'''

NAMED_FAMOUS_RE = re.compile(
    r"Vehicular Recreation Area|Windrock Park|Hatfield-McCoy|Rausch Creek|Hidden Falls Adventure|"
    r"Barnwell Mountain|Little Sahara|Imperial Sand Dunes|St\. Anthony Sand Dunes|Sand Hollow State Park|"
    r"Anthracite Outdoor Adventure|Brimstone Recreation|Redbird State Riding|Southern Missouri Off|"
    r"Hot Springs Off|Tuttle Creek ORV|Oceano Dunes|Ocotillo Wells|Prairie City|Heber Dunes|Mammoth Bar|"
    r"Dumont Dunes|Jawbone Canyon|Spangler Hills|Stoddard Valley|Five Mile Pass|Swing Arm City|Caineville|"
    r"Brushy Mountain Motor|Carolina Adventure World|Durhamtown|Gulches ORV|Croom Motorcycle|Lazy Springs|"
    r"Trees Ranch|General Sam's|Katemcy|Wolf Caves|Escondido Draw|Haspin Acres|Interlake State Recreation|"
    r"Rocks and Valleys|Bundy Hill Off|Holly Oaks ORV|The Mounds ORV|Sand Mountain Recreation",
    re.I,
)

def load_osm_qlever(states):
    if os.path.exists("/tmp/qlever_ohv.json") and (time.time() - os.path.getmtime("/tmp/qlever_ohv.json") < 3600):
        with open("/tmp/qlever_ohv.json") as f:
            rows = json.load(f)
    else:
        url = "https://qlever.dev/api/osm-planet?" + urllib.parse.urlencode({"query": QL_QUERY})
        j = fetch_json(url, timeout=180)
        rows = j.get("results", {}).get("bindings", [])
        with open("/tmp/qlever_ohv.json", "w") as f:
            json.dump(rows, f)

    if os.path.exists("/tmp/qlever_ohv_supp.json") and (time.time() - os.path.getmtime("/tmp/qlever_ohv_supp.json") < 3600):
        with open("/tmp/qlever_ohv_supp.json") as f:
            rows = rows + json.load(f)
    else:
        url2 = "https://qlever.dev/api/osm-planet?" + urllib.parse.urlencode({"query": QL_SUPP})
        j2 = fetch_json(url2, timeout=120)
        r2 = j2.get("results", {}).get("bindings", [])
        with open("/tmp/qlever_ohv_supp.json", "w") as f:
            json.dump(r2, f)
        rows = rows + r2

    # Collapse multiple SPARQL rows per OSM object
    by_uri = {}
    for b in rows:
        g = lambda k: (b.get(k) or {}).get("value", "").strip()
        uri = g("s")
        if not uri:
            continue
        rec = by_uri.get(uri)
        if not rec:
            m = re.search(r"openstreetmap\.org/(node|way|relation)/(\d+)", uri)
            oid = (m.group(1)[0] + m.group(2)) if m else uri
            rec = {"id": "osm-" + oid, "lat": float(g("lat")), "lon": float(g("lon")), "tags": {}}
            by_uri[uri] = rec
        t = rec["tags"]
        for k in ("name", "leisure", "sport", "highway", "landuse", "boundary",
                  "operator", "website", "phone", "fee", "access", "description",
                  "wikipedia", "wikidata", "image", "commons", "state", "city",
                  "atv", "mveh", "wd4"):
            val = g(k)
            if val and k not in t:
                t[k] = val

    out = []
    for rec in by_uri.values():
        t = rec["tags"]
        if not (match_osm(t) or (NAMED_FAMOUS_RE.search(t.get("name", "")) and not NOT_PARK_RE.search(t.get("name", "")))):
            continue
        lat, lon = rec["lat"], rec["lon"]
        st = find_us_state(lat, lon, states)
        if not st:
            continue
        klabel = classify_osm_kind(t)
        item = {
            "id": rec["id"],
            "name": t["name"].strip(),
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "state": st,
            "kind": klabel,
            "vehicles": infer_vehicles(t, klabel, t["name"]),
            "source": "OpenStreetMap",
        }
        if t.get("city"):
            item["city"] = t["city"]
        if t.get("operator"):
            item["operator"] = t["operator"]
        if t.get("website") and re.match(r"^https?://", t["website"], re.I):
            item["website"] = t["website"]
        if t.get("phone"):
            item["phone"] = t["phone"]
        if t.get("fee"):
            item["fee"] = t["fee"]
        if t.get("access"):
            item["access"] = t["access"]
        if t.get("description"):
            item["description"] = clean_html(t["description"])
        if t.get("wikipedia"):
            item["wikipedia"] = t["wikipedia"]
        if t.get("wikidata"):
            item["wikidata"] = t["wikidata"]
        if t.get("image"):
            item["image"] = t["image"]
        if t.get("commons"):
            item["wikimedia_commons"] = t["commons"]
        out.append(item)
    return out


def load_usfs(states):
    if os.path.exists("/tmp/usfs_ohv_all.json") and (time.time() - os.path.getmtime("/tmp/usfs_ohv_all.json") < 3600):
        with open("/tmp/usfs_ohv_all.json") as f:
            feats = json.load(f)
    else:
        feats = []
        offset = 0
        while True:
            u = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0/query?" + urllib.parse.urlencode({
                "where": "UPPER(markeractivitygroup) LIKE '%OHV%' OR UPPER(markeractivity) LIKE '%OHV%' OR UPPER(recareaname) LIKE '%OHV%' OR UPPER(recareaname) LIKE '%ORV%' OR UPPER(recareaname) LIKE '%OFF-HIGHWAY%'",
                "outFields": "recareaname,longitude,latitude,recareaurl,forestname,markeractivity,markeractivitygroup,recareadescription,feedescription,openstatus",
                "returnGeometry": "true",
                "outSR": "4326",
                "f": "json",
                "resultOffset": str(offset),
                "resultRecordCount": "1000"
            })
            j = fetch_json(u, timeout=30)
            batch = j.get("features", [])
            feats.extend(batch)
            if not j.get("exceededTransferLimit") or not batch or offset >= 5000:
                break
            offset += len(batch)

    out = []
    for idx, f in enumerate(feats):
        a = f.get("attributes") or {}
        name = (a.get("recareaname") or "").strip()
        if not name or NOT_PARK_RE.search(name):
            continue
        act = (a.get("markeractivity") or "").strip()
        # Keep genuine OHV sites
        if not (act.startswith("OHV") or OFF_AREA_RE.search(name)):
            continue
        geom = f.get("geometry") or {}
        try:
            lat = float(a.get("latitude") if a.get("latitude") not in (None, "") else geom.get("y"))
            lon = float(a.get("longitude") if a.get("longitude") not in (None, "") else geom.get("x"))
        except (TypeError, ValueError):
            continue
        st = find_us_state(lat, lon, states)
        if not st:
            continue
        if act == "OHV Open Area Riding":
            klabel = "BLM / USFS OHV"
        elif act == "OHV Camping":
            klabel = "OHV Area"
        elif act in ("OHV Trail Riding", "OHV Road Riding"):
            klabel = "ORV Trail System"
        else:
            klabel = "BLM / USFS OHV"

        forest = (a.get("forestname") or "").strip()
        desc = clean_html(a.get("recareadescription"))
        fee_txt = clean_html(a.get("feedescription"))
        url = (a.get("recareaurl") or "").strip()
        status = (a.get("openstatus") or "").strip().lower()

        item = {
            "id": f"usfs-{idx + 1}",
            "name": name,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "state": st,
            "kind": klabel,
            "operator": f"USFS — {forest}" if forest else "U.S. Forest Service",
            "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
            "source": "U.S. Forest Service",
        }
        if forest:
            item["region"] = forest
        if url and re.match(r"^https?://", url, re.I):
            item["website"] = url
        if fee_txt and len(fee_txt) <= 80:
            item["fee"] = fee_txt
        elif fee_txt:
            item["fee"] = "See website"
        if status and status != "open":
            item["access"] = status
        if desc:
            item["description"] = desc
        out.append(item)
    return out


def merge_item(base, extra):
    # Preserve richer fields from extra into base
    for k in ("city", "region", "operator", "website", "phone", "fee", "access",
              "description", "wikipedia", "wikidata", "image", "wikimedia_commons"):
        if extra.get(k) and not base.get(k):
            base[k] = extra[k]
    if extra.get("vehicles"):
        merged_v = list(dict.fromkeys((base.get("vehicles") or []) + extra["vehicles"]))
        base["vehicles"] = merged_v
    if extra.get("source") and extra["source"] not in (base.get("source") or ""):
        base["source"] = base["source"] + " + " + extra["source"]


def main():
    states = load_us_states()
    curated = list(CURATED_PRE_RESET)
    osm = load_osm_qlever(states)
    usfs = load_usfs(states)

    # Priority order: curated -> OSM (often has exact polygon centroid + wiki/website) -> USFS
    combined = curated + osm + usfs
    kept = []
    for p in combined:
        np = norm_name(p["name"])
        dup = None
        for k in kept:
            if k["state"] != p["state"]:
                continue
            d = hav(k["lat"], k["lon"], p["lat"], p["lon"])
            if d < 0.25 or (d < 5.0 and norm_name(k["name"]) == np):
                dup = k
                break
        if dup:
            merge_item(dup, p)
        else:
            kept.append(p)

    kept.sort(key=lambda x: (x["state"], x["name"].lower()))
    state_counts = Counter(p["state"] for p in kept)
    kind_counts = Counter(p["kind"] for p in kept)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    payload = {
        "generated": time.strftime("%Y-%m-%d"),
        "scope": "United States (50 states + DC)",
        "sources": [
            "OpenStreetMap contributors (ODbL) via QLever",
            "U.S. Forest Service Enterprise Data Warehouse (EDW)",
            "TK Adventures verified destinations",
        ],
        "count": len(kept),
        "states": len(state_counts),
        "parks": kept,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    print(f"Wrote {OUT}: {len(kept)} verified U.S. OHV & off-road parks across {len(state_counts)} states")
    print("By kind:", dict(kind_counts.most_common()))
    print("Top 12 states:", state_counts.most_common(12))
    print("Missing states:", sorted(VALID_STATE_CODES - set(state_counts.keys())))


if __name__ == "__main__":
    main()
