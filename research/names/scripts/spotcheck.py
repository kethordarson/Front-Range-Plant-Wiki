"""Self-check: re-verify every 'rename' through read paths independent of the main lookup.

POWO: powo.science.kew.org pages sit behind a bot-verification wall (HTTP 403 to scripts and to
the agent's browser), so the POWO data is re-read in two other ways:
  (a) the accepted taxon's own record + synonym list in ChecklistBank dataset 2000 (the POWO/WCVP
      export), i.e. /dataset/2000/taxon/{id} and /taxon/{id}/synonyms, not the name-matching API;
  (b) an independent WCVP release, ChecklistBank dataset 2232 (WCVP v16, June 2026), name match.
USDA: live PlantSearch/PlantProfile calls (fresh, bypassing cache) when the service is up;
      otherwise marked 'unavailable' and the cached first-run answer is reported.
Output: research/names/spotcheck.json
"""
import json, re, pathlib, time, sys
import requests

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import lookup  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parents[1]
UA = lookup.UA
norm = lookup.norm


def get(url, params=None):
    time.sleep(1.1)
    r = requests.get(url, params=params, headers=UA, timeout=60)
    return r


def powo_detail(name):
    """Find the accepted usage for `name` in dataset 2000 via search, then read its synonyms."""
    out = {"query": name}
    j = get("https://api.checklistbank.org/dataset/2000/nameusage/search",
            {"q": name, "limit": 20, "type": "EXACT"}).json()
    rows = [r for r in j.get("result", []) if norm(r["usage"]["name"]["scientificName"]) == norm(name)]
    out["usages"] = [{"label": r["usage"].get("label"), "status": r["usage"].get("status"),
                      "accepted": (r["usage"].get("accepted") or {}).get("label")} for r in rows]
    acc = [r for r in rows if r["usage"]["status"] == "accepted"]
    if acc:
        tid = acc[0]["usage"]["id"]
        syn = get(f"https://api.checklistbank.org/dataset/2000/taxon/{tid}/synonyms").json()
        names = []
        for k in ("homotypic", "heterotypic", "misapplied"):
            for s in syn.get(k, []) or []:
                names.append(norm((s.get("name") or {}).get("scientificName")))
        for grp in syn.get("heterotypicGroups", []) or []:
            for s in grp:
                names.append(norm((s.get("name") or {}).get("scientificName")))
        out["acceptedId"] = tid
        out["synonyms"] = sorted(set(n for n in names if n))
        out["powoUrl"] = "https://powo.science.kew.org/taxon/" + tid
    return out


def wcvp16(name):
    j = get("https://api.checklistbank.org/dataset/2232/match/nameusage", {"q": name}).json()
    u = j.get("usage") or {}
    if not u:
        return {"type": j.get("type"), "accepted": None}
    if u.get("status") == "accepted":
        acc = u
    else:
        acc = next((c for c in u.get("classification", []) if c.get("status") == "accepted"), {})
    return {"type": j.get("type"), "status": u.get("status"), "accepted": norm(acc.get("name"))}


def usda_live(name):
    st = re.sub(r"^(\S+) x (\S+)", "\\1 ×\\2", name)
    r = get("https://plantsservices.sc.egov.usda.gov/api/PlantSearch", {"searchText": st})
    if r.status_code != 200:
        return {"available": False, "http": r.status_code, "body": r.text[:80]}
    hits = [h["Plant"] for h in r.json() if lookup.usda_name(h["Plant"]["ScientificName"]) == norm(name)]
    if not hits:
        return {"available": True, "found": False}
    p = get("https://plantsservices.sc.egov.usda.gov/api/PlantProfile", {"symbol": hits[0]["Symbol"]})
    if p.status_code != 200:
        return {"available": False, "http": p.status_code}
    pj = p.json()
    return {"available": True, "found": True, "symbol": hits[0]["Symbol"], "acceptedSymbol": pj.get("Symbol"),
            "accepted": lookup.usda_name(pj.get("ScientificName")),
            "url": f"https://plants.usda.gov/plant-profile/{pj.get('Symbol')}"}


def main():
    review = json.loads((HERE / "name_review.json").read_text(encoding="utf-8"))
    lookups = json.loads((HERE / "lookups.json").read_text(encoding="utf-8"))
    outp = HERE / "spotcheck.json"
    prev = json.loads(outp.read_text(encoding="utf-8")) if outp.exists() else {}
    res = {}
    for r in review:
        if r["action"] != "rename":
            continue
        for c in r["components"]:
            if c["componentAction"] != "rename":
                continue
            book = re.sub(r"\s*'[^']+'", "", c["bookName"]).strip()
            prop = c["consensus"]
            key = f"{r['id']}::{book}"
            entry = prev.get(key, {})
            entry.update({"plant": r["id"], "bookName": book, "proposed": prop})
            if "powo" not in entry:
                entry["powo"] = powo_detail(norm(prop))
                entry["powo"]["bookNameListedAsSynonym"] = norm(book) in entry["powo"].get("synonyms", [])
            if "wcvp16" not in entry:
                entry["wcvp16"] = wcvp16(book)
            u = entry.get("usda")
            if not u or not u.get("available"):
                entry["usda"] = usda_live(norm(book))
                if not entry["usda"].get("available"):
                    cached = (lookups.get(c.get("query", book)) or lookups.get(book) or {}).get("usda")
                    entry["usda"]["cachedFirstRun"] = cached and {k: cached.get(k) for k in ("found", "accepted", "url")}
            res[key] = entry
            print(key, "|", entry["powo"].get("acceptedId") is not None, entry["powo"]["bookNameListedAsSynonym"],
                  "| wcvp16:", entry["wcvp16"].get("accepted"), "| usda:", entry["usda"].get("accepted"),
                  entry["usda"].get("available"), flush=True)
            outp.write_text(json.dumps(res, indent=1, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
