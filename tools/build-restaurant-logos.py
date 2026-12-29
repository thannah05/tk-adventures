#!/usr/bin/env python3
"""Build the curated US restaurant-brand logo set.

Selects common US restaurant / fast_food / cafe brands from the
name-suggestion-index, ranks them by OSM brand:wikidata counts, and
downloads official logos from Wikidata P154 / Wikimedia Commons.

Writes:
  assets/restaurant-logos/*.webp
  data/restaurant-logos.json
  docs/restaurant-logos-report.csv
  docs/restaurant-logos-report.md
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "assets" / "restaurant-logos"
MANIFEST = ROOT / "data" / "restaurant-logos.json"
REPORT_CSV = ROOT / "docs" / "restaurant-logos-report.csv"
REPORT_MD = ROOT / "docs" / "restaurant-logos-report.md"
WORK = Path("/tmp/restaurant-logos-work")
NSI_DIR = Path("/tmp/nsi")

UA = "TKAdventureCo/1.0 (https://github.com/thannah05/tk-adventures; restaurant logo build)"
NSI_VERSION = "9.0.20261121"
NSI_URL = f"https://cdn.jsdelivr.net/npm/name-suggestion-index@{NSI_VERSION}/dist/json/nsi.min.json"
WD_URL = f"https://cdn.jsdelivr.net/npm/name-suggestion-index@{NSI_VERSION}/dist/wikidata/wikidata.min.json"

CATS = [
    "brands/amenity/fast_food",
    "brands/amenity/restaurant",
    "brands/amenity/cafe",
    "brands/amenity/pub",
    "brands/amenity/bar",
]

# Primary identity is fuel, grocery, or a department store, not a restaurant brand.
SKIP_QIDS = {
    "Q7575683",  # Speedway
    "Q715583",   # Costco
    "Q54078",    # IKEA
    "Q487494",   # Tesco
    "Q483551",   # Walmart
    "Q259340",   # 7-Eleven (convenience; rarely a restaurant overlay match we want)
}

# Extra OSM brand strings that should resolve to a covered QID.
EXTRA_ALIASES = {
    "Q1141226": ["DQ", "DQ Grill & Chill", "Dairy Queen Grill & Chill", "DQ / Orange Julius"],
    "Q847743": ["Dunkin", "Dunkin Donuts", "Dunkin' Donuts"],
    "Q38076": ["McDonalds", "Mc Donald's"],
    "Q37158": ["Starbucks Coffee"],
    "Q839466": ["Dominos", "Domino's Pizza"],
    "Q191615": ["Pizza Hut Express"],
    "Q244457": ["Subway Sandwiches"],
    "Q752941": ["TacoBell"],
    "Q550258": ["Wendys"],
    "Q491516": ["Chick fil A", "Chick-fil-A"],
    "Q7130852": ["Panera", "Panera Bread Company"],
    "Q1689380": ["Jimmy Johns", "Jimmy John's Gourmet Sandwiches"],
    "Q6184897": ["Jersey Mike's", "Jersey Mikes"],
    "Q621532": ["Applebee's", "Applebees"],
    "Q1072948": ["Chili's Grill & Bar", "Chilis"],
    "Q1185675": ["IHOP Restaurant", "International House of Pancakes"],
    "Q5317253": ["Dutch Bros", "Dutch Bros Coffee"],
    "Q3088784": ["Jamba Juice"],
    "Q7845817": ["Tropical Smoothie"],
    "Q2972189": ["CiCi's", "CiCi's Pizza", "Cicis Pizza"],
    "Q4958263": ["Braum's Ice Cream & Dairy Store", "Braums"],
    "Q5096235": ["Chicken Express"],
    "Q376627": ["Whataburger"],
    "Q1205312": ["In-N-Out", "In N Out", "In-N-Out Burger"],
    "Q891163": ["Bojangles", "Bojangles' Famous Chicken 'n Biscuits"],
    "Q1330910": ["Popeyes Louisiana Kitchen", "Popeyes Chicken"],
    "Q465751": ["Chipotle Mexican Grill"],
    "Q630866": ["Arbys"],
    "Q7561808": ["Sonic Drive-In", "Sonic Drive In"],
    "Q1043486": ["Carl's Junior", "Carls Jr"],
    "Q1585088": ["Hardees"],
    "Q1089932": ["Church's Texas Chicken", "Texas Chicken", "Churchs Chicken"],
    "Q277641": ["A&W", "A&W All-American Food", "A and W"],
    "Q1244034": ["White Castle"],
    "Q1538507": ["Jack in the Box"],
    "Q1701206": ["Waffle House"],
    "Q4492609": ["Cracker Barrel Old Country Store"],
    "Q1064893": ["Outback"],
    "Q7707945": ["Texas Roadhouse"],
    "Q3045312": ["Olive Garden Italian Restaurant"],
    "Q509255": ["BWW", "Buffalo Wild Wings Grill & Bar"],
    "Q8025339": ["Wingstop"],
    "Q7285144": ["Raising Cane's Chicken Fingers", "Cane's"],
    "Q1143589": ["Culvers"],
    "Q1131810": ["Five Guys Burgers and Fries"],
    "Q1358690": ["Panda Express"],
    "Q1393809": ["Little Caesar's", "Little Caesars Pizza"],
    "Q2759586": ["Papa Johns", "Papa John's Pizza"],
    "Q524757": ["Kentucky Fried Chicken"],
    "Q177054": ["BurgerKing"],
    "Q175106": ["Tim Hortons Cafe"],
    "Q1192805": ["Krispy Kreme Doughnuts"],
    "Q1094101": ["Peet's", "Peets Coffee"],
    "Q5039494": ["Caribou"],
    "Q117280308": ["Scooter's", "Scooters Coffee"],
    "Q6757382": ["Marcos Pizza", "Marco's"],
    "Q5943909": ["Hunt Brothers", "Hunt Brothers Pizza"],
    "Q7605233": ["Steak and Shake", "Steak n Shake"],
    "Q5496837": ["Freddy's Frozen Custard & Steakburgers", "Freddys"],
    "Q2353849": ["El Pollo Loco"],
    "Q1183818": ["Del Taco"],
    "Q1363885": ["Qdoba Mexican Eats", "Qdoba Mexican Grill"],
    "Q6889938": ["Moe's", "Moes Southwest Grill"],
    "Q5451873": ["Firehouse Subs"],
    "Q5349788": ["Einstein Bros", "Einstein Brothers Bagels"],
    "Q19903469": ["MOD Pizza"],
    "Q6757382": ["Marco's Pizza"],
    "Q5036616": ["Captain Ds"],
    "Q1535221": ["Long John Silvers"],
    "Q2438391": ["Chuck E Cheese", "Chuck E. Cheese's"],
    "Q1524184": ["TGI Friday's", "Fridays"],
    "Q7304886": ["Red Robin Gourmet Burgers"],
    "Q4932386": ["Bob Evans Restaurant"],
    "Q4039560": ["Golden Corral Buffet"],
    "Q846301": ["Red Lobster"],
    "Q3259007": ["LongHorn", "Longhorn Steakhouse"],
    "Q1025921": ["Hooters"],
    "Q1045842": ["Cheesecake Factory"],
    "Q5360181": ["PF Chang's", "P.F. Chang's China Bistro"],
    "Q1058722": ["Shake Shack"],
    "Q18158741": ["The Habit", "Habit Burger"],
    "Q17020829": ["McAlister's", "McAlisters Deli"],
    "Q7234777": ["Potbelly Sandwich Shop", "Potbelly Sandwich Works"],
    "Q2244796": ["Schlotzskys"],
    "Q1936229": ["Quiznos Sub"],
    "Q5454064": ["First Watch"],
    "Q7049673": ["Noodles and Company"],
    "Q5166992": ["Cook Out"],
    "Q8067525": ["Zaxbys"],
    "Q63919315": ["Checkers Drive-In"],
    "Q63919323": ["Rally's Hamburgers"],
    "Q472195": ["Krystal"],
    "Q324679": ["Wienerschnitzel"],
    "Q7673962": ["Taco Johns"],
    "Q7371139": ["Round Table Pizza"],
    "Q16997713": ["Jet's", "Jets Pizza"],
    "Q16985303": ["Hungry Howies"],
    "Q5576353": ["Godfather's", "Godfathers Pizza"],
    "Q19880747": ["Dickey's", "Dickeys Barbecue"],
    "Q5045999": ["Carrabba's", "Carrabbas Italian Grill"],
    "Q16997641": ["Jason's", "Jasons Deli"],
    "Q30647224": ["Slim Chickens"],
    "Q108292298": ["Dave's Hot Chicken", "Daves Hot Chicken"],
    "Q131838275": ["7 Brew Coffee", "7 Brew"],
    "Q4906876": ["Biggby", "Biggby Coffee"],
    "Q1141384": ["Coffee Bean", "Coffee Bean & Tea Leaf"],
    "Q1092539": ["Cinnabon"],
    "Q4822010": ["Auntie Annes"],
    "Q5491421": ["Smoothie King"],
    "Q7132349": ["Papa Murphy's Take 'N' Bake Pizza", "Papa Murphys"],
    "Q1066777": ["Charleys", "Charley's Philly Steaks"],
    "Q2589409": ["Sbarro"],
    "Q7169056": ["Perkins Restaurant & Bakery", "Perkins"],
    "Q7930659": ["Village Inn"],
    "Q1848822": ["Sizzler"],
    "Q7376400": ["Ruby Tuesday"],
    "Q5928324": ["Huddle House"],
    "Q4386779": ["Big Boy"],
    "Q6110826": ["Jack's Family Restaurants"],
    "Q151224": ["Skyline Chili"],
    "Q3399307": ["Portillo's", "Portillos"],
    "Q894578": ["Boston Pizza"],
    "Q942741": ["Pollo Campero"],
    "Q4644852": ["85C Bakery Cafe", "85°C Bakery Cafe"],
}

# Notable US brands that should appear in the missing list even if they fall
# outside the ranked cutoff.
NOTABLE_QIDS = [
    "Q177054", "Q1330910", "Q465751", "Q8025339", "Q509255", "Q3045312",
    "Q8067525", "Q891163", "Q1064893", "Q7707945", "Q846301", "Q3259007",
    "Q6757382", "Q1089932", "Q2353849", "Q5349788", "Q5039494", "Q4932386",
    "Q7049673", "Q5454064", "Q19903469", "Q5036616", "Q1535221", "Q4958263",
    "Q117280308", "Q5166992", "Q5096235", "Q2972189", "Q131838275",
    "Q108292298", "Q85751038", "Q16997713",
]


def http_get(url: str, timeout: int = 45, accept: str = "*/*") -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_json(url: str, timeout: int = 45):
    return json.loads(http_get(url, timeout=timeout, accept="application/json").decode("utf-8"))


def ensure_nsi():
    NSI_DIR.mkdir(parents=True, exist_ok=True)
    nsi_path = NSI_DIR / "nsi.v9.json"
    wd_path = NSI_DIR / "wikidata.v9.json"
    counts_path = NSI_DIR / "taginfo-brand-wd-all.json"
    if not nsi_path.exists() or nsi_path.stat().st_size < 1000:
        nsi_path.write_bytes(http_get(NSI_URL, timeout=90))
    if not wd_path.exists() or wd_path.stat().st_size < 1000:
        wd_path.write_bytes(http_get(WD_URL, timeout=90))
    if not counts_path.exists():
        rows = []
        page = 1
        while page <= 8:
            url = (
                "https://taginfo.openstreetmap.org/api/4/key/values"
                f"?key=brand:wikidata&page={page}&rp=999&sortname=count_all&sortorder=desc"
            )
            data = http_json(url, timeout=60)
            batch = data.get("data") or []
            rows.extend(batch)
            if len(batch) < 999:
                break
            page += 1
        counts_path.write_text(json.dumps(rows), encoding="utf-8")
    nsi = json.loads(nsi_path.read_text(encoding="utf-8"))
    wd = json.loads(wd_path.read_text(encoding="utf-8"))
    counts = {row["value"]: int(row["count"]) for row in json.loads(counts_path.read_text(encoding="utf-8"))}
    return nsi, wd.get("wikidata") or wd, counts


def loc_includes_us(item) -> bool:
    loc = item.get("locationSet") or {}
    include = [str(x).lower() for x in (loc.get("include") or [])]
    exclude = loc.get("exclude") or []
    exclude_codes = {str(x).lower() for x in exclude if isinstance(x, str)}
    if "us" in exclude_codes:
        return False
    if any(x == "us" or x.startswith("us-") for x in include):
        return True
    if "001" in include:
        return True
    return False


def english_name(item) -> str:
    tags = item.get("tags") or {}
    display = str(item.get("displayName") or "")
    display = re.sub(r"\s*\([^)]*\)\s*$", "", display).strip()
    for key in ("brand:en", "name:en"):
        if tags.get(key):
            return str(tags[key]).strip()
    if display and re.search(r"[A-Za-z]", display):
        return display
    for key in ("brand", "name"):
        if tags.get(key) and re.search(r"[A-Za-z]", str(tags[key])):
            return str(tags[key]).strip()
    return display or str(tags.get("brand") or tags.get("name") or "").strip()


def slugify(name: str, qid: str) -> str:
    s = name.lower().replace("&", " and ").replace("'", "")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    s = re.sub(r"-{2,}", "-", s) or "brand"
    return f"{s}-{qid.lower()}"


def norm_name(s: str) -> str:
    s = str(s or "").lower().replace("&", " and ")
    s = s.replace("'", "").replace("'", "").replace("'", "")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\b(the|restaurant|restaurants|cafe|grill|kitchen)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def collect_us_brands(nsi, wd, counts):
    brands = {}
    inner = nsi.get("nsi") or nsi
    for cat in CATS:
        for item in (inner.get(cat) or {}).get("items") or []:
            if not loc_includes_us(item):
                continue
            tags = item.get("tags") or {}
            qid = str(tags.get("brand:wikidata") or "").strip()
            if not qid or qid in SKIP_QIDS:
                continue
            rec = brands.get(qid)
            name = english_name(item)
            if not rec:
                rec = {
                    "qid": qid,
                    "brand": name,
                    "aliases": set(),
                    "cats": set(),
                    "count": counts.get(qid, 0),
                    "nsi_logo": ((wd.get(qid) or {}).get("logos") or {}).get("wikidata") or "",
                    "label": (wd.get(qid) or {}).get("label") or name,
                }
                brands[qid] = rec
            if name and (not rec["brand"] or (re.search(r"[A-Za-z]", name) and not re.search(r"[A-Za-z]", rec["brand"]))):
                rec["brand"] = name
            rec["cats"].add(cat.split("/")[-1])
            for val in (
                tags.get("brand"),
                tags.get("name"),
                tags.get("brand:en"),
                tags.get("name:en"),
                tags.get("official_name"),
                tags.get("short_name"),
                item.get("displayName"),
            ):
                if val:
                    rec["aliases"].add(str(val).strip())
            for val in item.get("matchNames") or []:
                if val:
                    rec["aliases"].add(str(val).strip())
    for qid, extras in EXTRA_ALIASES.items():
        if qid in brands:
            brands[qid]["aliases"].update(extras)
            if extras and (not brands[qid]["brand"] or brands[qid]["brand"].startswith("Q")):
                brands[qid]["brand"] = extras[0]
    # Prefer a clean English brand label from Wikidata when the NSI name is localized.
    for rec in brands.values():
        label = rec.get("label") or ""
        if label and re.search(r"[A-Za-z]", label) and (
            not rec["brand"] or not re.search(r"[A-Za-z]", rec["brand"])
        ):
            rec["brand"] = label
        rec["aliases"].add(rec["brand"])
        rec["aliases"].add(label)
    ranked = sorted(brands.values(), key=lambda r: (-r["count"], r["brand"].lower()))
    return ranked


def fetch_p154(qids):
    logos = {}
    for i in range(0, len(qids), 40):
        chunk = qids[i : i + 40]
        url = (
            "https://www.wikidata.org/w/api.php?action=wbgetentities&ids="
            + "|".join(chunk)
            + "&props=claims|labels&languages=en&format=json"
        )
        data = http_json(url, timeout=60)
        ents = data.get("entities") or {}
        for qid in chunk:
            ent = ents.get(qid) or {}
            claims = ((ent.get("claims") or {}).get("P154") or [])
            filename = ""
            for claim in claims:
                snak = (claim.get("mainsnak") or {})
                if snak.get("snaktype") != "value":
                    continue
                val = ((snak.get("datavalue") or {}).get("value"))
                if val:
                    filename = str(val)
                    break
            label = ((ent.get("labels") or {}).get("en") or {}).get("value") or ""
            logos[qid] = {"file": filename, "label": label}
        time.sleep(0.2)
    return logos


def commons_download_url(filename: str) -> str:
    return (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(filename.replace(" ", "_"))
        + "?width=512"
    )


def download_logo(filename: str, dest: Path) -> bool:
    urls = [
        commons_download_url(filename),
        "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(filename.replace(" ", "_")),
    ]
    for url in urls:
        try:
            data = http_get(url, timeout=60, accept="image/*,*/*")
            if len(data) < 80:
                continue
            dest.write_bytes(data)
            return True
        except Exception:
            continue
    return False


def rasterize(src: Path, dest_png: Path) -> bool:
    suffix = src.suffix.lower()
    raw = src.read_bytes()
    # SVG / PDF-like
    if raw.lstrip().startswith(b"<svg") or raw.lstrip().startswith(b"<?xml") or suffix == ".svg":
        svg_path = src if suffix == ".svg" else src.with_suffix(".svg")
        if svg_path != src:
            svg_path.write_bytes(raw)
        rc = os.system(
            f'resvg-convert -w 256 -h 256 --keep-aspect-ratio "{svg_path}" -o "{dest_png}" >/dev/null 2>&1'
        )
        return rc == 0 and dest_png.exists() and dest_png.stat().st_size > 0
    try:
        im = Image.open(io.BytesIO(raw))
        im = im.convert("RGBA")
        im.thumbnail((256, 256), Image.Resampling.LANCZOS)
        im.save(dest_png, "PNG")
        return True
    except Exception:
        # Last resort: ImageMagick
        rc = os.system(
            f'convert "{src}" -background none -resize 256x256 "{dest_png}" >/dev/null 2>&1'
        )
        return rc == 0 and dest_png.exists()


def choose_tone(im: Image.Image) -> str:
    im = im.convert("RGBA")
    pixels = list(im.getdata())
    opaque = [p for p in pixels if p[3] >= 40]
    if not opaque:
        return "dark"
    lum = [0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in opaque]
    mean = sum(lum) / len(lum)
    dark_frac = sum(1 for v in lum if v < 70) / len(lum)
    light_frac = sum(1 for v in lum if v > 200) / len(lum)
    # Dark marks need a light badge; light/white marks need a dark badge.
    if mean < 95 or dark_frac > 0.55:
        return "light"
    if light_frac > 0.55 and mean > 170:
        return "dark"
    return "dark"


def optimize_webp(png_path: Path, webp_path: Path) -> tuple[int, str]:
    im = Image.open(png_path).convert("RGBA")
    im.thumbnail((256, 256), Image.Resampling.LANCZOS)
    tone = choose_tone(im)
    # Try a few quality/size combinations and keep the smallest readable file under ~15KB.
    candidates = []
    for size in (256, 192, 160, 128):
        work = im.copy()
        work.thumbnail((size, size), Image.Resampling.LANCZOS)
        for quality in (82, 74, 66, 58):
            buf = io.BytesIO()
            work.save(buf, "WEBP", quality=quality, method=6)
            data = buf.getvalue()
            candidates.append((len(data), size, quality, data))
            if len(data) <= 15 * 1024:
                webp_path.write_bytes(data)
                return len(data), tone
    candidates.sort()
    data = candidates[0][3]
    webp_path.write_bytes(data)
    return len(data), tone


def commons_page(filename: str) -> str:
    return "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(filename.replace(" ", "_"))


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    nsi, wd, counts = ensure_nsi()
    ranked = collect_us_brands(nsi, wd, counts)
    # Review the top 160 US restaurant brands by OSM brand:wikidata count,
    # then keep going until we have covered the common set. Also force notable QIDs.
    selected = []
    seen = set()
    for rec in ranked:
        if rec["qid"] in seen:
            continue
        if rec["count"] < 80 and len(selected) >= 150:
            break
        selected.append(rec)
        seen.add(rec["qid"])
        if len(selected) >= 160:
            break
    by_qid = {r["qid"]: r for r in ranked}
    for qid in NOTABLE_QIDS:
        if qid in by_qid and qid not in seen:
            selected.append(by_qid[qid])
            seen.add(qid)

    print(f"selected {len(selected)} US restaurant brands")
    p154 = fetch_p154([r["qid"] for r in selected])

    found = []
    missing = []
    for rec in selected:
        qid = rec["qid"]
        info = p154.get(qid) or {}
        filename = info.get("file") or ""
        label = info.get("label") or rec["brand"]
        if label:
            rec["brand"] = label if re.search(r"[A-Za-z]", label) else rec["brand"]
            rec["aliases"].add(label)
        source = ""
        if filename:
            source = commons_page(filename)
        elif rec.get("nsi_logo"):
            # NSI logo URL is a Commons FilePath / redirect; still an official Wikidata logo.
            source = rec["nsi_logo"]
            m = re.search(r"Special:FilePath/([^?&#]+)", source)
            if not m:
                m = re.search(r"Special(?::|%3A)Redirect(?:/|%2F)file(?:/|%2F)([^?&#]+)", source, re.I)
            if m:
                filename = urllib.parse.unquote(m.group(1)).replace("_", " ")
                source = commons_page(filename)
        if not filename:
            missing.append({
                **rec,
                "reason": "No Wikidata P154 logo and no NSI/Commons logo URL.",
            })
            print(" missing", rec["brand"], qid)
            continue

        slug = slugify(rec["brand"], qid)
        raw_path = WORK / f"{slug}.src"
        png_path = WORK / f"{slug}.png"
        webp_path = OUT_DIR / f"{slug}.webp"
        ok = download_logo(filename, raw_path)
        if not ok:
            missing.append({
                **rec,
                "reason": f"Wikidata P154 is {filename}, but the Commons file could not be downloaded.",
            })
            print(" download fail", rec["brand"], filename)
            continue
        if not rasterize(raw_path, png_path):
            missing.append({
                **rec,
                "reason": f"Downloaded {filename}, but it could not be rasterized to a badge-sized image.",
            })
            print(" raster fail", rec["brand"], filename)
            continue
        nbytes, tone = optimize_webp(png_path, webp_path)
        if nbytes > 20 * 1024:
            missing.append({
                **rec,
                "reason": f"Optimized logo stayed too large ({nbytes} bytes) for the badge set.",
            })
            webp_path.unlink(missing_ok=True)
            print(" too big", rec["brand"], nbytes)
            continue
        found.append({
            "qid": qid,
            "brand": rec["brand"],
            "aliases": sorted({a for a in rec["aliases"] if a}),
            "cats": sorted(rec["cats"]),
            "count": rec["count"],
            "path": f"assets/restaurant-logos/{slug}.webp",
            "source": source,
            "file": filename,
            "tone": tone,
            "bytes": nbytes,
        })
        print(f" ok {rec['brand']:40s} {nbytes:5d}B tone={tone} {filename}")
        time.sleep(0.12)

    # Name index: skip collisions and very short ambiguous tokens.
    by_wikidata = {}
    by_brand = {}
    by_name = {}
    name_owners = defaultdict(set)
    for rec in found:
        entry = {"path": rec["path"], "tone": rec["tone"], "brand": rec["brand"], "wikidata": rec["qid"]}
        by_wikidata[rec["qid"]] = entry
        by_wikidata[rec["qid"].lower()] = entry
        for alias in rec["aliases"]:
            key = norm_name(alias)
            if not key or len(key) < 3:
                continue
            name_owners[key].add(rec["qid"])
            by_brand[alias.strip().lower()] = entry
    for key, owners in name_owners.items():
        if len(owners) == 1:
            qid = next(iter(owners))
            by_name[key] = by_wikidata[qid]

    total_bytes = sum(r["bytes"] for r in found)
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = {
        "generated": generated,
        "source": "US restaurant brands from name-suggestion-index 9.0.20261121, ranked by OSM brand:wikidata counts; logos from Wikidata P154 / Wikimedia Commons",
        "brand_count": len(found),
        "reviewed_count": len(selected),
        "bytes": total_bytes,
        "byWikidata": by_wikidata,
        "byBrand": by_brand,
        "byName": by_name,
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    REPORT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with REPORT_CSV.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["brand", "wikidata", "osm_brand_wikidata_count", "logo_found", "logo_source", "logo_file", "bytes", "notes"])
        for rec in found:
            writer.writerow([
                rec["brand"], rec["qid"], rec["count"], "yes", rec["source"], rec["path"], rec["bytes"],
                "Matched by brand:wikidata, then brand, then normalized name.",
            ])
        for rec in missing:
            writer.writerow([
                rec["brand"], rec["qid"], rec["count"], "no", "", "", "",
                rec["reason"],
            ])

    missing_notable = [r for r in missing if r["count"] >= 200 or r["qid"] in NOTABLE_QIDS]
    md = []
    md.append("# Restaurant brand logos")
    md.append("")
    md.append("Curated logos for restaurant, fast-food, and cafe brands that commonly appear in the Points of Interest overlay. Places are matched by OSM `brand:wikidata`, then `brand`, then normalized name. Local restaurants without a curated match keep the existing restaurant icon. If a place has `brand:wikidata` or `wikidata` with a Wikidata P154 logo, the popup may resolve that logo lazily.")
    md.append("")
    md.append("## Counts")
    md.append("")
    md.append(f"- US restaurant brands reviewed: **{len(selected)}**")
    md.append(f"- Logos found: **{len(found)}**")
    md.append(f"- Logos missing: **{len(missing)}**")
    md.append(f"- Logo files: `assets/restaurant-logos/` ({total_bytes} bytes)")
    md.append("- Manifest: `data/restaurant-logos.json`")
    md.append("")
    md.append("Logos come from Wikidata P154 / Wikimedia Commons. Facebook avatars, guessed website scrapes, and unofficial fan marks were not used. Map markers stay on the restaurant icon.")
    md.append("")
    md.append("## Found")
    md.append("")
    md.append("| Brand | Wikidata | OSM count | Logo source |")
    md.append("| --- | --- | --- | --- |")
    for rec in found:
        md.append(f"| {rec['brand']} | {rec['qid']} | {rec['count']} | {rec['source']} |")
    md.append("")
    md.append("## Missing")
    md.append("")
    md.append("These reviewed brands stay on the restaurant icon fallback.")
    md.append("")
    md.append("| Brand | Wikidata | OSM count | Reason |")
    md.append("| --- | --- | --- | --- |")
    for rec in missing:
        md.append(f"| {rec['brand']} | {rec['qid']} | {rec['count']} | {rec['reason']} |")
    md.append("")
    if missing_notable:
        md.append("## Notable common brands still missing")
        md.append("")
        for rec in missing_notable:
            md.append(f"- **{rec['brand']}** ({rec['qid']}, OSM count {rec['count']}): {rec['reason']}")
        md.append("")
    REPORT_MD.write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"DONE found={len(found)} missing={len(missing)} bytes={total_bytes}")


if __name__ == "__main__":
    main()
