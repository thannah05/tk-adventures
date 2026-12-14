"""Add saved OpenStreetMap unpaved backroads to data/trails/.

Writes data/trails/u_<lat>_<lon>.json: named highway=unclassified|tertiary ways with an unpaved surface
(gravel, dirt, unpaved, compacted, ground, fine_gravel), the same roads the Overland page used to ask
live OpenStreetMap for. Record format matches the w_ tiles. Updates index.json.

Usage: python3 tools/build-trail-roads.py [--out DIR]
"""
import importlib.util, json, os, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("snap", os.path.join(HERE, "build-trail-snapshot.py"))
snap = importlib.util.module_from_spec(spec); spec.loader.exec_module(snap)

ROAD_Q = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?hw ?surface ?wkt ?access ?mv WHERE {{
  ?s osmkey:highway ?hw . FILTER(?hw IN ("unclassified","tertiary"))
  ?s osmkey:name ?name . ?s osmkey:surface ?surface .
  FILTER(?surface IN ("gravel","dirt","unpaved","compacted","ground","fine_gravel"))
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?wkt .
  BIND(geof:centroid(?wkt) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat >= {S} && ?lat < {N} && ?lon >= {W} && ?lon < {E})
  OPTIONAL {{ ?s osmkey:access ?access }} OPTIONAL {{ ?s osmkey:motor_vehicle ?mv }}
}}'''

def build(lat, lon, out):
    S, W, N, E = lat, lon, lat + snap.STEP, lon + snap.STEP
    rows = snap.sparql(ROAD_Q.format(S=S, N=N, W=W, E=E))
    recs = []
    for b in rows:
        t = {k: v["value"] for k, v in b.items()}
        lines = snap.parse_wkt(t["wkt"])
        flags = 512 if t.get("access") in ("private", "no") or t.get("mv") == "private" else 0
        for ln in lines:
            ln = snap.simplify(ln)
            recs.append(["w" + snap.osm_id(t["s"]), t["name"], t.get("hw", ""), flags, "", t.get("surface", ""),
                         [[round(a, 5), round(o, 5)] for a, o in ln]])
    path = os.path.join(out, f"u_{lat}_{lon}.json")
    if recs:
        with open(path, "w") as f:
            json.dump({"tile": [lat, lon, snap.STEP], "n": len(recs), "recs": recs}, f, separators=(",", ":"), ensure_ascii=False)
    elif os.path.exists(path):
        os.remove(path)
    return (lat, lon, len(recs))

def main():
    out = snap.OUT
    if "--out" in sys.argv:
        out = sys.argv[sys.argv.index("--out") + 1]
    os.makedirs(out, exist_ok=True)
    tiles = [(la, lo) for la in range(snap.LAT0, snap.LAT1, snap.STEP) for lo in range(snap.LON0, snap.LON1, snap.STEP)]
    failed = []
    def job(tl):
        try:
            r = build(tl[0], tl[1], out); print(r, flush=True); return r
        except Exception as e:
            failed.append((tl, str(e)[:160])); return None
    with ThreadPoolExecutor(3) as ex:
        list(ex.map(job, tiles))
    idx_path = os.path.join(out, "index.json")
    idx = json.load(open(idx_path)) if os.path.exists(idx_path) else {"step": snap.STEP}
    files = sorted(f[:-5] for f in os.listdir(out) if f.endswith(".json") and f != "index.json")
    idx["tiles"] = files
    idx["roads"] = sum(json.load(open(os.path.join(out, f + ".json"))).get("n", 0) for f in files if f.startswith("u_"))
    idx["bytes"] = sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out) if f.endswith(".json"))
    json.dump(idx, open(idx_path, "w"), separators=(",", ":"))
    print("road tiles failed", len(failed), failed[:10])
    if len(failed) > len(tiles) * 0.1:
        sys.exit(1)

if __name__ == "__main__":
    main()
