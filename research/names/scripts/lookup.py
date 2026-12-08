"""Query each authority for every unique name component and cache raw responses.

Sources (one worker thread per host, >=1.1 s between requests to the same host):
  powo   ChecklistBank dataset 2000 = Kew World Checklist of Vascular Plants (POWO backbone), name match
  wfo    ChecklistBank dataset 2004 = World Flora Online Plant List (2026-06), name match
  gbif   GBIF backbone, /v2/species/match
  itis   ITIS Solr service (services.itis.gov), exact nameWOInd query
  usda   USDA PLANTS services API (PlantSearch + PlantProfile)
  seinet SEINet / Southern Rocky Mountain Herbaria (SoRo) taxon page (shared SEINet thesaurus)

Output: research/names/lookups.json  {query: {source: result}}
Raw responses: research/names/cache/<source>/<name>.json|.html
Usage: python lookup.py            (all components + extra_queries.json + manual_queries.json)
       LOOKUP_SOURCES=powo,wfo python lookup.py   (restrict to some sources)
       python lookup.py "Name" ...  (specific names, merged into lookups.json)
"""
import json, os, re, time, pathlib, threading, hashlib, html as htmlmod
import requests

HERE = pathlib.Path(__file__).resolve().parents[1]
CACHE = HERE / "cache"
UA = {"User-Agent": "FrontRangePlantWiki/1.0 (personal research project)"}
_last = {}
_locks = {}
_glock = threading.Lock()


def _slug(s):
    s2 = re.sub(r"[^A-Za-z0-9._-]+", "_", s)[:80]
    return s2 + "_" + hashlib.md5(s.encode()).hexdigest()[:6]


def fetch(source, key, url, params=None, kind="json"):
    """GET with per-host politeness and on-disk cache."""
    p = CACHE / source / (_slug(key) + (".json" if kind == "json" else ".html"))
    if p.exists():
        txt = p.read_text(encoding="utf-8")
        return json.loads(txt) if kind == "json" else txt
    host = re.match(r"https?://([^/]+)", url).group(1)
    with _glock:
        lock = _locks.setdefault(host, threading.Lock())
    with lock:
        wait = 1.1 - (time.time() - _last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        r = None
        for attempt in range(4):
            try:
                r = requests.get(url, params=params, headers=UA, timeout=60)
                _last[host] = time.time()
                if r.status_code in (429, 500, 502, 503, 504):
                    time.sleep(5 * (attempt + 1))
                    continue
                break
            except requests.RequestException:
                time.sleep(5 * (attempt + 1))
        if r is None or r.status_code != 200:
            raise RuntimeError(f"failed {url} {params} -> {getattr(r, 'status_code', None)}")
    p.parent.mkdir(parents=True, exist_ok=True)
    if kind == "json":
        data = r.json()
        p.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        return data
    p.write_text(r.text, encoding="utf-8")
    return r.text


def norm(name):
    """Canonical comparison form: no hybrid sign, ssp.->subsp., single spaces."""
    if name is None:
        return None
    n = name.replace("×", " x ").replace(" ssp. ", " subsp. ").replace(" X ", " x ")
    n = re.sub(r"\s+", " ", n).strip()
    n = re.sub(r"^(\S+) x (\S)", r"\1 \2", n)  # 'Genus x epithet' -> 'Genus epithet'
    n = re.sub(r"^x ", "", n)
    return n


def variants(q):
    v = [q]
    if " var. " in q:
        v.append(q.replace(" var. ", " subsp. "))
    if " subsp. " in q:
        v.append(q.replace(" subsp. ", " var. "))
    return v


# ---------------------------------------------------------------- ChecklistBank (POWO / WFO)
def clb_url(source, uid):
    if source == "wfo":
        return "https://list.worldfloraonline.org/" + re.sub(r"-\d{4}-\d{2}$", "", uid)
    return "https://powo.science.kew.org/taxon/" + uid


def clb_search(source, dataset, qq):
    """All usages whose name equals qq (homonyms included). Unique accepted name -> that name,
    several different accepted names -> status 'ambiguous' (no single answer)."""
    j = fetch(source, "search_" + qq, f"https://api.checklistbank.org/dataset/{dataset}/nameusage/search",
              {"q": qq, "limit": 50, "type": "EXACT"})
    hits = []
    for r in j.get("result", []):
        u = r.get("usage", {})
        nm_ = (u.get("name") or {}).get("scientificName")
        if norm(nm_) != norm(qq):
            continue
        st = u.get("status")
        if st in ("accepted", "provisionally accepted"):
            acc = u
        else:
            acc = u.get("accepted") or {}
        hits.append({"label": u.get("label"), "status": st,
                     "accepted": norm((acc.get("name") or {}).get("scientificName")),
                     "acceptedLabel": acc.get("label"), "acceptedId": acc.get("id") or u.get("id")})
    if not hits:
        return None
    accs = sorted({h["accepted"] for h in hits if h["accepted"]})
    api = (f"https://api.checklistbank.org/dataset/{dataset}/nameusage/search?q={qq.replace(' ', '%20')}")
    if len(accs) == 1:
        h = next(h for h in hits if h["accepted"] == accs[0])
        st = "accepted" if any(x["status"] == "accepted" for x in hits) else "synonym"
        return {"found": True, "query": qq, "matchType": "search", "status": st, "matched": h["label"],
                "accepted": accs[0], "acceptedLabel": h["acceptedLabel"], "homonyms": hits,
                "url": clb_url(source, h["acceptedId"]), "apiUrl": api}
    return {"found": True, "query": qq, "matchType": "search", "status": "ambiguous", "matched": None,
            "accepted": None, "candidates": accs, "homonyms": hits, "url": api, "apiUrl": api,
            "note": "name has several usages (homonyms/misapplications) with different accepted names: " + "; ".join(
                f"{h['label']} -> {h['acceptedLabel']}" for h in hits)}


def clb(source, dataset, q):
    best = None
    for qq in variants(q):
        j = fetch(source, qq, f"https://api.checklistbank.org/dataset/{dataset}/match/nameusage", {"q": qq})
        u = j.get("usage") or {}
        t = j.get("type")
        if not u or t in ("none", "higherrank", "ambiguous"):
            # matcher gave up (often homonyms with different authors): search all usages of the exact name
            s = clb_search(source, dataset, qq)
            if s:
                return s
            best = best or {"found": False, "matchType": t, "query": qq,
                            "note": ("only higher rank matched: " + u.get("label", "")) if t == "higherrank" else None}
            continue
        status = u.get("status")
        if status in ("accepted", "provisionally accepted"):
            acc = u
        else:
            acc = next((c for c in u.get("classification", []) if c.get("status") in ("accepted", "provisionally accepted")), None)
        uid = u.get("id", "")
        accid = (acc or {}).get("id", "")
        if source == "wfo":
            url = "https://list.worldfloraonline.org/" + re.sub(r"-\d{4}-\d{2}$", "", accid or uid)
        else:
            url = "https://powo.science.kew.org/taxon/" + (accid or uid)
        alts = [{"label": a.get("label"), "status": a.get("status")} for a in j.get("alternatives", [])]
        return {"found": True, "query": qq, "matchType": t, "status": status, "matched": u.get("label"),
                "accepted": norm((acc or {}).get("name")), "acceptedLabel": (acc or {}).get("label"),
                "acceptedRank": (acc or {}).get("rank"), "alternatives": alts, "url": url,
                "apiUrl": f"https://api.checklistbank.org/dataset/{dataset}/match/nameusage?q={qq.replace(' ', '%20')}"}
    return best


# ---------------------------------------------------------------- GBIF
def gbif_canonical(u):
    """GBIF canonicalName drops rank markers (var./subsp.); rebuild from name minus authorship."""
    name, auth = u.get("name") or "", u.get("authorship") or ""
    if u.get("rank") in ("GENUS", "FAMILY") or " " not in name.strip():
        return u.get("canonicalName")
    if auth and name.endswith(auth):
        return name[: -len(auth)].strip()
    if not auth and re.search(r" (subsp|var|f)\. ", name):
        return name.strip()
    return u.get("canonicalName")


def gbif(q):
    params = {"scientificName": q.replace(" x ", " × "), "kingdom": "Plantae"}
    key = q
    if " " not in q.strip():  # genus: pin the rank (unpinned, GBIF can match junk records like 'Artemisia spec')
        params["taxonRank"] = "GENUS"
        key = "genus_" + q
    j = fetch("gbif", key, "https://api.gbif.org/v2/species/match", params)
    u = j.get("usage")
    diag = j.get("diagnostics", {})
    if not u or diag.get("matchType") not in ("EXACT", "VARIANT"):
        return {"found": False, "matchType": diag.get("matchType"), "matched": (u or {}).get("name"),
                "note": diag.get("note")}
    acc = j.get("acceptedUsage") or u
    return {"found": True, "matchType": diag.get("matchType"), "status": u.get("status"), "matched": u.get("name"),
            "accepted": norm(gbif_canonical(acc)), "acceptedLabel": acc.get("name"), "acceptedRank": acc.get("rank"),
            "url": f"https://www.gbif.org/species/{acc.get('key')}"}


# ---------------------------------------------------------------- ITIS
def itis(q):
    out = None
    for qq in variants(q):
        nm = norm(qq)
        esc = nm.replace(" ", "\\ ")
        j = fetch("itis", qq, "https://services.itis.gov/",
                  {"q": f"nameWOInd:{esc} AND kingdom:Plantae", "wt": "json", "rows": 20})
        docs = [d for d in j.get("response", {}).get("docs", []) if norm(d.get("nameWOInd")) == nm]
        if not docs:
            out = out or {"found": False}
            continue
        res = []
        for d in docs:
            h = (d.get("hierarchySoFar") or [""])[0]
            parts = [x for x in h.split("$") if x]
            acc = parts[-1] if parts else None
            res.append({"tsn": d["tsn"], "usage": d.get("usage"), "reason": d.get("unacceptReason"),
                        "accepted": norm(acc), "acceptedTsn": h.split(":")[0] if h else None})
        accs = sorted({r["accepted"] for r in res if r["accepted"]})
        primary = next((r for r in res if r["usage"] in ("accepted", "valid")), res[0])
        return {"found": True, "query": qq, "status": primary["usage"], "reason": primary["reason"],
                "accepted": primary["accepted"], "allAccepted": accs, "records": res,
                "url": "https://www.itis.gov/servlet/SingleRpt/SingleRpt?search_topic=TSN&search_value="
                       + str(primary["acceptedTsn"] or primary["tsn"])}
    return out


# ---------------------------------------------------------------- USDA PLANTS
def usda_name(html_name):
    """'<i>Genus</i> <i>epithet</i> Author var. <i>x</i> Author' -> 'Genus epithet var. x'"""
    if not html_name:
        return None
    html_name = html_name.split("[")[0]  # drop hybrid formulae / [excluded] notes
    toks = []
    for m in re.finditer(r"<i>(.*?)</i>|(?<![A-Za-z])(var\.|ssp\.|subsp\.|f\.|×)(?=\s|<)", html_name):
        toks.append(m.group(1) if m.group(1) is not None else m.group(2))
    return norm(htmlmod.unescape(" ".join(toks)))


def usda(q):
    for qq in variants(q):
        nm = norm(qq)
        st = re.sub(r"^(\S+) x (\S+)", "\\1 ×\\2", qq)  # USDA writes hybrids 'Genus x-sign+epithet'
        j = fetch("usda", "search_" + qq, "https://plantsservices.sc.egov.usda.gov/api/PlantSearch", {"searchText": st})
        if not isinstance(j, list):
            continue
        hits = [h["Plant"] for h in j if usda_name(h["Plant"]["ScientificName"]) == nm]
        if not hits:
            continue
        accs, recs = [], []
        for h in hits:
            prof = fetch("usda", "profile_" + h["Symbol"], "https://plantsservices.sc.egov.usda.gov/api/PlantProfile",
                         {"symbol": h["Symbol"]})
            acc = usda_name(prof.get("ScientificName"))
            recs.append({"symbol": h["Symbol"], "acceptedSymbol": prof.get("Symbol"), "accepted": acc,
                         "status": "accepted" if prof.get("Symbol") == h["Symbol"] else "synonym"})
            accs.append(acc)
        primary = next((r for r in recs if r["status"] == "accepted"), recs[0])
        return {"found": True, "query": qq, "status": primary["status"], "accepted": primary["accepted"],
                "allAccepted": sorted(set(a for a in accs if a)), "records": recs,
                "url": f"https://plants.usda.gov/plant-profile/{primary['acceptedSymbol']}"}
    return {"found": False}


# ---------------------------------------------------------------- SEINet / SoRo
def seinet(q):
    for qq in variants(q):
        nm = norm(qq)
        txt = fetch("seinet", qq, "https://soroherbaria.org/portal/taxa/index.php", {"taxon": nm}, kind="html")
        t = re.sub(r"<script.*?</script>|<style.*?</style>", "", txt, flags=re.S)
        title = re.search(r"<title>\s*Southern Rocky Mountain Herbaria\s*-\s*(.*?)\s*</title>", t, re.S)
        plain = re.sub(r"\s+", " ", htmlmod.unescape(re.sub(r"<[^>]+>", " ", t)))
        if re.search(re.escape(nm) + r"\s+not found", plain) or not title:
            continue
        acc = htmlmod.unescape(title.group(1)).strip()
        red = re.search(r"\(redirected from:\s*(.*?)\)", plain)
        status = "synonym" if red else "accepted"
        return {"found": True, "query": qq, "status": status, "accepted": norm(acc),
                "redirectedFrom": red.group(1) if red else None,
                "url": "https://soroherbaria.org/portal/taxa/index.php?taxon=" + nm.replace(" ", "%20")}
    return {"found": False}


SOURCES = {
    "powo": lambda q: clb("powo", 2000, q),
    "wfo": lambda q: clb("wfo", 2004, q),
    "gbif": gbif,
    "itis": itis,
    "usda": usda,
    "seinet": seinet,
}


def main(queries=None):
    comps = json.loads((HERE / "components.json").read_text(encoding="utf-8"))
    if queries is None:
        queries = []
        for o in comps:
            for c in o["components"]:
                if c["query"] not in queries:
                    queries.append(c["query"])
        # extra_queries.json: candidate accepted names to cross-check (written by build_review.py)
        # manual_queries.json: hand-picked names (spelling fixes, representative species of genus entries)
        for extra in (HERE / "extra_queries.json", HERE / "manual_queries.json"):
            if not extra.exists():
                continue
            for q in json.loads(extra.read_text(encoding="utf-8")):
                if q not in queries:
                    queries.append(q)
    outp = HERE / "lookups.json"
    results = json.loads(outp.read_text(encoding="utf-8")) if outp.exists() else {}
    lock = threading.Lock()

    def worker(src):
        for i, q in enumerate(queries):
            if src in results.get(q, {}) and not results[q][src].get("error"):
                continue
            try:
                r = SOURCES[src](q)
            except Exception as e:  # keep going; record the failure
                r = {"found": False, "error": repr(e)}
            with lock:
                results.setdefault(q, {})[src] = r
            if i % 50 == 0:
                print(src, i, len(queries), flush=True)

    import os
    only = [x for x in os.environ.get("LOOKUP_SOURCES", "").split(",") if x] or list(SOURCES)
    ths = [threading.Thread(target=worker, args=(s,)) for s in SOURCES if s in only]
    [t.start() for t in ths]
    [t.join() for t in ths]
    outp.write_text(json.dumps(results, indent=1, ensure_ascii=False), encoding="utf-8")
    print("done", len(results))


if __name__ == "__main__":
    import sys
    main(sys.argv[1:] or None)
