#!/usr/bin/env python3
"""Find official logos for independent repair shops near OHV parks.

Queries Overpass politely around parks in data/ohv-parks.json, prioritizing
Texas, then other states. Independent shops are those that do not match a
curated brand logo. Logos are taken only from the shop's own website.

Writes progress to /tmp/repair-independent-work/ so a long pass can resume.
"""
from __future__ import annotations

import csv
import io
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

import cairosvg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PARKS = ROOT / "data" / "ohv-parks.json"
MANIFEST = ROOT / "data" / "repair-logos.json"
OUT_DIR = ROOT / "assets" / "repair-logos"
WORK = Path("/tmp/repair-independent-work")
UA = "TKAdventureCo/1.0 (https://github.com/thannah05/tk-adventures; independent repair logo pass)"
OVERPASS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
RADIUS_M = 16093  # ~10 miles
MAX_PARKS = 180  # cap so the pass finishes; remaining parks go in the report
SLEEP_OVERPASS = 2.4
SLEEP_SITE = 0.6

REPAIR_SHOP = re.compile(r"^(car_repair|motorcycle_repair|bicycle_repair|tyres|car_parts|atv|car|motorcycle)$")


def http(url, data=None, timeout=40, accept="*/*", headers=None):
    hdrs = {"User-Agent": UA, "Accept": accept}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(), resp.geturl(), resp.headers.get("Content-Type", "")


def haversine_mi(lat1, lon1, lat2, lon2):
    r = 3958.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1, math.sqrt(a)))


def load_parks():
    data = json.loads(PARKS.read_text(encoding="utf-8"))
    parks = []
    for p in data.get("parks") or []:
        if not isinstance(p.get("lat"), (int, float)) or not isinstance(p.get("lon"), (int, float)):
            continue
        parks.append(p)
    tx = [p for p in parks if str(p.get("state") or "").upper() == "TX"]
    rest = [p for p in parks if str(p.get("state") or "").upper() != "TX"]
    rest.sort(key=lambda p: (str(p.get("state") or ""), str(p.get("name") or "")))
    ordered = tx + rest
    return ordered[:MAX_PARKS], ordered[MAX_PARKS:]


def overpass_query(parks):
    parts = ["[out:json][timeout:50];", "("]
    for p in parks:
        lat, lon = float(p["lat"]), float(p["lon"])
        around = f"(around:{RADIUS_M},{lat:.5f},{lon:.5f})"
        parts.append(f'  nw["shop"~"^(car_repair|motorcycle_repair|bicycle_repair|tyres|car_parts|atv|car|motorcycle)$"]{around};')
        parts.append(f'  nw["amenity"="car_repair"]{around};')
        parts.append(f'  nw["craft"~"^(car_repair|mechanic)$"]{around};')
        parts.append(f'  nw["service:vehicle:repair"="yes"]{around};')
    parts.append(");")
    parts.append("out tags center;")
    return "\n".join(parts)


def fetch_overpass(query):
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for url in OVERPASS:
        try:
            raw, _, _ = http(url, data=body, timeout=70, accept="application/json",
                             headers={"Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"})
            data = json.loads(raw.decode("utf-8"))
            if data.get("remark") and re.search(r"error|timed out|out of memory", str(data.get("remark")), re.I):
                raise RuntimeError(str(data.get("remark"))[:160])
            return data.get("elements") or []
        except Exception as e:
            last_err = e
            time.sleep(3)
    raise RuntimeError(f"Overpass failed: {last_err}")


def is_repair(tags):
    shop = tags.get("shop") or ""
    amenity = tags.get("amenity") or ""
    craft = tags.get("craft") or ""
    if REPAIR_SHOP.match(shop):
        return True
    if amenity == "car_repair":
        return True
    if craft in ("car_repair", "mechanic"):
        return True
    if tags.get("service:vehicle:repair") == "yes" and amenity != "fuel":
        return True
    return False


def coords(el):
    if isinstance(el.get("lat"), (int, float)) and isinstance(el.get("lon"), (int, float)):
        return float(el["lat"]), float(el["lon"])
    c = el.get("center") or {}
    if isinstance(c.get("lat"), (int, float)) and isinstance(c.get("lon"), (int, float)):
        return float(c["lat"]), float(c["lon"])
    return None


def nearest_park(lat, lon, parks):
    best = None
    best_d = 1e9
    for p in parks:
        d = haversine_mi(lat, lon, float(p["lat"]), float(p["lon"]))
        if d < best_d:
            best_d = d
            best = p
    return best, best_d


def load_brand_matcher():
    man = json.loads(MANIFEST.read_text(encoding="utf-8"))
    by_wd = man.get("byWikidata") or {}
    by_brand = man.get("byBrand") or {}
    by_name = man.get("byName") or {}
    keywords = man.get("keywords") or []

    def norm(s):
        s = str(s or "").lower().replace("&", " and ").replace("'", "")
        s = re.sub(r"[^a-z0-9]+", " ", s)
        s = re.sub(r"\b(the|inc|llc|co|company|corp|corporation)\b", " ", s)
        return re.sub(r"\s+", " ", s).strip()

    def qid(raw):
        m = re.search(r"\bQ\d+\b", str(raw or "").upper())
        return m.group(0) if m else ""

    def keyword_hit(text):
        n = " " + norm(text) + " "
        for row in keywords:
            kw = row.get("k") or ""
            if kw and f" {kw} " in n:
                rec = by_wd.get(row.get("qid") or "")
                if rec:
                    return rec
        return None

    def match(shop):
        tags = shop.get("tags") or {}
        q = qid(tags.get("brand:wikidata"))
        if q and by_wd.get(q):
            return by_wd[q]
        brand = str(tags.get("brand") or "").strip().lower()
        if brand and by_brand.get(brand):
            return by_brand[brand]
        bn = norm(tags.get("brand"))
        if bn and by_name.get(bn):
            return by_name[bn]
        nn = norm(tags.get("name") or shop.get("name"))
        if nn and by_name.get(nn):
            return by_name[nn]
        return keyword_hit(tags.get("brand")) or keyword_hit(tags.get("name")) or keyword_hit(tags.get("operator"))

    return match


class LogoFinder(HTMLParser):
    def __init__(self):
        super().__init__()
        self.logo_imgs = []
        self.icons = []

    def handle_starttag(self, tag, attrs):
        d = {k.lower(): (v or "") for k, v in attrs}
        if tag == "img":
            src = d.get("src") or d.get("data-src") or ""
            blob = " ".join([src, d.get("alt"), d.get("class"), d.get("id")]).lower()
            if src and "logo" in blob:
                self.logo_imgs.append(src)
        if tag == "link":
            rel = d.get("rel").lower()
            href = d.get("href")
            if href and ("apple-touch-icon" in rel or rel == "icon" or "shortcut icon" in rel):
                self.icons.append(href)


def looks_svg(raw):
    h = raw.lstrip()[:200].lower()
    return h.startswith(b"<svg") or h.startswith(b"<?xml") or b"<svg" in h


def rasterize(raw, dest):
    if looks_svg(raw):
        cairosvg.svg2png(bytestring=raw, write_to=str(dest), output_width=256)
        return dest.exists() and dest.stat().st_size > 0
    im = Image.open(io.BytesIO(raw)).convert("RGBA")
    im.thumbnail((256, 256), Image.Resampling.LANCZOS)
    im.save(dest, "PNG")
    return True


def photo_like(im):
    sample = im.convert("RGBA").resize((40, 40), Image.Resampling.BILINEAR)
    colors = sample.getcolors(1600) or []
    opaque = [c for n, c in colors if c[3] >= 40]
    return len(opaque) > 700


def tone_of(im):
    pix = [p for p in im.convert("RGBA").getdata() if p[3] >= 40]
    if not pix:
        return "dark"
    lum = [0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in pix]
    mean = sum(lum) / len(lum)
    dark_frac = sum(1 for v in lum if v < 70) / len(lum)
    if mean < 95 or dark_frac > 0.55:
        return "light"
    return "dark"


def to_webp(png, dest):
    im = Image.open(png).convert("RGBA")
    im.thumbnail((256, 256), Image.Resampling.LANCZOS)
    tone = tone_of(im)
    best = None
    for size in (256, 192, 160, 128):
        work = im.copy()
        work.thumbnail((size, size), Image.Resampling.LANCZOS)
        for q in (82, 74, 66, 58):
            buf = io.BytesIO()
            work.save(buf, "WEBP", quality=q, method=6)
            data = buf.getvalue()
            if best is None or len(data) < len(best):
                best = data
            if len(data) <= 15 * 1024:
                dest.write_bytes(data)
                return len(data), tone
    dest.write_bytes(best)
    return len(best), tone


def website_of(tags):
    for key in ("website", "contact:website", "url"):
        val = str(tags.get(key) or "").strip()
        if val:
            if not re.match(r"^https?://", val, re.I):
                val = "https://" + val
            return val
    return ""


def try_shop_logo(shop, dest_webp):
    tags = shop.get("tags") or {}
    site = website_of(tags)
    notes = []
    if not site:
        notes.append("No website in OSM tags")
        return None, notes
    notes.append("Checked website " + site)
    try:
        raw, final, ctype = http(site, timeout=20, accept="text/html,*/*")
    except Exception as e:
        notes.append("Website fetch failed: " + str(e)[:80])
        return None, notes
    html = ""
    if b"<html" in raw[:400].lower() or "html" in ctype.lower() or raw.lstrip()[:1] == b"<":
        html = raw.decode("utf-8", "ignore")
    finder = LogoFinder()
    if html:
        try:
            finder.feed(html)
        except Exception:
            pass
    candidates = []
    for src in finder.logo_imgs:
        candidates.append(("logo-img", urllib.parse.urljoin(final, src)))
    # apple-touch-icon can be an official mark when the header logo is missing
    for src in finder.icons:
        if "apple-touch-icon" in src.lower() or src.lower().endswith((".png", ".webp", ".svg")):
            candidates.append(("icon", urllib.parse.urljoin(final, src)))
    seen = set()
    png = WORK / "shop.png"
    for kind, url in candidates[:10]:
        if url in seen:
            continue
        seen.add(url)
        try:
            data, _, ictype = http(url, timeout=18, accept="image/*,*/*")
        except Exception:
            continue
        if len(data) < 400:
            continue
        src_path = WORK / "shop.src"
        src_path.write_bytes(data)
        try:
            if not rasterize(data, png):
                continue
            im = Image.open(png)
            if min(im.size) < 32:
                continue
            # Header logos are preferred. Icons/photos are accepted only when they
            # look like a mark rather than a photograph.
            if kind != "logo-img" and photo_like(im) and not looks_svg(data):
                continue
            if kind == "logo-img" and photo_like(im) and not looks_svg(data) and "logo" not in url.lower():
                continue
        except Exception:
            continue
        size, tone = to_webp(png, dest_webp)
        if size > 15 * 1024:
            continue
        notes.append(f"Used official {kind} from {url}")
        return {"bytes": size, "tone": tone, "source": url, "website": site}, notes
    notes.append("No official logo image found on the website")
    return None, notes


def slug_osm(osm_id):
    return osm_id.replace("/", "-")


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    progress_path = WORK / "progress.json"
    shops_path = WORK / "shops.json"
    parks, remaining = load_parks()
    match_brand = load_brand_matcher()

    progress = {"done_park_ids": [], "shops": {}, "found": {}, "checked": {}}
    if progress_path.exists():
        progress = json.loads(progress_path.read_text(encoding="utf-8"))

    # Query parks in small batches.
    batch = []
    queried = 0
    for park in parks:
        pid = str(park.get("id") or park.get("name"))
        if pid in progress.get("done_park_ids", []):
            continue
        batch.append(park)
        if len(batch) < 4:
            continue
        print(f"Overpass batch {queried+1} parks={len(batch)} first={batch[0].get('name')} {batch[0].get('state')}")
        try:
            els = fetch_overpass(overpass_query(batch))
        except Exception as e:
            print("  batch failed", e)
            time.sleep(SLEEP_OVERPASS)
            batch = []
            continue
        print(f"  elements {len(els)}")
        for el in els:
            tags = el.get("tags") or {}
            if not is_repair(tags):
                continue
            geo = coords(el)
            if not geo:
                continue
            osm_id = f"{el.get('type')}/{el.get('id')}"
            name = str(tags.get("name") or tags.get("brand") or tags.get("operator") or "").strip()
            if not name:
                continue
            rec = {
                "osm_id": osm_id,
                "name": name,
                "lat": geo[0],
                "lon": geo[1],
                "tags": {k: tags[k] for k in tags if k in (
                    "name", "brand", "brand:wikidata", "operator", "phone", "contact:phone",
                    "website", "contact:website", "url", "addr:city", "addr:state",
                    "shop", "amenity", "craft"
                )},
            }
            progress["shops"][osm_id] = rec
        for p in batch:
            progress["done_park_ids"].append(str(p.get("id") or p.get("name")))
        queried += 1
        progress_path.write_text(json.dumps(progress), encoding="utf-8")
        batch = []
        time.sleep(SLEEP_OVERPASS)

    if batch:
        print(f"Overpass final batch parks={len(batch)}")
        try:
            els = fetch_overpass(overpass_query(batch))
            print(f"  elements {len(els)}")
            for el in els:
                tags = el.get("tags") or {}
                if not is_repair(tags):
                    continue
                geo = coords(el)
                if not geo:
                    continue
                osm_id = f"{el.get('type')}/{el.get('id')}"
                name = str(tags.get("name") or tags.get("brand") or tags.get("operator") or "").strip()
                if not name:
                    continue
                progress["shops"][osm_id] = {
                    "osm_id": osm_id, "name": name, "lat": geo[0], "lon": geo[1],
                    "tags": {k: tags[k] for k in tags if k in (
                        "name", "brand", "brand:wikidata", "operator", "phone", "contact:phone",
                        "website", "contact:website", "url", "addr:city", "addr:state",
                        "shop", "amenity", "craft"
                    )},
                }
            for p in batch:
                progress["done_park_ids"].append(str(p.get("id") or p.get("name")))
        except Exception as e:
            print("  final batch failed", e)
        progress_path.write_text(json.dumps(progress), encoding="utf-8")

    # Keep shops within 10 miles of a queried park.
    queried_parks = [p for p in parks if str(p.get("id") or p.get("name")) in set(progress["done_park_ids"])]
    independents = []
    brand_matched = 0
    for osm_id, shop in progress["shops"].items():
        park, dist = nearest_park(shop["lat"], shop["lon"], queried_parks or parks)
        if dist > 10.05:
            continue
        shop["nearest_park"] = (park or {}).get("name") or ""
        shop["nearest_park_state"] = (park or {}).get("state") or ""
        shop["distance_mi"] = round(dist, 2)
        brand = match_brand(shop)
        if brand:
            brand_matched += 1
            continue
        independents.append(shop)

    print(f"shops {len(progress['shops'])} brand_matched {brand_matched} independent {len(independents)}")

    found = 0
    missing = 0
    for i, shop in enumerate(independents, 1):
        osm_id = shop["osm_id"]
        if osm_id in progress.get("found", {}) or osm_id in progress.get("checked", {}):
            if osm_id in progress.get("found", {}):
                found += 1
            else:
                missing += 1
            continue
        dest = OUT_DIR / f"osm-{slug_osm(osm_id)}.webp"
        rec, notes = try_shop_logo(shop, dest)
        tags = shop.get("tags") or {}
        row = {
            "name": shop["name"],
            "city": tags.get("addr:city") or "",
            "state": tags.get("addr:state") or shop.get("nearest_park_state") or "",
            "osm_id": osm_id,
            "lat": shop["lat"],
            "lon": shop["lon"],
            "phone": tags.get("phone") or tags.get("contact:phone") or "",
            "website": website_of(tags),
            "nearest_park": shop.get("nearest_park") or "",
            "distance_mi": shop.get("distance_mi"),
            "notes": "; ".join(notes),
        }
        if rec:
            progress.setdefault("found", {})[osm_id] = {**row, **rec, "path": f"assets/repair-logos/{dest.name}"}
            found += 1
            print(f"LOGO {found} {shop['name'][:40]} {osm_id}")
        else:
            if dest.exists():
                dest.unlink()
            progress.setdefault("checked", {})[osm_id] = row
            missing += 1
        if i % 10 == 0:
            progress_path.write_text(json.dumps(progress), encoding="utf-8")
            print(f"  checked {i}/{len(independents)} found={found} missing={missing}")
        time.sleep(SLEEP_SITE)

    progress_path.write_text(json.dumps(progress), encoding="utf-8")
    shops_path.write_text(json.dumps({
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "parks_queried": len(progress["done_park_ids"]),
        "parks_remaining": [{"id": p.get("id"), "name": p.get("name"), "state": p.get("state")} for p in remaining],
        "brand_matched": brand_matched,
        "independent": len(independents),
        "found": progress.get("found") or {},
        "missing": progress.get("checked") or {},
    }), encoding="utf-8")
    print("DONE", json.dumps({
        "parks_queried": len(progress["done_park_ids"]),
        "parks_remaining": len(remaining),
        "independent": len(independents),
        "found": len(progress.get("found") or {}),
        "missing": len(progress.get("checked") or {}),
    }))


if __name__ == "__main__":
    main()
