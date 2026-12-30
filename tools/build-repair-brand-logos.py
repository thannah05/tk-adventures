#!/usr/bin/env python3
"""Build curated repair-shop / dealership brand logos.

Downloads official marks from Wikidata P154 / Wikimedia Commons or the
brand's official site, writes WebP files under assets/repair-logos/, and
emits data/repair-logos.json.

Independent-shop logos (keyed by OSM id) are merged later and preserved.
"""
from __future__ import annotations

import io
import json
import os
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
OUT_DIR = ROOT / "assets" / "repair-logos"
MANIFEST = ROOT / "data" / "repair-logos.json"
WORK = Path("/tmp/repair-brand-logos")
UA = "TKAdventureCo/1.0 (https://github.com/thannah05/tk-adventures; repair brand logo build)"

# Brands that account for most US dealership, powersports, tire, parts, and
# repair-chain locations. Keywords match dealer names such as "Decatur Ford".
BRANDS = [
    # Auto manufacturers / dealers
    {"qid": "Q29570", "brand": "Chevrolet", "aliases": ["Chevy", "Chevrolet"],
     "keywords": ["chevrolet", "chevy"],
     "commons": ["Chevrolet simple logo.svg", "Chevrolet logo.svg"],
     "sites": ["https://www.chevrolet.com/"]},
    {"qid": "Q44294", "brand": "Ford", "aliases": ["Ford", "Ford Motor Company", "Ford Motor"],
     "keywords": ["ford"],
     "commons": ["Ford logo flat.svg", "Ford Motor Company Logo.svg"],
     "sites": ["https://www.ford.com/"]},
    {"qid": "Q53268", "brand": "Toyota", "aliases": ["Toyota", "Toyota Motor"],
     "keywords": ["toyota"],
     "commons": ["Toyota logo.svg", "Toyota carlogo.svg", "Toyota EU.svg"],
     "sites": ["https://www.toyota.com/"]},
    {"qid": "Q9584", "brand": "Honda", "aliases": ["Honda", "Honda Powersports", "Honda Motor"],
     "keywords": ["honda"],
     "commons": ["Honda logo.svg"],
     "sites": ["https://www.honda.com/", "https://powersports.honda.com/"]},
    {"qid": "Q28993", "brand": "GMC", "aliases": ["GMC"],
     "keywords": ["gmc"],
     "commons": ["GMC logo.svg", "Gmc brand logo.png"],
     "sites": ["https://www.gmc.com/"]},
    {"qid": "Q165708", "brand": "Ram", "aliases": ["Ram", "Ram Trucks", "Ram Truck"],
     "keywords": ["ram trucks", "ram truck", "ram"],
     "commons": ["Ram Trucks 2009 wordmark.svg", "Ram logo.svg"],
     "sites": ["https://www.ramtrucks.com/"]},
    {"qid": "Q30113", "brand": "Jeep", "aliases": ["Jeep"],
     "keywords": ["jeep"],
     "commons": ["Jeep wordmark.svg", "Jeep.svg"],
     "sites": ["https://www.jeep.com/"]},
    {"qid": "Q27564", "brand": "Dodge", "aliases": ["Dodge"],
     "keywords": ["dodge"],
     "commons": ["Dodge Logo 2010.svg", "Dodge logo.svg"],
     "sites": ["https://www.dodge.com/"]},
    {"qid": "Q29610", "brand": "Chrysler", "aliases": ["Chrysler"],
     "keywords": ["chrysler"],
     "commons": ["Chrysler brand logo 2026.svg", "Chrysler logo.svg"],
     "sites": ["https://www.chrysler.com/"]},
    {"qid": "Q20165", "brand": "Nissan", "aliases": ["Nissan"],
     "keywords": ["nissan"],
     "commons": ["Nissan Motor Corporation 2020 logo.svg", "Nissan brand wordmark.svg"],
     "sites": ["https://www.nissanusa.com/"]},
    {"qid": "Q55931", "brand": "Hyundai", "aliases": ["Hyundai", "Hyundai Motor"],
     "keywords": ["hyundai"],
     "commons": ["Hyundai Motor Company logo.svg", "Hyundai logo.svg"],
     "sites": ["https://www.hyundaiusa.com/"]},
    {"qid": "Q35349", "brand": "Kia", "aliases": ["Kia", "Kia Motors"],
     "keywords": ["kia"],
     "commons": ["KIA logo3.svg", "Kia logo.svg"],
     "sites": ["https://www.kia.com/us/en"]},
    {"qid": "Q172741", "brand": "Subaru", "aliases": ["Subaru"],
     "keywords": ["subaru"],
     "commons": ["Subaru logo (transparent).svg", "Subaru logo.svg"],
     "sites": ["https://www.subaru.com/"]},
    {"qid": "Q35996", "brand": "Mazda", "aliases": ["Mazda"],
     "keywords": ["mazda"],
     "commons": ["Mazda logo.svg"],
     "sites": ["https://www.mazdausa.com/"]},
    {"qid": "Q246", "brand": "Volkswagen", "aliases": ["Volkswagen", "VW"],
     "keywords": ["volkswagen"],
     "commons": ["Volkswagen logo 2019.svg"],
     "sites": ["https://www.vw.com/"]},
    {"qid": "Q26678", "brand": "BMW", "aliases": ["BMW"],
     "keywords": ["bmw"],
     "commons": ["BMW logo (gray).svg", "BMW.svg"],
     "sites": ["https://www.bmwusa.com/"]},
    {"qid": "Q36008", "brand": "Mercedes-Benz", "aliases": ["Mercedes-Benz", "Mercedes Benz", "Mercedes"],
     "keywords": ["mercedes benz", "mercedes"],
     "commons": ["Mercedes-Benz Logo 2010.svg", "Mercedes-Benz star.svg"],
     "sites": ["https://www.mbusa.com/"]},
    {"qid": "Q23317", "brand": "Audi", "aliases": ["Audi"],
     "keywords": ["audi"],
     "commons": ["Audi-Logo 2016.svg", "Audi logo.svg"],
     "sites": ["https://www.audiusa.com/"]},
    {"qid": "Q35919", "brand": "Lexus", "aliases": ["Lexus"],
     "keywords": ["lexus"],
     "commons": ["Lexus.svg", "Lexus logo.svg"],
     "sites": ["https://www.lexus.com/"]},
    {"qid": "Q53097", "brand": "Acura", "aliases": ["Acura"],
     "keywords": ["acura"],
     "commons": ["Acura logo.svg"],
     "sites": ["https://www.acura.com/"]},
    {"qid": "Q27415", "brand": "Buick", "aliases": ["Buick"],
     "keywords": ["buick"],
     "commons": ["Buick logo.svg", "Buick logo 1980.png"],
     "sites": ["https://www.buick.com/"]},
    {"qid": "Q27436", "brand": "Cadillac", "aliases": ["Cadillac"],
     "keywords": ["cadillac"],
     "commons": ["Cadillac Wordmark 2021.svg", "Cadillac logo.svg"],
     "sites": ["https://www.cadillac.com/"]},
    {"qid": "Q216796", "brand": "Lincoln", "aliases": ["Lincoln", "Lincoln Motor Company"],
     "keywords": ["lincoln"],
     "commons": ["Logo Lincoln.svg", "Lincoln Motor Company logo.svg"],
     "sites": ["https://www.lincoln.com/"]},
    {"qid": "Q29714", "brand": "Infiniti", "aliases": ["Infiniti"],
     "keywords": ["infiniti"],
     "commons": ["Infiniti logo 2023.svg", "Infiniti logo.svg"],
     "sites": ["https://www.infinitiusa.com/"]},
    {"qid": "Q215293", "brand": "Volvo", "aliases": ["Volvo", "Volvo Cars"],
     "keywords": ["volvo"],
     "commons": ["Volvo logo.svg", "Volvo Iron Mark - black.svg"],
     "sites": ["https://www.volvocars.com/us/"]},
    {"qid": "Q36033", "brand": "Mitsubishi", "aliases": ["Mitsubishi", "Mitsubishi Motors"],
     "keywords": ["mitsubishi"],
     "commons": ["Mitsubishi motors new logo.svg", "Mitsubishi logo.svg"],
     "sites": ["https://www.mitsubishicars.com/"]},
    {"qid": "Q478214", "brand": "Tesla", "aliases": ["Tesla", "Tesla Motors"],
     "keywords": ["tesla"],
     "commons": ["Tesla Motors.svg", "Tesla logo.svg"],
     "sites": ["https://www.tesla.com/"]},
    {"qid": "Q40993", "brand": "Porsche", "aliases": ["Porsche"],
     "keywords": ["porsche"],
     "commons": ["Porsche Schriftzug.svg", "Porsche logo.svg"],
     "sites": ["https://www.porsche.com/usa/"]},
    {"qid": "Q116232", "brand": "Mini", "aliases": ["MINI", "Mini Cooper", "Mini"],
     "keywords": ["mini cooper", "mini of"],
     "commons": ["MINI logo.svg"],
     "sites": ["https://www.miniusa.com/"]},
    {"qid": "Q30055", "brand": "Jaguar", "aliases": ["Jaguar", "Jaguar Cars"],
     "keywords": ["jaguar"],
     "commons": ["Jaguar Cars logo.svg", "Jaguar logo.svg"],
     "sites": ["https://www.jaguarusa.com/"]},
    {"qid": "Q26777551", "brand": "Land Rover", "aliases": ["Land Rover"],
     "keywords": ["land rover"],
     "commons": ["Land Rover logo.svg", "Land Rover 2013 logo.svg"],
     "sites": ["https://www.landroverusa.com/"]},
    {"qid": "Q21451523", "brand": "Genesis", "aliases": ["Genesis", "Genesis Motor"],
     "keywords": ["genesis"],
     "commons": ["Genesis Motor logo.svg", "Genesis logo.svg"],
     "sites": ["https://www.genesis.com/us/en"]},
    {"qid": "Q27597", "brand": "Fiat", "aliases": ["Fiat"],
     "keywords": ["fiat"],
     "commons": ["FIAT logo (2020).svg"],
     "sites": ["https://www.fiatusa.com/"]},
    {"qid": "Q26921", "brand": "Alfa Romeo", "aliases": ["Alfa Romeo"],
     "keywords": ["alfa romeo"],
     "commons": ["Alfa Romeo logo.svg", "Alfa Romeo 2015 logo.svg"],
     "sites": ["https://www.alfaromeousa.com/"]},
    # Powersports
    {"qid": "Q192814", "brand": "Harley-Davidson", "aliases": ["Harley-Davidson", "Harley Davidson", "Harley"],
     "keywords": ["harley davidson", "harley"],
     "commons": ["Harley Davidson orange logo.svg", "Harley-Davidson logo.svg"],
     "sites": ["https://www.harley-davidson.com/"]},
    {"qid": "Q158888", "brand": "Yamaha", "aliases": ["Yamaha", "Yamaha Motor", "Yamaha Motors"],
     "keywords": ["yamaha"],
     "commons": ["Yamaha Motor 2025.svg", "Yamaha logo.svg"],
     "sites": ["https://www.yamahamotorsports.com/"]},
    {"qid": "Q249033", "brand": "Kawasaki", "aliases": ["Kawasaki", "Kawasaki Motors"],
     "keywords": ["kawasaki"],
     "commons": ["Kawasaki Motors logo.svg", "Kawasaki-logo.svg"],
     "sites": ["https://www.kawasaki.com/"]},
    {"qid": "Q181642", "brand": "Suzuki", "aliases": ["Suzuki", "Suzuki Motor"],
     "keywords": ["suzuki"],
     "commons": ["Suzuki logo 2025.svg", "Suzuki logo.svg"],
     "sites": ["https://suzukicycles.com/"]},
    {"qid": "Q1850587", "brand": "Polaris", "aliases": ["Polaris", "Polaris Industries", "Polaris Off-Road"],
     "keywords": ["polaris"],
     "commons": ["Polaris Industries logo.svg", "Polaris logo.svg"],
     "sites": ["https://www.polaris.com/"]},
    {"qid": "Q19876636", "brand": "Can-Am", "aliases": ["Can-Am", "Can Am", "Can-Am Off-Road", "BRP"],
     "keywords": ["can am", "canam"],
     "commons": ["Can-Am logo.svg", "Can Am logo.svg"],
     "sites": ["https://can-am.brp.com/"]},
    {"qid": "Q1091034", "brand": "Indian Motorcycle", "aliases": ["Indian Motorcycle", "Indian"],
     "keywords": ["indian motorcycle"],
     "commons": ["Indian Motorcycle tank logo.svg", "Indian Motorcycle logo.svg"],
     "sites": ["https://www.indianmotorcycle.com/"]},
    {"qid": "Q215657", "brand": "KTM", "aliases": ["KTM"],
     "keywords": ["ktm"],
     "commons": ["KTM-Logo.svg"],
     "sites": ["https://www.ktm.com/"]},
    {"qid": "Q638036", "brand": "Arctic Cat", "aliases": ["Arctic Cat"],
     "keywords": ["arctic cat"],
     "commons": ["Arctic Cat logo.svg"],
     "sites": ["https://www.arcticcat.com/"]},
    {"qid": "Q17025504", "brand": "CFMoto", "aliases": ["CFMoto", "CF MOTO", "CFMOTO"],
     "keywords": ["cfmoto", "cf moto"],
     "commons": ["CFMOTO Logo.svg"],
     "sites": ["https://www.cfmotousa.com/"]},
    {"qid": "Q5493297", "brand": "Husqvarna", "aliases": ["Husqvarna", "Husqvarna Motorcycles"],
     "keywords": ["husqvarna"],
     "commons": ["Husqvarna Logo.png", "Husqvarna Motorcycles logo.svg"],
     "sites": ["https://www.husqvarna-motorcycles.com/"]},
    {"qid": "Q1140383", "brand": "Triumph", "aliases": ["Triumph", "Triumph Motorcycles"],
     "keywords": ["triumph motorcycle", "triumph"],
     "commons": ["Triumph Motorcycles logo.svg"],
     "sites": ["https://www.triumphmotorcycles.com/"]},
    {"qid": "Q3476640", "brand": "Sea-Doo", "aliases": ["Sea-Doo", "Sea Doo"],
     "keywords": ["sea doo", "seadoo"],
     "commons": ["Sea-Doo logo.svg"],
     "sites": ["https://www.sea-doo.com/"]},
    {"qid": "Q3486247", "brand": "Ski-Doo", "aliases": ["Ski-Doo", "Ski Doo"],
     "keywords": ["ski doo", "skidoo"],
     "commons": ["Ski-Doo logo.svg"],
     "sites": ["https://www.ski-doo.com/"]},
    # Parts / tires / repair chains
    {"qid": "Q4826087", "brand": "AutoZone", "aliases": ["AutoZone", "Auto Zone"],
     "keywords": ["autozone", "auto zone"],
     "commons": ["Logo of AutoZone.png", "AutoZone logo.svg"],
     "sites": ["https://www.autozone.com/"]},
    {"qid": "Q7071951", "brand": "O'Reilly Auto Parts", "aliases": ["O'Reilly Auto Parts", "O'Reilly", "Oreilly", "O Reilly Auto Parts"],
     "keywords": ["o reilly", "oreilly"],
     "commons": ["O'Reilly Auto Parts Logo.svg"],
     "sites": ["https://www.oreillyauto.com/"]},
    {"qid": "Q4686051", "brand": "Advance Auto Parts", "aliases": ["Advance Auto Parts", "Advance Auto"],
     "keywords": ["advance auto"],
     "commons": ["Logo of Advance Auto Parts.svg"],
     "sites": ["https://shop.advanceautoparts.com/"]},
    {"qid": "Q6970842", "brand": "NAPA Auto Parts", "aliases": ["NAPA Auto Parts", "NAPA", "Napa Auto Parts"],
     "keywords": ["napa auto", "napa"],
     "commons": ["NAPA Auto Parts logo.svg"],
     "sites": ["https://www.napaonline.com/"]},
    {"qid": "Q420837", "brand": "Firestone", "aliases": ["Firestone", "Firestone Complete Auto Care", "Firestone Tire"],
     "keywords": ["firestone"],
     "commons": ["Firestone.svg", "Firestone logo.svg"],
     "sites": ["https://www.firestonecompleteautocare.com/"]},
    {"qid": "Q6192247", "brand": "Jiffy Lube", "aliases": ["Jiffy Lube"],
     "keywords": ["jiffy lube"],
     "commons": ["Jiffy lube brand logo.png", "Jiffy Lube logo.svg"],
     "sites": ["https://www.jiffylube.com/"]},
    {"qid": "Q5281735", "brand": "Discount Tire", "aliases": ["Discount Tire"],
     "keywords": ["discount tire"],
     "commons": ["Discount Tire Logo.jpg", "Discount Tire logo.svg"],
     "sites": ["https://www.discounttire.com/"]},
    {"qid": "Q54950036", "brand": "Midas", "aliases": ["Midas", "Midas Auto Service"],
     "keywords": ["midas"],
     "commons": ["Midas logo.svg", "Midas Logo.png"],
     "sites": ["https://www.midas.com/"]},
    {"qid": "Q6810159", "brand": "Meineke", "aliases": ["Meineke", "Meineke Car Care", "Meineke Car Care Center"],
     "keywords": ["meineke"],
     "commons": ["Meineke Logo.jpg", "Meineke logo.svg"],
     "sites": ["https://www.meineke.com/"]},
    {"qid": "Q3375007", "brand": "Pep Boys", "aliases": ["Pep Boys"],
     "keywords": ["pep boys"],
     "commons": ["Pep Boys Logo.png", "PB Auto Service Tires Logo Stacked CMYK EST.png"],
     "sites": ["https://www.pepboys.com/"]},
    {"qid": "Q7912852", "brand": "Valvoline Instant Oil Change", "aliases": ["Valvoline Instant Oil Change", "Valvoline"],
     "keywords": ["valvoline"],
     "commons": ["Valvoline company logo.svg"],
     "sites": ["https://www.vioc.com/", "https://www.valvoline.com/"]},
    {"qid": "Q6529977", "brand": "Les Schwab", "aliases": ["Les Schwab", "Les Schwab Tire", "Les Schwab Tire Centers"],
     "keywords": ["les schwab"],
     "commons": ["Les Schwab logo 500px w.svg"],
     "sites": ["https://www.lesschwab.com/"]},
    {"qid": "Q620875", "brand": "Goodyear", "aliases": ["Goodyear", "Goodyear Auto Service"],
     "keywords": ["goodyear"],
     "commons": ["Goodyear logo.svg", "Goodyear Tire and Rubber Company logo.svg"],
     "sites": ["https://www.goodyear.com/"]},
    {"qid": "Q4906085", "brand": "Big O Tires", "aliases": ["Big O Tires", "Big O"],
     "keywords": ["big o tires", "big o"],
     "commons": ["Big O Tires Logo.svg"],
     "sites": ["https://www.bigotires.com/"]},
    {"qid": "Q112359190", "brand": "Take 5 Oil Change", "aliases": ["Take 5 Oil Change", "Take 5"],
     "keywords": ["take 5"],
     "commons": [],
     "sites": ["https://www.take5.com/"]},
    {"qid": "Q126478117", "brand": "Christian Brothers Automotive", "aliases": ["Christian Brothers Automotive", "Christian Brothers"],
     "keywords": ["christian brothers"],
     "commons": [],
     "sites": ["https://www.cbac.com/"]},
    {"qid": "Q4649902", "brand": "AAMCO", "aliases": ["AAMCO", "AAMCO Transmissions"],
     "keywords": ["aamco"],
     "commons": [],
     "sites": ["https://www.aamco.com/"]},
    {"qid": "Q6902090", "brand": "Monro", "aliases": ["Monro", "Monro Muffler", "Monro Auto Service"],
     "keywords": ["monro"],
     "commons": ["Monro Logo.png"],
     "sites": ["https://www.monro.com/"]},
    {"qid": "Q65058420", "brand": "Mavis Tire", "aliases": ["Mavis Tire", "Mavis Discount Tire", "Mavis"],
     "keywords": ["mavis tire", "mavis discount", "mavis"],
     "commons": [],
     "sites": ["https://www.mavistire.com/"]},
    {"qid": "Q16984061", "brand": "Belle Tire", "aliases": ["Belle Tire"],
     "keywords": ["belle tire"],
     "commons": [],
     "sites": ["https://www.belletire.com/"]},
    {"qid": "Q6978944", "brand": "NTB", "aliases": ["NTB", "National Tire and Battery", "National Tire & Battery"],
     "keywords": ["national tire", "ntb"],
     "commons": ["National Tire and Battery Logo.jpg"],
     "sites": []},
    {"qid": "Q5045948", "brand": "Carquest", "aliases": ["Carquest", "CARQUEST", "Carquest Auto Parts"],
     "keywords": ["carquest"],
     "commons": [],
     "sites": ["https://www.carquest.com/"]},
    {"qid": "Q6714015", "brand": "Maaco", "aliases": ["Maaco", "MAACO"],
     "keywords": ["maaco"],
     "commons": [],
     "sites": ["https://www.maaco.com/"]},
    {"qid": "Q109329782", "brand": "Caliber Collision", "aliases": ["Caliber Collision", "Caliber"],
     "keywords": ["caliber collision"],
     "commons": [],
     "sites": ["https://www.caliber.com/"]},
    {"qid": "Q28797369", "brand": "Safelite", "aliases": ["Safelite", "Safelite AutoGlass"],
     "keywords": ["safelite"],
     "commons": [],
     "sites": ["https://www.safelite.com/"]},
    {"qid": "Q5598563", "brand": "Grease Monkey", "aliases": ["Grease Monkey"],
     "keywords": ["grease monkey"],
     "commons": ["GMI 2c Logo BlackTag May2011.jpg"],
     "sites": ["https://www.greasemonkeyintl.com/"]},
    {"qid": "Q39057654", "brand": "Express Oil Change", "aliases": ["Express Oil Change", "Express Oil"],
     "keywords": ["express oil"],
     "commons": [],
     "sites": ["https://www.expressoil.com/"]},
    {"qid": "Q120717427", "brand": "Precision Tune Auto Care", "aliases": ["Precision Tune Auto Care", "Precision Tune"],
     "keywords": ["precision tune"],
     "commons": [],
     "sites": ["https://www.precisiontune.com/"]},
    {"qid": "Q121422824", "brand": "Sullivan Tire", "aliases": ["Sullivan Tire", "Sullivan Tire and Auto Service"],
     "keywords": ["sullivan tire"],
     "commons": ["Sullivan Tire logo.png"],
     "sites": ["https://www.sullivantire.com/"]},
    {"qid": "Q64015091", "brand": "Tires Plus", "aliases": ["Tires Plus"],
     "keywords": ["tires plus"],
     "commons": [],
     "sites": ["https://www.tiresplus.com/"]},
    {"qid": "Q1514221", "brand": "Kubota", "aliases": ["Kubota"],
     "keywords": ["kubota"],
     "commons": ["Kubota-Logo.svg"],
     "sites": ["https://www.kubotausa.com/"]},
    {"qid": "Q496302", "brand": "John Deere", "aliases": ["John Deere", "Deere"],
     "keywords": ["john deere"],
     "commons": ["John Deere logo.svg", "John Deere text only.png"],
     "sites": ["https://www.deere.com/"]},
    {"qid": "Q894368", "brand": "Bosch Car Service", "aliases": ["Bosch Car Service"],
     "keywords": ["bosch car service"],
     "commons": ["Bosch Car Service Logo 1999.svg"],
     "sites": ["https://www.boschcarservice.com/"]},
    {"qid": "Q5037190", "brand": "CarMax", "aliases": ["CarMax"],
     "keywords": ["carmax"],
     "commons": ["CarMax Logo.svg"],
     "sites": ["https://www.carmax.com/"]},
    {"qid": "Q96202887", "brand": "Cycle Gear", "aliases": ["Cycle Gear"],
     "keywords": ["cycle gear"],
     "commons": ["Cycle Gear Logo.png"],
     "sites": ["https://www.cyclegear.com/"]},
    {"qid": "Q122462764", "brand": "LINE-X", "aliases": ["LINE-X", "Line-X", "Line X", "LINEX"],
     "keywords": ["line x", "linex"],
     "commons": [],
     "sites": ["https://www.linex.com/"]},
    {"qid": "Q122760989", "brand": "Classic Collision", "aliases": ["Classic Collision"],
     "keywords": ["classic collision"],
     "commons": [],
     "sites": ["https://classiccollision.com/"]},
    {"qid": "Q28027517", "brand": "Lucid Motors", "aliases": ["Lucid Motors", "Lucid"],
     "keywords": ["lucid motors", "lucid"],
     "commons": ["Lucid Motors logo.svg"],
     "sites": ["https://lucidmotors.com/"]},
]


PHOTO_HINT = re.compile(
    r"(badge on a car|savile silver|\.jpe?g$|storefront|building|factory)",
    re.I,
)


def http_get(url: str, timeout: int = 40, accept: str = "*/*") -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_json(url: str, timeout: int = 40):
    return json.loads(http_get(url, timeout=timeout, accept="application/json").decode("utf-8"))


def slugify(name: str, qid: str) -> str:
    s = name.lower().replace("&", " and ").replace("'", "")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    s = re.sub(r"-{2,}", "-", s) or "brand"
    return f"{s}-{qid.lower()}"


def norm_name(s: str) -> str:
    s = str(s or "").lower().replace("&", " and ")
    s = s.replace("'", "").replace("'", "").replace("'", "")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\b(the|inc|llc|co|company|corp|corporation)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def fetch_p154(qids):
    logos = {}
    for i in range(0, len(qids), 40):
        chunk = [q for q in qids[i:i + 40] if q]
        if not chunk:
            continue
        url = (
            "https://www.wikidata.org/w/api.php?action=wbgetentities&ids="
            + "|".join(chunk)
            + "&props=claims&format=json"
        )
        try:
            data = http_json(url, timeout=60)
        except Exception:
            time.sleep(1)
            continue
        ents = data.get("entities") or {}
        for qid in chunk:
            claims = ((ents.get(qid) or {}).get("claims") or {}).get("P154") or []
            files = []
            for claim in claims:
                val = (((claim.get("mainsnak") or {}).get("datavalue") or {}).get("value"))
                if val:
                    files.append(str(val))
            logos[qid] = files
        time.sleep(0.2)
    return logos


def commons_url(filename: str, width: int = 512) -> str:
    return (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(filename.replace(" ", "_"))
        + f"?width={width}"
    )


def looks_like_svg(raw: bytes) -> bool:
    head = raw.lstrip()[:200].lower()
    return head.startswith(b"<svg") or head.startswith(b"<?xml") or b"<svg" in head


def rasterize_bytes(raw: bytes, dest_png: Path) -> bool:
    try:
        if looks_like_svg(raw):
            cairosvg.svg2png(bytestring=raw, write_to=str(dest_png), output_width=256)
            return dest_png.exists() and dest_png.stat().st_size > 0
        im = Image.open(io.BytesIO(raw))
        im = im.convert("RGBA")
        im.thumbnail((256, 256), Image.Resampling.LANCZOS)
        im.save(dest_png, "PNG")
        return True
    except Exception:
        return False


def is_photo_like(im: Image.Image) -> bool:
    im = im.convert("RGBA")
    w, h = im.size
    if w < 16 or h < 16:
        return True
    sample = im.resize((48, 48), Image.Resampling.BILINEAR)
    colors = sample.getcolors(48 * 48) or []
    opaque = [c for n, c in colors if c[3] >= 40]
    # Photos have many distinct colors; logos usually have few.
    return len(opaque) > 900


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
    if mean < 95 or dark_frac > 0.55:
        return "light"
    if light_frac > 0.55 and mean > 170:
        return "dark"
    return "dark"


def optimize_webp(png_path: Path, webp_path: Path) -> tuple[int, str]:
    im = Image.open(png_path).convert("RGBA")
    im.thumbnail((256, 256), Image.Resampling.LANCZOS)
    tone = choose_tone(im)
    candidates = []
    for size in (256, 192, 160, 128):
        work = im.copy()
        work.thumbnail((size, size), Image.Resampling.LANCZOS)
        for quality in (82, 74, 66, 58):
            buf = io.BytesIO()
            work.save(buf, "WEBP", quality=quality, method=6)
            data = buf.getvalue()
            candidates.append((len(data), data))
            if len(data) <= 15 * 1024:
                webp_path.write_bytes(data)
                return len(data), tone
    candidates.sort()
    data = candidates[0][1]
    webp_path.write_bytes(data)
    return len(data), tone


class LogoFinder(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hrefs = []
        self.icons = []

    def handle_starttag(self, tag, attrs):
        d = {k.lower(): v for k, v in attrs if v}
        if tag == "link":
            rel = (d.get("rel") or "").lower()
            href = d.get("href") or ""
            if href and ("icon" in rel or "apple-touch-icon" in rel):
                self.icons.append(href)
        if tag == "img":
            src = d.get("src") or d.get("data-src") or ""
            blob = " ".join([
                src, d.get("alt") or "", d.get("class") or "", d.get("id") or "",
            ]).lower()
            if src and "logo" in blob:
                self.hrefs.append(src)
        if tag == "meta":
            prop = (d.get("property") or d.get("name") or "").lower()
            if prop in ("og:image", "og:logo") and d.get("content"):
                self.hrefs.append(d["content"])


def abs_url(base: str, href: str) -> str:
    return urllib.parse.urljoin(base, href)


def site_logo_candidates(home: str) -> list[str]:
    urls = []
    try:
        html = http_get(home, timeout=25, accept="text/html,*/*").decode("utf-8", "ignore")
    except Exception:
        html = ""
    finder = LogoFinder()
    if html:
        try:
            finder.feed(html)
        except Exception:
            pass
    for href in finder.hrefs + finder.icons:
        urls.append(abs_url(home, href))
    parsed = urllib.parse.urlparse(home)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    for path in (
        "/apple-touch-icon.png",
        "/apple-touch-icon-precomposed.png",
        "/favicon.ico",
        "/favicon.png",
        "/logo.svg",
        "/logo.png",
    ):
        urls.append(origin + path)
    # de-dupe, keep order
    seen = set()
    out = []
    for u in urls:
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out[:18]


def try_download(url: str, dest: Path) -> bool:
    try:
        data = http_get(url, timeout=35, accept="image/*,*/*")
    except Exception:
        return False
    if len(data) < 80:
        return False
    dest.write_bytes(data)
    return True


def try_logo_source(raw_path: Path, png_path: Path, allow_photo_check: bool) -> bool:
    raw = raw_path.read_bytes()
    if not rasterize_bytes(raw, png_path):
        return False
    try:
        im = Image.open(png_path)
        if allow_photo_check and is_photo_like(im) and not looks_like_svg(raw):
            return False
        # Tiny favicons can be unreadable on the badge.
        if min(im.size) < 24:
            return False
    except Exception:
        return False
    return True


def load_existing_independents():
    if not MANIFEST.exists():
        return {}
    try:
        data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    except Exception:
        return {}
    return data.get("byOsm") or {}


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    qids = [b["qid"] for b in BRANDS if b.get("qid")]
    p154 = fetch_p154(qids)

    by_wikidata = {}
    by_brand = {}
    by_name = {}
    keywords = []
    found = []
    missing = []

    for brand in BRANDS:
        qid = brand["qid"]
        slug = slugify(brand["brand"], qid)
        webp_path = OUT_DIR / f"{slug}.webp"
        raw_path = WORK / f"{slug}.src"
        png_path = WORK / f"{slug}.png"
        source = ""
        ok = False

        candidates = []
        for fn in brand.get("commons") or []:
            candidates.append(("commons:" + fn, commons_url(fn)))
        for fn in p154.get(qid) or []:
            if PHOTO_HINT.search(fn or ""):
                continue
            candidates.append(("wikidata:" + fn, commons_url(fn)))
        for site in brand.get("sites") or []:
            for url in site_logo_candidates(site):
                candidates.append(("site:" + url, url))

        seen_urls = set()
        for label, url in candidates:
            if url in seen_urls:
                continue
            seen_urls.add(url)
            if not try_download(url, raw_path):
                continue
            allow_photo = label.startswith("site:")
            if not try_logo_source(raw_path, png_path, allow_photo):
                continue
            size, tone = optimize_webp(png_path, webp_path)
            if size > 15 * 1024:
                continue
            source = label
            ok = True
            rec = {
                "path": f"assets/repair-logos/{slug}.webp",
                "tone": tone,
                "brand": brand["brand"],
                "wikidata": qid,
            }
            by_wikidata[qid] = rec
            by_wikidata[qid.lower()] = rec
            for alias in [brand["brand"], *(brand.get("aliases") or [])]:
                key = str(alias).strip().lower()
                if key:
                    by_brand[key] = rec
                n = norm_name(alias)
                if n:
                    by_name[n] = rec
            for kw in brand.get("keywords") or []:
                keywords.append({"k": norm_name(kw), "qid": qid})
            found.append({
                "brand": brand["brand"],
                "qid": qid,
                "bytes": size,
                "source": source,
                "path": rec["path"],
            })
            print(f"OK  {brand['brand']:28} {size:5}B  {source[:90]}")
            break

        if not ok:
            missing.append(brand["brand"])
            print(f"MISS {brand['brand']}")
        time.sleep(0.08)

    # Longest keywords first so "mercedes benz" wins over "mercedes".
    keywords = [k for k in keywords if k.get("k")]
    keywords.sort(key=lambda r: (-len(r["k"]), r["k"]))

    existing_osm = load_existing_independents()
    bytes_total = sum(p.stat().st_size for p in OUT_DIR.glob("*.webp"))
    manifest = {
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "US dealership, powersports, tire, parts, and repair-chain brands. Logos from Wikidata P154 / Wikimedia Commons or the brand's official site.",
        "brand_count": len(found),
        "reviewed_count": len(BRANDS),
        "bytes": bytes_total,
        "byWikidata": by_wikidata,
        "byBrand": by_brand,
        "byName": by_name,
        "keywords": keywords,
        "byOsm": existing_osm,
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    summary = {
        "found": len(found),
        "missing": missing,
        "bytes": bytes_total,
        "files": len(list(OUT_DIR.glob("*.webp"))),
    }
    (WORK / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("SUMMARY", json.dumps(summary))


if __name__ == "__main__":
    main()
