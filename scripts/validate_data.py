#!/usr/bin/env python3
"""Validate data/plants.json schema invariants, WebP media integrity, and manifest hashes."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from sync_images import cmd_verify  # noqa: E402
from traits_schema import check_record  # noqa: E402

ROOT = SCRIPTS_DIR.parent
PLANTS_JSON = ROOT / "data" / "plants.json"
IMAGES_DIR = ROOT / "images"


def check_webp(rel_path: str) -> None:
    if not rel_path.endswith(".webp"):
        raise AssertionError(f"Expected .webp path, got {rel_path!r}")
    p = ROOT / rel_path
    if not p.exists():
        raise AssertionError(f"Missing image file: {rel_path}")
    with Image.open(p) as im:
        im.verify()
    with Image.open(p) as im2:
        im2.load()


def main() -> int:
    payload = json.loads(PLANTS_JSON.read_text(encoding="utf-8"))
    plants = payload.get("plants", [])
    meta = payload.get("meta", {})

    assert plants, "No plants found in plants.json"
    assert meta.get("total") == len(plants), f"meta.total ({meta.get('total')}) != number of plants ({len(plants)})"

    ids = [p["id"] for p in plants]
    legacy_ids = [p["legacyId"] for p in plants if p.get("legacyId") is not None]
    assert all(isinstance(i, str) and i for i in ids), "All plant IDs must be non-empty strings"
    assert len(set(ids)) == len(ids), "Duplicate slug IDs found"
    assert len(set(legacy_ids)) == len(legacy_ids), "Duplicate legacyIds found"

    # Redirects (old id or its numeric legacyId -> current id): sources must be gone, targets live.
    redirects = meta.get("redirects", {})
    live = set(ids)
    live_legacy = {str(i) for i in legacy_ids}
    for src, target in redirects.items():
        assert src not in live and src not in live_legacy, f"Redirect source {src!r} is still a live plant id"
        assert target in live, f"Redirect {src!r} -> {target!r}: target is not a live plant id"

    gilia = [p for p in plants if p["id"] == "gilia-ipomopsis"]
    # R-1 retitled the book's genus entry "Gilia/Ipomopsis" to its Colorado native species.
    assert len(gilia) == 1 and gilia[0]["botanical"] == "Ipomopsis aggregata" and gilia[0]["isGenusOnly"] is False, \
        "gilia-ipomopsis must be the species Ipomopsis aggregata (isGenusOnly=False)"
    assert all(p["isGenusOnly"] == (len(p["botanical"].split()) == 1) for p in plants), \
        "isGenusOnly must match one-word botanical names"

    trait_errors = [e for p in plants if p.get("traits") is not None for e in check_record(p["id"], p["traits"])]
    assert not trait_errors, "Trait problems:\n  " + "\n  ".join(trait_errors[:50])
    with_traits = sum(1 for p in plants if p.get("traits") is not None)

    referenced_paths: set[str] = set()
    total_gallery_items = 0
    with_source_url = 0
    with_attribution = 0

    for p in plants:
        assert p.get("botanical") and p.get("category") and p.get("coNative") and p.get("source")
        assert p["heightMinIn"] is not None and p["heightMaxIn"] is not None
        assert p["widthMinIn"] is not None and p["widthMaxIn"] is not None
        assert p["heightMinIn"] <= p["heightMaxIn"], f"Inverted height for {p['id']}"
        assert p["widthMinIn"] <= p["widthMaxIn"], f"Inverted width for {p['id']}"

        if p["coNative"] == "Some spp.":
            assert p.get("nativeSpp") or p.get("nonNativeSpp"), f"Missing Some spp. split for {p['id']}"

        assert p.get("photo"), f"Missing photo for {p['id']}"
        assert p.get("thumb"), f"Missing thumb for {p['id']}"
        referenced_paths.add(p["photo"])
        referenced_paths.add(p["thumb"])

        gal = p.get("gallery") or []
        assert len(gal) >= 3, f"Expected >= 3 gallery photos for {p['id']}, got {len(gal)}"
        for it in gal:
            total_gallery_items += 1
            referenced_paths.add(it["path"])
            if it.get("sourceUrl"):
                with_source_url += 1
            if it.get("attribution"):
                with_attribution += 1

    for rel in sorted(referenced_paths):
        check_webp(rel)

    disk_files = {
        p.relative_to(ROOT).as_posix()
        for p in IMAGES_DIR.rglob("*")
        if p.is_file() and p.name != ".DS_Store" and not p.name.startswith("._")
    }
    orphans = sorted(disk_files - referenced_paths)
    assert not orphans, f"Orphaned image files found: {orphans[:10]}"

    verify_rc = cmd_verify()
    assert verify_rc == 0, "image_manifest.json verification failed"

    total_mb = sum((ROOT / r).stat().st_size for r in referenced_paths) / 1e6
    print(f"Researched traits: {with_traits}/{len(plants)} plants")
    print(f"Validated {len(plants)} plants, {len(referenced_paths)} WebP files ({total_mb:.1f} MB), 0 orphans.")
    print(
        f"Gallery metadata: {total_gallery_items} items, "
        f"sourceUrl={with_source_url}/{total_gallery_items}, "
        f"attribution={with_attribution}/{total_gallery_items}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
