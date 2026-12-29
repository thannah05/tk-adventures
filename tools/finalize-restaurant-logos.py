#!/usr/bin/env python3
"""Finalize the restaurant logo set after the first Wikidata pass.

Replaces photo P154 files with official logos, drops brands that are not
common in the US, and adds missing US chains from Commons or the brand's
official site. Rebuilds the manifest and reports.
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "restaurant-logos"
MANIFEST = ROOT / "data" / "restaurant-logos.json"
REPORT_CSV = ROOT / "docs" / "restaurant-logos-report.csv"
REPORT_MD = ROOT / "docs" / "restaurant-logos-report.md"
WORK = Path("/tmp/restaurant-logo-finalize")
UA = "TKAdventureCo/1.0 (https://github.com/thannah05/tk-adventures; restaurant logo finalize)"

# Brands reviewed in the first pass that are not common US restaurant brands.
DROP_QIDS = {
    "Q608845",    # Costa Coffee
    "Q675808",    # Caffè Nero
    "Q5986105",   # Ichibanya
    "Q249525",    # Lotteria
    "Q2699863",   # Telepizza
    "Q1065819",   # Mister Donut
    "Q61949318",  # Dodo Pizza
    "Q1276832",   # Hesburger
    "Q5017235",   # Café Coffee Day
    "Q2811992",   # Wimpy
    "Q8355805",   # 100 Montaditos
    "Q11349387",  # Reins International (parent mark, not Gyu-Kaku)
    "Q862180",    # Second Cup
    "Q6929225",   # Mr. Sub
    "Q60875376",  # Heytea
    "Q5766542",   # China Wok Buffet
}

# Replace photo / unreadable files with a verified official logo.
REPLACEMENTS = {
    "Q847743": {
        "src": "/tmp/commons-more/Dunkin_2022.svg",
        "source": "https://commons.wikimedia.org/wiki/File:Dunkin%27_2022.svg",
        "note": "Wikidata P154 also lists a storefront photo; used the Commons Dunkin' 2022 logo instead.",
    },
    "Q37158": {
        "src": "/tmp/official-logos/starbucks.png",
        "source": "https://www.starbucks.com/apple-touch-icon.png",
        "note": "Official Starbucks site icon. The Commons wordmark is too wide for the badge.",
    },
    "Q7605233": {
        "src": "/tmp/commons-more/Steak_n_Shake_logo.svg",
        "source": "https://commons.wikimedia.org/wiki/File:Steak_%27n_Shake_logo.svg",
        "note": "Wikidata P154 is a restaurant photo; used the Commons Steak 'n Shake logo.",
    },
    "Q1025921": {
        "src": "/tmp/official-logos/more/hooters-apple",
        "source": "https://www.hooters.com/assets/images/favicons/apple-touch-icon-152x152.png",
        "note": "Wikidata P154 is a storefront photo; used the official Hooters site icon.",
    },
    "Q1244034": {
        "src": "/tmp/official-logos/more/whitecastle-fav",
        "source": "https://www.whitecastle.com/favicon.ico",
        "note": "Wikidata P154 is a roadside sign photo; used the official White Castle site icon.",
    },
    "Q1358690": {
        "drop": True,
        "reason": "Wikidata P154 is a drive-thru sign photo, and pandaexpress.com blocked automated logo download.",
    },
}

ADDITIONS = [
    {
        "qid": "Q1330910",
        "brand": "Popeyes",
        "count": 3490,
        "src": "/tmp/commons-more/Logo_of_Popeyes_Louisiana_Kitchen.svg",
        "source": "https://commons.wikimedia.org/wiki/File:Logo_of_Popeyes_Louisiana_Kitchen.svg",
        "aliases": ["Popeyes", "Popeyes Louisiana Kitchen", "Popeyes Chicken"],
    },
    {
        "qid": "Q465751",
        "brand": "Chipotle",
        "count": 3338,
        "src": "/tmp/official-logos/chipotle.svg",
        "source": "https://www.chipotle.com/content/experience-fragments/chipotle/us/en/xf-header/master/_jcr_content/root/container_712714414/image_411084835.coreimg.svg/1689182077517/cmg-medallion-logo.svg",
        "aliases": ["Chipotle", "Chipotle Mexican Grill"],
    },
    {
        "qid": "Q8025339",
        "brand": "Wingstop",
        "count": 1508,
        "src": "/tmp/official-logos/wingstop.png",
        "source": "https://www.wingstop.com/assets/images/wingstop_logo.ico",
        "aliases": ["Wingstop"],
    },
    {
        "qid": "Q509255",
        "brand": "Buffalo Wild Wings",
        "count": 1148,
        "src": "/tmp/official-logos/bww-svg.svg",
        "source": "https://www.buffalowildwings.com/brands/bww/logo.svg",
        "aliases": ["Buffalo Wild Wings", "BWW", "Buffalo Wild Wings Grill & Bar"],
    },
    {
        "qid": "Q1089932",
        "brand": "Church's Texas Chicken",
        "count": 921,
        "src": "/tmp/commons-more/Churchs-logo.svg",
        "source": "https://commons.wikimedia.org/wiki/File:Churchs-logo.svg",
        "aliases": ["Church's Chicken", "Church's Texas Chicken", "Texas Chicken", "Churchs Chicken"],
    },
    {
        "qid": "Q5039494",
        "brand": "Caribou Coffee",
        "count": 402,
        "src": "/tmp/commons-more/Caribou_coffee_logo_detail.gif",
        "source": "https://commons.wikimedia.org/wiki/File:Caribou_coffee_logo_detail.gif",
        "aliases": ["Caribou Coffee", "Caribou"],
    },
    {
        "qid": "Q5349788",
        "brand": "Einstein Bros. Bagels",
        "count": 474,
        "src": "/tmp/official-logos/einstein.webp",
        "source": "https://www.einsteinbros.com/wp-content/uploads/2023/07/cropped-einstein-logo.webp",
        "aliases": ["Einstein Bros. Bagels", "Einstein Bros", "Einstein Brothers Bagels"],
    },
    {
        "qid": "Q4958263",
        "brand": "Braum's",
        "count": 269,
        "src": "/tmp/official-logos/braums.png",
        "source": "https://www.braums.com/wp-content/uploads/2023/08/2023-Braums-Vertical-Logo-RGB.png",
        "aliases": ["Braum's", "Braums", "Braum's Ice Cream & Dairy Store"],
    },
    {
        "qid": "Q117280308",
        "brand": "Scooter's Coffee",
        "count": 319,
        "src": "/tmp/official-logos/scooters.png",
        "source": "https://www.scooterscoffee.com/media/logo/default/scooters-coffee-logo-400x400.png",
        "aliases": ["Scooter's Coffee", "Scooter's", "Scooters Coffee"],
    },
    {
        "qid": "Q5036616",
        "brand": "Captain D's",
        "count": 419,
        "src": "/tmp/official-logos/captainds.png",
        "source": "https://www.captainds.com/wp-content/uploads/2022/10/logo.png",
        "aliases": ["Captain D's", "Captain Ds"],
    },
    {
        "qid": "Q1535221",
        "brand": "Long John Silver's",
        "count": 458,
        "src": "/tmp/official-logos/more/ljs-stacked",
        "source": "https://storyblok.pleinaircdn.com/f/261627/169x100/8ca84a4909/logo-stacked-blue.svg",
        "aliases": ["Long John Silver's", "Long John Silvers"],
    },
    {
        "qid": "Q6757382",
        "brand": "Marco's Pizza",
        "count": 549,
        "src": "/tmp/official-logos/marcos.png",
        "source": "https://momspublicstorage.blob.core.windows.net/content/moms/logo.png",
        "aliases": ["Marco's Pizza", "Marco's", "Marcos Pizza"],
    },
    {
        "qid": "Q2353849",
        "brand": "El Pollo Loco",
        "count": 436,
        "src": "/tmp/official-logos/elpolloloco.svg",
        "source": "https://www.elpolloloco.com/content/img/svgs/loco-logo.svg",
        "aliases": ["El Pollo Loco"],
    },
    {
        "qid": "Q5454064",
        "brand": "First Watch",
        "count": 370,
        "src": "/tmp/official-logos/firstwatch.png",
        "source": "https://firstwatch.com/wp-content/themes/firstwatch/assets/images/apple-touch-icon.png",
        "aliases": ["First Watch"],
    },
    {
        "qid": "Q7049673",
        "brand": "Noodles & Company",
        "count": 395,
        "src": "/tmp/official-logos/noodles.png",
        "source": "https://www.noodles.com/themes/custom/noodles/favicon/apple-touch-icon.png",
        "aliases": ["Noodles & Company", "Noodles and Company"],
    },
    {
        "qid": "Q4932386",
        "brand": "Bob Evans",
        "count": 406,
        "src": "/tmp/official-logos/bobevans.png",
        "source": "https://www.bobevans.com/apple-touch-icon.png",
        "aliases": ["Bob Evans", "Bob Evans Restaurant"],
    },
    {
        "qid": "Q108292298",
        "brand": "Dave's Hot Chicken",
        "count": 215,
        "src": "/tmp/official-logos/more/daves-word",
        "source": "https://a.storyblok.com/f/269701/288x25/df19a90193/dhc_logo_red.svg",
        "aliases": ["Dave's Hot Chicken", "Daves Hot Chicken"],
    },
    {
        "qid": "Q131838275",
        "brand": "7 Brew",
        "count": 226,
        "src": "/tmp/official-logos/7brew.webp",
        "source": "https://7brew.com/icons/apple-touch-icon.png",
        "aliases": ["7 Brew", "7 Brew Coffee", "Seven Brew"],
    },
    {
        "qid": "Q16997713",
        "brand": "Jet's Pizza",
        "count": 256,
        "src": "/tmp/official-logos/jets.png",
        "source": "https://www.jetspizza.com/wp-content/uploads/2020/03/logo.png",
        "aliases": ["Jet's Pizza", "Jet's", "Jets Pizza"],
    },
    {
        "qid": "Q7707945",
        "brand": "Texas Roadhouse",
        "count": 621,
        "src": "/tmp/official-logos/texas-roadhouse.png",
        "source": "https://www.texasroadhouse.com/themes/texasroadhouse/favicon/apple-touch-icon.png",
        "aliases": ["Texas Roadhouse"],
    },
    {
        "qid": "Q846301",
        "brand": "Red Lobster",
        "count": 597,
        "src": "/tmp/official-logos/more/redlobster-fav",
        "source": "https://www.redlobster.com/favicon.ico",
        "aliases": ["Red Lobster"],
    },
    {
        "qid": "Q891163",
        "brand": "Bojangles",
        "count": 729,
        "src": "/tmp/official-logos/found/bojangles",
        "source": "https://bojangles.com/",
        "aliases": ["Bojangles", "Bojangles'", "Bojangles' Famous Chicken 'n Biscuits"],
    },
    {
        "qid": "Q5096235",
        "brand": "Chicken Express",
        "count": 182,
        "src": "/tmp/official-logos/found/chickenexpress",
        "source": "https://chickene.com/",
        "aliases": ["Chicken Express"],
    },
    {
        "qid": "Q5166992",
        "brand": "Cook Out",
        "count": 305,
        "src": "/tmp/official-logos/found/cookout",
        "source": "https://cookout.com/wp-content/uploads/COOK-OUT-1.svg",
        "aliases": ["Cook Out", "Cook Out Restaurant"],
    },
    {
        "qid": "Q19903469",
        "brand": "MOD Pizza",
        "count": 419,
        "src": "/tmp/official-logos/found/modpizza",
        "source": "https://modpizza.com/wp-content/themes/modpizza/dist/images/mod_logo_v4.svg",
        "aliases": ["MOD Pizza", "MOD Super Fast Pizza"],
    },
    {
        "qid": "Q8067525",
        "brand": "Zaxby's",
        "count": 847,
        "src": "/tmp/official-logos/found/zaxbys.png",
        "source": "https://www.zaxbys.com/app-icon/rebrand-icon-180x180.png",
        "aliases": ["Zaxby's", "Zaxbys"],
    },
    {
        "qid": "Q85751038",
        "brand": "CAVA",
        "count": 289,
        "src": "/tmp/official-logos/found/cava-header.svg",
        "source": "https://cava.com/",
        "aliases": ["CAVA", "Cava", "CAVA Grill"],
    },
]

STILL_MISSING = [
    ("Olive Garden", "Q3045312", 916, "No Wikidata P154 logo. olivegarden.com blocked automated access, so an official site logo could not be saved."),
    ("LongHorn Steakhouse", "Q3259007", 542, "No Wikidata P154 logo. longhornsteakhouse.com blocked automated access, so an official site logo could not be saved."),
    ("Panda Express", "Q1358690", 2260, "Wikidata P154 is a drive-thru sign photo, and pandaexpress.com blocked automated logo download."),
    ("Outback Steakhouse", "Q1064893", 773, "No Wikidata P154 / Commons logo found."),
    ("Round Table Pizza", "Q7371139", 293, "No Wikidata P154 / Commons logo found."),
    ("Hungry Howie's Pizza", "Q16985303", 226, "No Wikidata P154 / Commons logo found."),
    ("Taco John's", "Q7673962", 275, "No Wikidata P154 / Commons logo found."),
    ("Godfather's Pizza", "Q5576353", 179, "No Wikidata P154 / Commons logo found."),
    ("Shakey's Pizza", "Q6134929", 237, "No Wikidata P154 / Commons logo found."),
    ("Dickey's Barbecue Pit", "Q19880747", 199, "No Wikidata P154 / Commons logo found."),
    ("Carrabba's Italian Grill", "Q5045999", 188, "No Wikidata P154 / Commons logo found."),
    ("Slim Chickens", "Q30647224", 183, "No Wikidata P154 / Commons logo found."),
    ("Blaze Pizza", "Q23016666", 205, "No Wikidata P154 / Commons logo found."),
]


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


def rasterize(src: Path, dest_png: Path) -> bool:
    raw = src.read_bytes()
    if raw.lstrip().startswith(b"<svg") or raw.lstrip().startswith(b"<?xml") or b"<svg" in raw[:400]:
        svg_path = WORK / (src.name + ".svg")
        svg_path.write_bytes(raw)
        rc = os.system(
            f'rsvg-convert -w 256 -h 256 --keep-aspect-ratio "{svg_path}" -o "{dest_png}" >/dev/null 2>&1'
        )
        return rc == 0 and dest_png.exists() and dest_png.stat().st_size > 0
    try:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        im.thumbnail((256, 256), Image.Resampling.LANCZOS)
        im.save(dest_png, "PNG")
        return True
    except Exception:
        rc = os.system(f'convert "{src}" -background none -resize 256x256 "{dest_png}" >/dev/null 2>&1')
        return rc == 0 and dest_png.exists()


def choose_tone(im: Image.Image) -> str:
    im = im.convert("RGBA")
    opaque = [p for p in im.getdata() if p[3] >= 40]
    if not opaque:
        return "dark"
    lum = [0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in opaque]
    mean = sum(lum) / len(lum)
    dark_frac = sum(1 for v in lum if v < 70) / len(lum)
    if mean < 95 or dark_frac > 0.55:
        return "light"
    return "dark"


def optimize_webp(png_path: Path, webp_path: Path) -> tuple[int, str]:
    im = Image.open(png_path).convert("RGBA")
    im.thumbnail((256, 256), Image.Resampling.LANCZOS)
    tone = choose_tone(im)
    best = None
    for size in (256, 192, 160, 128):
        work = im.copy()
        work.thumbnail((size, size), Image.Resampling.LANCZOS)
        for quality in (82, 74, 66, 58):
            buf = io.BytesIO()
            work.save(buf, "WEBP", quality=quality, method=6)
            data = buf.getvalue()
            if best is None or len(data) < len(best):
                best = data
            if len(data) <= 15 * 1024:
                webp_path.write_bytes(data)
                return len(data), tone
    webp_path.write_bytes(best)
    return len(best), tone


def write_logo(src: Path, brand: str, qid: str) -> tuple[str, int, str]:
    WORK.mkdir(parents=True, exist_ok=True)
    slug = slugify(brand, qid)
    png = WORK / f"{slug}.png"
    webp = OUT / f"{slug}.webp"
    if not rasterize(src, png):
        raise RuntimeError(f"could not rasterize {src} for {brand}")
    nbytes, tone = optimize_webp(png, webp)
    return f"assets/restaurant-logos/{slug}.webp", nbytes, tone


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    old = json.loads(MANIFEST.read_text(encoding="utf-8"))
    old_rows = list(csv.DictReader(REPORT_CSV.open(encoding="utf-8")))

    found = []
    missing = []
    keep_paths = set()

    # Existing logos, minus drops and replacements.
    seen = set()
    for row in old_rows:
        qid = row["wikidata"]
        if row["logo_found"] != "yes":
            continue
        if qid in DROP_QIDS or qid in seen:
            continue
        seen.add(qid)
        repl = REPLACEMENTS.get(qid)
        if repl and repl.get("drop"):
            missing.append({
                "brand": row["brand"],
                "qid": qid,
                "count": int(row["osm_brand_wikidata_count"] or 0),
                "reason": repl["reason"],
            })
            continue
        if repl:
            path, nbytes, tone = write_logo(Path(repl["src"]), row["brand"], qid)
            found.append({
                "qid": qid,
                "brand": row["brand"],
                "aliases": [row["brand"]],
                "count": int(row["osm_brand_wikidata_count"] or 0),
                "path": path,
                "source": repl["source"],
                "tone": tone,
                "bytes": nbytes,
                "note": repl.get("note") or "",
            })
            keep_paths.add(Path(path).name)
            continue
        src_path = ROOT / row["logo_file"]
        if not src_path.exists():
            missing.append({
                "brand": row["brand"],
                "qid": qid,
                "count": int(row["osm_brand_wikidata_count"] or 0),
                "reason": "Logo file from the first pass was missing.",
            })
            continue
        # Recompress if needed and keep.
        path, nbytes, tone = write_logo(src_path, row["brand"], qid)
        found.append({
            "qid": qid,
            "brand": row["brand"],
            "aliases": [row["brand"]],
            "count": int(row["osm_brand_wikidata_count"] or 0),
            "path": path,
            "source": row["logo_source"],
            "tone": tone,
            "bytes": nbytes,
            "note": "",
        })
        keep_paths.add(Path(path).name)

    found_qids = {r["qid"] for r in found}
    for add in ADDITIONS:
        if add["qid"] in found_qids:
            continue
        path, nbytes, tone = write_logo(Path(add["src"]), add["brand"], add["qid"])
        found.append({
            "qid": add["qid"],
            "brand": add["brand"],
            "aliases": add["aliases"],
            "count": add["count"],
            "path": path,
            "source": add["source"],
            "tone": tone,
            "bytes": nbytes,
            "note": "Official logo from Wikimedia Commons or the brand site.",
        })
        keep_paths.add(Path(path).name)
        found_qids.add(add["qid"])

    # Carry aliases from the first-pass manifest brand strings.
    by_old_qid = {}
    for key, rec in (old.get("byWikidata") or {}).items():
        if key.startswith("Q") or key.startswith("q"):
            by_old_qid[key.upper()] = rec
    for rec in found:
        rec["aliases"] = sorted(set(rec.get("aliases") or []) | {rec["brand"]})

    # Extra aliases used by OSM.
    extra = {
        "Q1141226": ["DQ", "DQ Grill & Chill", "Dairy Queen Grill & Chill"],
        "Q847743": ["Dunkin", "Dunkin Donuts", "Dunkin' Donuts"],
        "Q38076": ["McDonalds"],
        "Q839466": ["Domino's", "Dominos", "Domino's Pizza"],
        "Q6184897": ["Jersey Mike's", "Jersey Mikes", "Jersey Mike's Subs"],
        "Q621532": ["Applebee's", "Applebees", "Applebee's Neighborhood Grill & Bar"],
        "Q5317253": ["Dutch Bros", "Dutch Bros. Coffee", "Dutch Bros Coffee"],
        "Q3088784": ["Jamba", "Jamba Juice"],
        "Q2972189": ["Cicis", "CiCi's", "CiCi's Pizza", "Cicis Pizza"],
        "Q7561808": ["Sonic", "Sonic Drive-In"],
        "Q630866": ["Arby's", "Arbys"],
        "Q277641": ["A&W", "A&W Restaurants", "A and W"],
        "Q1363885": ["Qdoba", "Qdoba Mexican Eats", "Qdoba Mexican Grill"],
        "Q17020829": ["McAlister's Deli", "McAlister's"],
        "Q7234777": ["Potbelly", "Potbelly Sandwich Shop"],
        "Q18158741": ["Habit Burger & Grill", "The Habit"],
        "Q1045842": ["The Cheesecake Factory", "Cheesecake Factory"],
        "Q5360181": ["P.F. Chang's", "P. F. Chang's China Bistro", "PF Chang's"],
        "Q4835755": ["BJ's", "BJ's Restaurant & Brewery", "BJs"],
        "Q1066777": ["Charleys", "Charleys Cheesesteaks", "Charley's Philly Steaks"],
        "Q7169056": ["Perkins", "Perkins Restaurant & Bakery"],
        "Q7605233": ["Steak 'n Shake", "Steak and Shake", "Steak n Shake"],
        "Q491516": ["Chick-fil-A", "Chick fil A"],
        "Q7130852": ["Panera", "Panera Bread"],
        "Q1689380": ["Jimmy John's", "Jimmy Johns"],
        "Q1072948": ["Chili's", "Chilis"],
        "Q1185675": ["IHOP"],
        "Q550258": ["Wendy's", "Wendys"],
        "Q524757": ["KFC", "Kentucky Fried Chicken"],
        "Q177054": ["Burger King"],
        "Q244457": ["Subway"],
        "Q752941": ["Taco Bell"],
        "Q191615": ["Pizza Hut"],
        "Q1393809": ["Little Caesars"],
        "Q2759586": ["Papa John's", "Papa Johns"],
        "Q1358690": ["Panda Express"],
        "Q1131810": ["Five Guys"],
        "Q1538507": ["Jack in the Box"],
        "Q1701206": ["Waffle House"],
        "Q4492609": ["Cracker Barrel"],
        "Q376627": ["Whataburger"],
        "Q1205312": ["In-N-Out Burger", "In-N-Out", "In N Out"],
        "Q1143589": ["Culver's", "Culvers"],
        "Q7285144": ["Raising Cane's", "Raising Cane's Chicken Fingers"],
        "Q1330910": ["Popeyes"],
        "Q465751": ["Chipotle"],
    }
    for rec in found:
        rec["aliases"] = sorted(set(rec["aliases"]) | set(extra.get(rec["qid"], [])))

    for brand, qid, count, reason in STILL_MISSING:
        if qid not in found_qids:
            missing.append({"brand": brand, "qid": qid, "count": count, "reason": reason})

    # Drop leftover first-pass missing rows that we later covered, and keep other missing US brands.
    covered_missing = {m["qid"] for m in missing}
    for row in old_rows:
        if row["logo_found"] == "yes":
            continue
        qid = row["wikidata"]
        if qid in found_qids or qid in covered_missing or qid in DROP_QIDS:
            continue
        missing.append({
            "brand": row["brand"],
            "qid": qid,
            "count": int(row["osm_brand_wikidata_count"] or 0),
            "reason": row["notes"] or "No official logo saved.",
        })
        covered_missing.add(qid)

    # Remove unused logo files.
    for fn in list(OUT.glob("*.webp")):
        if fn.name not in keep_paths:
            fn.unlink()

    found.sort(key=lambda r: (-r["count"], r["brand"].lower()))
    missing.sort(key=lambda r: (-r["count"], r["brand"].lower()))

    by_wikidata = {}
    by_brand = {}
    by_name = {}
    name_owners = {}
    for rec in found:
        entry = {"path": rec["path"], "tone": rec["tone"], "brand": rec["brand"], "wikidata": rec["qid"]}
        by_wikidata[rec["qid"]] = entry
        by_wikidata[rec["qid"].lower()] = entry
        for alias in rec["aliases"]:
            by_brand[alias.strip().lower()] = entry
            key = norm_name(alias)
            if key and len(key) >= 3:
                name_owners.setdefault(key, set()).add(rec["qid"])
    qid_entry = {rec["qid"]: by_wikidata[rec["qid"]] for rec in found}
    for key, owners in name_owners.items():
        if len(owners) == 1:
            by_name[key] = qid_entry[next(iter(owners))]

    total_bytes = sum(r["bytes"] for r in found)
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = {
        "generated": generated,
        "source": "US restaurant brands from name-suggestion-index, ranked by OSM brand:wikidata counts. Logos from Wikidata P154 / Wikimedia Commons or the brand's official site.",
        "brand_count": len(found),
        "reviewed_count": len(found) + len(missing),
        "bytes": total_bytes,
        "byWikidata": by_wikidata,
        "byBrand": by_brand,
        "byName": by_name,
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    with REPORT_CSV.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["brand", "wikidata", "osm_brand_wikidata_count", "logo_found", "logo_source", "logo_file", "bytes", "notes"])
        for rec in found:
            writer.writerow([
                rec["brand"], rec["qid"], rec["count"], "yes", rec["source"], rec["path"], rec["bytes"],
                rec.get("note") or "Matched by brand:wikidata, then brand, then normalized name.",
            ])
        for rec in missing:
            writer.writerow([rec["brand"], rec["qid"], rec["count"], "no", "", "", "", rec["reason"]])

    md = []
    md.append("# Restaurant brand logos")
    md.append("")
    md.append("Curated logos for restaurant, fast-food, and cafe brands that commonly appear in the Points of Interest overlay. Places match by OSM `brand:wikidata`, then `brand`, then normalized name. Local restaurants without a curated match keep the existing restaurant icon. If a place has `brand:wikidata` or `wikidata` with a Wikidata P154 logo, the popup may resolve that logo lazily.")
    md.append("")
    md.append("## Counts")
    md.append("")
    md.append(f"- Brands reviewed: **{len(found) + len(missing)}**")
    md.append(f"- Logos found: **{len(found)}**")
    md.append(f"- Logos missing: **{len(missing)}**")
    md.append(f"- Logo files: `assets/restaurant-logos/` ({total_bytes} bytes)")
    md.append("- Manifest: `data/restaurant-logos.json`")
    md.append("")
    md.append("Logos come from Wikidata P154 / Wikimedia Commons or the brand's official site. Storefront photos, Facebook avatars, and unofficial fan marks were not used. Map markers stay on the restaurant icon.")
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
    md.append("## Notable common brands still missing")
    md.append("")
    for rec in missing:
        if rec["count"] >= 180:
            md.append(f"- **{rec['brand']}** ({rec['qid']}, OSM count {rec['count']}): {rec['reason']}")
    md.append("")
    REPORT_MD.write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"DONE found={len(found)} missing={len(missing)} bytes={total_bytes} files={len(list(OUT.glob('*.webp')))}")


if __name__ == "__main__":
    main()
