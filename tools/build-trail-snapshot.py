#!/usr/bin/env python3
"""Build data/trails/: a saved copy of OpenStreetMap trails and tracks in the lower 48.

Used by the off-road, overland and planner pages as the OpenStreetMap trail source, so visitors'
browsers do not depend on live Overpass servers. Data comes from OpenStreetMap through the QLever
OSM SPARQL service (https://qlever.dev/api/osm-planet). OpenStreetMap data is (c) OpenStreetMap
contributors, ODbL.

Output:
  data/trails/w_<lat>_<lon>.json  named/ref'd highway=track|path|bridleway ways, 2x2 degree tiles
  data/trails/r_<lat>_<lon>.json  named route=hiking|foot|mtb relations
  data/trails/index.json          tile list, counts, generation time
Each record: [osmId, name, highwayOrRoute, flags, tracktype, surface, [[lat,lon],...] (simplified)]

Usage: python3 tools/build-trail-snapshot.py [--tiles LAT,LON ...] [--out DIR] [--summary FILE]
"""
import json, math, os, sys, time, urllib.parse, urllib.request, datetime
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "trails")
UA = "tk-adventures-trail-snapshot (https://github.com/thannah05/tk-adventures)"
STEP = 2
LAT0, LAT1, LON0, LON1 = 24, 50, -126, -66

WAY_Q = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?ref ?hw ?wkt ?atv ?ohv ?fwo ?fw ?tt ?mc ?mv ?surface ?foot ?bicycle ?access ?sac ?snow ?seasonal WHERE {{
  ?s osmkey:highway ?hw . FILTER(?hw IN ("track","path","bridleway"))
  {{ ?s osmkey:name ?name }} UNION {{ ?s osmkey:ref ?ref }}
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?wkt .
  BIND(geof:centroid(?wkt) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat >= {S} && ?lat < {N} && ?lon >= {W} && ?lon < {E})
  OPTIONAL {{ ?s osmkey:name ?name }} OPTIONAL {{ ?s osmkey:ref ?ref }} OPTIONAL {{ ?s osmkey:atv ?atv }} OPTIONAL {{ ?s osmkey:ohv ?ohv }}
  OPTIONAL {{ ?s osmkey:4wd_only ?fwo }} OPTIONAL {{ ?s osmkey:4wd ?fw }} OPTIONAL {{ ?s osmkey:tracktype ?tt }}
  OPTIONAL {{ ?s osmkey:motorcycle ?mc }} OPTIONAL {{ ?s osmkey:motor_vehicle ?mv }} OPTIONAL {{ ?s osmkey:surface ?surface }}
  OPTIONAL {{ ?s osmkey:foot ?foot }} OPTIONAL {{ ?s osmkey:bicycle ?bicycle }} OPTIONAL {{ ?s osmkey:access ?access }} OPTIONAL {{ ?s osmkey:sac_scale ?sac }}
  OPTIONAL {{ ?s osmkey:snowmobile ?snow }} OPTIONAL {{ ?s osmkey:seasonal ?seasonal }}
}}'''

REL_Q = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?route ?wkt ?network WHERE {{
  ?s osmkey:route ?route . FILTER(?route IN ("hiking","foot","mtb")) . ?s osmkey:name ?name .
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?wkt .
  BIND(geof:centroid(?wkt) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat >= {S} && ?lat < {N} && ?lon >= {W} && ?lon < {E})
  OPTIONAL {{ ?s osmkey:network ?network }}
}}'''

def sparql(q, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request("https://qlever.dev/api/osm-planet?" + urllib.parse.urlencode({"query": q}),
                                         headers={"Accept": "application/sparql-results+json", "User-Agent": UA})
            with urllib.request.urlopen(req, timeout=600) as r:
                return json.loads(r.read())["results"]["bindings"]
        except Exception as e:
            last = e
            time.sleep(10 * (i + 1))
    raise last

def parse_wkt(w):
    """Return list of lines, each a list of (lat, lon)."""
    lines = []
    import re
    for m in re.finditer(r'\(([^()]*)\)', w):
        pts = []
        for pair in m.group(1).split(','):
            p = pair.split()
            if len(p) >= 2:
                try: pts.append((float(p[1]), float(p[0])))
                except ValueError: pass
        if len(pts) >= 2: lines.append(pts)
    if not lines and w.startswith('POINT'):
        return []
    return lines

def simplify(pts, tol_m=12.0):
    """Douglas-Peucker, iterative."""
    if len(pts) <= 2: return pts
    lat0 = pts[0][0]
    kx = 111320.0 * math.cos(math.radians(lat0)); ky = 110540.0
    xy = [((p[1]) * kx, (p[0]) * ky) for p in pts]
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        ax, ay = xy[a]; bx, by = xy[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if L2 == 0: d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > best: best, bi = d, i
        if best > tol_m:
            keep[bi] = True; stack.append((a, bi)); stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]

def yes(v): return v in ("yes", "designated", "permissive")

def way_flags(t):
    hw = t.get("hw", "")
    f = 0
    if t.get("fwo") == "yes": f |= 1
    if t.get("fw") in ("yes", "designated"): f |= 2
    if yes(t.get("atv")): f |= 4
    if yes(t.get("ohv")): f |= 8
    if t.get("tt") in ("grade4", "grade5") and hw == "track" and t.get("mv") not in ("no", "private"): f |= 16
    if hw == "track" and yes(t.get("mc")): f |= 32
    if t.get("tt") in ("grade1", "grade2", "grade3"): f |= 64
    if hw in ("path", "bridleway") and t.get("mv") != "yes": f |= 128
    if t.get("sac"): f |= 256
    if t.get("access") in ("private", "no") or t.get("mv") == "private": f |= 512
    if yes(t.get("snow")) and hw in ("path", "track"): f |= 1024
    if t.get("seasonal") in ("yes",): f |= 2048
    return f

def osm_id(uri):
    return uri.rstrip('/').split('/')[-1]

def build_tile(lat, lon, out):
    S, W, N, E = lat, lon, lat + STEP, lon + STEP
    ways = sparql(WAY_Q.format(S=S, N=N, W=W, E=E))
    recs = []
    for b in ways:
        t = {k: v["value"] for k, v in b.items()}
        name = t.get("name") or t.get("ref")
        if not name: continue
        lines = parse_wkt(t["wkt"])
        if not lines: continue
        flags = way_flags(t)
        oid = osm_id(t["s"])
        tt = (t.get("tt") or "").replace("grade", "")
        surf = t.get("surface") or ""
        for ln in lines:
            ln = simplify(ln)
            recs.append(["w" + oid, name, t.get("hw", ""), flags, tt, surf, [[round(a, 5), round(o, 5)] for a, o in ln]])
    rels = sparql(REL_Q.format(S=S, N=N, W=W, E=E))
    rrecs = []
    for b in rels:
        t = {k: v["value"] for k, v in b.items()}
        lines = parse_wkt(t["wkt"])
        if not lines: continue
        oid = osm_id(t["s"])
        for ln in lines:
            ln = simplify(ln, 20.0)
            rrecs.append(["r" + oid, t["name"], t.get("route", ""), 0, "", t.get("network", ""), [[round(a, 5), round(o, 5)] for a, o in ln]])
    res = {}
    for kind, rr in (("w", recs), ("r", rrecs)):
        path = os.path.join(out, f"{kind}_{lat}_{lon}.json")
        if rr:
            with open(path, "w") as f:
                json.dump({"tile": [lat, lon, STEP], "n": len(rr), "recs": rr}, f, separators=(",", ":"), ensure_ascii=False)
        elif os.path.exists(path):
            os.remove(path)
        res[kind] = len(rr)
    return (lat, lon, res)

def main():
    args = sys.argv[1:]
    out = OUT
    summary = None
    tiles = []
    i = 0
    while i < len(args):
        if args[i] == "--out": out = args[i+1]; i += 2
        elif args[i] == "--summary": summary = args[i+1]; i += 2
        elif args[i] == "--tiles":
            i += 1
            while i < len(args) and not args[i].startswith("--"):
                a, b = args[i].split(","); tiles.append((int(a), int(b))); i += 1
        else: i += 1
    os.makedirs(out, exist_ok=True)
    if not tiles:
        tiles = [(la, lo) for la in range(LAT0, LAT1, STEP) for lo in range(LON0, LON1, STEP)]
    t0 = time.time()
    results, failed = [], []
    def job(tl):
        try: return build_tile(tl[0], tl[1], out)
        except Exception as e:
            failed.append((tl, str(e)[:200])); return None
    with ThreadPoolExecutor(3) as ex:
        for r in ex.map(job, tiles):
            if r:
                results.append(r)
                print(r, flush=True)
    total_w = sum(r[2]["w"] for r in results); total_r = sum(r[2]["r"] for r in results)
    files = sorted(f for f in os.listdir(out) if f.endswith(".json") and f != "index.json")
    size = sum(os.path.getsize(os.path.join(out, f)) for f in files)
    idx = {"generated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "step": STEP,
           "source": "OpenStreetMap via QLever (qlever.dev), (c) OpenStreetMap contributors, ODbL",
           "tiles": [f[:-5] for f in files], "ways": total_w, "relations": total_r, "bytes": size}
    if not failed or len(tiles) < 10:
        pass
    with open(os.path.join(out, "index.json"), "w") as f:
        json.dump(idx, f, separators=(",", ":"))
    msg = f"tiles ok {len(results)}/{len(tiles)}, failed {len(failed)}, way pieces {total_w}, relation pieces {total_r}, {size/1e6:.1f} MB, {time.time()-t0:.0f}s"
    print(msg)
    for tl, e in failed: print("FAILED", tl, e)
    if summary:
        open(summary, "w").write(msg + "\n")
    if failed and len(tiles) > 10 and len(failed) > len(tiles) * 0.1:
        sys.exit(1)

if __name__ == "__main__":
    main()
