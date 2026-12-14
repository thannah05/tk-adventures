"""Pack data/trails/*.json into compact data/trails/*.json.gz and remove the plain JSON tiles.

Each tile becomes {"v": 2, "e": 4, "recs": [...]}. Geometry is stored as delta-encoded
coordinates at 4 decimal places (~11 m), which keeps trail lists and distances the same while
shrinking the files. gzip is written with mtime 0 so an unchanged tile produces identical bytes
and the monthly refresh does not add history for it.

Usage: python3 tools/pack-trail-snapshot.py [--dir data/trails] [--keep-json]
"""
import gzip, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def delta(pts, prec=4):
    scale = 10 ** prec
    enc, px, py = [], 0, 0
    for lat, lon in pts:
        x, y = round(lat * scale), round(lon * scale)
        enc.append(x - px)
        enc.append(y - py)
        px, py = x, y
    return enc


def pack_tile(path, keep_json=False):
    d = json.load(open(path))
    recs = [list(rec[:6]) + [delta(rec[6])] for rec in d.get("recs", [])]
    payload = json.dumps({"v": 2, "e": 4, "n": len(recs), "recs": recs}, separators=(",", ":"), ensure_ascii=False).encode()
    out = path + ".gz"
    with open(out, "wb") as f:
        with gzip.GzipFile(filename="", mode="wb", fileobj=f, compresslevel=9, mtime=0) as g:
            g.write(payload)
    if not keep_json:
        os.remove(path)
    return os.path.getsize(out)


def main():
    d = os.path.join(ROOT, "data", "trails")
    if "--dir" in sys.argv:
        d = sys.argv[sys.argv.index("--dir") + 1]
    keep = "--keep-json" in sys.argv
    n = total = 0
    for f in sorted(os.listdir(d)):
        if f.endswith(".json") and f != "index.json":
            total += pack_tile(os.path.join(d, f), keep)
            n += 1
    idx_path = os.path.join(d, "index.json")
    if os.path.exists(idx_path):
        idx = json.load(open(idx_path))
        idx["encoding"] = "gz-delta4"
        idx["tiles"] = sorted(f[:-8] for f in os.listdir(d) if f.endswith(".json.gz"))
        idx["bytes"] = sum(os.path.getsize(os.path.join(d, f)) for f in os.listdir(d) if f.endswith(".json.gz"))
        json.dump(idx, open(idx_path, "w"), separators=(",", ":"))
    print("packed", n, "tiles", round(total / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
