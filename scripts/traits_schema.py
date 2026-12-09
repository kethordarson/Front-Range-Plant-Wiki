#!/usr/bin/env python3
"""Schema + checker for researched plant traits (data/traits.json, keyed by plant id).

Rules:
- null means "unknown / not researched" — never a guess.
- Every non-null research field must cite at least one entry in the record's `sources`
  via `fieldSources[<field>]`.
- `notApplicable` lists fields that don't apply (e.g. bloom months for a conifer); those stay null.
- `needsReview` holds free-text notes, each starting with the field name, for the owner to check.

Usage as a script (e.g. to check a research batch before merging):
    python scripts/traits_schema.py research/traits/batch-01.json
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

MONTHS = set(range(1, 13))
FLOWERING = {"showy", "inconspicuous", "none"}
GROWTH_RATES = {"fast", "medium", "slow"}
PLANTING_METHODS = {"transplant-mature", "transplant-seedling", "direct-seed-spring", "direct-seed-fall", "plant-bulb"}
SOIL_TEXTURES = {"sandy", "loamy", "clay", "rocky/gravelly"}
FERTILITY = {"lean", "average", "rich"}
SCOPES = {"species", "genus"}

# Research fields that need a citation when non-null. Notes fields ride along with their parent.
RESEARCH_FIELDS = [
    "nativeRange",
    "habitat",
    "flowering",
    "bloomMonths",
    "grass",
    "fallColor",
    "japaneseBeetle",
    "hostsBirds",
    "beneficialInsects",
    "soilHealth",
    "soilPreferences",
    "plantingMethods",
    "planting",
    "growthRate",
    "firstSeasonBloom",
    "seasonsToEstablish",
]
NOTE_FIELDS = ["fallColorNote", "birdsNote", "insectsNote"]
META_FIELDS = ["researchScope", "researchTaxon", "sources", "fieldSources", "needsReview", "notApplicable", "notes"]
ALLOWED_KEYS = set(RESEARCH_FIELDS) | set(NOTE_FIELDS) | set(META_FIELDS)


def _is_str(v: Any) -> bool:
    return isinstance(v, str) and v.strip() != ""


def _opt_bool(v: Any) -> bool:
    return v is None or isinstance(v, bool)


def _opt_str(v: Any) -> bool:
    return v is None or _is_str(v)


def is_empty(value: Any) -> bool:
    """True when a research value carries no information (null, empty list, or an object of all-nulls)."""
    if value is None:
        return True
    if isinstance(value, (list, str)) and len(value) == 0:
        return True
    if isinstance(value, dict):
        return all(is_empty(v) for v in value.values())
    return False


def check_record(pid: str, rec: Any) -> list[str]:
    """Return a list of human-readable problems with one plant's traits record."""
    errs: list[str] = []

    def err(msg: str) -> None:
        errs.append(f"{pid}: {msg}")

    if not isinstance(rec, dict):
        return [f"{pid}: record must be an object"]

    extra = sorted(set(rec) - ALLOWED_KEYS)
    if extra:
        err(f"unknown keys {extra}")

    if rec.get("researchScope") not in SCOPES:
        err(f"researchScope must be one of {sorted(SCOPES)}")
    if "researchTaxon" in rec and not _opt_str(rec["researchTaxon"]):
        err("researchTaxon must be a non-empty string or null (the taxon researched when the title changed later)")

    # --- field types / enums ---
    if not _opt_str(rec.get("nativeRange")):
        err("nativeRange must be a non-empty string or null")
    hab = rec.get("habitat")
    if hab is not None and not (isinstance(hab, list) and all(_is_str(h) for h in hab)):
        err("habitat must be a list of strings or null")
    if rec.get("flowering") is not None and rec.get("flowering") not in FLOWERING:
        err(f"flowering must be one of {sorted(FLOWERING)} or null")
    bm = rec.get("bloomMonths")
    if bm is not None:
        if not (isinstance(bm, list) and bm and all(isinstance(m, int) and m in MONTHS for m in bm)):
            err("bloomMonths must be a non-empty list of month numbers 1-12, or null")
        elif rec.get("flowering") == "none":
            err("bloomMonths must be null when flowering is 'none'")
    for key in ("grass", "fallColor", "hostsBirds", "beneficialInsects", "firstSeasonBloom"):
        if not _opt_bool(rec.get(key)):
            err(f"{key} must be true, false, or null")
    for key in NOTE_FIELDS + ["soilHealth", "seasonsToEstablish", "notes"]:
        if not _opt_str(rec.get(key)):
            err(f"{key} must be a non-empty string or null")
    jb = rec.get("japaneseBeetle")
    if jb is not None:
        if not (isinstance(jb, dict) and set(jb) <= {"attracts", "resistant"}):
            err("japaneseBeetle must be {attracts, resistant} or null")
        elif not (_opt_bool(jb.get("attracts")) and _opt_bool(jb.get("resistant"))):
            err("japaneseBeetle.attracts/resistant must be true, false, or null")
        elif jb.get("attracts") is True and jb.get("resistant") is True:
            err("japaneseBeetle cannot be both attracts and resistant")
    sp = rec.get("soilPreferences")
    if sp is not None:
        if not (isinstance(sp, dict) and set(sp) <= {"texture", "drainage", "pH", "fertility"}):
            err("soilPreferences must be {texture, drainage, pH, fertility} or null")
        else:
            tex = sp.get("texture")
            if tex is not None and not (isinstance(tex, list) and all(t in SOIL_TEXTURES for t in tex)):
                err(f"soilPreferences.texture must list values from {sorted(SOIL_TEXTURES)}")
            if sp.get("fertility") is not None and sp.get("fertility") not in FERTILITY:
                err(f"soilPreferences.fertility must be one of {sorted(FERTILITY)} or null")
            for k in ("drainage", "pH"):
                if not _opt_str(sp.get(k)):
                    err(f"soilPreferences.{k} must be a non-empty string or null")
    pm = rec.get("plantingMethods")
    if pm is not None:
        if not (isinstance(pm, list) and pm and all(m in PLANTING_METHODS for m in pm) and len(set(pm)) == len(pm)):
            err(f"plantingMethods must be a non-empty list (best first) from {sorted(PLANTING_METHODS)}")
    pl = rec.get("planting")
    if pl is not None:
        if not (isinstance(pl, dict) and set(pl) <= {"depth", "amendment", "watering", "season"}):
            err("planting must be {depth, amendment, watering, season} or null")
        elif not all(_opt_str(pl.get(k)) for k in pl):
            err("planting.* values must be non-empty strings or null")
    if rec.get("growthRate") is not None and rec.get("growthRate") not in GROWTH_RATES:
        err(f"growthRate must be one of {sorted(GROWTH_RATES)} or null")

    # --- sources / citations ---
    sources = rec.get("sources") or []
    src_ids: set[str] = set()
    if not isinstance(sources, list):
        err("sources must be a list")
        sources = []
    for s in sources:
        if not (isinstance(s, dict) and _is_str(s.get("id")) and _is_str(s.get("url")) and _is_str(s.get("title"))):
            err(f"each source needs id, title, url: {s!r}")
            continue
        if not s["url"].startswith(("http://", "https://")):
            err(f"source {s['id']} url must be http(s)")
        if s["id"] in src_ids:
            err(f"duplicate source id {s['id']}")
        src_ids.add(s["id"])
    fs = rec.get("fieldSources") or {}
    if not isinstance(fs, dict):
        err("fieldSources must be an object")
        fs = {}
    for field, refs in fs.items():
        if field not in RESEARCH_FIELDS and field not in NOTE_FIELDS:
            err(f"fieldSources has unknown field {field!r}")
        if not (isinstance(refs, list) and refs and all(r in src_ids for r in refs)):
            err(f"fieldSources[{field!r}] must list existing source ids")
    for field in RESEARCH_FIELDS:
        if not is_empty(rec.get(field)) and field not in fs:
            err(f"{field} has a value but no fieldSources citation")
    # needsReview: free-text explanations, ideally starting with the field name ("bloomMonths: sources disagree…").
    nr = rec.get("needsReview") or []
    if not (isinstance(nr, list) and all(_is_str(x) for x in nr)):
        err("needsReview must be a list of non-empty strings")
    # notApplicable: fields that don't apply to this plant (e.g. firstSeasonBloom for a tree); they must be null.
    na = rec.get("notApplicable") or []
    if not (isinstance(na, list) and all(f in RESEARCH_FIELDS for f in na)):
        err("notApplicable must list research field names")
    else:
        for f in na:
            if not is_empty(rec.get(f)):
                err(f"{f} is listed as notApplicable but has a value")
    return errs


def check_file(data: Any, known_ids: set[str] | None = None) -> list[str]:
    """Check a whole traits mapping {plant id: record}."""
    if not isinstance(data, dict):
        return ["traits file must be an object keyed by plant id"]
    errs: list[str] = []
    for pid, rec in data.items():
        if known_ids is not None and pid not in known_ids:
            errs.append(f"{pid}: not a plant id in data/plants.json")
        errs.extend(check_record(pid, rec))
    return errs


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 1
    root = Path(__file__).resolve().parent.parent
    plants = json.loads((root / "data" / "plants.json").read_text(encoding="utf-8"))["plants"]
    known = {p["id"] for p in plants}
    total = 0
    for path in argv[1:]:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        errs = check_file(data, known)
        total += len(errs)
        print(f"{path}: {len(data)} records, {len(errs)} problems")
        for e in errs[:200]:
            print("  -", e)
    return 0 if total == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
