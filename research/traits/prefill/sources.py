"""GBIF and USDA PLANTS lookups (cached)."""
import html as htmlmod
import json
import pathlib
import re

import http_cache
import names as N

GBIF = "https://api.gbif.org/v1"
USDA_API = "https://plantsservices.sc.egov.usda.gov/api"
NAMES_USDA_CACHE = pathlib.Path(__file__).resolve().parents[2] / "names" / "cache" / "usda"
GYMNO = {"Pinopsida", "Cycadopsida", "Ginkgoopsida", "Gnetopsida"}
FERN = {"Polypodiopsida", "Lycopodiopsida"}  # ferns + lycophytes (non-flowering vascular cryptogams)


# ---------------------------------------------------------------- GBIF
def gbif_match(name, rank):
    params = {"name": name.replace(" x ", " × "), "kingdom": "Plantae", "verbose": "true"}
    if rank in ("genus", "hybrid-cultivar"):
        params["rank"] = "GENUS"
        params["name"] = name.split()[0]
    st, j, _ = http_cache.get("gbif", "match_" + json.dumps(params, sort_keys=True), GBIF + "/species/match", params)
    j = j or {}
    resolved_note = None
    if j.get("matchType") in ("HIGHERRANK", "NONE", None):
        # GBIF gives HIGHERRANK when an exact name has homonyms (e.g. Kniphofia Moench vs Kniphofia Scop.).
        # Use an alternative only if it is the single EXACT + ACCEPTED Plantae usage of the expected rank.
        want = {"GENUS"} if params.get("rank") == "GENUS" else {"SPECIES", "SUBSPECIES", "VARIETY", "FORM"}
        alts = [a for a in j.get("alternatives", []) if a.get("matchType") == "EXACT" and a.get("status") == "ACCEPTED"
                and a.get("rank") in want and a.get("kingdom") == "Plantae"]
        if not alts:
            # no accepted homonym: accept synonyms only if they all point to one accepted usage
            syn = [a for a in j.get("alternatives", []) if a.get("matchType") == "EXACT" and a.get("status") == "SYNONYM"
                   and a.get("rank") in want and a.get("kingdom") == "Plantae"]
            if syn and len({a.get("acceptedUsageKey") for a in syn}) == 1:
                alts = syn[:1]
        if len(alts) == 1:
            a = dict(alts[0])
            resolved_note = (f"GBIF top match was {j.get('matchType')} '{j.get('scientificName')}'; used the only EXACT "
                             f"ACCEPTED alternative '{a.get('scientificName')}' (other alternatives: "
                             + "; ".join(f"{x.get('scientificName')} [{x.get('status')}, {x.get('rank')}]"
                                         for x in j.get("alternatives", []) if x is not alts[0])[:400] + ")")
            a["alternatives"] = j.get("alternatives", [])
            j = a
    out = {"name": name, "query": params["name"], "matchType": j.get("matchType"), "confidence": j.get("confidence"),
           "matched": j.get("scientificName"), "status": j.get("status"), "rank": j.get("rank"),
           "gbifKey": j.get("usageKey"), "kingdom": j.get("kingdom"), "phylum": j.get("phylum"),
           "class": j.get("class"), "order": j.get("order"), "family": j.get("family"), "genus": j.get("genus"),
           "accepted": None, "acceptedKey": None, "note": j.get("note")}
    if resolved_note:
        out["resolvedFromAlternatives"] = resolved_note
    if j.get("matchType") not in ("EXACT", "FUZZY", "VARIANT"):
        # HIGHERRANK/NONE: the usage is a higher taxon, not this name; don't report it as the accepted name
        out["gbifKey"] = None
        out["higherRankMatch"] = j.get("scientificName")
        out["alternatives"] = [a.get("scientificName") for a in j.get("alternatives", [])[:5]]
        return out
    if j.get("usageKey") is None:
        alts = [a.get("scientificName") for a in j.get("alternatives", [])[:5]]
        out["alternatives"] = alts
        return out
    if j.get("acceptedUsageKey"):
        st2, a, _ = http_cache.get("gbif", f"usage_{j['acceptedUsageKey']}", f"{GBIF}/species/{j['acceptedUsageKey']}")
        a = a or {}
        out.update({"accepted": _canon(a), "acceptedFull": a.get("scientificName"),
                    "acceptedKey": a.get("key"), "acceptedRank": a.get("rank"),
                    "kingdom": a.get("kingdom"), "phylum": a.get("phylum"), "class": a.get("class"),
                    "order": a.get("order"), "family": a.get("family"), "genus": a.get("genus")})
    else:
        out.update({"accepted": _canon(j), "acceptedFull": j.get("scientificName"),
                    "acceptedKey": j.get("usageKey"), "acceptedRank": j.get("rank")})
    if out["acceptedKey"]:
        out["gbifUrl"] = f"https://www.gbif.org/species/{out['acceptedKey']}"
    if j.get("matchType") != "EXACT" and j.get("alternatives"):
        out["alternatives"] = [a.get("scientificName") for a in j["alternatives"][:5]]
    return out


def _canon(u):
    """GBIF canonicalName drops rank markers (var./subsp.); rebuild them for infraspecific ranks."""
    can = u.get("canonicalName")
    rank = u.get("rank")
    marker = {"SUBSPECIES": "subsp.", "VARIETY": "var.", "FORM": "f."}.get(rank)
    if marker and can and len(can.split()) == 3:
        g, sp, inf = can.split()
        return f"{g} {sp} {marker} {inf}"
    return can


def derive(tax):
    """Per-component derived candidates from GBIF classification (only for EXACT matches, conf>=90)."""
    if not tax or tax.get("matchType") not in ("EXACT",) or (tax.get("confidence") or 0) < 90 or not tax.get("family"):
        return {"grass": None, "gymnosperm": None, "fern": None, "flowering": None}
    cls = tax.get("class")
    gym = cls in GYMNO
    fern = cls in FERN
    return {"grass": tax["family"] == "Poaceae", "gymnosperm": gym, "fern": fern,
            "flowering": "none" if (gym or fern) else None}


# ---------------------------------------------------------------- USDA PLANTS
USDA_STATE = {"live": None, "error": None}


def usda_probe():
    """One live request to see if the USDA services API is up (it was returning HTTP 500
    'Failed to generate SSPI context' on 2026-12-08)."""
    if USDA_STATE["live"] is not None:
        return USDA_STATE["live"]
    import requests
    try:
        r = requests.get(USDA_API + "/PlantProfile", params={"symbol": "ASTU"}, headers=http_cache.UA, timeout=60)
        http_cache.NETWORK["count"] += 1
        USDA_STATE["live"] = r.status_code == 200
        if r.status_code != 200:
            USDA_STATE["error"] = f"HTTP {r.status_code}: {r.text[:80]}"
    except Exception as e:  # noqa
        USDA_STATE["live"] = False
        USDA_STATE["error"] = repr(e)
    return USDA_STATE["live"]


def usda_get(key, endpoint, params=None):
    """Cached USDA services call: own cache -> names-agent cache (identical slug scheme, read-only) -> live.
    Returns (body, provenance) ; body None if unavailable."""
    p = http_cache.CACHE / "usda" / (http_cache.slug(key) + ".json")
    if p.exists():
        st, body, _ = http_cache.get("usda", key, USDA_API + "/" + endpoint, params)
        return body, "prefill-cache"
    q = NAMES_USDA_CACHE / (http_cache.slug(key) + ".json")
    if q.exists():
        return json.loads(q.read_text(encoding="utf-8")), "names-agent-cache (research/names/cache/usda, fetched 2026-12-08)"
    if not usda_probe():
        return None, "unavailable: " + str(USDA_STATE["error"])
    try:
        st, body, _ = http_cache.get("usda", key, USDA_API + "/" + endpoint, params, attempts=2)
        return body, "live"
    except http_cache.FetchError as e:
        return None, "failed: " + str(e)


def usda_name(html_name):
    """'<i>Genus</i> <i>epithet</i> Author var. <i>x</i> Author' -> 'Genus epithet var. x' (same as names agent)."""
    if not html_name:
        return None
    # the names-agent cache stores the hybrid sign as U+FFFD (encoding loss); treat it as ×
    html_name = html_name.replace("�", "×").split("[")[0]
    toks = []
    # rank markers count only when an italic epithet follows: 'Hook. f. ex A. Gray' is an author, not a forma
    for m in re.finditer(r"<i>(.*?)</i>|(?<![A-Za-z])(var\.|ssp\.|subsp\.|f\.)(?=\s*<i>)|(×)", html_name):
        toks.append(next(g for g in m.groups() if g is not None))
    n = htmlmod.unescape(" ".join(toks))
    n = n.replace("×", " x ").replace(" ssp. ", " subsp. ")
    n = re.sub(r"\s+", " ", n).strip()
    n = re.sub(r"^(\S+) x (\S)", r"\1 \2", n)
    return n


def _norm(n):
    n = n.replace("×", " x ").replace(" ssp. ", " subsp. ")
    n = re.sub(r"\s+", " ", n).strip()
    return re.sub(r"^(\S+) x (\S)", r"\1 \2", n)


def usda_lookup(name):
    """Resolve a name to USDA PLANTS symbol(s). Returns dict or {'found': False, ...}."""
    variants = [name]
    if " var. " in name:
        variants.append(name.replace(" var. ", " subsp. "))
    if " subsp. " in name:
        variants.append(name.replace(" subsp. ", " var. "))
    prov = []
    for qq in variants:
        nm = _norm(qq)
        st = re.sub(r"^(\S+) x (\S+)", "\\1 ×\\2", qq)
        j, pv = usda_get("search_" + qq, "PlantSearch", {"searchText": st})
        prov.append(pv)
        if not isinstance(j, list):
            continue
        hits = [h["Plant"] for h in j if usda_name(h["Plant"]["ScientificName"]) == nm]
        if not hits:
            continue
        recs = []
        for h in hits:
            prof, pv2 = usda_get("profile_" + h["Symbol"], "PlantProfile", {"symbol": h["Symbol"]})
            if not prof:
                recs.append({"symbol": h["Symbol"], "profile": None, "provenance": pv2})
                continue
            recs.append({"symbol": h["Symbol"], "acceptedSymbol": prof.get("Symbol"),
                         "accepted": usda_name(prof.get("ScientificName")),
                         "status": "accepted" if prof.get("Symbol") == h["Symbol"] else "synonym",
                         "profile": prof, "provenance": pv2})
        good = [r for r in recs if r.get("profile")]
        if not good:
            if len(recs) == 1:
                # profile not cached and API down: keep the search-result symbol, flagged as unconfirmed
                return {"found": True, "partial": True, "query": qq, "symbol": recs[0]["symbol"],
                        "acceptedSymbol": recs[0]["symbol"], "accepted": nm, "status": "unknown (profile unavailable)",
                        "allAccepted": [nm], "ambiguous": False, "profile": None,
                        "provenance": "PlantSearch hit only; PlantProfile " + recs[0]["provenance"]}
            return {"found": False, "query": qq, "note": "symbols found but profiles unavailable", "records": recs}
        accs = sorted({r["accepted"] for r in good})
        primary = next((r for r in good if r["status"] == "accepted"), good[0])
        return {"found": True, "query": qq, "symbol": primary["symbol"], "acceptedSymbol": primary["acceptedSymbol"],
                "accepted": primary["accepted"], "status": primary["status"], "allAccepted": accs,
                "ambiguous": len(accs) > 1, "profile": primary["profile"], "provenance": primary["provenance"]}
    return {"found": False, "query": name, "provenance": sorted(set(prov))}


def usda_characteristics(plant_id):
    """PlantCharacteristics/{Id}. Returns (body|None, provenance)."""
    return usda_get(f"characteristics_{plant_id}", f"PlantCharacteristics/{plant_id}")


def usda_summary(res):
    """Compact raw USDA fields for output."""
    if res.get("partial"):
        return {"symbol": res["symbol"], "acceptedSymbol": None, "acceptedName": None, "queriedName": res["query"],
                "status": res["status"], "url": f"https://plants.usda.gov/plant-profile/{res['symbol']}",
                "profileUnavailable": True, "provenance": res["provenance"],
                "note": "symbol from an exact-name PlantSearch hit; accepted status unconfirmed (PlantProfile not retrievable)"}
    prof = res["profile"]
    fam = next((a for a in (prof.get("Ancestors") or []) if a.get("Rank") == "Family"), None)
    return {"symbol": res["symbol"], "acceptedSymbol": res["acceptedSymbol"], "acceptedName": res["accepted"],
            "queriedName": res["query"], "status": res["status"],
            "url": f"https://plants.usda.gov/plant-profile/{res['acceptedSymbol']}",
            "apiUrl": f"{USDA_API}/PlantProfile?symbol={res['acceptedSymbol']}",
            "scientificNameHtml": prof.get("ScientificName"), "commonName": prof.get("CommonName"),
            "rank": prof.get("Rank"), "group": prof.get("Group"), "family": usda_name(fam["ScientificName"]) if fam else None,
            "durations": prof.get("Durations"), "growthHabits": prof.get("GrowthHabits"),
            "nativeStatuses": prof.get("NativeStatuses"),
            "invasive": prof.get("HasInvasiveStatuses"), "noxious": prof.get("HasNoxiousStatuses"),
            "plantGuideUrls": ["https://plants.usda.gov" + u for u in (prof.get("PlantGuideUrls") or [])],
            "factSheetUrls": ["https://plants.usda.gov" + u for u in (prof.get("FactSheetUrls") or [])],
            "hasCharacteristics": prof.get("HasCharacteristics"), "plantId": prof.get("Id"),
            "ambiguous": res.get("ambiguous"), "allAccepted": res.get("allAccepted"), "provenance": res.get("provenance")}
