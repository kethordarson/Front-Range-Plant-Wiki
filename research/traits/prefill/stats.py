"""Coverage counts for prefill.json (prints a summary; writes nothing)."""
import collections
import json
import pathlib
import random
import sys

HERE = pathlib.Path(__file__).resolve().parent
d = json.loads((HERE / "prefill.json").read_text(encoding="utf-8"))

n = len(d)
c = collections.Counter()
lowconf, unresolved, disagree = [], [], []
for pid, r in d.items():
    pf = r["pagesFound"]
    ncomp = pf["components"]
    c["components"] += ncomp
    c["plants_ncsu_any"] += pf["ncsu"] > 0
    c["plants_ncsu_all"] += pf["ncsu"] == ncomp
    c["plants_npin_any"] += pf["npin"] > 0
    c["plants_usda_any"] += pf["usda"] > 0
    c["plants_usda_char"] += pf["usdaCharacteristics"] > 0
    c["comp_ncsu"] += pf["ncsu"]
    c["comp_npin"] += pf["npin"]
    c["comp_usda"] += pf["usda"]
    for t in r["taxonomy"]:
        conf = t.get("confidence")
        good = t.get("matchType") == "EXACT" and (conf or 0) >= 90
        if (conf or 0) < 90 or t.get("matchType") != "EXACT":
            lowconf.append((pid, t["name"], t.get("matchType"), conf, t.get("matched"),
                            (t.get("fallbackMatch") or {}).get("accepted")))
        if not good and not t.get("fallbackMatch"):
            unresolved.append((pid, t["name"], t.get("matchType"), conf, t.get("matched")))
    if r["candidates"]["componentDisagreements"]:
        disagree.append((pid, r["candidates"]["componentDisagreements"]))
    cand = r["candidates"]
    c["grass_true"] += cand["grass"] is True
    c["grass_null"] += cand["grass"] is None
    c["flowering_none"] += cand["flowering"] == "none"
    jb = cand["japaneseBeetle"]
    c["jb_attracts_true"] += jb["attracts"] is True
    c["jb_resistant_true"] += jb["resistant"] is True
    c["jb_any_ref_null"] += (jb["attracts"] is None and bool(jb["refs"]))
    nc = r["ncsu"]
    for x in nc:
        c["ncsu_" + x["taxonMatch"]] += 1
    c["plants_with_problems"] += bool(r["problems"])

print("plants", n)
for k, v in sorted(c.items()):
    print(f"  {k}: {v}")
print(f"GBIF components not EXACT/conf>=90 ({len(lowconf)}):")
for x in lowconf:
    print("  ", x)
print(f"Unresolved names (no good GBIF match, no fallback) ({len(unresolved)}):")
for x in unresolved:
    print("  ", x)
print(f"Multi-component disagreements ({len(disagree)}):")
for x in disagree:
    print("  ", x)
if len(sys.argv) > 1 and sys.argv[1] == "sample":
    random.seed(int(sys.argv[2]) if len(sys.argv) > 2 else 8)
    print("random sample:", random.sample(sorted(d), 10))
