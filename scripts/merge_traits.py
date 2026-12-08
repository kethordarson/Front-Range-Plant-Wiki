#!/usr/bin/env python3
"""Merge researched trait batches into data/traits.json and export the owner's review sheet.

Inputs (all optional, merged in this order; a plant may appear in only one file):
  research/traits/pilot.json
  research/traits/batches/batch-NN.json   (only batches plan.json marks "merged"; part files ignored)

Outputs:
  data/traits.json                  keyed by plant id, in plants.json order
  research/traits/review_sheet.csv  one row per needsReview note (plant, field, note)

Every record is checked with scripts/traits_schema.py; nothing is written if any check fails.
Run `python scripts/build_data.py` afterwards to rebuild plants.json.
"""

from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from traits_schema import RESEARCH_FIELDS, check_file, is_empty  # noqa: E402

ROOT = SCRIPTS_DIR.parent
PLANTS_JSON = ROOT / "data" / "plants.json"
TRAITS_JSON = ROOT / "data" / "traits.json"
RESEARCH_DIR = ROOT / "research" / "traits"
REVIEW_CSV = RESEARCH_DIR / "review_sheet.csv"


def input_files() -> list[Path]:
    files = []
    pilot = RESEARCH_DIR / "pilot.json"
    if pilot.exists():
        files.append(pilot)
    # Only batches that research/traits/batches/plan.json marks "merged" (i.e. reviewed by the
    # orchestrator). Research agents write batch-NN.json incrementally, so a file existing on disk
    # doesn't mean the batch is finished. Part files (batch-NN.partB.json) are never merged.
    plan_path = RESEARCH_DIR / "batches" / "plan.json"
    merged = set()
    if plan_path.exists():
        plan = json.loads(plan_path.read_text(encoding="utf-8"))
        merged = {b["batch"] for b in plan.get("batches", []) if b.get("status") == "merged"}
    for f in sorted((RESEARCH_DIR / "batches").glob("batch-*.json")):
        if re.fullmatch(r"batch-\d+\.json", f.name) and f.stem in merged:
            files.append(f)
    return files


def review_field(note: str) -> str:
    """Best-effort field name for a review note ("bloomMonths: ..." -> "bloomMonths")."""
    head = note.split(":", 1)[0].split()[0].split(".")[0].split("=")[0] if note.strip() else ""
    return head if head in RESEARCH_FIELDS else ""


def main() -> int:
    plants = json.loads(PLANTS_JSON.read_text(encoding="utf-8"))["plants"]
    known = {p["id"]: p for p in plants}
    merged: dict[str, dict] = {}
    origin: dict[str, str] = {}
    problems: list[str] = []

    for path in input_files():
        data = json.loads(path.read_text(encoding="utf-8"))
        errs = check_file(data, set(known))
        problems.extend(f"{path.name}: {e}" for e in errs)
        for pid, rec in data.items():
            if pid in merged:
                problems.append(f"{path.name}: {pid} already provided by {origin[pid]}")
                continue
            merged[pid] = rec
            origin[pid] = path.name

    if problems:
        print(f"NOT written: {len(problems)} problems")
        for p in problems[:100]:
            print("  -", p)
        return 2

    ordered = {p["id"]: merged[p["id"]] for p in plants if p["id"] in merged}
    TRAITS_JSON.write_text(json.dumps(ordered, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    rows = []
    for pid, rec in ordered.items():
        for note in rec.get("needsReview") or []:
            rows.append({"id": pid, "botanical": known[pid]["botanical"], "field": review_field(note),
                         "note": note, "file": origin[pid]})
    RESEARCH_DIR.mkdir(parents=True, exist_ok=True)
    with REVIEW_CSV.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["id", "botanical", "field", "note", "file"])
        w.writeheader()
        w.writerows(rows)

    filled = {f: sum(1 for r in ordered.values() if not is_empty(r.get(f))) for f in RESEARCH_FIELDS}
    print(f"Wrote {TRAITS_JSON.relative_to(ROOT)}: {len(ordered)}/{len(plants)} plants from {len(input_files())} files")
    print(f"Wrote {REVIEW_CSV.relative_to(ROOT)}: {len(rows)} review notes")
    print("Filled per field:", ", ".join(f"{k}={v}" for k, v in filled.items()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
