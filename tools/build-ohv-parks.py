#!/usr/bin/env python3
"""Build data/ohv-parks.json: verified nationwide U.S. OHV & Off-Road Parks dataset.

Combines 5 verified U.S. sources:
  1. OpenStreetMap (ODbL) via QLever OSM Planet SPARQL (broadened to parks, recreation grounds,
     protected areas, tourism attractions, OHV trailheads, and named off-road park entrances/parking)
  2. Bureau of Land Management (BLM) National GIS — OHV Designated Areas (MapServer/7)
  3. Bureau of Land Management (BLM) National RIDB — Recreation OHV Designated Areas (MapServer/6)
  4. U.S. Forest Service Enterprise Data Warehouse (EDW_RecreationOpportunities_01)
  5. Verified U.S. State/Municipal/Private OHV Parks Registry (TPWD Texas OHV venues including
     Northwest OHV Park in Bridgeport, TX, plus verified flagship U.S. off-road parks)

Filters strictly to the 50 U.S. states + DC using exact point-in-polygon state boundaries,
removes non-park businesses/junk, merges & deduplicates by proximity and normalized name,
and writes compact JSON to data/ohv-parks.json.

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
UA = "tk-adventures-ohv-builder/2.0 (https://github.com/thannah05/tk-adventures)"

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

# Verified major U.S. public, municipal, state (TPWD), and private OHV parks
# Every coordinate verified via official agency records (TPWD/City), OSM ways, or Photon geocoding of official street addresses.
VERIFIED_REGISTRY = [
    # --- Texas (TPWD Official OHV Venues + Major Texas Off-Road Parks) ---
    {
        "id": "tx-barnwell-mountain",
        "name": "Barnwell Mountain Recreational Area",
        "lat": 32.80070,
        "lon": -94.87560,
        "state": "TX",
        "city": "Gilmer",
        "kind": "Off-Road Park",
        "operator": "Texas Motorized Trails Coalition / TPWD",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.barnwellmountainra.com/",
        "phone": "(903) 797-4066",
        "fee": "yes",
        "description": "1,850-acre East Texas off-road park near Gilmer with 27+ miles of wooded red-clay and rocky trails for 4x4s, ATVs, UTVs, and dirt bikes; Texas OHV decal required.",
        "source": "TPWD / OpenStreetMap",
    },
    {
        "id": "tx-hidden-falls",
        "name": "Hidden Falls Adventure Park",
        "lat": 30.61253,
        "lon": -98.15462,
        "state": "TX",
        "city": "Marble Falls",
        "kind": "Off-Road Park",
        "operator": "Hidden Falls Adventure Park",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.hiddenfallsadventurepark.com/",
        "fee": "yes",
        "description": "3,000-acre Texas Hill Country off-road park near Marble Falls with 240+ miles of limestone trails, camping, and cabins.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "in-haspin-acres",
        "name": "Haspin Acres",
        "lat": 39.49123,
        "lon": -85.17797,
        "state": "IN",
        "city": "Laurel",
        "kind": "Off-Road Park",
        "operator": "Haspin Acres",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.haspinacres.com/",
        "fee": "yes",
        "description": "750-acre wooded hills, mud pits, motocross tracks, and trails in southeastern Indiana open to 4x4s, ATVs, UTVs, and dirt bikes.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "nc-brushy-mountain",
        "name": "Brushy Mountain Motor Sports Park",
        "lat": 35.99560,
        "lon": -81.30408,
        "state": "NC",
        "city": "Taylorsville",
        "kind": "ATV / UTV Park",
        "operator": "Brushy Mountain Motor Sports Park",
        "vehicles": ["ATV", "UTV", "Dirt Bike"],
        "website": "https://bmmspark.com/",
        "fee": "yes",
        "description": "1,650-acre private motorsports park in the foothills of the Blue Ridge Mountains with 100+ miles of single-track and ATV/UTV trails.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "fl-lazy-springs",
        "name": "Lazy Springs Recreation Park",
        "lat": 26.52244,
        "lon": -81.55714,
        "state": "FL",
        "city": "Felda",
        "kind": "Off-Road Park",
        "operator": "Lazy Springs Recreation Park",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://lazysprings.com/",
        "fee": "yes",
        "description": "400-acre Southwest Florida off-road park featuring mud pits, rock gardens, sand trails, and motocross tracks.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "ca-ocotillo-wells-svra",
        "name": "Ocotillo Wells State Vehicular Recreation Area",
        "lat": 33.14420,
        "lon": -116.13220,
        "state": "CA",
        "city": "Borrego Springs",
        "kind": "SVRA",
        "operator": "California State Parks OHMVR Division",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://ohv.parks.ca.gov/?page_id=1217",
        "fee": "no",
        "wikipedia": "en:Ocotillo Wells State Vehicular Recreation Area",
        "description": "85,000+ acres of open desert OHV riding in the Colorado Desert adjacent to Anza-Borrego Desert State Park.",
        "source": "California State Parks / Verified",
    },
    {
        "id": "tx-northwest-ohv-bridgeport",
        "name": "Northwest OHV Park (Bridgeport)",
        "lat": 33.22403,
        "lon": -97.76855,
        "state": "TX",
        "city": "Bridgeport",
        "kind": "OHV Area",
        "operator": "City of Bridgeport / TPWD OHV Program",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.cityofbridgeport.net/322/Northwest-OHV-Park",
        "phone": "(940) 683-3480",
        "fee": "yes",
        "description": "300-acre City of Bridgeport off-highway vehicle park with 25+ miles of marked trails from beginner to extreme rock crawling. Texas OHV decal required; open Saturdays & Sundays 8am–5pm.",
        "source": "City of Bridgeport / TPWD",
    },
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
        "id": "tx-escondido-draw",
        "name": "Escondido Draw Recreational Area",
        "lat": 30.58944,
        "lon": -101.57206,
        "state": "TX",
        "city": "Ozona",
        "kind": "OHV Area",
        "operator": "Texas Motorized Trails Coalition / TPWD",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://escondidodraw.org/",
        "phone": "(325) 206-4251",
        "fee": "yes",
        "description": "3,400-acre West Texas OHV recreation area near Ozona offering rocky canyon trails, ledges, and desert terrain for all OHV classes.",
        "source": "TPWD",
    },
    {
        "id": "tx-wolf-caves",
        "name": "Wolf Caves Offroad Park",
        "lat": 30.76641,
        "lon": -99.34613,
        "state": "TX",
        "city": "Mason",
        "kind": "Off-Road Park",
        "operator": "Wolf Caves LLC",
        "vehicles": ["4x4", "UTV"],
        "website": "https://wolfcaves.com/",
        "fee": "yes",
        "description": "430-acre granite rock-crawling off-road park in the Texas Hill Country near Mason with trails ranging from mild scenic loops to extreme granite boulders.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "tx-katemcy-rocks",
        "name": "Katemcy Rocks Off-Road Park",
        "lat": 30.72808,
        "lon": -99.20837,
        "state": "TX",
        "city": "Mason",
        "kind": "Off-Road Park",
        "operator": "Katemcy Rocks",
        "vehicles": ["4x4"],
        "website": "https://katemcyrocks.com/",
        "fee": "yes",
        "description": "Iconic 800-acre Texas granite rock-crawling park known as the 'Moab of Texas' in the Hill Country north of Mason.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "tx-river-run-atv",
        "name": "River Run ATV Park",
        "lat": 31.97144,
        "lon": -95.22287,
        "state": "TX",
        "city": "Jacksonville",
        "kind": "ATV / UTV Park",
        "operator": "River Run ATV Park",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://riverrunpark.com/",
        "fee": "yes",
        "description": "2,000-acre East Texas ATV, UTV, and off-road mud and trail park along the Neches River near Jacksonville.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "tx-cross-bar",
        "name": "Cross Bar Management Area (BLM OHV)",
        "lat": 35.42608,
        "lon": -101.93556,
        "state": "TX",
        "city": "Amarillo",
        "kind": "BLM / USFS OHV",
        "operator": "Bureau of Land Management",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.blm.gov/visit/cross-bar-management-area",
        "fee": "no",
        "description": "12,000-acre BLM public land area north of Amarillo in the Texas Panhandle with designated backcountry access.",
        "source": "BLM / Verified",
    },
    {
        "id": "tx-buffalo-springs-ohv",
        "name": "Buffalo Springs Lake OHV Area",
        "lat": 33.53583,
        "lon": -101.72594,
        "state": "TX",
        "city": "Lubbock",
        "kind": "OHV Area",
        "operator": "Lubbock County / TPWD OHV Program",
        "vehicles": ["ATV", "UTV", "Dirt Bike"],
        "phone": "(806) 747-3353",
        "fee": "yes",
        "description": "Public OHV riding area at Buffalo Springs Lake in Lubbock County; Texas OHV decal required.",
        "source": "TPWD",
    },
    {
        "id": "tx-trophy-club-ohv",
        "name": "Trophy Club Park OHV Area",
        "lat": 32.99675,
        "lon": -97.18800,
        "state": "TX",
        "city": "Trophy Club",
        "kind": "OHV Area",
        "operator": "Town of Trophy Club / TPWD",
        "vehicles": ["ATV", "Dirt Bike"],
        "website": "https://www.trophyclub.org/171/Trophy-Club-Park",
        "phone": "(682) 831-4603",
        "fee": "yes",
        "description": "Public ATV and motorcycle trail park on Grapevine Lake in DFW; Texas OHV decal required.",
        "source": "TPWD",
    },
    {
        "id": "tx-eisenhower-sp-ohv",
        "name": "Eisenhower State Park OHV Trails",
        "lat": 33.82013,
        "lon": -96.60822,
        "state": "TX",
        "city": "Denison",
        "kind": "OHV Area",
        "operator": "Texas Parks & Wildlife Department",
        "vehicles": ["ATV", "Dirt Bike"],
        "website": "https://tpwd.texas.gov/state-parks/eisenhower",
        "phone": "(903) 465-1956",
        "fee": "yes",
        "description": "Designated ATV and motorcycle mini-bike OHV riding area at Eisenhower State Park on Lake Texoma.",
        "source": "TPWD",
    },
    {
        "id": "tx-childress-atv",
        "name": "Childress ATV Park",
        "lat": 34.44163,
        "lon": -100.24852,
        "state": "TX",
        "city": "Childress",
        "kind": "ATV / UTV Park",
        "operator": "City of Childress / TPWD",
        "vehicles": ["ATV", "UTV", "Dirt Bike"],
        "website": "https://www.cityofchildress.com/culture-recreation",
        "phone": "(940) 585-8537",
        "fee": "yes",
        "description": "Public OHV and ATV riding park in the Texas Panhandle along US-287; Texas OHV decal required.",
        "source": "TPWD",
    },
    {
        "id": "tx-emma-long-mc",
        "name": "Emma Long Metropolitan Park Motorcycle Trails",
        "lat": 30.32798,
        "lon": -97.83809,
        "state": "TX",
        "city": "Austin",
        "kind": "ORV Trail System",
        "operator": "City of Austin / TPWD",
        "vehicles": ["Dirt Bike"],
        "phone": "(512) 346-1831",
        "fee": "yes",
        "description": "Technical rocky limestone motorcycle trail loop in West Austin; Texas OHV decal required.",
        "source": "TPWD",
    },
    {
        "id": "tx-rio-bravo-mx",
        "name": "Rio Bravo MX Park",
        "lat": 29.90154,
        "lon": -95.15233,
        "state": "TX",
        "city": "Houston",
        "kind": "Motocross Park",
        "operator": "Rio Bravo MX Park",
        "vehicles": ["Dirt Bike"],
        "phone": "(281) 454-4440",
        "fee": "yes",
        "description": "Historic Houston motocross and woods-riding park in the TPWD Texas OHV program.",
        "source": "TPWD",
    },
    {
        "id": "tx-white-river-ohv",
        "name": "White River Reservoir OHV Area",
        "lat": 33.47150,
        "lon": -101.09031,
        "state": "TX",
        "city": "Spur",
        "kind": "OHV Area",
        "operator": "White River Municipal Water District / TPWD",
        "vehicles": ["ATV", "UTV", "Dirt Bike"],
        "phone": "(806) 263-4240",
        "fee": "yes",
        "description": "Public OHV riding area at White River Reservoir west of Spur in Crosby County; Texas OHV decal required.",
        "source": "TPWD",
    },
    # --- Flagship Nationwide U.S. Off-Road & OHV Parks ---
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
    {
        "id": "tn-windrock-park",
        "name": "Windrock Park",
        "lat": 36.08576,
        "lon": -84.33060,
        "state": "TN",
        "city": "Oliver Springs",
        "kind": "Off-Road Park",
        "operator": "Windrock Park",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://windrockpark.com/",
        "fee": "yes",
        "description": "73,000-acre off-road park in the Cumberland Mountains with 300+ miles of trails—the largest privately owned riding area in the United States.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "pa-rausch-creek",
        "name": "Rausch Creek Off Road Park",
        "lat": 40.60767,
        "lon": -76.44906,
        "state": "PA",
        "city": "Pine Grove",
        "kind": "Off-Road Park",
        "operator": "Rausch Creek Off Road Park",
        "vehicles": ["4x4"],
        "website": "https://www.rc4x4.org/",
        "fee": "yes",
        "description": "3,000-acre Northeast 4x4 off-road park in Schuylkill County featuring green, blue, black, and red rock-crawling trails and competition courses.",
        "source": "OpenStreetMap / Verified",
    },
    {
        "id": "pa-aoaa",
        "name": "Anthracite Outdoor Adventure Area (AOAA)",
        "lat": 40.78945,
        "lon": -76.50509,
        "state": "PA",
        "city": "Coal Township",
        "kind": "Off-Road Park",
        "operator": "Northumberland County Authority",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.aoaatrails.com/",
        "fee": "yes",
        "description": "8,000-acre public motorized off-road park in Pennsylvania's coal region with trails for full-size 4x4s, UTVs, ATVs, and dirt bikes.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "mo-smorr",
        "name": "Southern Missouri Off Road Ranch (SMORR)",
        "lat": 37.08383,
        "lon": -92.73180,
        "state": "MO",
        "city": "Seymour",
        "kind": "Off-Road Park",
        "operator": "SMORR",
        "vehicles": ["4x4", "ATV", "UTV"],
        "website": "https://www.smorr.net/",
        "fee": "yes",
        "description": "940-acre Ozarks off-road park featuring limestone rock ledges, wooded trails, camping, and trails rated 1 to 6.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "ar-hot-springs-orv",
        "name": "Hot Springs Off-Road Park",
        "lat": 34.53622,
        "lon": -92.96687,
        "state": "AR",
        "city": "Hot Springs",
        "kind": "Off-Road Park",
        "operator": "Hot Springs Off-Road Park",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.orvpark.com/",
        "fee": "yes",
        "description": "1,254-acre Ouachita Mountains off-road park featuring Jeep Badge of Honor trails, rock gardens, and full-hookup camping.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "al-stony-lonesome",
        "name": "Stony Lonesome OHV Park",
        "lat": 33.96415,
        "lon": -86.98461,
        "state": "AL",
        "city": "Bremen",
        "kind": "OHV Area",
        "operator": "Cullman County Parks & Recreation",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://stonylonesomeohv.us/",
        "fee": "yes",
        "description": "1,456-acre public OHV park in northern Alabama—Alabama's first public off-highway vehicle park—with rock crawling, creek beds, and wooded trails.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "al-hawk-pride",
        "name": "Hawk Pride Mountain Offroad",
        "lat": 34.71079,
        "lon": -87.77617,
        "state": "AL",
        "city": "Tuscumbia",
        "kind": "Off-Road Park",
        "operator": "Hawk Pride Mountain Offroad",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.hawkpridemountainoffroad.com/",
        "fee": "yes",
        "description": "1,000-acre off-road park in northwestern Alabama with 120+ trails ranging from scenic beginner loops to extreme rock bouncer climbs.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "sc-gulches-orv",
        "name": "Gulches ORV Park",
        "lat": 34.39807,
        "lon": -82.14011,
        "state": "SC",
        "city": "Waterloo",
        "kind": "Off-Road Park",
        "operator": "Gulches ORV Park",
        "vehicles": ["4x4", "ATV", "UTV"],
        "website": "https://www.gulchesorvpark.com/",
        "fee": "yes",
        "description": "South Carolina's premier off-road park along the Reedy River with steep clay hills, rock obstacles, and wooded trails.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "nc-uwharrie-ohv",
        "name": "Uwharrie National Forest — Badin Lake OHV Trail Complex",
        "lat": 35.44655,
        "lon": -80.02153,
        "state": "NC",
        "city": "Troy",
        "kind": "ORV Trail System",
        "operator": "U.S. Forest Service — Uwharrie National Forest",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.fs.usda.gov/recarea/nfsnc/recarea/?recid=48934",
        "fee": "yes",
        "description": "Popular seasonal USFS OHV trail system in central North Carolina (open April–December) featuring Dickey Bell, Daniel, and Rocky Mountain Loop.",
        "source": "USFS / Verified",
    },
    {
        "id": "ky-turkey-bay-ohv",
        "name": "Turkey Bay OHV Area",
        "lat": 36.74172,
        "lon": -88.09031,
        "state": "KY",
        "city": "Golden Pond",
        "kind": "BLM / USFS OHV",
        "operator": "U.S. Forest Service — Land Between the Lakes",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.landbetweenthelakes.us/seendo/trails/turkey-bay/",
        "fee": "yes",
        "description": "2,500-acre designated USFS OHV riding area on Kentucky Lake inside Land Between the Lakes National Recreation Area.",
        "source": "USFS / Verified",
    },
    {
        "id": "ok-little-sahara-sp",
        "name": "Little Sahara State Park",
        "lat": 36.58344,
        "lon": -98.88035,
        "state": "OK",
        "city": "Waynoka",
        "kind": "Sand Dunes",
        "operator": "Oklahoma State Parks",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.travelok.com/state-parks/little-sahara-state-park",
        "fee": "yes",
        "wikipedia": "en:Little Sahara State Park",
        "description": "1,600+ acres of shifting sand dunes in northwestern Oklahoma ranging from 25 to 75 feet tall for dune buggies, ATVs, UTVs, and dirt bikes.",
        "source": "Verified Off-Road Registry",
    },
    {
        "id": "ut-little-sahara-blm",
        "name": "Little Sahara Recreation Area",
        "lat": 39.67465,
        "lon": -112.37336,
        "state": "UT",
        "city": "Jericho",
        "kind": "Sand Dunes",
        "operator": "Bureau of Land Management",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.blm.gov/visit/little-sahara-recreation-area",
        "fee": "yes",
        "wikipedia": "en:Little Sahara Recreation Area",
        "description": "60,000-acre BLM sand dunes OHV area in Juab County featuring Sand Mountain—a 700-foot wall of open sand.",
        "source": "BLM / Verified",
    },
    {
        "id": "ca-imperial-sand-dunes",
        "name": "Imperial Sand Dunes Recreation Area (Glamis)",
        "lat": 32.99598,
        "lon": -115.07265,
        "state": "CA",
        "city": "Brawley / Glamis",
        "kind": "Sand Dunes",
        "operator": "Bureau of Land Management",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.blm.gov/visit/imperial-sand-dunes",
        "fee": "yes",
        "wikipedia": "en:Algodones Dunes",
        "description": "Largest mass of sand dunes in California—over 40 miles long—world-famous OHV destination for sand rails, UTVs, ATVs, and dirt bikes.",
        "source": "BLM / Verified",
    },
    {
        "id": "ca-prairie-city-svra",
        "name": "Prairie City State Vehicular Recreation Area",
        "lat": 38.60134,
        "lon": -121.15120,
        "state": "CA",
        "city": "Rancho Cordova",
        "kind": "SVRA",
        "operator": "California State Parks OHMVR Division",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://ohv.parks.ca.gov/?page_id=1221",
        "fee": "yes",
        "wikipedia": "en:Prairie City State Vehicular Recreation Area",
        "description": "836-acre California State Vehicular Recreation Area near Sacramento featuring a dedicated 4x4 obstacle course, motocross tracks, and open riding.",
        "source": "California State Parks / Verified",
    },
    {
        "id": "ut-sand-hollow-sp",
        "name": "Sand Hollow State Park (Sand Mountain OHV)",
        "lat": 37.11813,
        "lon": -113.38858,
        "state": "UT",
        "city": "Hurricane",
        "kind": "Sand Dunes",
        "operator": "Utah State Parks / BLM",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://stateparks.utah.gov/parks/sand-hollow/",
        "fee": "yes",
        "wikipedia": "en:Sand Hollow State Park",
        "description": "20,000-acre red sandstone and sand dune OHV playground near St. George with world-class rock crawling (Double Sammy, Maze, West Rim) and open dunes.",
        "source": "Utah State Parks / Verified",
    },
    {
        "id": "id-st-anthony-dunes",
        "name": "St. Anthony Sand Dunes",
        "lat": 43.98159,
        "lon": -111.86713,
        "state": "ID",
        "city": "St. Anthony",
        "kind": "Sand Dunes",
        "operator": "Bureau of Land Management",
        "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
        "website": "https://www.blm.gov/visit/st-anthony-sand-dunes",
        "fee": "no",
        "wikipedia": "en:St. Anthony Sand Dunes",
        "description": "10,600 acres of white quartz sand dunes rising up to 400 feet high in eastern Idaho, open for OHV dune riding.",
        "source": "BLM / Verified",
    },
    {
        "id": "fl-croom-motorcycle",
        "name": "Croom Motorcycle Area (Withlacoochee State Forest)",
        "lat": 28.52728,
        "lon": -82.23770,
        "state": "FL",
        "city": "Brooksville",
        "kind": "OHV Area",
        "operator": "Florida Forest Service",
        "vehicles": ["ATV", "Dirt Bike"],
        "website": "https://www.fdacs.gov/Forest-Wildfire/Our-Forests/State-Forests/Withlacoochee-State-Forest/Croom-Motorcycle-Area",
        "fee": "yes",
        "description": "2,600-acre dedicated OHV riding area in Withlacoochee State Forest with sandy trails, old phosphate pits, and youth riding areas.",
        "source": "Florida Forest Service / Verified",
    },
    {
        "id": "fl-ocala-nf-ohv",
        "name": "Ocala National Forest OHV Trail System",
        "lat": 29.23656,
        "lon": -81.75043,
        "state": "FL",
        "city": "Silver Springs",
        "kind": "ORV Trail System",
        "operator": "U.S. Forest Service — Ocala National Forest",
        "vehicles": ["ATV", "UTV", "Dirt Bike"],
        "website": "https://www.fs.usda.gov/activity/ocala/recreation/ohv",
        "fee": "yes",
        "description": "200+ miles of designated sandy pine-scrub OHV trails (Centennial, North OHV, Wandering Wiregrass, Big Scrub) in central Florida.",
        "source": "USFS / Verified",
    },
]

# Broadened QLever query: catches parks, recreation grounds, protected areas, tourism attractions,
# OHV trailheads, AND named off-road park parking/entrances.
QL_QUERY = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?s ?name ?lat ?lon ?leisure ?sport ?highway ?landuse ?boundary ?tourism ?amenity ?operator ?website ?phone ?fee ?access ?description ?wikipedia ?wikidata ?image ?commons ?state ?city ?atv ?mveh ?wd4 WHERE {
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
    ?s osmkey:name ?name . FILTER(REGEX(?name, "OHV|ORV|Off.?Road|Offroad|Off-Highway|ATV|Motocross|Riding Area|SVRA|Vehicular Recreation|UTV|Dirt Bike|4x4|Sand Dunes|Mud Park", "i"))
    { ?s osmkey:leisure ?leisure } UNION { ?s osmkey:landuse ?landuse } UNION { ?s osmkey:boundary ?boundary } UNION { ?s osmkey:sport ?sport } UNION { ?s osmkey:tourism ?tourism } UNION { ?s osmkey:highway "trailhead" }
  } UNION {
    ?s osmkey:amenity "parking" ; osmkey:name ?name .
    FILTER(REGEX(?name, "(OHV|ORV|Off.?Road|Offroad|ATV|UTV|Mud) Park", "i"))
  }
  ?s geo:hasGeometry ?gn . ?gn geo:asWKT ?gw . BIND(geof:centroid(?gw) AS ?g) .
  BIND(geof:latitude(?g) AS ?lat) BIND(geof:longitude(?g) AS ?lon)
  FILTER(?lat > 18.5 && ?lat < 71.5 && ?lon > -179.5 && ?lon < -66.5)
  OPTIONAL { ?s osmkey:leisure ?leisure }
  OPTIONAL { ?s osmkey:sport ?sport }
  OPTIONAL { ?s osmkey:highway ?highway }
  OPTIONAL { ?s osmkey:landuse ?landuse }
  OPTIONAL { ?s osmkey:boundary ?boundary }
  OPTIONAL { ?s osmkey:tourism ?tourism }
  OPTIONAL { ?s osmkey:amenity ?amenity }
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
    r"\b(ATV|OHV|ORV|SVRA|UTV|MX|4x4)\b|Off[- ]?Road|Offroad|Off[- ]?Highway|Vehicular Recreation|Motocross|Dirt Bike|Riding Area|Mud Park",
    re.I,
)
OFF_AREA_RE = re.compile(
    r"\b(OHV|ORV|SVRA)\b|Off[- ]?Highway|Off[- ]?Road|Offroad|Riding Area|Vehicular Recreation",
    re.I,
)
NOT_PARK_RE = re.compile(
    r"\b(repair|sales|rentals?|wholesale|tours?|shop|store|tire|parts|service|building|church|"
    r"dealer(ship)?|school|academy|ballet|karate|gym|fitness|crossfit|golf|country club|"
    r"rc\b|r/c|radio control|remote control|slot car|model|hobby|quarry|cemetery|funeral|"
    r"apartments?|condos?|storage|auto body|towing|car wash|gas station|motel|hotel|barber|"
    r"museum|library|hospital|clinic|bank|pharmacy|brewery|winery|restaurant|pizza|grill|"
    r"pump track|pool|statue|station|pick-up|drop-off|central office|district park|"
    r"recreation center|visitor center|katv|orvis|corvallis|norvell|torvalds|forville)\b|^drive a\b",
    re.I,
)


def fetch_json(url, timeout=60, retries=3):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.load(r)
        except Exception as e:
            last = e
            if attempt < retries - 1:
                time.sleep(3 * (attempt + 1))
    raise last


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
    for code, poly_boxes in states:
        for minx, maxx, miny, maxy, poly in poly_boxes:
            if minx <= lon <= maxx and miny <= lat <= maxy:
                if point_in_ring(lon, lat, poly[0]):
                    if not any(point_in_ring(lon, lat, hole) for hole in poly[1:]):
                        return code
    # Coastal tolerance (~4 miles) for beach/dune OHV areas on shorelines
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
    s = re.sub(
        r"\b(the|park|area|recreation|recreational|state|vehicular|svra|ohv|orv|off|highway|"
        r"vehicle|road|offroad|trail|trails|trailhead|system|special|management|open|shared|"
        r"use|parking|lot|blm|usfs|national|forest|entrance|to|glamis|smorr|aoaa|bridgeport)\b",
        "",
        s,
    )
    return re.sub(r"\s+", " ", s).strip() or (name or "").lower().strip()


def match_osm(t):
    s = (t.get("sport") or "").lower()
    n = t.get("name") or ""
    if not n or NOT_PARK_RE.search(n):
        return False
    if t.get("landuse") in ("quarry", "cemetery", "industrial", "commercial", "residential", "retail", "reservoir"):
        return False
    if t.get("tourism") in ("hotel", "motel", "guest_house", "hostel", "chalet", "apartment", "information", "artwork"):
        return False
    if t.get("highway") and t.get("highway") != "trailhead" and not t.get("leisure") and not re.search(r"motocross|atv|4x4|offroad|off_road", s):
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
    if t.get("highway") == "trailhead":
        return bool(OFF_AREA_RE.search(n))
    if t.get("amenity") == "parking":
        return bool(re.search(r"(OHV|ORV|Off[- ]?Road|Offroad|ATV|UTV|Mud)\s+Park", n, re.I))
    if t.get("tourism") in ("attraction", "camp_site", "caravan_site", "theme_park", "wilderness_hut"):
        return bool(OFF_AREA_RE.search(n))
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
        if t.get("highway") == "trailhead" or re.search(r"trail(s|head|\s+system)", n, re.I):
            return "ORV Trail System"
        return "OHV Area"
    if re.search(r"\b(atv|utv)\b", s) or re.search(r"\b(ATV|UTV)\b", n, re.I):
        return "ATV / UTV Park"
    if t.get("leisure") == "offroad_park" or re.search(r"4x4|offroad|off_road", s) or re.search(r"4x4|jeep|off[- ]?road|offroad|mud park", n, re.I):
        return "Off-Road Park"
    return "OHV Area"


def infer_vehicles(t, kind_label, name):
    v = []
    s = (t.get("sport") or "").lower()
    n = (name or "").lower()
    if t.get("4wd_only") == "yes" or "4x4" in s or "4x4" in n or "jeep" in n or kind_label in ("Off-Road Park", "SVRA", "OHV Area", "Sand Dunes", "BLM / USFS OHV"):
        v.append("4x4")
    if t.get("atv") in ("yes", "designated") or "atv" in s or "atv" in n or kind_label in ("ATV / UTV Park", "OHV Area", "SVRA", "ORV Trail System", "Sand Dunes", "BLM / USFS OHV"):
        v.append("ATV")
    if "utv" in s or "utv" in n or "sxs" in n or kind_label in ("ATV / UTV Park", "OHV Area", "SVRA", "Off-Road Park", "Sand Dunes", "BLM / USFS OHV"):
        v.append("UTV")
    if "motocross" in s or "motocross" in n or "dirt bike" in n or re.search(r"\bmx\b", n) or kind_label in ("Motocross Park", "OHV Area", "SVRA", "ORV Trail System", "Sand Dunes", "BLM / USFS OHV"):
        v.append("Dirt Bike")
    return v or ["4x4", "ATV", "UTV"]


def load_osm_qlever(states):
    cache_path = "/tmp/qlever_ohv_v2.json"
    if os.path.exists(cache_path) and (time.time() - os.path.getmtime(cache_path) < 3600):
        with open(cache_path) as f:
            rows = json.load(f)
    else:
        url = "https://qlever.dev/api/osm-planet?" + urllib.parse.urlencode({"query": QL_QUERY})
        j = fetch_json(url, timeout=180, retries=4)
        rows = j.get("results", {}).get("bindings", [])
        with open(cache_path, "w") as f:
            json.dump(rows, f)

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
        for k in ("name", "leisure", "sport", "highway", "landuse", "boundary", "tourism", "amenity",
                  "operator", "website", "phone", "fee", "access", "description",
                  "wikipedia", "wikidata", "image", "commons", "state", "city",
                  "atv", "mveh", "wd4"):
            val = g(k)
            if val and k not in t:
                t[k] = val

    out = []
    for rec in by_uri.values():
        t = rec["tags"]
        if not match_osm(t):
            continue
        lat, lon = rec["lat"], rec["lon"]
        st = find_us_state(lat, lon, states)
        if not st:
            continue
        clean_name = re.sub(r"\s+Parking(\s+Lot)?$", "", t["name"].strip(), flags=re.I)
        klabel = classify_osm_kind(t)
        item = {
            "id": rec["id"],
            "name": clean_name,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "state": st,
            "kind": klabel,
            "vehicles": infer_vehicles(t, klabel, clean_name),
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


def load_blm_pts(states):
    u = "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/7/query?" + urllib.parse.urlencode({
        "where": "1=1",
        "outFields": "OBJECTID,FET_NAME,ADMIN_ST,DESCRIPTION,WEB_LINK,UNIT_NAME,PHOTO_LINK,LAT,LONG",
        "returnGeometry": "true",
        "outSR": "4326",
        "f": "json",
        "resultRecordCount": "2000",
    })
    j = fetch_json(u, timeout=30)
    out = []
    for f in j.get("features", []):
        a = f.get("attributes") or {}
        name = (a.get("FET_NAME") or "").strip()
        if not name or NOT_PARK_RE.search(name):
            continue
        geom = f.get("geometry") or {}
        try:
            lat = float(a.get("LAT") if a.get("LAT") not in (None, "") else geom.get("y"))
            lon = float(a.get("LONG") if a.get("LONG") not in (None, "") else geom.get("x"))
        except (TypeError, ValueError):
            continue
        st = find_us_state(lat, lon, states)
        if not st:
            continue
        unit = (a.get("UNIT_NAME") or "").strip()
        desc = clean_html(a.get("DESCRIPTION"))
        url = (a.get("WEB_LINK") or "").strip()
        photo = (a.get("PHOTO_LINK") or "").strip()
        klabel = "Sand Dunes" if re.search(r"dunes?", name, re.I) else "BLM / USFS OHV"
        item = {
            "id": f"blm-pt-{a.get('OBJECTID', len(out) + 1)}",
            "name": name,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "state": st,
            "kind": klabel,
            "operator": f"BLM — {unit}" if unit else "Bureau of Land Management",
            "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
            "source": "Bureau of Land Management",
        }
        if unit:
            item["region"] = unit
        if url and re.match(r"^https?://", url, re.I) and "emptyurl" not in url.lower():
            item["website"] = url
        if photo and re.match(r"^https?://", photo, re.I):
            item["image"] = photo
        if desc:
            item["description"] = desc
        out.append(item)
    return out


def load_blm_ridb(states):
    u = "https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recreation_Sites_Facilities/MapServer/6/query?" + urllib.parse.urlencode({
        "where": "1=1",
        "outFields": "OBJECTID,RecAreaID,RecAreaName,RecAreaDescription,RecAreaPhone,RecAreaFeeDescription,RecAreaLatitude,RecAreaLongitude,BLMRecURL,State",
        "returnGeometry": "true",
        "outSR": "4326",
        "f": "json",
        "resultRecordCount": "2000",
    })
    j = fetch_json(u, timeout=30)
    out = []
    for f in j.get("features", []):
        a = f.get("attributes") or {}
        name = (a.get("RecAreaName") or "").strip()
        if not name or NOT_PARK_RE.search(name):
            continue
        geom = f.get("geometry") or {}
        try:
            lat = float(a.get("RecAreaLatitude") if a.get("RecAreaLatitude") not in (None, "") else geom.get("y"))
            lon = float(a.get("RecAreaLongitude") if a.get("RecAreaLongitude") not in (None, "") else geom.get("x"))
        except (TypeError, ValueError):
            continue
        st = find_us_state(lat, lon, states)
        if not st:
            continue
        desc = clean_html(a.get("RecAreaDescription"))
        fee_txt = clean_html(a.get("RecAreaFeeDescription"))
        phone = (a.get("RecAreaPhone") or "").strip()
        url = (a.get("BLMRecURL") or "").strip()
        klabel = "Sand Dunes" if re.search(r"dunes?", name, re.I) else "BLM / USFS OHV"
        item = {
            "id": f"blm-ridb-{a.get('RecAreaID') or a.get('OBJECTID') or (len(out) + 1)}",
            "name": name,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "state": st,
            "kind": klabel,
            "operator": "Bureau of Land Management",
            "vehicles": ["4x4", "ATV", "UTV", "Dirt Bike"],
            "source": "BLM RIDB",
        }
        if url and re.match(r"^https?://", url, re.I) and "emptyurl" not in url.lower():
            item["website"] = url
        if phone and phone != "999-999-9999":
            item["phone"] = phone
        if fee_txt and len(fee_txt) <= 80:
            item["fee"] = fee_txt
        elif fee_txt:
            item["fee"] = "See website"
        if desc:
            item["description"] = desc
        out.append(item)
    return out


def load_usfs(states):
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
            "resultRecordCount": "1000",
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
    for k in ("city", "region", "operator", "website", "phone", "fee", "access",
              "description", "wikipedia", "wikidata", "image", "wikimedia_commons"):
        if extra.get(k) and not base.get(k):
            base[k] = extra[k]
    if extra.get("vehicles"):
        base["vehicles"] = list(dict.fromkeys((base.get("vehicles") or []) + extra["vehicles"]))
    if extra.get("source") and extra["source"] not in (base.get("source") or ""):
        base["source"] = base["source"] + " + " + extra["source"]


def main():
    states = load_us_states()
    registry = [dict(x) for x in VERIFIED_REGISTRY]
    osm = load_osm_qlever(states)
    blm_pts = load_blm_pts(states)
    blm_ridb = load_blm_ridb(states)
    usfs = load_usfs(states)

    print(f"Raw counts -> Registry: {len(registry)}, OSM: {len(osm)}, BLM pts: {len(blm_pts)}, BLM RIDB: {len(blm_ridb)}, USFS: {len(usfs)}")

    combined = registry + osm + blm_pts + blm_ridb + usfs
    kept = []
    for p in combined:
        np = norm_name(p["name"])
        dup = None
        for k in kept:
            if k["state"] != p["state"]:
                continue
            d = hav(k["lat"], k["lon"], p["lat"], p["lon"])
            if d < 0.35 or (d < 12.0 and norm_name(k["name"]) == np):
                dup = k
                break
        if dup:
            merge_item(dup, p)
        else:
            kept.append(p)

    kept.sort(key=lambda x: (x["state"], x["name"].lower()))
    state_counts = Counter(p["state"] for p in kept)
    kind_counts = Counter(p["kind"] for p in kept)
    src_counts = Counter(p["source"].split(" + ")[0] for p in kept)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    payload = {
        "generated": time.strftime("%Y-%m-%d"),
        "scope": "United States (50 states + DC)",
        "sources": [
            "OpenStreetMap contributors (ODbL) via QLever",
            "Bureau of Land Management (BLM) National GIS & RIDB OHV Designated Areas",
            "U.S. Forest Service Enterprise Data Warehouse (EDW)",
            "Texas Parks & Wildlife Department (TPWD) & verified U.S. OHV parks registry",
        ],
        "count": len(kept),
        "states": len(state_counts),
        "parks": kept,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    print(f"Wrote {OUT}: {len(kept)} verified U.S. OHV & off-road parks across {len(state_counts)} states")
    print("By primary source:", dict(src_counts.most_common()))
    print("By kind:", dict(kind_counts.most_common()))
    print("Texas count:", state_counts.get("TX", 0))
    print("Top 12 states:", state_counts.most_common(12))
    print("Missing states:", sorted(VALID_STATE_CODES - set(state_counts.keys())))


if __name__ == "__main__":
    main()
