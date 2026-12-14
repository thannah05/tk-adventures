#!/usr/bin/env python3
"""Build data/ohv-parks.json: a saved copy of OpenStreetMap off-road / OHV parks in the US.

Used by the site as the backup source for the "ATV, OHV, and off-road parks" lists, so visitors'
browsers do not depend on live Overpass. Data comes from OpenStreetMap via the QLever OSM SPARQL
service (https://qlever.dev/api/osm-planet), falling back to public Overpass mirrors.
OpenStreetMap data is (c) OpenStreetMap contributors, ODbL.

Usage: python3 tools/build-ohv-snapshot.py [--summary FILE]
"""
import json, math, os, re, sys, time, urllib.parse, urllib.request

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "ohv-parks.json")
UA = "tk-adventures-ohv-snapshot (https://github.com/thannah05/tk-adventures)"

QL = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?lat ?lon ?leisure ?sport ?highway ?landuse ?boundary WHERE {
  ?s osmkey:name ?name .
  {
    ?s osmkey:sport ?sport . FILTER(?sport IN ("motocross","atv","4x4","offroad","off_road"))
  } UNION {
    ?s osmkey:leisure "track" ; osmkey:sport ?sport .
  } UNION {
    ?s osmkey:motor_vehicle "designated" ; osmkey:leisure ?leisure .
  } UNION {
    ?s osmkey:name ?name . FILTER(REGEX(?name, "OHV|ORV|Off.?Road|Offroad|ATV|Motocross|Riding Area|SVRA|UTV|Dirt Bike|4x4", "i"))
    { ?s osmkey:leisure ?leisure } UNION { ?s osmkey:landuse ?landuse } UNION { ?s osmkey:boundary ?boundary } UNION { ?s osmkey:sport ?sport }
  }
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?gw . BIND(geof:centroid(?gw) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat > 17 && ?lat < 72 && ?lon > -180 && ?lon < -64)
  OPTIONAL { ?s osmkey:leisure ?leisure } OPTIONAL { ?s osmkey:sport ?sport } OPTIONAL { ?s osmkey:highway ?highway }
  OPTIONAL { ?s osmkey:landuse ?landuse } OPTIONAL { ?s osmkey:boundary ?boundary }
}'''

OP = '''[out:json][timeout:600];
(
  nwr["sport"~"^(motocross|atv|4x4|offroad|off_road)$"]["name"](17,-180,72,-64);
  nwr["leisure"="track"]["sport"]["name"](17,-180,72,-64);
  nwr["motor_vehicle"="designated"]["leisure"]["name"](17,-180,72,-64);
  nwr["name"~"OHV|ORV|Off.?Road|Offroad|ATV|Motocross|Riding Area|SVRA|UTV|Dirt Bike|4x4",i]["leisure"](17,-180,72,-64);
  nwr["name"~"OHV|ORV|Off.?Road|Offroad|ATV|Motocross|Riding Area|SVRA|UTV|Dirt Bike|4x4",i]["landuse"](17,-180,72,-64);
  nwr["name"~"OHV|ORV|Off.?Road|Offroad|ATV|Motocross|Riding Area|SVRA|UTV|Dirt Bike|4x4",i]["boundary"](17,-180,72,-64);
);
out center tags;'''
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]

OFF_NAME_RE = re.compile(r"ATV|OHV|ORV|Off[- ]?Road|Offroad|Off-Highway|Motocross|\bMX\b|4x4|UTV|Dirt Bike|Riding Area|SVRA", re.I)
OFF_AREA_RE = re.compile(r"OHV|ORV|Off-Highway|Riding Area|SVRA", re.I)
# Businesses and other places that match by name but are not parks.
NOT_PARK_RE = re.compile(r"\b(repair|sales|rentals?|wholesale|tours?|shop|store|tire|parts|service|building|church|dealer(ship)?|school)\b|KATV|Orvis|^drive a\b|country club|golf", re.I)


def match(t):
    s = (t.get("sport") or "").lower()
    n = t.get("name") or ""
    if t.get("highway") and not t.get("leisure") and not re.search(r"motocross|atv|4x4|offroad|off_road", s):
        return False
    if re.search(r"bmx|karting|motor$", s) and not re.search(r"motocross|atv|4x4|offroad", s):
        return False
    if NOT_PARK_RE.search(n):
        return False
    if re.search(r"motocross|atv|4x4|offroad|off_road", s):
        return True
    if t.get("leisure") == "track" and "dirt" in s:
        return True
    if t.get("leisure") == "nature_reserve" or t.get("boundary") == "protected_area":
        return bool(OFF_AREA_RE.search(n))
    if t.get("leisure") in ("park", "sports_centre") or t.get("landuse") == "recreation_ground":
        return bool(OFF_NAME_RE.search(n))
    if t.get("leisure") in ("pitch", "track") or t.get("landuse") in ("residential", "cemetery", "industrial", "commercial", "reservoir"):
        return bool(OFF_NAME_RE.search(n)) and "motocross" in s
    return bool(OFF_NAME_RE.search(n)) and not t.get("highway")


def kind(t):
    s = (t.get("sport") or "").lower()
    n = t.get("name") or ""
    if "motocross" in s or re.search(r"motocross|\bMX\b", n, re.I):
        return "Motocross track"
    if re.search(r"atv|utv", s) or re.search(r"ATV|UTV", n, re.I):
        return "ATV / UTV park"
    if re.search(r"4x4|offroad|off_road", s) or re.search(r"4x4|jeep|off[- ]?road", n, re.I):
        return "Off-road park"
    if re.search(r"OHV|ORV|Off-Highway|SVRA|Riding Area", n, re.I):
        return "OHV area"
    if t.get("leisure") == "track":
        return "Motorsport track"
    return "Off-road area"


def from_qlever():
    req = urllib.request.Request("https://qlever.dev/api/osm-planet?" + urllib.parse.urlencode({"query": QL}),
                                 headers={"Accept": "application/sparql-results+json", "User-Agent": UA})
    with urllib.request.urlopen(req, timeout=300) as r:
        j = json.load(r)
    out = []
    for b in j["results"]["bindings"]:
        g = lambda k: b.get(k, {}).get("value", "")
        t = {k: g(k) for k in ("name", "leisure", "sport", "highway", "landuse", "boundary") if g(k)}
        uri = g("s")
        m = re.search(r"openstreetmap\.org/(node|way|relation)/(\d+)", uri)
        out.append({"id": (m.group(1)[0] + m.group(2)) if m else uri, "lat": float(g("lat")), "lon": float(g("lon")), "tags": t})
    return out, "QLever (qlever.dev/api/osm-planet)"


def from_overpass():
    last = None
    for url in OVERPASS:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": OP}).encode(), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=660) as r:
                j = json.load(r)
            if j.get("remark"):
                raise RuntimeError(j["remark"])
            out = []
            for e in j.get("elements", []):
                lat = e.get("lat", (e.get("center") or {}).get("lat"))
                lon = e.get("lon", (e.get("center") or {}).get("lon"))
                if lat is None or lon is None:
                    continue
                out.append({"id": e["type"][0] + str(e["id"]), "lat": lat, "lon": lon, "tags": e.get("tags", {})})
            return out, url
        except Exception as ex:  # try the next mirror
            last = ex
            print("Overpass mirror failed:", url, str(ex)[:120], file=sys.stderr)
    raise RuntimeError("all Overpass mirrors failed: %s" % last)


def hav(a, b, c, d):
    p = math.radians
    x = math.sin(p(c - a) / 2) ** 2 + math.cos(p(a)) * math.cos(p(c)) * math.sin(p(d - b) / 2) ** 2
    return 2 * 3958.8 * math.asin(math.sqrt(x))


def main():
    summary = None
    if "--summary" in sys.argv:
        summary = sys.argv[sys.argv.index("--summary") + 1]
    raw, src = None, None
    for attempt in range(2):
        try:
            raw, src = from_qlever()
            break
        except Exception as ex:
            print("QLever failed:", str(ex)[:160], file=sys.stderr)
            time.sleep(10)
    if raw is None:
        raw, src = from_overpass()
    parks = []
    for e in raw:
        t = e["tags"]
        if not t.get("name") or not match(t):
            continue
        parks.append({"id": e["id"], "name": t["name"].strip(), "lat": round(e["lat"], 5), "lon": round(e["lon"], 5), "kind": kind(t)})
    # Same place mapped more than once (e.g. a way and a relation): keep one.
    parks.sort(key=lambda p: (p["name"].lower(), p["id"]))
    kept = []
    for p in parks:
        if any(k["name"].lower() == p["name"].lower() and hav(k["lat"], k["lon"], p["lat"], p["lon"]) < 1.0 for k in kept):
            continue
        kept.append(p)
    if len(kept) < 200:
        raise SystemExit("Only %d parks after filtering; refusing to overwrite the snapshot." % len(kept))
    old = None
    if os.path.exists(OUT):
        with open(OUT) as f:
            old = json.load(f)
    if old and old.get("parks") == kept:
        msg = "OHV parks snapshot unchanged (%d parks)." % len(kept)
    else:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        data = {"generated": time.strftime("%Y-%m-%d"), "source": "OpenStreetMap contributors (ODbL), via " + src,
                "count": len(kept), "parks": kept}
        with open(OUT, "w") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
        msg = "OHV parks snapshot: %d parks (was %s), from %s." % (len(kept), old.get("count") if old else "none", src)
    print(msg)
    if summary:
        with open(summary, "w") as f:
            f.write(msg + "\n")


if __name__ == "__main__":
    main()
