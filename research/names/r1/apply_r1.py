"""Apply R-1 (genus-only entries) decisions from research/names/r1/r1-{A,B,C}.json.

Owner rule (2026-12-08): if a Colorado native or borderline species exists, it takes the title and the
notes say the book listed it at genus level; otherwise keep the genus, modernized by majority vote.

usage: python apply_r1.py <repo> [--dry]

Already applied (2026-12-08). It asserts each row still has its pre-R-1 name, so it will refuse to run again;
kept as the record of exactly what was changed.
"""
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(sys.argv[1])
DRY = "--dry" in sys.argv
R1 = ROOT / "research" / "names" / "r1"
WB = ROOT / "The Undaunted Garden – Plants for Sunny, Dry Gardens.xlsx"
SIZES = ROOT / "data" / "sizes.json"
SPP = ROOT / "data" / "some_spp.json"
OVERRIDES = json.loads((R1 / "orchestrator_overrides.json").read_text(encoding="utf-8"))

decisions = {}
inputs = {}
for g in "ABC":
    decisions.update(json.loads((R1 / f"r1-{g}.json").read_text(encoding="utf-8")))
    for e in json.loads((R1 / f"input-{g}.json").read_text(encoding="utf-8")):
        inputs[e["id"]] = e
assert set(decisions) == set(inputs), set(decisions) ^ set(inputs)

# orchestrator review overrides: id -> {field: value}; "sizes" merges key by key
for pid, ov in OVERRIDES.get("decisions", {}).items():
    d = decisions[pid]
    for k, v in ov.items():
        if k == "sizes":
            d["sizes"] = {**(d.get("sizes") or {}), **v}
        else:
            d[k] = v

sizes = json.loads(SIZES.read_text(encoding="utf-8"))
spp = json.loads(SPP.read_text(encoding="utf-8"))
archive = {}

wb = openpyxl.load_workbook(WB)
ws = wb["Plant list"]
col = {ws.cell(1, c).value: c for c in range(1, ws.max_column + 1)}
C = lambda name: col[name]
seen = set()
log = []
for r in range(2, ws.max_row + 1):
    pid = ws.cell(r, C("ID")).value
    if pid not in decisions:
        continue
    seen.add(pid)
    d, e = decisions[pid], inputs[pid]
    cur_bot = ws.cell(r, C("Botanical name")).value
    assert cur_bot == e["botanical"], (pid, cur_bot, e["botanical"])
    dec = d["decision"]
    new_bot = (d.get("newBotanical") or cur_bot).strip()
    old_row = {name: ws.cell(r, C(name)).value for name in col}
    changed = {}

    def put(name, value):
        if value is not None and ws.cell(r, C(name)).value != value:
            changed[name] = (ws.cell(r, C(name)).value, value)
            ws.cell(r, C(name)).value = value

    put("Botanical name", new_bot)
    if dec == "species":
        old_common = old_row["Common name"]
        new_common = d.get("newCommon")
        if new_common:  # house style is a comma list, not "a (b)"
            new_common = re.sub(r"\s*\(([^)]*)\)", lambda m: ", " + m.group(1), new_common).strip()
        put("Common name", new_common)
        put("Category", d.get("category"))
        put("CO native", d["coNative"])
        put_inv = d.get("invasive")
        ws.cell(r, C("Invasive / aggressive")).value = put_inv
        if old_row["Invasive / aggressive"] != put_inv:
            changed["Invasive / aggressive"] = (old_row["Invasive / aggressive"], put_inv)
        notes = d["proposedStatusNotes"].strip()
        if old_common and new_common:
            hay = (new_common + " " + notes).lower()
            missing = [c.strip() for c in old_common.split(",") if c.strip() and c.strip().lower() not in hay]
            if missing:
                notes = notes.rstrip(".") + ". Book common name: " + ", ".join(missing) + "."
        put("Status notes", notes)
        sz = {k: d["sizes"][k] for k in ("matureHeight", "matureWidth", "heightMinIn", "heightMaxIn",
                                          "widthMinIn", "widthMaxIn") }
        note = d["sizes"].get("sizeNote")
        wn = OVERRIDES.get("widthNotes", {}).get(pid)
        if wn and note and "spread" in note and "No source" in note:
            note = re.sub(r"[.;]?\s*[Nn]o source opened gives (a minimum height or )?a spread\.?", "", note).rstrip(" .;")
            note += f"; spread: {wn}"
        if note:
            sz["sizeNote"] = note
        for k in ("heightMinIn", "heightMaxIn", "widthMinIn", "widthMaxIn"):
            assert isinstance(sz[k], (int, float)), (pid, k, sz[k])
        archive[pid] = {"bookRow": old_row, "sizes": sizes.get(pid), "someSpp": spp.get(pid)}
        sizes[pid] = sz
        spp.pop(pid, None)
    else:
        if d.get("coNative"):
            put("CO native", d["coNative"])
        if d.get("invasive") is not None:
            put("Invasive / aggressive", d["invasive"])
        if d.get("proposedStatusNotes"):
            put("Status notes", d["proposedStatusNotes"].strip())
        if d.get("nativeSpp"):
            spp.setdefault(pid, {})["nativeSpp"] = d["nativeSpp"]
    if changed:
        log.append((pid, dec, changed))

assert seen == set(decisions), set(decisions) - seen
for pid, dec, ch in log:
    print(f"{pid} [{dec}]")
    for k, (a, b) in ch.items():
        print(f"    {k}: {a!r} -> {b!r}")
print(len(log), "rows changed;", sum(1 for d in decisions.values() if d["decision"] == "species"), "retitled")
if not DRY:
    wb.save(WB)
    SIZES.write_text(json.dumps(sizes, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    SPP.write_text(json.dumps(spp, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    (R1 / "genus_archive.json").write_text(json.dumps(archive, indent=1, ensure_ascii=False, default=str) + "\n",
                                          encoding="utf-8", newline="\n")
    print("written")
