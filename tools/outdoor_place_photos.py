#!/usr/bin/env python3
"""Resolve compact Wikimedia Commons photo filenames for outdoor places.

Looks up, in order:
  1. OSM image tag when it names a Commons file
  2. OSM wikimedia_commons tag (File: or Category:)
  3. Wikidata P18 on the OSM wikidata QID

Only a Commons filename is written onto each place (tags.photo). Image bytes
are never stored. Lookups are cached on disk so the 3-day refresh does not
re-query Wikidata / Commons for IDs already seen.

Wikimedia APIs are called serially with a descriptive User-Agent.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = (
    "TKAdventureCo-outdoor-import/1.1 "
    "(https://github.com/thannah05/tk-adventures; outdoor-places photo refs)"
)
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
BATCH = 40
PAUSE_S = 0.12
PHOTO_EXT = re.compile(r"\.(jpe?g|png|webp)$", re.I)
SKIP_FILE = re.compile(
    r"(plan|decision record|\bmap\b|maps|logo|diagram|signage|\bsigns?\b|marker|"
    r"seal|flag|coat of arms|chart|document|\.pdf|\.svg|\.tif|\.tiff|\.gif|"
    r"poster|brochure|\.djvu|locator|icon|interview|portrait)",
    re.I,
)
CACHE_VERSION = 1


def default_cache_path() -> str:
    env = os.environ.get("OUTDOOR_PHOTO_CACHE", "").strip()
    if env:
        return env
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), ".outdoor-photo-cache.json")


def load_cache(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, dict) and data.get("v") == CACHE_VERSION:
            data.setdefault("qid", {})
            data.setdefault("file", {})
            data.setdefault("cat", {})
            return data
    except (OSError, ValueError):
        pass
    return {"v": CACHE_VERSION, "qid": {}, "file": {}, "cat": {}}


def save_cache(path: str, cache: dict) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(cache, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def commons_filename(raw: str) -> str:
    """Return a Commons filename (no File: prefix) or empty."""
    text = str(raw or "").strip()
    if not text:
        return ""
    if text.lower().startswith("category:"):
        return ""
    if "://" in text or text.lower().startswith("//"):
        parsed = urllib.parse.urlparse(text if "://" in text else "https:" + text)
        host = (parsed.netloc or "").lower()
        path = urllib.parse.unquote(parsed.path or "")
        if "wikimedia.org" not in host and "wikipedia.org" not in host:
            return ""
        if "/wiki/" in path:
            title = path.split("/wiki/", 1)[1]
            if title.lower().startswith("special:filepath/"):
                title = title.split("/", 1)[1]
            text = title
        else:
            text = path.rsplit("/", 1)[-1]
    text = text.replace("_", " ").strip()
    if text.lower().startswith("file:"):
        text = text[5:].strip()
    if not text or "/" in text or text.lower().startswith("category:"):
        return ""
    if not PHOTO_EXT.search(text):
        return ""
    if SKIP_FILE.search(text):
        return ""
    return text[:240]


def category_title(raw: str) -> str:
    text = str(raw or "").strip().replace("_", " ")
    if text.lower().startswith("category:"):
        return "Category:" + text.split(":", 1)[1].strip()
    return ""


def qid_of(raw: str) -> str:
    match = re.search(r"Q[1-9]\d*", str(raw or "").upper())
    return match.group(0) if match else ""


def _request_json(url: str, payload: dict | None = None, timeout: int = 40) -> dict:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    data = None
    method = "GET"
    if payload is not None:
        data = urllib.parse.urlencode(payload).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        method = "POST"
    delay = 1.0
    last_err = None
    for attempt in range(5):
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                body = resp.read().decode("utf-8")
                data_out = json.loads(body) if body else {}
            err_obj = data_out.get("error") if isinstance(data_out, dict) else None
            if err_obj:
                code = str((err_obj or {}).get("code") or "")
                last_err = RuntimeError(f"Wikimedia API error {code}: {(err_obj or {}).get('info')}")
                if code in {"maxlag", "ratelimited", "readonly"}:
                    time.sleep(delay)
                    delay = min(delay * 2, 16)
                    continue
                raise last_err
            return data_out
        except urllib.error.HTTPError as err:
            last_err = err
            if err.code in {429, 500, 502, 503, 504}:
                time.sleep(delay)
                delay = min(delay * 2, 16)
                continue
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last_err = err
            time.sleep(delay)
            delay = min(delay * 2, 16)
    raise RuntimeError(f"Wikimedia request failed: {last_err}")


def _p18_from_entity(ent: dict) -> str:
    claims = ((ent or {}).get("claims") or {}).get("P18") or []
    ranked = []
    for claim in claims:
        rank = (claim or {}).get("rank") or "normal"
        if rank == "deprecated":
            continue
        snak = (claim or {}).get("mainsnak") or {}
        if snak.get("snaktype") != "value":
            continue
        value = ((snak.get("datavalue") or {}).get("value"))
        name = commons_filename(str(value or ""))
        if not name:
            continue
        ranked.append((0 if rank == "preferred" else 1, name))
    ranked.sort()
    return ranked[0][1] if ranked else ""


def fetch_wikidata_p18(qids: list[str], cache: dict) -> None:
    missing = [q for q in qids if q not in cache["qid"]]
    for i in range(0, len(missing), BATCH):
        chunk = missing[i:i + BATCH]
        payload = {
            "action": "wbgetentities",
            "ids": "|".join(chunk),
            "props": "claims",
            "format": "json",
        }
        try:
            data = _request_json(WIKIDATA_API, payload)
        except RuntimeError as err:
            if "no-such-entity" not in str(err):
                raise
            data = {"entities": {}}
            for qid in chunk:
                try:
                    one = _request_json(WIKIDATA_API, {
                        "action": "wbgetentities",
                        "ids": qid,
                        "props": "claims",
                        "format": "json",
                    })
                    data["entities"].update(one.get("entities") or {})
                except RuntimeError:
                    cache["qid"][qid] = ""
                time.sleep(PAUSE_S)
        entities = data.get("entities") or {}
        if not entities and not all(q in cache["qid"] for q in chunk):
            raise RuntimeError("Wikidata returned no entities")
        for qid in chunk:
            if qid in cache["qid"] and qid not in entities:
                continue
            ent = entities.get(qid) or {}
            cache["qid"][qid] = "" if "missing" in ent else _p18_from_entity(ent)
        time.sleep(PAUSE_S)
        if (i // BATCH) % 25 == 0:
            print(f"  Wikidata P18 {min(i + BATCH, len(missing))}/{len(missing)}", flush=True)


def fetch_commons_ok(filenames: list[str], cache: dict) -> None:
    missing = [f for f in filenames if f not in cache["file"]]
    for i in range(0, len(missing), BATCH):
        chunk = missing[i:i + BATCH]
        titles = "|".join("File:" + name for name in chunk)
        payload = {
            "action": "query",
            "titles": titles,
            "prop": "imageinfo",
            "iiprop": "mime",
            "format": "json",
        }
        data = _request_json(COMMONS_API, payload)
        pages = ((data.get("query") or {}).get("pages") or {})
        found = {}
        normalized = {}
        for item in ((data.get("query") or {}).get("normalized") or []):
            src = str(item.get("from") or "")
            dst = str(item.get("to") or "")
            if src.lower().startswith("file:"):
                src = src[5:]
            if dst.lower().startswith("file:"):
                dst = dst[5:]
            normalized[src.replace("_", " ")] = dst.replace("_", " ")
        for page in pages.values():
            title = str(page.get("title") or "")
            if title.lower().startswith("file:"):
                title = title[5:]
            title = title.replace("_", " ")
            if "missing" in page or "invalid" in page:
                found[title] = ""
                continue
            info = (page.get("imageinfo") or [None])[0] or {}
            mime = str(info.get("mime") or "")
            if mime and not re.match(r"^image/(jpeg|png|webp)$", mime, re.I):
                found[title] = ""
            elif SKIP_FILE.search(title):
                found[title] = ""
            else:
                found[title] = title
        for name in chunk:
            key = normalized.get(name, name)
            cache["file"][name] = found.get(key, found.get(name, ""))
        time.sleep(PAUSE_S)
        if (i // BATCH) % 25 == 0:
            print(f"  Commons files {min(i + BATCH, len(missing))}/{len(missing)}", flush=True)


def fetch_category_file(categories: list[str], cache: dict) -> None:
    missing = [c for c in categories if c not in cache["cat"]]
    for n, cat in enumerate(missing, 1):
        payload = {
            "action": "query",
            "generator": "categorymembers",
            "gcmtitle": cat,
            "gcmtype": "file",
            "gcmlimit": "12",
            "prop": "imageinfo",
            "iiprop": "mime",
            "format": "json",
        }
        data = _request_json(COMMONS_API, payload)
        pages = ((data.get("query") or {}).get("pages") or {})
        pick = ""
        for page in pages.values():
            title = str(page.get("title") or "")
            name = commons_filename(title)
            if not name:
                continue
            info = (page.get("imageinfo") or [None])[0] or {}
            mime = str(info.get("mime") or "")
            if mime and not re.match(r"^image/(jpeg|png|webp)$", mime, re.I):
                continue
            pick = name
            if PHOTO_EXT.search(name) and name.lower().endswith((".jpg", ".jpeg")):
                break
        cache["cat"][cat] = pick
        time.sleep(PAUSE_S)
        if n % 25 == 0 or n == len(missing):
            print(f"  Commons categories {n}/{len(missing)}", flush=True)


def pick_filename(tags: dict, cache: dict) -> str:
    direct = commons_filename(tags.get("image") or "")
    if direct and cache["file"].get(direct, direct):
        return cache["file"].get(direct) or direct
    commons = str(tags.get("wikimedia_commons") or "").strip()
    file_from_tag = commons_filename(commons)
    if file_from_tag and cache["file"].get(file_from_tag, file_from_tag):
        return cache["file"].get(file_from_tag) or file_from_tag
    qid = qid_of(tags.get("wikidata") or "")
    if qid:
        p18 = cache["qid"].get(qid) or ""
        if p18 and cache["file"].get(p18, p18):
            return cache["file"].get(p18) or p18
    cat = category_title(commons)
    if cat:
        picked = cache["cat"].get(cat) or ""
        if picked:
            return picked
    return ""


def resolve_place_photos(conn, cache_path: str | None = None) -> dict:
    """Add tags.photo to sqlite place rows. Returns summary counts."""
    cache_path = cache_path or default_cache_path()
    cache = load_cache(cache_path)
    rows = list(conn.execute(
        """select osm_type, osm_id, category, tags from places
            where category = 'mustsee'
               or json_extract(tags, '$.wikidata') is not null
               or json_extract(tags, '$.wikimedia_commons') is not null
               or json_extract(tags, '$.image') is not null"""
    ))
    qids = set()
    files = set()
    cats = set()
    parsed = []
    for osm_type, osm_id, category, tags_raw in rows:
        tags = json.loads(tags_raw)
        parsed.append((osm_type, osm_id, tags))
        direct = commons_filename(tags.get("image") or "")
        if direct:
            files.add(direct)
        commons = str(tags.get("wikimedia_commons") or "")
        file_from_tag = commons_filename(commons)
        if file_from_tag:
            files.add(file_from_tag)
        cat = category_title(commons)
        if cat:
            cats.add(cat)
        qid = qid_of(tags.get("wikidata") or "")
        if qid:
            qids.add(qid)

    print(
        f"Photo refs: {len(parsed)} candidate rows, {len(qids)} Wikidata IDs, "
        f"{len(files)} tagged files, {len(cats)} Commons categories",
        flush=True,
    )
    t0 = time.time()
    try:
        fetch_wikidata_p18(sorted(qids), cache)
        for qid in qids:
            name = cache["qid"].get(qid) or ""
            if name:
                files.add(name)
        fetch_category_file(sorted(cats), cache)
        for cat in cats:
            name = cache["cat"].get(cat) or ""
            if name:
                files.add(name)
        fetch_commons_ok(sorted(files), cache)
    except Exception as err:
        print(f"Photo lookup stopped early ({err}); keeping any refs already resolved.", flush=True)
    save_cache(cache_path, cache)

    updated = 0
    mustsee_with = 0
    for osm_type, osm_id, tags in parsed:
        name = pick_filename(tags, cache)
        old = tags.get("photo") or ""
        if name:
            tags["photo"] = name
        elif "photo" in tags:
            del tags["photo"]
        if (tags.get("photo") or "") != old or name:
            conn.execute(
                "update places set tags = ? where osm_type = ? and osm_id = ?",
                (json.dumps(tags, separators=(",", ":")), osm_type, osm_id),
            )
        if name:
            updated += 1
            if tags.get("tourism") or tags.get("historic") or tags.get("natural") or tags.get("waterway"):
                mustsee_with += 1
    conn.commit()
    summary = {
        "candidates": len(parsed),
        "with_photo": updated,
        "wikidata_ids": len(qids),
        "seconds": round(time.time() - t0, 1),
        "cache": cache_path,
    }
    print("Photo refs:", json.dumps(summary), flush=True)
    return summary
