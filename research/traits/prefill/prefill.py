"""Build research/traits/prefill/prefill.json: scripted CANDIDATE trait data for all plants.

Everything here is unverified candidate data for later research agents. Nothing is interpreted beyond
light normalization; values are raw page/API values with their URLs.

Usage:  python prefill.py            (full run; cached responses are reused, so reruns are free)
        python prefill.py id1 id2    (only these plant ids; prints the records, doesn't write prefill.json)
"""
import json
import pathlib
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import http_cache
import names as N
import ncsu
import npin
import sources as S

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[2]
PLANTS = REPO / "data" / "plants.json"
JB_REF = REPO / "research" / "traits" / "japanese_beetle_reference.json"
NAME_REVIEW = REPO / "research" / "names" / "name_review.json"
OUT = HERE / "prefill.json"
TIER1 = ("botanical", "book-original", "aka", "gbif-accepted", "usda-accepted")


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ---------------------------------------------------------------- components + lookup names
def load_name_review():
    if not NAME_REVIEW.exists():
        return {}
    out = {}
    for rec in json.loads(NAME_REVIEW.read_text(encoding="utf-8")):
        comps = {}
        for c in rec.get("components", []):
            comps[N.key(c["bookName"])] = c
        out[rec["id"]] = {"proposedName": rec.get("proposedName"), "action": rec.get("action"), "components": comps,
                          "bookName": rec.get("bookName")}
    return out


def original_book_name(plant, rev):
    """data/plants.json 'botanical' was updated to current names on 2026-12-08 (commit 3b08244); the printed
    book name survives in name_review.json bookName and in statusNotes ('Book name: X; ...')."""
    if rev.get("bookName"):
        return rev["bookName"]
    m = re.match(r"Book name:\s*([^;]+)", plant.get("statusNotes") or "")
    return m.group(1).strip() if m else plant["botanical"]


def build_components(plant, nr):
    """Main components (aka names folded into the main component as lookup names)."""
    parsed = N.parse_book_name(plant["botanical"])
    mains = [c for c in parsed if c["role"] == "main"]
    akas = [c for c in parsed if c["role"] == "aka"]
    rev = nr.get(plant["id"], {})
    book = original_book_name(plant, rev)
    bparsed = N.parse_book_name(book) if book != plant["botanical"] else parsed
    bmains = [c for c in bparsed if c["role"] == "main"]
    if len(bmains) != len(mains):
        bmains = [None] * len(mains)
    comps = []
    for c, bc in zip(mains, bmains):
        c = dict(c)
        c["lookup"] = [(c["query"], "botanical")]
        c["bookOriginal"] = bc["query"] if bc else None
        if bc:
            add_lookup(c, bc["query"], "book-original")
        if len(mains) == 1:
            for a in akas:
                c["lookup"].append((a["query"], "aka"))
        rc = rev.get("components", {}).get(N.key(c["query"])) or (
            rev.get("components", {}).get(N.key(bc["query"])) if bc else None)
        c["nameReview"] = None
        if rc:
            c["nameReview"] = {"consensus": rc.get("consensus"), "componentAction": rc.get("componentAction"),
                               "accepted": rc.get("accepted")}
        comps.append(c)
    return comps, rev, book


def add_lookup(c, name, origin):
    if not name:
        return
    if c["rank"] in ("genus", "hybrid-cultivar"):
        name = name.split()[0]
    if all(N.key(name) != N.key(n) for n, _ in c["lookup"]):
        c["lookup"].append((name, origin))


def add_name_review_names(c):
    nrv = c.get("nameReview")
    if not nrv:
        return
    add_lookup(c, nrv.get("consensus"), "name_review:consensus")
    for src, nm in (nrv.get("accepted") or {}).items():
        add_lookup(c, nm, f"name_review:{src}")


# ---------------------------------------------------------------- stage A: GBIF + USDA
def stage_a(c):
    probs = []
    tax = S.gbif_match(c["query"], c["rank"])
    good = tax.get("matchType") == "EXACT" and (tax.get("confidence") or 0) >= 90
    if not good and c["rank"] == "hybrid":
        # GBIF sometimes misses 'Genus × epithet' but matches 'Genus epithet' (canonical form drops the sign)
        t2 = S.gbif_match(c["query"].replace(" x ", " ").replace(" × ", " "), "species")
        if t2.get("matchType") == "EXACT" and (t2.get("confidence") or 0) >= 90:
            probs.append(f"GBIF: '{c['query']}' matched only without the hybrid sign -> {t2.get('matched')}")
            t2["name"] = c["query"]
            tax, good = t2, True
    if tax.get("resolvedFromAlternatives"):
        probs.append("GBIF: " + tax["resolvedFromAlternatives"])
    if not good:
        probs.append(f"GBIF: '{c['query']}' -> matchType {tax.get('matchType')}, confidence {tax.get('confidence')}, "
                     f"matched '{tax.get('matched')}'")
        # fallback: other lookup names (aka, name_review consensus)
        for nm, origin in c["lookup"][1:] + [(n, o) for n, o in _nr_names(c) if all(N.key(n) != N.key(x) for x, _ in c["lookup"])]:
            t2 = S.gbif_match(nm, c["rank"])
            if t2.get("matchType") == "EXACT" and (t2.get("confidence") or 0) >= 90:
                t2["via"] = origin
                tax["fallbackMatch"] = t2
                probs.append(f"GBIF: used fallback name '{nm}' ({origin}) -> {t2.get('accepted')} [{t2.get('family')}]")
                break
    else:
        if tax.get("status") not in ("ACCEPTED", "DOUBTFUL"):
            pass
    best = tax if good else tax.get("fallbackMatch")
    if best and best.get("accepted"):
        add_lookup(c, best["accepted"], "gbif-accepted")
    if tax.get("status") == "DOUBTFUL":
        probs.append(f"GBIF: '{c['query']}' status DOUBTFUL")
    # USDA
    us = None
    q_names = list(c["lookup"])
    for nm, origin in q_names:
        qn = nm.split()[0] if c["rank"] in ("genus", "hybrid-cultivar") else nm
        r = S.usda_lookup(qn)
        if r.get("found"):
            r["via"] = origin
            us = r
            break
    if us and us.get("partial"):
        probs.append(f"USDA: symbol {us['symbol']} from search only; profile unavailable (API down), status unconfirmed")
    if us:
        if not us.get("partial"):
            add_lookup(c, us["accepted"], "usda-accepted")
        if len((us["accepted"] or "").split()) > 2 and len(c["query"].split()) == 2:
            probs.append(f"USDA: '{us['query']}' resolves to the infraspecific taxon '{us['accepted']}' ({us['acceptedSymbol']})")
        if us.get("ambiguous"):
            probs.append(f"USDA: '{us['query']}' maps to several accepted names {us['allAccepted']}")
        if us["via"] not in ("botanical", "book-original"):
            probs.append(f"USDA: book name not found; resolved via '{us['query']}' ({us['via']})")
    else:
        probs.append(f"USDA: no PLANTS symbol found for '{c['query']}' or its lookup names")
    add_name_review_names(c)
    c["taxonomy"] = tax
    c["taxBest"] = best
    c["usdaRes"] = us
    c["problems"] = probs


def _nr_names(c):
    out = []
    nrv = c.get("nameReview") or {}
    if nrv.get("consensus"):
        out.append((nrv["consensus"], "name_review:consensus"))
    for src, nm in (nrv.get("accepted") or {}).items():
        if nm:
            out.append((nm, f"name_review:{src}"))
    if c["rank"] in ("genus", "hybrid-cultivar"):
        out = [(n.split()[0], o) for n, o in out]
    return out


# ---------------------------------------------------------------- USDA characteristics
def usda_block(c):
    us = c.get("usdaRes")
    if not us:
        return None
    blk = S.usda_summary(us)
    blk["characteristics"] = None
    blk["coNativeStatus"] = None
    blk["coNativeStatusNote"] = ("USDA state-level distribution not retrieved (state endpoints returned HTTP 500 on "
                                 "2026-12-08); nativeStatuses holds the regional (L48/CAN/AK/HI...) codes only.")
    if blk.get("hasCharacteristics"):
        body, pv = S.usda_characteristics(blk["plantId"])
        if body:
            blk["characteristics"] = body
            blk["characteristicsUrl"] = f"{S.USDA_API}/PlantCharacteristics/{blk['plantId']}"
        else:
            blk["characteristicsError"] = pv
            c["problems"].append(f"USDA characteristics exist (HasCharacteristics=true) but could not be fetched: {pv}")
    return blk


# ---------------------------------------------------------------- stage B: NCSU / NPIN
def do_ncsu(c):
    probs = []
    lk = [x for x in c["lookup"] if x[1] in TIER1] + [x for x in c["lookup"] if x[1] not in TIER1]
    try:
        r = ncsu.lookup(lk, c["rank"], probs)
    except Exception as e:  # noqa
        r = None
        probs.append(f"NCSU error: {e!r}")
    if r is None:
        probs.append("NCSU: no verified page")
    c["ncsu"] = r
    c["problems"] += probs


def o_ok(origin):
    return origin in ("botanical", "book-original", "aka")


def do_npin(c):
    if c["rank"] in ("genus", "hybrid-cultivar"):
        c["npin"] = None
        return
    syms = []
    if c.get("usdaRes"):
        syms.append(c["usdaRes"]["acceptedSymbol"])
    # symbols of other tier-1 names (e.g. GBIF accepted name), if USDA knows them under a different symbol
    for nm, origin in c["lookup"]:
        if origin in ("gbif-accepted", "aka") and nm != (c.get("usdaRes") or {}).get("accepted"):
            r = S.usda_lookup(nm)
            if r.get("found") and r["acceptedSymbol"] not in syms:
                syms.append(r["acceptedSymbol"])
    names_expected = [n for n, _ in c["lookup"]]
    c["npin"] = None
    for sym in syms:
        try:
            r = npin.fetch_npin(sym, names_expected)
        except npin.NpinFetchError as e:
            c["problems"].append(f"NPIN fetch failed for {sym}: {e}")
            continue
        if r is None:
            continue
        if r.get("nameMatches") is False:
            c["problems"].append(f"NPIN page {r['url']} shows '{r.get('pageName')}', which matches none of the lookup "
                                 f"names; not used")
            continue
        c["npin"] = r
        pn = N.strip_author(r.get("pageName") or "")
        if len(pn.split()) > 2 and all(len(n.split()) <= 2 for n, _ in c["lookup"] if o_ok(_)):
            c["problems"].append(f"NPIN page {r['url']} is for the infraspecific taxon '{pn}', not the species as a whole")
        break
    if syms and c["npin"] is None and not any("NPIN page" in p for p in c["problems"]):
        c["problems"].append(f"NPIN: no page for symbol(s) {syms} (NPIN covers mainly North American natives)")


# ---------------------------------------------------------------- Japanese beetle
class JB:
    def __init__(self):
        ref = json.loads(JB_REF.read_text(encoding="utf-8"))
        self.entries = ref["entries"]
        self.species = {}
        self.genus = {}
        self.cultivar = {}
        for k, e in self.entries.items():
            if e["rank"] == "species":
                self.species[N.key(e["taxon"])] = e
            elif e["rank"] == "genus":
                self.genus[N.key(e["taxon"])] = e
            else:
                self.cultivar.setdefault(N.key(e["taxon"], "genus"), []).append(e)

    @staticmethod
    def _ref(e, via):
        return {"taxon": e["taxon"], "rank": e["rank"], "summary": e["summary"], "sources": e["sources"],
                "listedAs": [f"{a['source']}: {a['listedAs']} ({a['status']})" for a in e["assessments"]],
                "mappedFromCommonNameOnly": all(a.get("mappedFromCommonName") for a in e["assessments"]),
                "matchedVia": via}

    def lookup(self, c):
        names = [(n, o) for n, o in c["lookup"] if o in TIER1 or o == "name_review:consensus"]
        notes, sp_refs, gen_refs = [], [], []
        genus_only = c["rank"] in ("genus", "hybrid-cultivar")
        if not genus_only:
            for n, o in names:
                e = self.species.get(N.key(n))
                if e and all(r["taxon"] != e["taxon"] for r in sp_refs):
                    sp_refs.append(self._ref(e, f"{n} ({o})"))
        within_genus_conflict = []
        genera = []
        for n, o in names:
            g = N.key(n, "genus")
            if g not in [x[0] for x in genera]:
                genera.append((g, f"{n.split()[0]} ({o})"))
        for g, via in genera:
            e = self.genus.get(g)
            if e:
                gen_refs.append(self._ref(e, via))
        for g, _ in genera:
            for e in self.cultivar.get(g, []):
                notes.append(f"cultivar-level entry '{e['taxon']}' exists; not applied")
            others = [e for k, e in self.species.items() if k.split()[0] == g and all(e["taxon"] != r["taxon"] for r in sp_refs)]
            ge = self.genus.get(g)
            if ge:
                for e in others:
                    if (e["summary"].get("attracts"), e["summary"].get("resistant")) != (
                            ge["summary"].get("attracts"), ge["summary"].get("resistant")):
                        within_genus_conflict.append(f"genus entry {ge['taxon']} {self._fmt(ge['summary'])} vs species "
                                                     f"entry {e['taxon']} {self._fmt(e['summary'])}")
            if others:
                notes.append("species-level entries in this genus NOT applied (rule: species listings don't transfer): "
                             + "; ".join(f"{e['taxon']} {self._fmt(e['summary'])}" for e in others))
        res = {"attracts": None, "resistant": None, "basis": None, "refs": [], "notes": notes}
        use = sp_refs or gen_refs
        if not use:
            return res
        res["refs"] = sp_refs + gen_refs
        res["basis"] = "species" if sp_refs else "genus"
        if sp_refs and gen_refs:
            for g in gen_refs:
                if any(g["summary"] != s["summary"] for s in sp_refs):
                    notes.append(f"genus entry {g['taxon']} {self._fmt(g['summary'])} differs; species entry takes precedence")
        sums = {json.dumps(r["summary"], sort_keys=True) for r in use}
        if len(sums) > 1:
            notes.append("conflicting reference entries (different names of this taxon disagree) -> left null")
            return res
        s = use[0]["summary"]
        if s.get("conflict"):
            notes.append(f"reference entry {use[0]['taxon']} is itself conflicting (lists disagree) -> left null")
            return res
        if res["basis"] == "genus" and within_genus_conflict:
            notes.append("genus-level listing contradicted by a species-level listing in the same genus -> treated as "
                         "conflicting lists, left null (reference usageRules cite 'Quercus genus vs Q. palustris'): "
                         + "; ".join(within_genus_conflict))
            return res
        res["attracts"], res["resistant"] = s.get("attracts"), s.get("resistant")
        if s.get("resistant") and s.get("attracts") is False:
            notes.append("attracts=false inferred from a resistant/seldom-damaged listing (owner-approved rule)")
        if res["basis"] == "genus" and use[0].get("mappedFromCommonNameOnly"):
            notes.append(f"genus entry {use[0]['taxon']} rests only on common-name listings mapped to the genus by the "
                         "reference compiler; spot-check")
        own_genus = N.key(c["query"], "genus")
        if res["basis"] == "genus" and N.key(use[0]["taxon"], "genus") != own_genus:
            notes.append(f"genus listing {use[0]['taxon']} matched via another name's genus ({use[0]['matchedVia']}), "
                         f"not the plant's own genus '{c['query'].split()[0]}'; confirm the listing applies")
        if res["basis"] == "species" and all(N.key(r["taxon"]) != N.key(c["query"]) for r in sp_refs):
            notes.append(f"species listing matched via another name ({sp_refs[0]['matchedVia']}); confirm synonymy")
        if res["basis"] == "genus":
            notes.append(f"genus-level listing ({use[0]['taxon']} spp./common name for whole genus) applied "
                         "(owner-approved rule)")
        return res

    @staticmethod
    def _fmt(s):
        return f"(attracts={s.get('attracts')}, resistant={s.get('resistant')}, conflict={s.get('conflict')})"


# ---------------------------------------------------------------- assembly
def tax_out(c):
    t = c["taxonomy"]
    keys = ["name", "query", "matched", "matchType", "confidence", "status", "rank", "accepted", "acceptedFull",
            "acceptedRank", "kingdom", "phylum", "class", "order", "family", "genus", "gbifKey", "acceptedKey",
            "gbifUrl", "resolvedFromAlternatives", "higherRankMatch", "alternatives", "note"]
    out = {k: t.get(k) for k in keys if t.get(k) is not None}
    out["componentRank"] = c["rank"]
    if c.get("cultivars"):
        out["cultivars"] = c["cultivars"]
    if c.get("note"):
        out["componentNote"] = c["note"]
    if t.get("fallbackMatch"):
        f = t["fallbackMatch"]
        out["fallbackMatch"] = {k: f.get(k) for k in keys + ["via"] if f.get(k) is not None}
    return out


def agree(vals):
    """All-equal non-null -> value; else None."""
    vs = [json.dumps(v, sort_keys=True) for v in vals]
    if vals and all(v is not None for v in vals) and len(set(vs)) == 1:
        return vals[0]
    return None


def assemble(plant, comps, rev, jb, book):
    rec = {"botanical": plant["botanical"], "bookName": book, "isGenusOnly": plant.get("isGenusOnly"),
           "nameReview": {"proposedName": rev.get("proposedName"), "action": rev.get("action")} if rev else None,
           "lookupNames": [], "taxonomy": [], "candidates": {}, "components": [], "ncsu": [], "npin": [], "usda": [],
           "pagesFound": {}, "problems": []}
    derived, jbs = [], []
    multi = len(comps) > 1
    for c in comps:
        d = S.derive(c["taxBest"])
        j = jb.lookup(c)
        derived.append(d)
        jbs.append(j)
        rec["lookupNames"].append({"component": c["query"], "names": [{"name": n, "origin": o} for n, o in c["lookup"]]})
        rec["taxonomy"].append(tax_out(c))
        if c.get("ncsu"):
            rec["ncsu"].append(dict(component=c["query"], **c["ncsu"]))
        if c.get("npin"):
            rec["npin"].append(dict(component=c["query"], **c["npin"]))
        if c.get("usda"):
            rec["usda"].append(dict(component=c["query"], **c["usda"]))
        rec["components"].append({"component": c["query"], "bookOriginal": c.get("bookOriginal"), "rank": c["rank"],
                                  "derived": d, "japaneseBeetle": j})
        rec["problems"] += [(f"[{c['query']}] " if multi else "") + p for p in c["problems"]]
    cand = {}
    disagreements = []
    for f in ("grass", "gymnosperm", "fern", "flowering"):
        vals = [d[f] for d in derived]
        cand[f] = agree(vals)
        if multi and len({json.dumps(v) for v in vals}) > 1:
            disagreements.append(f"{f}: " + ", ".join(f"{c['query']}={v}" for c, v in zip(comps, vals)))
    # flowering: only 'none' is ever derived; otherwise null (unknown)
    jvals = [(j["attracts"], j["resistant"]) for j in jbs]
    jbo = {"attracts": None, "resistant": None, "basis": None, "refs": [], "notes": []}
    if len(comps) == 1:
        jbo = jbs[0]
    else:
        if all(v == jvals[0] for v in jvals) and jvals[0] != (None, None):
            jbo = {"attracts": jvals[0][0], "resistant": jvals[0][1], "basis": "all components agree",
                   "refs": [r for j in jbs for r in j["refs"]], "notes": [n for j in jbs for n in j["notes"]]}
        else:
            if len(set(jvals)) > 1:
                disagreements.append("japaneseBeetle: " + ", ".join(f"{c['query']}={v}" for c, v in zip(comps, jvals)))
                jbo["notes"].append("components differ -> null at plant level; see components[].japaneseBeetle")
            jbo["refs"] = [r for j in jbs for r in j["refs"]]
    cand["japaneseBeetle"] = jbo
    fam = [(c["taxBest"] or {}).get("family") for c in comps]
    if multi and len(set(fam)) > 1:
        disagreements.append("family: " + ", ".join(f"{c['query']}={v}" for c, v in zip(comps, fam)))
    cand["componentDisagreements"] = disagreements
    if any(c["rank"] in ("genus", "hybrid-cultivar") for c in comps):
        cand["note"] = "genus-level entry: taxonomy/JB at genus level; species-specific scraping skipped"
    rec["candidates"] = cand
    n = len(comps)
    rec["pagesFound"] = {"components": n, "ncsu": len(rec["ncsu"]), "npin": len(rec["npin"]), "usda": len(rec["usda"]),
                         "usdaCharacteristics": sum(1 for u in rec["usda"] if u.get("characteristics"))}
    return rec


def main(only=None):
    plants = json.loads(PLANTS.read_text(encoding="utf-8"))["plants"]
    if only:
        plants = [p for p in plants if p["id"] in only]
    nr = load_name_review()
    log(f"{len(plants)} plants; name_review entries: {len(nr)}")
    allc = []
    per = {}
    for p in plants:
        comps, rev, book = build_components(p, nr)
        per[p["id"]] = (p, comps, rev, book)
        allc += comps
    log(f"{len(allc)} components; USDA live: {S.usda_probe()} {S.USDA_STATE['error'] or ''}")
    for i, c in enumerate(allc):
        stage_a(c)
        if i % 50 == 0:
            log("stage A", i, len(allc), "net", http_cache.NETWORK["count"])
    for c in allc:
        c["usda"] = usda_block(c)
    log("stage B (NCSU + NPIN in parallel)")

    def run_ncsu():
        for i, c in enumerate(allc):
            do_ncsu(c)
            if i % 50 == 0:
                log("ncsu", i, len(allc))

    def run_npin():
        for i, c in enumerate(allc):
            do_npin(c)
            if i % 50 == 0:
                log("npin", i, len(allc))

    with ThreadPoolExecutor(2) as ex:
        fs = [ex.submit(run_ncsu), ex.submit(run_npin)]
        for f in fs:
            f.result()
    jb = JB()
    out = {}
    for pid, (p, comps, rev, book) in per.items():
        out[pid] = assemble(p, comps, rev, jb, book)
    log("network requests this run:", http_cache.NETWORK["count"], "npin:", npin.NETWORK_REQUESTS)
    if only:
        (HERE / "prefill_subset.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
        log("wrote prefill_subset.json")
        return out
    meta = {"_meta": {
        "description": "SCRIPTED CANDIDATE DATA - unverified. Raw values scraped from GBIF, NCSU Plant Toolbox, "
                       "LBJ Wildflower Center NPIN and USDA PLANTS, plus Japanese beetle reference lookups. "
                       "Not verified trait data; see README.md.",
        "generated": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "plants": len(out),
        "usdaApiLive": S.USDA_STATE["live"], "usdaApiError": S.USDA_STATE["error"],
        "nameReviewUsed": bool(nr)}}
    (HERE / "prefill_meta.json").write_text(json.dumps(meta["_meta"], indent=1), encoding="utf-8")
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    log("wrote", OUT)


if __name__ == "__main__":
    main(sys.argv[1:] or None)
