#!/usr/bin/env python3
"""Pre-resolve free photos for data/ohv-parks.json (repeatable enrichment step).

For each OHV park, tries, in order:
  1. OSM/BLM "image" tag when it is a direct https image URL (e.g. BLM Flickr public-domain photos)
  2. OSM "wikimedia_commons" tag (File: or Category:)
  3. OSM "wikipedia" tag -> page image of the linked article
  4. OSM "wikidata" tag -> P18 image, else the English Wikipedia sitelink page image
  5. Exact, unambiguous English Wikipedia title match on the park name (optionally with a
     trailing parenthetical removed), requiring the article coordinates to be near the park
  6. A Wikimedia Commons category whose name matches the park name (only for distinctive,
     multi-word names), preferring files whose names mention the park

Wikipedia matches are rejected when the page is a disambiguation, when a redirect lands on an
unrelated article (e.g. "Sand Flats Recreation Area" -> "Sandstone"), or when the article is
far from the park coordinates. Document scans, maps, logos, PDFs, SVGs and similar files are
skipped. Resolved photos are stored on the park as:
  photoUrl        direct https thumbnail URL on Wikimedia / BLM Flickr
  photoCredit     short attribution line (author + license when known)
  photoCreditUrl  page describing the file / source (for attribution links)
  photoSource     which rule resolved it

Existing parks are never added or removed. Parks that no longer resolve lose stale photo
fields only when --keep-stale is not given. Network lookups are cached in
tools/.ohv-photo-cache.json (git-ignored optional) to make reruns fast.

Usage:
  python3 tools/enrich-ohv-photos.py            # enrich data/ohv-parks.json in place
  python3 tools/enrich-ohv-photos.py --dry-run  # report only
"""
import argparse
import html
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "ohv-parks.json")
CACHE = os.path.join(ROOT, "tools", ".ohv-photo-cache.json")
UA = "tk-adventures-ohv-photo-enrich/1.0 (https://github.com/thannah05/tk-adventures)"
THUMB_W = 960
PHOTO_KEYS = ("photoUrl", "photoCredit", "photoCreditUrl", "photoSource")

_cache = {}
_dirty = False


def load_cache():
    global _cache
    try:
        with open(CACHE, encoding="utf-8") as f:
            _cache = json.load(f)
    except Exception:
        _cache = {}


def save_cache():
    if _dirty:
        with open(CACHE, "w", encoding="utf-8") as f:
            json.dump(_cache, f, ensure_ascii=False)


def get_json(url, tries=4):
    global _dirty
    if url in _cache:
        return _cache[url]
    delay = 1.5
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.loads(r.read().decode("utf-8"))
            _cache[url] = data
            _dirty = True
            time.sleep(0.15)
            return data
        except urllib.error.HTTPError as e:
            if e.code == 404:
                _cache[url] = None
                _dirty = True
                return None
            time.sleep(delay)
            delay *= 2
        except Exception:
            time.sleep(delay)
            delay *= 2
    return None


def head_is_image(url):
    key = "HEAD " + url
    if key in _cache:
        return _cache[key]
    global _dirty
    ok = False
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=20) as r:
            ok = r.status == 200 and (r.headers.get("content-type") or "").lower().startswith("image/")
    except Exception:
        ok = False
    _cache[key] = ok
    _dirty = True
    return ok


def strip_html(s):
    s = re.sub(r"<[^>]+>", "", html.unescape(str(s or "")))
    return re.sub(r"\s+", " ", s).strip()


def clean_url(u):
    u = str(u or "")
    return u.split("?")[0] if "utm_" in u else u


BAD_FILE = re.compile(
    r"(plan|decision record|\bmap\b|maps|logo|diagram|signage|\bsigns?\b|marker|seal|flag|coat of arms|"
    r"chart|document|\.pdf|\.svg|\.tif|\.tiff|\.png|\.gif|poster|brochure|\.djvu|panorama key|locator|"
    r"geograph\.org\.uk|bucket list|guide loc|lccn|tadpole|lichen|\bmoss|fungus|mushroom|portrait|power plant|"
    r"painting|engraving|drawing|postcard|stamp)",
    re.I,
)


def is_photo_file(title, mime):
    if mime and not re.match(r"^image/(jpeg|png|webp)$", mime, re.I):
        return False
    if not mime and not re.search(r"\.(jpe?g|png|webp)$", title or "", re.I):
        return False
    return not BAD_FILE.search(title or "")


def commons_file_page(title):
    t = title if title.lower().startswith("file:") else "File:" + title
    return "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(t.replace(" ", "_"), safe=":/,_()-.%")


def credit_from_meta(info, fallback):
    em = info.get("extmetadata") or {}
    artist = strip_html((em.get("Artist") or {}).get("value", ""))
    lic = strip_html((em.get("LicenseShortName") or {}).get("value", ""))
    if len(artist) > 60:
        artist = artist[:57].rstrip() + "..."
    parts = [p for p in (artist, lic) if p]
    if parts:
        return " / ".join(parts) + " via Wikimedia Commons"
    return fallback


def commons_files(titles):
    """Return list of (title, info) for given File: titles."""
    titles = [t if t.lower().startswith("file:") else "File:" + t for t in titles if t]
    if not titles:
        return []
    u = ("https://commons.wikimedia.org/w/api.php?action=query&titles=" +
         urllib.parse.quote("|".join(titles[:20])) +
         "&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=%d&format=json" % THUMB_W)
    j = get_json(u) or {}
    out = []
    pages = (j.get("query") or {}).get("pages") or {}
    for k in sorted(pages, key=lambda x: int(x) if x.lstrip("-").isdigit() else 0):
        p = pages[k]
        if "missing" in p:
            continue
        ii = (p.get("imageinfo") or [None])[0]
        if ii:
            out.append((p.get("title", ""), ii))
    return out


def photo_from_commons(title, source):
    for t, ii in commons_files([title]):
        if is_photo_file(t, ii.get("mime")) and (ii.get("thumburl") or ii.get("url")):
            return {
                "photoUrl": clean_url(ii.get("thumburl") or ii.get("url")),
                "photoCredit": credit_from_meta(ii, "Photo via Wikimedia Commons"),
                "photoCreditUrl": commons_file_page(t),
                "photoSource": source,
            }
    return None


STOP = set("""the and for of at in on a an area areas park parks recreation recreational ohv orv
off-highway off offroad off-road vehicle vehicles trail trails trailhead staging state blm usfs
national forest site open riding motorized use management zone system complex svra highway
north south east west nw ne sw se n s e w 1 2 3 4""".split())


def tokens(s):
    s = re.sub(r"\([^)]*\)", " ", str(s or "").lower())
    return [w for w in re.findall(r"[a-z0-9]+", s) if len(w) >= 3 and w not in STOP]


def overlap(a, b):
    ta, tb = set(tokens(a)), set(tokens(b))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / float(min(len(ta), len(tb)))


def hav_km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371.0 * math.asin(min(1, math.sqrt(x)))


def norm_title(s):
    s = str(s or "").lower().replace("_", " ")
    s = s.replace("&", "and")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def wiki_pages(titles):
    """Batch query enwiki: returns {requested_title: page_info}."""
    res = {}
    titles = list(dict.fromkeys(t for t in titles if t))
    for i in range(0, len(titles), 40):
        chunk = titles[i:i + 40]
        u = ("https://en.wikipedia.org/w/api.php?action=query&redirects=1&titles=" +
             urllib.parse.quote("|".join(chunk)) +
             "&prop=pageprops|coordinates|pageimages|description&piprop=thumbnail|name&pithumbsize=%d&format=json" % THUMB_W)
        j = get_json(u) or {}
        q = j.get("query") or {}
        norm = {n["from"]: n["to"] for n in q.get("normalized", [])}
        redir = {r["from"]: r for r in q.get("redirects", [])}
        by_title = {p.get("title"): p for p in (q.get("pages") or {}).values()}
        for t in chunk:
            t1 = norm.get(t, t)
            rd = redir.get(t1)
            final = rd["to"] if rd else t1
            page = by_title.get(final)
            res[t] = {"page": page, "redirected": bool(rd), "fragment": (rd or {}).get("tofragment", "")}
    return res


def photo_from_wiki(info, park, source, tagged):
    page = info.get("page")
    if not page or "missing" in page:
        return None
    if "disambiguation" in (page.get("pageprops") or {}):
        return None
    img_name = page.get("pageimage") or ""
    thumb = (page.get("thumbnail") or {}).get("source")
    if not img_name or not thumb or not is_photo_file(img_name, None):
        return None

    title = page.get("title", "")
    coords = (page.get("coordinates") or [None])[0]
    dist = hav_km(park["lat"], park["lon"], coords["lat"], coords["lon"]) if coords else None
    name = park["name"]
    name_core = re.sub(r"\s*\([^)]*\)\s*", " ", name).strip()

    desc = str(page.get("description") or "").lower()
    if GENERIC_DESC.search(desc):
        return None
    if info.get("redirected"):
        # A redirect must land on a closely related article near the park.
        tn, nn = norm_title(title), norm_title(name_core)
        lead = tn.split(",")[0].strip()
        related = (tn in (norm_title(name), nn) or nn.startswith(tn + " ") or tn.startswith(nn + " ")
                   or (tagged and len(lead) >= 6 and nn.startswith(lead + " ")))
        if not related:
            return None
        if dist is None or dist > 15:
            return None
        # Reject redirects onto a town/settlement article unless the photo itself shows the park.
        img_words = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", img_name.replace("_", " "))
        if SETTLEMENT_DESC.search(desc) and overlap(name, img_words) < 0.99:
            return None
    else:
        if not tagged:
            # Exact-title search: require the title to equal the park name (or its core).
            if norm_title(title) not in (norm_title(name), norm_title(name_core)):
                return None
        if dist is None:
            # Without coordinates only accept clearly specific, multi-word place names.
            if len(tokens(name)) < 2:
                return None
        elif dist > (30 if tagged else 25):
            return None

    # Prefer Commons metadata for attribution
    got = photo_from_commons(img_name, source)
    if got:
        return got
    return {
        "photoUrl": clean_url(thumb),
        "photoCredit": "Photo via Wikipedia",
        "photoCreditUrl": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_")),
        "photoSource": source,
    }


def wikidata_lookup(qids):
    out = {}
    qids = list(dict.fromkeys(q for q in qids if re.match(r"^Q\d+$", q or "")))
    for i in range(0, len(qids), 40):
        chunk = qids[i:i + 40]
        u = ("https://www.wikidata.org/w/api.php?action=wbgetentities&ids=" + "|".join(chunk) +
             "&props=sitelinks|claims&sitefilter=enwiki&format=json")
        j = get_json(u) or {}
        for q, e in (j.get("entities") or {}).items():
            p18 = None
            for c in (e.get("claims") or {}).get("P18", []):
                v = ((c.get("mainsnak") or {}).get("datavalue") or {}).get("value")
                if v:
                    p18 = v
                    break
            out[q] = {"p18": p18, "enwiki": ((e.get("sitelinks") or {}).get("enwiki") or {}).get("title")}
    return out


def commons_category(cat, park, source, require_verification=False):
    """Pick a photo from a Commons category. When require_verification is set (name-based
    matching), the category or its files must be geotagged near the park, or (if nothing is
    geotagged) file descriptions/categories must mention the park's state and no other."""
    cat = cat if cat.lower().startswith("category:") else "Category:" + cat
    u = ("https://commons.wikimedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=" +
         urllib.parse.quote(cat) + "&gcmtype=file&gcmlimit=50&prop=imageinfo|coordinates|categories"
         "&iiprop=url|mime|extmetadata&cllimit=max&iiurlwidth=%d&format=json" % THUMB_W)
    j = get_json(u) or {}
    pages = list(((j.get("query") or {}).get("pages") or {}).values())
    if not pages:
        return None
    cat_dist = None
    if require_verification:
        cj = get_json("https://commons.wikimedia.org/w/api.php?action=query&titles=" +
                     urllib.parse.quote(cat) + "&prop=coordinates&format=json") or {}
        for cp in ((cj.get("query") or {}).get("pages") or {}).values():
            for c in (cp.get("coordinates") or [])[:1]:
                cat_dist = hav_km(park["lat"], park["lon"], c["lat"], c["lon"])

    state_name = STATE_NAMES.get(park.get("state", ""), "")
    other_states = [v for k, v in STATE_NAMES.items() if k != park.get("state")]
    cands = []
    any_geo = cat_dist is not None
    near_geo = cat_dist is not None and cat_dist <= 45
    for p in pages:
        ii = (p.get("imageinfo") or [None])[0]
        title = p.get("title", "")
        if not ii or not is_photo_file(title, ii.get("mime")):
            continue
        fdist = None
        for c in (p.get("coordinates") or [])[:1]:
            fdist = hav_km(park["lat"], park["lon"], c["lat"], c["lon"])
        if fdist is not None:
            any_geo = True
            if fdist <= 25:
                near_geo = True
        em = ii.get("extmetadata") or {}
        text = " ".join([
            title,
            strip_html((em.get("ImageDescription") or {}).get("value", "")),
            " ".join(c.get("title", "") for c in p.get("categories") or []),
        ])
        score = overlap(park["name"], title.replace("_", " "))
        cands.append({"score": score, "title": title, "ii": ii, "fdist": fdist, "text": text})
    if not cands:
        return None

    if require_verification:
        if any_geo:
            if not near_geo:
                return None
            # Prefer geotagged-near files, then files whose names mention the park
            cands = [c for c in cands if c["fdist"] is None or c["fdist"] <= 25]
        else:
            if not state_name:
                return None
            ok = []
            for c in cands:
                t = c["text"]
                mentions_state = re.search(r"\b" + re.escape(state_name) + r"\b", t) is not None
                mentions_other = any(re.search(r"\b" + re.escape(o) + r"\b", t) for o in other_states)
                if mentions_state and not mentions_other:
                    ok.append(c)
            if not ok:
                return None
            cands = ok
        if overlap(park["name"], cat.replace("Category:", "")) < 0.6:
            return None
    else:
        if overlap(park["name"], cat.replace("Category:", "")) < 0.6 and max(c["score"] for c in cands) < 0.5:
            return None
    if not cands:
        return None
    cands.sort(key=lambda c: (-(1 if c["fdist"] is not None and c["fdist"] <= 25 else 0), -c["score"], c["title"]))
    best = cands[0]
    ii = best["ii"]
    return {
        "photoUrl": clean_url(ii.get("thumburl") or ii.get("url")),
        "photoCredit": credit_from_meta(ii, "Photo via Wikimedia Commons"),
        "photoCreditUrl": commons_file_page(best["title"]),
        "photoSource": source,
    }


def commons_search_category(park):
    """Find a Commons category for parks whose names carry generic suffixes, e.g.
    'Dumont Dunes Off-Highway Vehicle (OHV) Recreation Area' -> Category:Dumont Dunes.
    Accepted only when the category name equals the park's distinctive core name and the
    category verifies geographically or by state."""
    core_tokens = tokens(park["name"])
    if len(core_tokens) < 2:
        return None
    core = " ".join(core_tokens)
    j = get_json("https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=14&srsearch=" +
                 urllib.parse.quote(core) + "&srlimit=8&format=json") or {}
    for hit in (j.get("query") or {}).get("search", []):
        ctitle = hit.get("title", "")
        cname = ctitle.replace("Category:", "")
        if sorted(tokens(cname)) != sorted(core_tokens):
            continue
        got = commons_category(ctitle, park, "commons-category-search", require_verification=True)
        if got:
            return got
    return None


def category_exists_by_name(park):
    name = re.sub(r"\s*\([^)]*\)\s*", " ", park["name"]).strip()
    if len(tokens(name)) < 2 or len(name) < 10:
        return None
    return commons_category(name, park, "commons-category-name", require_verification=True)


GENERIC_DESC = re.compile(
    r"(type of|genre|sport|racing held|concept|activity|motorcycling discipline|form of|kind of|style of)", re.I)
SETTLEMENT_DESC = re.compile(
    r"\b(city|town|census-designated|village|community|unincorporated|county seat|neighbou?rhood)\b", re.I)

STATE_NAMES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California",
    "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia",
    "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois",
    "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana",
    "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
    "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
    "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon",
    "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota",
    "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia",
    "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
}


def split_wiki_tag(v):
    v = str(v or "").strip()
    m = re.match(r"^([a-z]{2,3}):(.+)$", v)
    if m and m.group(1).lower() != "en":
        return None
    return (m.group(2) if m else v).strip() or None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--keep-stale", action="store_true")
    ap.add_argument("--name-search", action="store_true", help="also try exact Wikipedia/Commons name matches for untagged parks (slower)")
    args = ap.parse_args()

    load_cache()
    with open(DATA, encoding="utf-8") as f:
        data = json.load(f)
    parks = data["parks"]
    before = len(parks)

    # Batch lookups
    wiki_titles = []
    for p in parks:
        t = split_wiki_tag(p.get("wikipedia"))
        if t:
            wiki_titles.append(t)
        if args.name_search:
            wiki_titles.append(p["name"])
            core = re.sub(r"\s*\([^)]*\)\s*", " ", p["name"]).strip()
            if core and core != p["name"]:
                wiki_titles.append(core)
    wiki = wiki_pages(wiki_titles)
    wd = wikidata_lookup([str(p.get("wikidata", "")).strip().upper() for p in parks])
    wd_titles = [v["enwiki"] for v in wd.values() if v.get("enwiki")]
    wiki.update({k: v for k, v in wiki_pages(wd_titles).items() if k not in wiki})

    stats = {}
    resolved = []
    for p in parks:
        got = None

        img = str(p.get("image") or "").strip()
        if not got and re.match(r"^https://", img, re.I) and re.search(r"\.(jpe?g|png|webp)$", img.split("?")[0], re.I):
            if head_is_image(img):
                host = urllib.parse.urlparse(img).hostname or ""
                credit = "Photo via Bureau of Land Management (Flickr)" if "flickr" in host else "Photo via OpenStreetMap image tag"
                got = {"photoUrl": img, "photoCredit": credit,
                       "photoCreditUrl": "https://www.flickr.com/photos/mypubliclands/" if "flickr" in host else "",
                       "photoSource": "image-tag"}

        wc = str(p.get("wikimedia_commons") or "").strip()
        if not got and wc:
            if wc.lower().startswith("category:"):
                got = commons_category(wc, p, "wikimedia_commons-tag")
            else:
                got = photo_from_commons(wc, "wikimedia_commons-tag")

        wt = split_wiki_tag(p.get("wikipedia"))
        if not got and wt and wt in wiki:
            got = photo_from_wiki(wiki[wt], p, "wikipedia-tag", True)

        q = str(p.get("wikidata") or "").strip().upper()
        if not got and q in wd:
            if wd[q].get("p18"):
                got = photo_from_commons(wd[q]["p18"], "wikidata-p18")
            if not got and wd[q].get("enwiki") and wd[q]["enwiki"] in wiki:
                got = photo_from_wiki(wiki[wd[q]["enwiki"]], p, "wikidata-enwiki", True)

        tagged_any = any(p.get(k) for k in ("wikipedia", "wikidata", "wikimedia_commons"))
        if not got and tagged_any:
            core_name = re.sub(r"\s*\([^)]*\)\s*", " ", p["name"]).strip()
            if len(tokens(core_name)) >= 2:
                got = commons_category(core_name, p, "tagged-commons-category-name", require_verification=True)

        if not got and args.name_search:
            for t in (p["name"], re.sub(r"\s*\([^)]*\)\s*", " ", p["name"]).strip()):
                if t in wiki:
                    got = photo_from_wiki(wiki[t], p, "wikipedia-exact-name", False)
                if got:
                    break
            if not got:
                got = category_exists_by_name(p)
            if not got:
                got = commons_search_category(p)

        if got:
            for k in PHOTO_KEYS:
                if got.get(k):
                    p[k] = got[k]
                elif k in p:
                    del p[k]
            stats[got["photoSource"]] = stats.get(got["photoSource"], 0) + 1
            resolved.append((p["id"], p["name"], p["state"], got["photoSource"], got["photoUrl"]))
        elif not args.keep_stale:
            for k in PHOTO_KEYS:
                p.pop(k, None)

    assert len(parks) == before
    data["count"] = len(parks)
    print("Parks: %d; with pre-resolved free photos: %d" % (len(parks), len(resolved)))
    print("By rule:", json.dumps(stats, sort_keys=True))
    for r in resolved:
        print("  ", " | ".join(r))

    if not args.dry_run:
        with open(DATA, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
        print("Wrote", DATA)
    save_cache()


if __name__ == "__main__":
    sys.exit(main())
