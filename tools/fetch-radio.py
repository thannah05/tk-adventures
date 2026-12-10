#!/usr/bin/env python3
"""Refresh the static radio data the Overland and Safety pages read.

Sources (both free, no key):
  - NOAA Weather Radio transmitters: https://www.weather.gov/source/nwr/JS/ccl-data.js
    (the file behind weather.gov/nwr/station_listing; US Government work, public domain).
  - Amateur and GMRS repeaters: Hearham.com public repeater API, https://hearham.com/api/repeaters/v1
    (free, no key; listings are community-submitted). Attribution shown on the site.

RepeaterBook is NOT used: since March 2026 its API needs an approved token and its terms forbid
bulk extraction, mirroring and redistribution without written permission.

Writes data/radio/nwr.json, data/radio/rep/<lat>_<lon>.json (5-degree tiles) and data/radio/meta.json.
Files are rewritten only when their content changes, so a run with no upstream changes leaves git clean.
Usage: python3 tools/fetch-radio.py [--summary PATH]
"""
import json, os, re, sys, urllib.request, datetime

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "radio")
UA = "TKAdventureCo-radio-refresh/1.0 (+https://thannah05.github.io/tk-adventures/)"
NWR_URL = "https://www.weather.gov/source/nwr/JS/ccl-data.js"
HH_URL = "https://hearham.com/api/repeaters/v1"
TILE = 5


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read().decode("utf-8", "replace")


def num(v, nd=5):
    try:
        return round(float(v), nd)
    except (TypeError, ValueError):
        return None


def nwr():
    txt = get(NWR_URL)
    m = re.search(r"=\s*(\[.*\])\s*;?\s*$", txt, re.S)
    if not m:
        raise SystemExit("NWR: could not find the data array")
    rows = []
    for t in json.loads(m.group(1)):
        lat, lon = num(t.get("lat")), num(t.get("lon"))
        if lat is None or lon is None or not t.get("callsign"):
            continue
        counties = sorted({"%s, %s" % (c.get("county", ""), c.get("st", "")) for c in (t.get("counties") or []) if c.get("county")})
        rows.append({
            "call": t["callsign"].strip(), "site": (t.get("sitename") or "").strip(), "loc": (t.get("siteloc") or "").strip(),
            "st": (t.get("sitestate") or "").strip(), "freq": (t.get("freq") or "").strip(), "lat": lat, "lon": lon,
            "watts": (t.get("power") or "").strip(), "status": (t.get("status") or "").strip(), "wfo": (t.get("wfo") or "").replace("|", ", "),
            "counties": counties[:40], "same": sorted({c.get("same", "") for c in (t.get("counties") or []) if c.get("same")})[:40],
        })
    rows.sort(key=lambda r: (r["call"], r["site"]))
    return rows


GMRS_OUT = (462.5375, 462.7375)
GMRS_IN = (467.5375, 467.7375)


def service(mhz):
    if GMRS_OUT[0] <= mhz <= GMRS_OUT[1] or GMRS_IN[0] <= mhz <= GMRS_IN[1]:
        return "gmrs"
    return "ham"


def tone(v):
    v = (v or "").strip()
    if not v or v in ("0", "0.0", "0.00"):
        return ""
    return v[:16]


def repeaters():
    data = json.loads(get(HH_URL))
    out = []
    for x in data:
        lat, lon = num(x.get("latitude")), num(x.get("longitude"))
        city = (x.get("city") or "").strip()
        if lat is None or lon is None or not (17 < lat < 72 and -180 < lon < -64):
            continue
        if re.search(r"Canada|Mexico|\b(BC|AB|ON|QC|MB|SK|NS|NB)\b", city):
            continue
        # North of the lower-48 border only Alaska counts (rough box, excludes Canada).
        if lat > 49.01 and not (lon < -141 or (lon < -129.9 and 54.6 < lat < 60.5)):
            continue
        try:
            f = int(x.get("frequency") or 0) / 1e6
            off = int(x.get("offset") or 0) / 1e6
        except (TypeError, ValueError):
            continue
        if f <= 0:
            continue
        out.append({
            "id": x.get("id"), "call": (x.get("callsign") or "").strip().upper()[:12], "svc": service(f),
            "freq": round(f, 5), "off": round(off, 5), "tone": tone(x.get("encode")), "tsq": tone(x.get("decode")),
            "mode": re.sub(r"\s+", "", x.get("mode") or "")[:12], "city": city[:80], "lat": lat, "lon": lon,
            "net": (x.get("group") or "").strip()[:24], "node": str(x.get("internet_node") or "").strip()[:12],
            "up": 1 if x.get("operational") else 0, "restr": (x.get("restriction") or "").strip()[:30],
        })
    out.sort(key=lambda r: (r["id"] or 0))
    return out


def dump(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False, sort_keys=True) + "\n"


def write_if_changed(path, text):
    old = None
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            old = fh.read()
    if old == text:
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)
    return True


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def diff(old, new, key):
    o = {key(r): r for r in (old or [])}
    n = {key(r): r for r in new}
    add = len([k for k in n if k not in o])
    rem = len([k for k in o if k not in n])
    chg = len([k for k in n if k in o and o[k] != n[k]])
    return add, rem, chg


def main():
    summary_path = None
    if "--summary" in sys.argv:
        summary_path = sys.argv[sys.argv.index("--summary") + 1]
    lines, changed = [], False

    n = nwr()
    if len(n) < 500:
        raise SystemExit("NWR: only %d transmitters, refusing to overwrite" % len(n))
    old_n = load(os.path.join(OUT, "nwr.json"))
    a, r, c = diff(old_n and old_n.get("items"), n, lambda x: (x["call"], x["site"]))
    if write_if_changed(os.path.join(OUT, "nwr.json"), dump({"source": NWR_URL, "items": n})):
        changed = True
        lines.append("NOAA Weather Radio: %d transmitters (+%d new, -%d removed, %d changed)" % (len(n), a, r, c))

    reps = repeaters()
    if len(reps) < 5000:
        raise SystemExit("Repeaters: only %d US listings, refusing to overwrite" % len(reps))
    tiles = {}
    for x in reps:
        k = "%d_%d" % ((int(x["lat"] // TILE)) * TILE, (int(x["lon"] // TILE)) * TILE)
        tiles.setdefault(k, []).append(x)
    old_all = []
    tdir = os.path.join(OUT, "rep")
    if os.path.isdir(tdir):
        for fn in sorted(os.listdir(tdir)):
            j = load(os.path.join(tdir, fn))
            if j:
                old_all.extend(j.get("items", []))
    a, r, c = diff(old_all, reps, lambda x: x["id"])
    rep_changed = False
    for k, items in sorted(tiles.items()):
        if write_if_changed(os.path.join(tdir, k + ".json"), dump({"tile": k, "items": items})):
            rep_changed = True
    if os.path.isdir(tdir):
        for fn in os.listdir(tdir):
            if fn.endswith(".json") and fn[:-5] not in tiles:
                os.remove(os.path.join(tdir, fn)); rep_changed = True
    if rep_changed:
        changed = True
        gm = len([x for x in reps if x["svc"] == "gmrs"])
        lines.append("Repeaters (Hearham.com): %d US listings, %d GMRS (+%d new, -%d removed, %d changed)" % (len(reps), gm, a, r, c))

    meta_path = os.path.join(OUT, "meta.json")
    meta = load(meta_path) or {}
    if changed or not meta:
        meta = {
            "updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
            "tile": TILE, "tiles": sorted(tiles.keys()),
            "counts": {"nwr": len(n), "repeaters": len(reps), "gmrs": len([x for x in reps if x["svc"] == "gmrs"])},
            "sources": {
                "nwr": {"name": "NOAA National Weather Service, NWR station listing", "url": "https://www.weather.gov/nwr/station_listing", "data": NWR_URL},
                "repeaters": {"name": "Hearham.com repeater listing (community-submitted)", "url": "https://hearham.com/repeaters", "data": HH_URL},
            },
        }
        write_if_changed(meta_path, json.dumps(meta, indent=1, sort_keys=True) + "\n")
    text = "\n".join(lines) if lines else "No changes."
    print(text)
    if summary_path:
        with open(summary_path, "w", encoding="utf-8") as fh:
            fh.write(text + "\n")


if __name__ == "__main__":
    main()
