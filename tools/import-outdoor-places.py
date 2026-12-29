#!/usr/bin/env python3
"""Pre-load US outdoor OSM places into Supabase public.outdoor_places.

Downloads Geofabrik state extracts, keeps camp / hiking / OHV / emergency / must-see
features, thins named peaks and named trail lines per 0.25° cell, then replaces the
live table only after the full import succeeds.

Upload modes:
  --upload function   POST to outdoor-places-import (needs OUTDOOR_IMPORT_SECRET)
  --upload rest       PostgREST with SUPABASE_SERVICE_ROLE_KEY
  --upload postgres   Direct Postgres via the Supabase session pooler
                      (SUPABASE_DB_PASSWORD; IPv4-friendly on GitHub runners)
  --upload none       write NDJSON only

Examples:
  python3 tools/import-outdoor-places.py --states colorado --upload none
  python3 tools/import-outdoor-places.py --upload postgres --check-db
  python3 tools/import-outdoor-places.py --upload rest
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import os
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone

GRID = 0.25
X_MIN, X_MAX, Y_MIN, Y_MAX = -720, -261, 72, 287
PEAK_CAP = 12
PATH_CAP = 25
PATH_POINTS = 24
KEEP_TAGS = {
    "name", "brand", "operator", "tourism", "highway", "information", "amenity",
    "healthcare", "emergency", "leisure", "sport", "natural", "waterway", "historic",
    "cuisine", "fee", "capacity", "ele", "sac_scale", "surface", "distance",
    "drinking_water", "toilets", "tents", "caravans", "backcountry", "camp_site",
    "access", "landuse", "4wd_only", "tracktype", "smoothness",
    "mtb:scale", "difficulty",
    "camp_type", "informal", "opening_hours",
    "phone", "contact:phone", "website", "contact:website", "url", "description",
    "image", "wikimedia_commons", "wikipedia", "wikidata", "footway",
    "addr:housenumber", "addr:street", "addr:city", "addr:state", "addr:postcode",
    "outdoor_seating", "takeaway", "delivery", "diet:vegetarian",
}

STATES = [
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado",
    "connecticut", "delaware", "district-of-columbia", "florida", "georgia",
    "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky",
    "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota",
    "mississippi", "missouri", "montana", "nebraska", "nevada", "new-hampshire",
    "new-jersey", "new-mexico", "new-york", "north-carolina", "north-dakota",
    "ohio", "oklahoma", "oregon", "pennsylvania", "puerto-rico", "rhode-island",
    "south-carolina", "south-dakota", "tennessee", "texas", "utah", "vermont",
    "virginia", "washington", "west-virginia", "wisconsin", "wyoming",
    "us-virgin-islands",
]

FILTERS = [
    "nwr/tourism=camp_site,caravan_site,alpine_hut,wilderness_hut,viewpoint,attraction,museum",
    "nwr/highway=trailhead",
    "n/information=trailhead",
    "w/highway=path,footway",
    "nwr/leisure=offroad_park,park,recreation_ground",
    "nwr/sport=motocross,atv,4x4,offroad,off_road",
    "nwr/amenity=hospital,clinic,police,fire_station,ranger_station",
    "nwr/healthcare=hospital,clinic,urgent_care",
    "nwr/emergency=mountain_rescue,ambulance_station",
    "nwr/waterway=waterfall",
    "nwr/natural=hot_spring,arch,cave_entrance,peak",
    "nwr/historic=monument,memorial,ruins,mine,ghost_town,castle",
]

GEOFABRIK = "https://download.geofabrik.de/north-america/us/{state}/{state}-latest.osm.pbf"
USER_AGENT = "TKAdventureCo-outdoor-import/1.0 (+https://github.com/thannah05/tk-adventures)"


def title_case(value: str) -> str:
    return " ".join(part.capitalize() for part in str(value or "").replace("_", " ").replace("-", " ").split())


def classify(tags: dict) -> tuple[str, str] | None:
    amenity = tags.get("amenity") or ""
    if amenity in {"hospital", "clinic", "police", "fire_station", "ranger_station"} or \
       (tags.get("healthcare") or "") in {"hospital", "clinic", "urgent_care"} or \
       (tags.get("emergency") or "") in {"mountain_rescue", "ambulance_station"}:
        return "emergency", title_case(tags.get("emergency") or tags.get("healthcare") or amenity)

    sport = (tags.get("sport") or "").lower()
    name = tags.get("name") or ""
    ohv_trailhead = (tags.get("highway") == "trailhead" or tags.get("information") == "trailhead") and name and \
        __import__("re").search(r"\b(OHV|ORV|SVRA)\b|Off[- ]?Road|Offroad|\bATV\b|\b4x4\b", name, __import__("re").I) and \
        not __import__("re").search(r"\b(repair|sales|rental|shop|store|dealer|school|hotel|motel)\b", name, __import__("re").I)
    if tags.get("leisure") == "offroad_park" or ohv_trailhead or \
       (sport in {"motocross", "atv", "4x4", "offroad", "off_road"} and name) or \
       ((tags.get("leisure") in {"park", "recreation_ground"} or tags.get("tourism")) and name and
        __import__("re").search(r"\b(OHV|ORV|SVRA)\b|Off[- ]?Road|Offroad|ATV Park", name, __import__("re").I) and
        not __import__("re").search(r"\b(repair|sales|rental|shop|store|dealer|school|hotel|motel)\b", name, __import__("re").I)):
        if sport == "motocross":
            subtype = "Motocross Park"
        elif sport == "atv":
            subtype = "ATV / UTV Park"
        elif "SVRA" in name.upper():
            subtype = "SVRA"
        elif "OHV" in name.upper() or "ORV" in name.upper():
            subtype = "OHV Area"
        else:
            subtype = "Off-Road Park"
        if ohv_trailhead or __import__("re").search(r"trailhead|trail system|trail complex|byway|\btrail\b|\broute\b", name, __import__("re").I):
            if subtype == "OHV Area":
                subtype = "Off-road trail"
        return "ohv", subtype

    tourism = tags.get("tourism") or ""
    if tourism in {"camp_site", "caravan_site", "alpine_hut", "wilderness_hut"}:
        name = tags.get("name") or ""
        camp_site = (tags.get("camp_site") or tags.get("camp_type") or "").lower()
        if (
            tourism == "caravan_site"
            or __import__("re").search(r"\b(rv|r\.v\.)\s*(park|resort|campground|village)\b", name, __import__("re").I)
            or (tourism == "camp_site" and tags.get("caravans") == "yes" and tags.get("tents") == "no")
        ):
            subtype = "RV park"
        elif tourism in {"alpine_hut", "wilderness_hut"}:
            subtype = "Backcountry Hut"
        elif (
            tags.get("backcountry") == "yes"
            or __import__("re").search(r"dispersed", name, __import__("re").I)
            or camp_site in {"basic", "wild", "dispersed", "backcountry"}
            or tags.get("informal") == "yes"
        ):
            subtype = "Dispersed camping"
        else:
            subtype = "Campground"
        return "camp", subtype

    if tags.get("highway") == "trailhead" or tags.get("information") == "trailhead" or \
       tags.get("route") == "hiking" or \
       ((tags.get("highway") in {"path", "footway"}) and tags.get("name")):
        if tags.get("footway") in {"sidewalk", "crossing"}:
            return None
        if tags.get("highway") == "trailhead" or tags.get("information") == "trailhead":
            subtype = "Trailhead"
        elif tags.get("route") == "hiking":
            subtype = "Hiking Route"
        else:
            subtype = "Hiking Trail"
        return "hiking", subtype

    if tourism in {"viewpoint", "attraction", "museum"} or tags.get("waterway") == "waterfall" or \
       (tags.get("natural") or "") in {"hot_spring", "arch", "cave_entrance", "peak"} or \
       (tags.get("historic") or "") in {"monument", "memorial", "ruins", "mine", "ghost_town", "castle"}:
        if tags.get("waterway") == "waterfall":
            subtype = "Waterfall"
        elif tags.get("natural"):
            subtype = title_case(tags.get("natural"))
        elif tags.get("historic"):
            subtype = title_case(tags.get("historic"))
        else:
            subtype = title_case(tourism)
        return "mustsee", subtype
    return None


def compact_tags(tags: dict) -> dict:
    out = {}
    for key, value in tags.items():
        if key not in KEEP_TAGS:
            continue
        text = str(value)
        out[key] = text[:400]
    return out


def cell_for(lon: float, lat: float) -> tuple[int, int] | None:
    x = math.floor(lon / GRID)
    y = math.floor(lat / GRID)
    if x < X_MIN or x > X_MAX or y < Y_MIN or y > Y_MAX:
        return None
    return x, y


def simplify(coords: list[tuple[float, float]], max_pts: int = PATH_POINTS) -> list[dict]:
    if len(coords) < 2:
        return []
    step = max(1, math.ceil(len(coords) / max_pts))
    pts = [{"lat": round(lat, 5), "lon": round(lon, 5)} for lat, lon in coords[::step]]
    last = {"lat": round(coords[-1][0], 5), "lon": round(coords[-1][1], 5)}
    if pts[-1] != last:
        pts.append(last)
    return pts


def parse_ele(tags: dict) -> float | None:
    raw = tags.get("ele")
    if not raw:
        return None
    try:
        return float(str(raw).split()[0])
    except ValueError:
        return None


def download(url: str, dest: str) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=300) as src, open(dest, "wb") as out:
        while True:
            chunk = src.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)


def run_osmium_filter(src: str, dest: str) -> None:
    cmd = ["osmium", "tags-filter", src, *FILTERS, "-o", dest, "--overwrite"]
    subprocess.run(cmd, check=True)


def open_db(path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(path)
    conn.execute(
        """create table if not exists places (
            osm_type text not null,
            osm_id integer not null,
            category text not null,
            subtype text,
            name text not null,
            lat real not null,
            lon real not null,
            cell_x integer not null,
            cell_y integer not null,
            ele_m real,
            tags text not null,
            geometry text,
            path_len integer not null default 0,
            primary key (osm_type, osm_id)
        )"""
    )
    return conn


def insert_place(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """insert or ignore into places
           (osm_type, osm_id, category, subtype, name, lat, lon, cell_x, cell_y, ele_m, tags, geometry, path_len)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            row["osm_type"], row["osm_id"], row["category"], row["subtype"], row["name"],
            row["lat"], row["lon"], row["cell_x"], row["cell_y"], row["ele_m"],
            json.dumps(row["tags"], separators=(",", ":")),
            json.dumps(row["geometry"], separators=(",", ":")) if row["geometry"] else None,
            row["path_len"],
        ),
    )


def handle_object(osm_type: str, osm_id: int, tags: dict, lat: float, lon: float,
                  geometry: list[dict] | None, path_len: int) -> dict | None:
    cls = classify(tags)
    if not cls:
        return None
    category, subtype = cls
    name = str(tags.get("name") or tags.get("brand") or tags.get("operator") or "").strip()
    if not name:
        if category in {"camp", "emergency", "mustsee"}:
            name = subtype
        else:
            return None
    if category == "mustsee" and tags.get("historic") and not tags.get("name"):
        return None
    if category == "mustsee" and tags.get("natural") == "peak" and not (tags.get("name") and tags.get("ele")):
        return None
    cell = cell_for(lon, lat)
    if not cell:
        return None
    return {
        "osm_type": osm_type,
        "osm_id": osm_id,
        "category": category,
        "subtype": subtype,
        "name": name[:200],
        "lat": round(lat, 6),
        "lon": round(lon, 6),
        "cell_x": cell[0],
        "cell_y": cell[1],
        "ele_m": parse_ele(tags),
        "tags": compact_tags(tags),
        "geometry": geometry,
        "path_len": path_len,
    }


def extract_places(pbf_path: str, conn: sqlite3.Connection) -> int:
    import osmium

    kept = 0

    class Handler(osmium.SimpleHandler):
        def node(self, n):
            nonlocal kept
            if not n.location.valid():
                return
            tags = {t.k: t.v for t in n.tags}
            row = handle_object("node", n.id, tags, n.location.lat, n.location.lon, None, 0)
            if row:
                insert_place(conn, row)
                kept += 1

        def way(self, w):
            nonlocal kept
            tags = {t.k: t.v for t in w.tags}
            coords = []
            for node in w.nodes:
                if node.location.valid():
                    coords.append((node.location.lat, node.location.lon))
            if not coords:
                return
            lat = coords[len(coords) // 2][0]
            lon = coords[len(coords) // 2][1]
            geometry = None
            path_len = 0
            cls = classify(tags)
            if cls and cls[0] == "hiking" and tags.get("highway") in {"path", "footway"} and len(coords) >= 2:
                geometry = simplify(coords)
                path_len = len(coords)
            row = handle_object("way", w.id, tags, lat, lon, geometry, path_len)
            if row:
                insert_place(conn, row)
                kept += 1

    Handler().apply_file(pbf_path, locations=True)
    conn.commit()
    return kept


def thin_places(conn: sqlite3.Connection) -> None:
    # Keep the highest named peaks in each cell.
    conn.execute(
        """delete from places where rowid in (
             select rowid from (
               select rowid,
                      row_number() over (partition by cell_x, cell_y order by coalesce(ele_m, 0) desc, name) as rn
                 from places
                where category = 'mustsee' and json_extract(tags, '$.natural') = 'peak'
             ) ranked
             where rn > ?
           )""",
        (PEAK_CAP,),
    )
    # Keep a capped set of named trail lines per cell, preferring longer ways.
    conn.execute(
        """delete from places where rowid in (
             select rowid from (
               select rowid,
                      row_number() over (partition by cell_x, cell_y order by path_len desc, name) as rn
                 from places
                where category = 'hiking' and geometry is not null
             ) ranked
             where rn > ?
           )""",
        (PATH_CAP,),
    )
    conn.commit()


def counts(conn: sqlite3.Connection) -> dict:
    out = {}
    for category, n in conn.execute("select category, count(*) from places group by category"):
        out[category] = n
    out["total"] = conn.execute("select count(*) from places").fetchone()[0]
    out["peaks"] = conn.execute(
        "select count(*) from places where json_extract(tags, '$.natural') = 'peak'"
    ).fetchone()[0]
    out["trail_lines"] = conn.execute(
        "select count(*) from places where category = 'hiking' and geometry is not null"
    ).fetchone()[0]
    out["trailheads"] = conn.execute(
        "select count(*) from places where category = 'hiking' and geometry is null"
    ).fetchone()[0]
    return out


def iter_rows(conn: sqlite3.Connection):
    now = datetime.now(timezone.utc).isoformat()
    for rec in conn.execute(
        """select osm_type, osm_id, category, subtype, name, lat, lon, cell_x, cell_y, ele_m, tags, geometry
             from places"""
    ):
        yield {
            "osm_type": rec[0],
            "osm_id": rec[1],
            "category": rec[2],
            "subtype": rec[3],
            "name": rec[4],
            "lat": rec[5],
            "lon": rec[6],
            "cell_x": rec[7],
            "cell_y": rec[8],
            "ele_m": rec[9],
            "tags": json.loads(rec[10]),
            "geometry": json.loads(rec[11]) if rec[11] else None,
            "imported_at": now,
        }


def http_json(url: str, payload: dict, headers: dict, timeout: int = 60) -> dict:
    data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode()
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as err:
        detail = err.read().decode()[:400]
        raise RuntimeError(f"HTTP {err.code} {url}: {detail}") from err


def upload_function(conn: sqlite3.Connection, endpoint: str, secret: str, source: str) -> dict:
    headers = {
        "Content-Type": "application/json",
        "x-import-secret": secret,
        "User-Agent": USER_AGENT,
    }
    http_json(endpoint, {"action": "begin"}, headers)
    batch = []
    sent = 0
    try:
        for row in iter_rows(conn):
            batch.append(row)
            if len(batch) >= 250:
                http_json(endpoint, {"action": "batch", "rows": batch}, headers, timeout=120)
                sent += len(batch)
                print(f"  uploaded {sent}", flush=True)
                batch = []
        if batch:
            http_json(endpoint, {"action": "batch", "rows": batch}, headers, timeout=120)
            sent += len(batch)
        result = http_json(endpoint, {"action": "commit", "source": source, "notes": f"rows={sent}"}, headers, timeout=180)
        return result
    except Exception:
        # Keep staging if every row uploaded and only commit failed, so the swap can be retried.
        if sent < 1:
            try:
                http_json(endpoint, {"action": "abort"}, headers)
            except Exception:
                pass
        raise


def rest_headers(service_key: str) -> dict:
    headers = {
        "apikey": service_key,
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    if service_key.count(".") == 2:
        headers["Authorization"] = "Bearer " + service_key
    return headers


def upload_rest(conn: sqlite3.Connection, supabase_url: str, service_key: str, source: str) -> dict:
    base = supabase_url.rstrip("/")
    headers = rest_headers(service_key)
    http_json(
        base + "/rest/v1/rpc/outdoor_places_reset_staging",
        {},
        {k: v for k, v in headers.items() if k != "Prefer"},
        timeout=60,
    )

    batch = []
    sent = 0

    def flush():
        nonlocal batch, sent
        if not batch:
            return
        http_json(base + "/rest/v1/outdoor_places_staging?on_conflict=osm_type,osm_id", batch, headers, timeout=120)
        sent += len(batch)
        print(f"  uploaded {sent}", flush=True)
        batch = []

    try:
        for row in iter_rows(conn):
            batch.append(row)
            if len(batch) >= 250:
                flush()
        flush()
        http_json(
            base + "/rest/v1/rpc/outdoor_places_prepare_staging",
            {},
            {k: v for k, v in headers.items() if k != "Prefer"},
            timeout=180,
        )
        result = http_json(
            base + "/rest/v1/rpc/outdoor_places_commit_import",
            {"p_source": source, "p_notes": f"rows={sent}"},
            {k: v for k, v in headers.items() if k != "Prefer"},
            timeout=180,
        )
        return result
    except Exception:
        try:
            http_json(
                base + "/rest/v1/rpc/outdoor_places_reset_staging",
                {},
                {k: v for k, v in headers.items() if k != "Prefer"},
                timeout=60,
            )
        except Exception:
            pass
        raise


PROJECT_REF = "wzfiregeeecuymziwjji"
POOLER_PORT = 5432
POOLER_HOSTS_US_WEST_2 = (
    "aws-0-us-west-2.pooler.supabase.com",
    "aws-1-us-west-2.pooler.supabase.com",
)


def redact_secret(text: str, secret: str) -> str:
    if not secret:
        return text
    return str(text).replace(secret, "***")


def postgres_driver():
    try:
        import psycopg2  # type: ignore
        return "psycopg2", psycopg2
    except ImportError:
        pass
    try:
        import psycopg  # type: ignore
        return "psycopg", psycopg
    except ImportError as err:
        raise SystemExit(
            "Install a Postgres driver first: pip install psycopg2-binary"
        ) from err


def pooler_user() -> str:
    ref = os.environ.get("SUPABASE_PROJECT_REF", PROJECT_REF).strip() or PROJECT_REF
    return "postgres." + ref


def candidate_pooler_hosts() -> list[str]:
    explicit = os.environ.get("SUPABASE_POOLER_HOST", "").strip()
    if explicit:
        return [explicit]
    hosts = list(POOLER_HOSTS_US_WEST_2)
    # Fall back to the same probe list apply.sh uses if the us-west-2 hosts refuse.
    regions = [
        "us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1",
        "sa-east-1", "eu-west-1", "eu-west-2", "eu-west-3", "eu-central-1",
        "eu-central-2", "eu-north-1", "ap-south-1", "ap-southeast-1",
        "ap-southeast-2", "ap-northeast-1", "ap-northeast-2",
    ]
    for n in (1, 0):
        for region in regions:
            host = f"aws-{n}-{region}.pooler.supabase.com"
            if host not in hosts:
                hosts.append(host)
    return hosts


def connect_postgres():
    password = os.environ.get("SUPABASE_DB_PASSWORD", "")
    driver_name, driver = postgres_driver()
    # Session pooler (5432) keeps one backend for the whole COPY. Transaction
    # mode (6543) can hand the next statement to another backend, which breaks
    # a multi-statement COPY/DDL sequence.
    direct_host = os.environ.get("SUPABASE_DB_HOST", "").strip()
    if direct_host:
        user = os.environ.get("SUPABASE_DB_USER", "postgres").strip() or "postgres"
        port = int(os.environ.get("SUPABASE_DB_PORT", "5432"))
        sslmode = os.environ.get("SUPABASE_DB_SSLMODE", "prefer")
        conn = driver.connect(
            host=direct_host,
            port=port,
            dbname=os.environ.get("SUPABASE_DB_NAME", "postgres"),
            user=user,
            password=password,
            sslmode=sslmode,
            connect_timeout=8,
        )
        conn.autocommit = False
        print(f"Connected to {direct_host}:{port} as {user}", flush=True)
        return conn

    if not password:
        raise SystemExit("SUPABASE_DB_PASSWORD is required for --upload postgres")
    user = pooler_user()
    last_error = None
    for host in candidate_pooler_hosts():
        try:
            conn = driver.connect(
                host=host,
                port=POOLER_PORT,
                dbname="postgres",
                user=user,
                password=password,
                sslmode="require",
                connect_timeout=8,
            )
            conn.autocommit = False
            print(f"Connected through session pooler {host}:{POOLER_PORT} as {user}", flush=True)
            return conn
        except Exception as err:
            last_error = redact_secret(str(err), password)
            continue
    raise SystemExit(
        "Could not connect through the Supabase session pooler. "
        "Set SUPABASE_POOLER_HOST to the host from Dashboard > Connect > Session pooler. "
        f"Last error: {last_error or 'no hosts tried'}"
    )


def pg_check(conn) -> dict:
    with conn.cursor() as cur:
        cur.execute("select current_user, inet_server_addr() is not null")
        user, _ = cur.fetchone()
        cur.execute(
            """
            select
              to_regclass('public.outdoor_places') is not null,
              to_regclass('public.outdoor_places_staging') is not null,
              to_regclass('public.outdoor_places_meta') is not null
            """
        )
        live, staging, meta = cur.fetchone()
        imported_at = None
        place_count = 0
        if meta:
            cur.execute("select imported_at, place_count from public.outdoor_places_meta where id = 1")
            row = cur.fetchone()
            if row:
                imported_at, place_count = row
    conn.rollback()
    return {
        "user": user,
        "outdoor_places": bool(live),
        "outdoor_places_staging": bool(staging),
        "outdoor_places_meta": bool(meta),
        "imported_at": imported_at.isoformat() if imported_at else None,
        "place_count": int(place_count or 0),
    }


FREE_DB_LIMIT_BYTES = int(os.environ.get("OUTDOOR_DB_LIMIT_BYTES", str(500 * 1024 * 1024)))
DB_SIZE_RESERVE_BYTES = 4 * 1024 * 1024
COPY_CHUNK = 50000
COPY_COLUMNS = (
    "osm_type", "osm_id", "category", "subtype", "name", "lat", "lon",
    "cell_x", "cell_y", "ele_m", "tags", "geometry", "imported_at",
)


def db_sizes(cur) -> dict:
    cur.execute(
        """
        select
          pg_database_size(current_database()),
          coalesce(pg_total_relation_size('public.outdoor_places'), 0),
          coalesce(pg_relation_size('public.outdoor_places'), 0),
          coalesce(pg_indexes_size('public.outdoor_places'), 0),
          coalesce(pg_total_relation_size('public.outdoor_places_staging'), 0),
          (select place_count from public.outdoor_places_meta where id = 1)
        """
    )
    db_size, live_total, live_heap, live_idx, staging_total, live_rows = cur.fetchone()
    return {
        "db_size": int(db_size or 0),
        "live_total": int(live_total or 0),
        "live_heap": int(live_heap or 0),
        "live_idx": int(live_idx or 0),
        "staging_total": int(staging_total or 0),
        "live_rows": int(live_rows or 0),
    }


def cleanup_staging(pg) -> None:
    with pg.cursor() as cur:
        cur.execute("truncate public.outdoor_places_staging")
        cur.execute("alter table public.outdoor_places_staging set unlogged")
    pg.commit()


def prepare_staging_for_copy(cur) -> None:
    cur.execute("truncate public.outdoor_places_staging")
    cur.execute("alter table public.outdoor_places_staging set unlogged")
    # After a swap, live indexes keep the old staging names. Drop only indexes
    # that currently belong to the staging table.
    cur.execute(
        """
        do $$
        declare r record;
        begin
          for r in
            select c.conname
              from pg_constraint c
             where c.conrelid = 'public.outdoor_places_staging'::regclass
               and c.contype = 'p'
          loop
            execute format('alter table public.outdoor_places_staging drop constraint %I', r.conname);
          end loop;
          for r in
            select i.relname
              from pg_index x
              join pg_class i on i.oid = x.indexrelid
             where x.indrelid = 'public.outdoor_places_staging'::regclass
          loop
            execute format('drop index if exists public.%I', r.relname);
          end loop;
        end $$;
        """
    )
    cur.execute("set local synchronous_commit = off")
    cur.execute("set local statement_timeout = '15min'")


def finish_staging_after_copy(cur) -> None:
    suffix = str(int(time.time()))
    cur.execute(
        f"""
        do $$
        begin
          if not exists (
            select 1 from pg_constraint
             where conrelid = 'public.outdoor_places_staging'::regclass
               and contype = 'p'
          ) then
            alter table public.outdoor_places_staging
              add constraint outdoor_places_load_pkey_{suffix} primary key (osm_type, osm_id);
          end if;
          if not exists (
            select 1 from pg_index x
             where x.indrelid = 'public.outdoor_places_staging'::regclass
               and pg_get_indexdef(x.indexrelid) like '%(cell_x, cell_y)%'
               and pg_get_indexdef(x.indexrelid) not like '%category%'
          ) then
            execute 'create index outdoor_places_load_cell_idx_{suffix} on public.outdoor_places_staging (cell_x, cell_y)';
          end if;
          if not exists (
            select 1 from pg_index x
             where x.indrelid = 'public.outdoor_places_staging'::regclass
               and pg_get_indexdef(x.indexrelid) like '%(cell_x, cell_y, category)%'
          ) then
            execute 'create index outdoor_places_load_cell_cat_idx_{suffix} on public.outdoor_places_staging (cell_x, cell_y, category)';
          end if;
        end $$;
        """
    )


def preflight_size(cur, new_rows: int) -> dict:
    sizes = db_sizes(cur)
    live_rows = sizes["live_rows"]
    if live_rows > 0 and sizes["live_total"] > 0:
        scale = max(new_rows, 1) / live_rows
        est_heap = int(sizes["live_total"] * scale * 1.05)
        est_idx = 0
    else:
        est_heap = int(new_rows * 550)
        est_idx = int(new_rows * 90)
    # Truncating leftover staging frees that space before COPY starts.
    baseline = max(sizes["db_size"] - sizes["staging_total"], 0)
    projected = baseline + est_heap + est_idx
    sizes.update({
        "new_rows": new_rows,
        "estimated_staging_bytes": est_heap + est_idx,
        "projected_peak_bytes": projected,
        "limit_bytes": FREE_DB_LIMIT_BYTES,
        "reserve_bytes": DB_SIZE_RESERVE_BYTES,
    })
    print(
        "Size preflight: db={db:.1f} MB live={live:.1f} MB staging_now={stg:.1f} MB "
        "projected_peak={peak:.1f} MB limit={limit:.0f} MB".format(
            db=sizes["db_size"] / 1048576,
            live=sizes["live_total"] / 1048576,
            stg=sizes["staging_total"] / 1048576,
            peak=projected / 1048576,
            limit=FREE_DB_LIMIT_BYTES / 1048576,
        ),
        flush=True,
    )
    if projected + DB_SIZE_RESERVE_BYTES > FREE_DB_LIMIT_BYTES:
        raise RuntimeError(
            "outdoor places import aborted: projected peak "
            f"{projected / 1048576:.1f} MB plus {DB_SIZE_RESERVE_BYTES / 1048576:.0f} MB reserve "
            f"exceeds the {FREE_DB_LIMIT_BYTES / 1048576:.0f} MB database limit. Live data was not changed."
        )
    return sizes


def copy_rows(cur, rows) -> int:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    n = 0
    for row in rows:
        writer.writerow([
            row["osm_type"],
            row["osm_id"],
            row["category"],
            row["subtype"] if row["subtype"] is not None else "",
            row["name"],
            row["lat"],
            row["lon"],
            row["cell_x"],
            row["cell_y"],
            "" if row["ele_m"] is None else row["ele_m"],
            json.dumps(row["tags"], separators=(",", ":")),
            "" if row["geometry"] is None else json.dumps(row["geometry"], separators=(",", ":")),
            row["imported_at"],
        ])
        n += 1
    buf.seek(0)
    cur.copy_expert(
        "COPY public.outdoor_places_staging ("
        + ", ".join(COPY_COLUMNS)
        + ") FROM STDIN WITH (FORMAT csv, NULL '')",
        buf,
    )
    return n


def upload_postgres(sqlite_conn: sqlite3.Connection, source: str) -> dict:
    pg = connect_postgres()
    password = os.environ.get("SUPABASE_DB_PASSWORD", "")
    sent = 0
    new_rows = sqlite_conn.execute("select count(*) from places").fetchone()[0]
    try:
        with pg.cursor() as cur:
            prepare_staging_for_copy(cur)
        pg.commit()

        with pg.cursor() as cur:
            preflight_size(cur, int(new_rows))
        pg.commit()

        chunk = []
        t0 = time.time()
        for row in iter_rows(sqlite_conn):
            chunk.append(row)
            if len(chunk) >= COPY_CHUNK:
                with pg.cursor() as cur:
                    cur.execute("set local synchronous_commit = off")
                    sent += copy_rows(cur, chunk)
                pg.commit()
                print(f"  copied {sent} in {time.time() - t0:.1f}s", flush=True)
                chunk = []
        if chunk:
            with pg.cursor() as cur:
                cur.execute("set local synchronous_commit = off")
                sent += copy_rows(cur, chunk)
            pg.commit()
            print(f"  copied {sent} in {time.time() - t0:.1f}s", flush=True)

        with pg.cursor() as cur:
            finish_staging_after_copy(cur)
            cur.execute("select count(*) from public.outdoor_places_staging")
            staging_count = int(cur.fetchone()[0])
            if staging_count != sent:
                raise RuntimeError(f"staging row count {staging_count} != copied {sent}")
            sizes = db_sizes(cur)
            if sizes["db_size"] + DB_SIZE_RESERVE_BYTES > FREE_DB_LIMIT_BYTES:
                raise RuntimeError(
                    "outdoor places import aborted after COPY: database is "
                    f"{sizes['db_size'] / 1048576:.1f} MB, too close to the "
                    f"{FREE_DB_LIMIT_BYTES / 1048576:.0f} MB limit. Live data was not changed."
                )
            cur.execute(
                "select public.outdoor_places_commit_import(%s, %s)",
                (source, f"rows={sent}; copy"),
            )
            result = cur.fetchone()[0]
            # Staging was unlogged for the load. The swapped live table must be logged.
            cur.execute("alter table public.outdoor_places set logged")
            cur.execute("truncate public.outdoor_places_staging")
            cur.execute("alter table public.outdoor_places_staging set unlogged")
        pg.commit()
        if isinstance(result, str):
            result = json.loads(result)
        print(f"COPY upload finished in {time.time() - t0:.1f}s", flush=True)
        return result
    except Exception as err:
        try:
            pg.rollback()
        except Exception:
            pass
        try:
            cleanup_staging(pg)
        except Exception:
            try:
                pg.rollback()
            except Exception:
                pass
        raise RuntimeError(redact_secret(str(err), password)) from None
    finally:
        pg.close()


def resolve_photos(conn: sqlite3.Connection, args) -> None:
    if args.skip_photos:
        print("Photo refs skipped (--skip-photos).", flush=True)
        return
    tools_dir = os.path.dirname(os.path.abspath(__file__))
    if tools_dir not in sys.path:
        sys.path.insert(0, tools_dir)
    from outdoor_place_photos import resolve_place_photos
    cache = args.photo_cache or os.environ.get("OUTDOOR_PHOTO_CACHE", "")
    resolve_place_photos(conn, cache or None)


def write_ndjson(conn: sqlite3.Connection, path: str) -> None:
    with open(path, "w", encoding="utf-8") as out:
        for row in iter_rows(conn):
            out.write(json.dumps(row, separators=(",", ":")) + "\n")


def parse_args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--states", nargs="*", default=None, help="Geofabrik state slugs; default is all US states")
    p.add_argument("--work-dir", default="", help="Directory for downloads and the local sqlite staging file")
    p.add_argument("--upload", choices=["none", "function", "rest", "postgres"], default="none")
    p.add_argument("--check-db", action="store_true",
                   help="Connect through the session pooler, print table status, and exit")
    p.add_argument("--ndjson", default="", help="Optional NDJSON output path")
    p.add_argument("--keep-downloads", action="store_true")
    p.add_argument("--skip-if-fresh-hours", type=float, default=0,
                   help="Exit 0 without importing when live data is newer than this many hours")
    p.add_argument("--resume", action="store_true",
                   help="Keep an existing sqlite staging file and skip states already recorded")
    p.add_argument("--from-sqlite", action="store_true",
                   help="Skip extract and upload the existing thinned sqlite file")
    p.add_argument("--skip-photos", action="store_true",
                   help="Skip Wikidata/Commons photo filename resolution")
    p.add_argument("--photo-cache", default="",
                   help="Path to the Wikidata/Commons photo lookup cache")
    return p.parse_args()


def live_imported_at(supabase_url: str, key: str) -> datetime | None:
    url = supabase_url.rstrip("/") + "/rest/v1/outdoor_places_meta?id=eq.1&select=imported_at,place_count"
    headers = {"apikey": key, "User-Agent": USER_AGENT}
    if key.count(".") == 2:
        headers["Authorization"] = "Bearer " + key
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        rows = json.loads(resp.read().decode())
    if not rows or not rows[0].get("imported_at") or not rows[0].get("place_count"):
        return None
    return datetime.fromisoformat(rows[0]["imported_at"].replace("Z", "+00:00"))


def main() -> int:
    args = parse_args()
    states = args.states or STATES
    work = args.work_dir or tempfile.mkdtemp(prefix="tk-outdoor-")
    os.makedirs(work, exist_ok=True)
    db_path = os.path.join(work, "outdoor_places.sqlite")
    if os.path.exists(db_path) and not args.resume and not args.from_sqlite:
        os.remove(db_path)
    conn = open_db(db_path)
    conn.execute("create table if not exists done_states (state text primary key)")
    conn.commit()

    if args.check_db:
        pg = connect_postgres()
        try:
            info = pg_check(pg)
        finally:
            pg.close()
        print("DB check:", json.dumps(info), flush=True)
        missing = [name for name in ("outdoor_places", "outdoor_places_staging", "outdoor_places_meta") if not info[name]]
        if missing:
            raise SystemExit("Missing tables: " + ", ".join(missing))
        return 0

    supabase_url = os.environ.get("SUPABASE_URL", "https://wzfiregeeecuymziwjji.supabase.co")
    anon_key = os.environ.get("SUPABASE_ANON_KEY", "")
    if args.skip_if_fresh_hours > 0 and anon_key:
        imported = live_imported_at(supabase_url, anon_key)
        if imported:
            age_h = (datetime.now(timezone.utc) - imported).total_seconds() / 3600
            if age_h < args.skip_if_fresh_hours:
                print(f"Live outdoor places are {age_h:.1f}h old; skipping refresh.")
                return 0

    t0 = time.time()
    if args.from_sqlite:
        summary = counts(conn)
        print("Counts:", json.dumps(summary), flush=True)
        resolve_photos(conn, args)
        source = "geofabrik-us-states " + datetime.now(timezone.utc).strftime("%Y-%m-%d")
        if args.upload == "function":
            secret = os.environ.get("OUTDOOR_IMPORT_SECRET", "")
            endpoint = os.environ.get(
                "OUTDOOR_IMPORT_URL",
                supabase_url.rstrip("/") + "/functions/v1/outdoor-places-import?forceFunctionRegion=us-west-2",
            )
            if not secret:
                raise SystemExit("OUTDOOR_IMPORT_SECRET is required for --upload function")
            result = upload_function(conn, endpoint, secret, source)
            print("Commit:", json.dumps(result), flush=True)
        elif args.upload == "rest":
            service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
            if not service_key:
                raise SystemExit("SUPABASE_SERVICE_ROLE_KEY is required for --upload rest")
            result = upload_rest(conn, supabase_url, service_key, source)
            print("Commit:", json.dumps(result), flush=True)
        elif args.upload == "postgres":
            result = upload_postgres(conn, source)
            print("Commit:", json.dumps(result), flush=True)
        print(f"Done in {time.time() - t0:.0f}s", flush=True)
        return 0

    for i, state in enumerate(states, 1):
        url = GEOFABRIK.format(state=state)
        src = os.path.join(work, f"{state}.osm.pbf")
        filtered = os.path.join(work, f"{state}-outdoor.osm.pbf")
        if args.resume and conn.execute("select 1 from done_states where state = ?", (state,)).fetchone():
            print(f"[{i}/{len(states)}] {state}: already extracted", flush=True)
            continue
        print(f"[{i}/{len(states)}] {state}: download", flush=True)
        download(url, src)
        print(f"[{i}/{len(states)}] {state}: filter", flush=True)
        run_osmium_filter(src, filtered)
        print(f"[{i}/{len(states)}] {state}: extract", flush=True)
        kept = extract_places(filtered, conn)
        print(f"[{i}/{len(states)}] {state}: kept {kept} candidate rows", flush=True)
        conn.execute("insert or replace into done_states(state) values (?)", (state,))
        conn.commit()
        if not args.keep_downloads:
            for path in (src, filtered):
                try:
                    os.remove(path)
                except OSError:
                    pass

    print("Thinning peaks and trail lines per cell...", flush=True)
    thin_places(conn)
    summary = counts(conn)
    print("Counts:", json.dumps(summary), flush=True)
    print("Resolving Commons photo filenames...", flush=True)
    resolve_photos(conn, args)
    if args.ndjson:
        write_ndjson(conn, args.ndjson)

    source = "geofabrik-us-states " + datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if args.upload == "function":
        secret = os.environ.get("OUTDOOR_IMPORT_SECRET", "")
        endpoint = os.environ.get(
            "OUTDOOR_IMPORT_URL",
            supabase_url.rstrip("/") + "/functions/v1/outdoor-places-import?forceFunctionRegion=us-west-2",
        )
        if not secret:
            raise SystemExit("OUTDOOR_IMPORT_SECRET is required for --upload function")
        result = upload_function(conn, endpoint, secret, source)
        print("Commit:", json.dumps(result), flush=True)
    elif args.upload == "rest":
        service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
        if not service_key:
            raise SystemExit("SUPABASE_SERVICE_ROLE_KEY is required for --upload rest")
        result = upload_rest(conn, supabase_url, service_key, source)
        print("Commit:", json.dumps(result), flush=True)
    elif args.upload == "postgres":
        result = upload_postgres(conn, source)
        print("Commit:", json.dumps(result), flush=True)
    else:
        print("Upload skipped (--upload none). Live table was not changed.", flush=True)

    print(f"Done in {time.time() - t0:.0f}s", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
