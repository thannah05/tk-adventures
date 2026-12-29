#!/usr/bin/env python3
"""Write docs/repair-logos-missing.csv and docs/repair-logos-report.md."""
from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "data" / "repair-logos.json"
LOGO_DIR = ROOT / "assets" / "repair-logos"
WORK = Path("/tmp/repair-independent-work/shops.json")
CSV_PATH = ROOT / "docs" / "repair-logos-missing.csv"
MD_PATH = ROOT / "docs" / "repair-logos-report.md"


def main():
    man = json.loads(MANIFEST.read_text(encoding="utf-8"))
    work = json.loads(WORK.read_text(encoding="utf-8")) if WORK.exists() else {}
    missing = work.get("missing") or {}
    found = work.get("found") or {}
    remaining = work.get("parks_remaining") or []

    rows = sorted(missing.values(), key=lambda r: (
        str(r.get("state") or ""), str(r.get("city") or ""), str(r.get("name") or "")
    ))
    CSV_PATH.parent.mkdir(parents=True, exist_ok=True)
    with CSV_PATH.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=[
            "name", "city", "state", "osm_id", "lat", "lon", "phone", "website",
            "nearest_park", "distance_mi", "notes",
        ])
        w.writeheader()
        for row in rows:
            w.writerow({k: row.get(k, "") for k in w.fieldnames})

    files = list(LOGO_DIR.glob("*.webp"))
    brand_files = [p for p in files if not p.name.startswith("osm-")]
    osm_files = [p for p in files if p.name.startswith("osm-")]
    total_bytes = sum(p.stat().st_size for p in files)
    brands = sorted({(rec or {}).get("brand") for rec in (man.get("byWikidata") or {}).values() if rec})

    lines = [
        "# Repair shop and dealership logos",
        "",
        "Curated logos for car and powersports dealerships, tire/parts chains, and repair chains that appear in the Points of Interest overlay. Independent shops near OHV parks were checked for an official logo on the shop's own website. Places match by OSM id, then `brand:wikidata`, then `brand`, then normalized name, then name keywords. Shops without a match keep the wrench icon. Map markers stay on the wrench.",
        "",
        "The independent pass queried Overpass for repair shops and dealerships within about 10 miles of OHV parks, Texas parks first, then other states, and stopped at 180 parks so the pass could finish. Remaining parks are listed below. Candidate website marks were visually checked; generic theme icons and 32px favicons that were unreadable on the badge were left off and recorded as missing.",
        "",
        "## Counts",
        "",
        f"- Brand logos: **{len(brand_files)}**",
        f"- Independent shops checked: **{len(found) + len(missing)}**",
        f"- Independent logos found: **{len(found)}**",
        f"- Independent logos missing: **{len(missing)}**",
        f"- Brand-matched shops skipped in the independent pass: **{work.get('brand_matched', 0)}**",
        f"- OHV parks queried: **{work.get('parks_queried', 0)}**",
        f"- OHV parks remaining (pass cap): **{len(remaining)}**",
        f"- Logo files: `assets/repair-logos/` ({total_bytes} bytes)",
        f"- Manifest: `data/repair-logos.json`",
        f"- Missing CSV: `docs/repair-logos-missing.csv`",
        "",
        "Logos come from Wikidata P154 / Wikimedia Commons, the brand's official site, or the independent shop's own website. Stock images, Facebook avatars, and guessed marks were not used.",
        "",
        "## Brands covered",
        "",
    ]
    for name in brands:
        lines.append(f"- {name}")
    lines += ["", "## Independent logos found", ""]
    if found:
        lines.append("| Name | OSM id | Nearest park | Source |")
        lines.append("| --- | --- | --- | --- |")
        for rec in sorted(found.values(), key=lambda r: str(r.get("name") or "")):
            lines.append(
                f"| {rec.get('name','')} | {rec.get('osm_id','')} | {rec.get('nearest_park','')} | {rec.get('source','')} |"
            )
    else:
        lines.append("No independent shop logos were verified in this pass.")
    if remaining:
        lines += ["", "## Parks not queried", ""]
        lines.append("The independent-shop pass queried 180 parks (all Texas parks, then other states) and stopped at that cap. Remaining parks:")
        lines.append("")
        for p in remaining:
            lines.append(f"- {p.get('name','')} ({p.get('state','')})")
    lines += [
        "",
        f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}.",
        "",
    ]
    MD_PATH.write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps({
        "csv_rows": len(rows),
        "found": len(found),
        "missing": len(missing),
        "brand_files": len(brand_files),
        "osm_files": len(osm_files),
        "bytes": total_bytes,
        "remaining_parks": len(remaining),
    }))


if __name__ == "__main__":
    main()
