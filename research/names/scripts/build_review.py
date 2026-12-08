"""Build research/names/name_review.json from components.json + lookups.json (+ overrides.json).

Consensus rule (per name component)
  * votes = accepted name reported by each authority that covers the component
    (powo, wfo, usda, itis, gbif, seinet). If an authority does not know the book name
    but lists the leading candidate name as accepted, that counts as a vote for the candidate.
  * clear majority = top name has > half of the votes AND leads the runner-up by >= 2 votes.
  * Colorado natives (coNative != "No"): SEINet/SoRo must agree with the top name or be silent.
  * keep   : clear majority for the book name
    rename : clear majority for a different name
    review : anything else
Plant action: review if any component is review, else rename if any main component renames, else keep.
overrides.json (hand-written, each with a reason) can replace action / proposedName / rationale per plant id
and per-component consensus; it is applied last and every override is listed in the README.

Also writes extra_queries.json (candidate names to cross-check) for lookup.py.
"""
import json, re, pathlib
from collections import Counter

HERE = pathlib.Path(__file__).resolve().parents[1]
SOURCES = ["powo", "wfo", "usda", "itis", "gbif", "seinet"]
LABEL = {"powo": "POWO", "wfo": "WFO", "usda": "USDA", "itis": "ITIS", "gbif": "GBIF", "seinet": "SEINet"}


def norm(name):
    if name is None:
        return None
    n = name.replace("×", " x ").replace(" ssp. ", " subsp. ").replace(" X ", " x ")
    n = re.sub(r"\s+", " ", n).strip()
    n = re.sub(r"^(\S+) x (\S)", r"\1 \2", n)
    n = re.sub(r"^x ", "", n)
    return n


def collapse(name, rank):
    """'Genus sp subsp. sp' -> 'Genus sp' when the book name is a species (autonym = same taxon)."""
    if name and rank in ("species",):
        m = re.match(r"^(\S+) (\S+) (?:subsp\.|var\.) (\S+)$", name)
        if m and m.group(2) == m.group(3):
            return f"{m.group(1)} {m.group(2)}"
    return name


def accepted_of(res, rank):
    if not res or not res.get("found"):
        return None
    return collapse(norm(res.get("accepted")), rank)


def vote(comp, lookups, native):
    q = comp["query"]
    rank = comp["rank"]
    lk = lookups.get(q, {})
    accepted = {s: accepted_of(lk.get(s), rank) for s in SOURCES}
    urls = []
    for s in SOURCES:
        r = lk.get(s) or {}
        if r.get("found") and r.get("url"):
            urls.append(r["url"])
    counts = Counter(v for v in accepted.values() if v)
    candidate = counts.most_common(1)[0][0] if counts else None
    # silent sources: do they list the candidate as accepted?
    filled = {}
    if candidate and candidate != norm(q):
        ck = lookups.get(candidate, {})
        for s in SOURCES:
            if accepted[s] is None:
                a = accepted_of(ck.get(s), rank)
                if a == candidate:
                    accepted[s] = a
                    filled[s] = True
                    if ck[s].get("url"):
                        urls.append(ck[s]["url"])
    # sources where the name is a homonym/misapplication with several accepted names: if one of
    # them is the leading candidate, count it for that candidate (the botanical sense meant here)
    homonym = {}
    counts = Counter(v for v in accepted.values() if v)
    lead = counts.most_common(1)[0][0] if counts else None
    for s in SOURCES:
        r = lk.get(s) or {}
        if accepted[s] is None and r.get("status") == "ambiguous":
            cands = [collapse(norm(c), rank) for c in r.get("candidates", [])]
            if lead and lead in cands:
                accepted[s] = lead
                homonym[s] = cands
    counts = Counter(v for v in accepted.values() if v)
    ranked = counts.most_common()
    covering = sum(counts.values())
    top, n = ranked[0] if ranked else (None, 0)
    second = ranked[1][1] if len(ranked) > 1 else 0
    clear = covering > 0 and n > covering / 2 and (n - second) >= 2
    reasons = []
    if not clear:
        reasons.append("no clear majority" if covering else "not found in any authority")
    if native and accepted.get("seinet") and top and accepted["seinet"] != top:
        clear = False
        reasons.append(f"Colorado source (SEINet) accepts {accepted['seinet']}")
    book = collapse(norm(q), rank)
    if clear:
        action = "keep" if top == book else "rename"
    else:
        action = "review"
    return {
        "bookName": comp["bookName"],
        "query": q,
        "rank": rank,
        "role": comp["role"],
        "accepted": accepted,
        "filledFromCandidate": sorted(filled),
        "homonymResolved": homonym,
        "ambiguous": {s: (lk.get(s) or {}).get("candidates") for s in SOURCES
                      if (lk.get(s) or {}).get("status") == "ambiguous" and s not in homonym},
        "votes": dict(counts),
        "consensus": top if clear else None,
        "action": action,
        "reasons": reasons,
        "sourceUrls": urls,
    }


def written_core(comp):
    """The component as it should be written back (book style), without cultivars."""
    return re.sub(r"\s*'[^']+'", "", comp["bookName"]).strip()


def fmt_name(name, book_core):
    """Put the hybrid sign back in book style (' x ') if the book used it."""
    if " x " in book_core and len(name.split()) >= 2:
        g, rest = name.split(" ", 1)
        return f"{g} x {rest}"
    return name


def propose(book, comps, results):
    """Replace each renamed component inside the original string, keeping book formatting."""
    out = book
    prev_genus_new = None
    for comp, res in zip(comps, results):
        core = written_core(comp)
        new = core
        if res["action"] == "rename" and res["role"] == "main":
            new = fmt_name(res["consensus"], core)
        new_genus = new.split()[0]
        # find how the component was written in the original string
        g, *rest = core.split(" ")
        abbrev = f"{g[0]}. {' '.join(rest)}".strip()
        if comp["rank"] == "hybrid-cultivar":
            prev_genus_new = new_genus
            continue
        if core in out:
            written = core
        elif rest and abbrev in out:
            written = abbrev
        else:
            written = None
        if written and new != core:
            if written == abbrev and prev_genus_new == new_genus:
                repl = f"{new_genus[0]}. {new.split(' ', 1)[1]}"
            else:
                repl = new
            out = out.replace(written, repl, 1)
        elif written == abbrev and prev_genus_new and prev_genus_new != g and new == core:
            out = out.replace(written, core, 1)  # previous genus changed: spell this one out
        prev_genus_new = new_genus
    return out


def main():
    comps = json.loads((HERE / "components.json").read_text(encoding="utf-8"))
    lookups = json.loads((HERE / "lookups.json").read_text(encoding="utf-8"))
    ovp = HERE / "overrides.json"
    overrides = json.loads(ovp.read_text(encoding="utf-8")) if ovp.exists() else {}
    review = []
    extra = set()
    for o in comps:
        native = o["coNative"] not in ("No", None)
        results = [vote(c, lookups, native) for c in o["components"]]
        for r in results:
            vs = [v for v in r["accepted"].values() if v]
            for v in set(vs):
                if v != collapse(norm(r["query"]), r["rank"]):
                    extra.add(v)
        mains = [r for r in results if r["role"] == "main"]
        if any(r["action"] == "review" for r in mains):
            action = "review"
        elif any(r["action"] == "rename" for r in mains):
            action = "rename"
        else:
            action = "keep"
        proposed = propose(o["bookName"], o["components"], results)
        rationale = auto_rationale(results, action)
        ov = overrides.get(o["id"])
        if ov:
            for i, cov in (ov.get("components") or {}).items():
                results[int(i)].update(cov)
            action = ov.get("action", action)
            proposed = ov.get("proposedName", proposed)
            mains_idx = [i for i, r in enumerate(results) if r["role"] == "main"]
            if "action" in ov and len(mains_idx) == 1:  # keep component verdict in step with the override
                r0 = results[mains_idx[0]]
                r0["action"] = ov["action"]
                r0["consensus"] = proposed if ov["action"] == "rename" else (
                    collapse(norm(r0["query"]), r0["rank"]) if ov["action"] == "keep" else None)
            elif "proposedName" in ov and action == "rename" and len(mains_idx) == 1:
                results[mains_idx[0]]["consensus"] = proposed
            rationale = ov.get("rationale", rationale)
            if ov.get("note"):
                rationale = rationale + " " + ov["note"]
        candidates = ov.get("candidates") if ov else None
        if action == "review":
            if candidates is None:
                candidates = sorted({v for r in results if r["role"] == "main" and r["action"] != "keep"
                                     for v in r["accepted"].values() if v and v != collapse(norm(r["query"]), r["rank"])})
            proposed = o["bookName"]
        if action == "keep":
            proposed = o["bookName"]
        review.append({
            "id": o["id"],
            "bookName": o["bookName"],
            "proposedName": proposed,
            "action": action,
            "components": [{
                "bookName": r["bookName"],
                "role": r["role"],
                "accepted": r["accepted"],
                "ambiguous": r["ambiguous"] or None,
                "consensus": r["consensus"],
                "componentAction": r["action"],
                "sourceUrls": r["sourceUrls"],
            } for r in results],
            "rationale": rationale,
            "candidates": candidates if action == "review" else None,
            "overridden": bool(ov),
        })
    (HERE / "name_review.json").write_text(json.dumps(review, indent=1, ensure_ascii=False), encoding="utf-8")
    (HERE / "extra_queries.json").write_text(json.dumps(sorted(extra), indent=0, ensure_ascii=False), encoding="utf-8")
    c = Counter(r["action"] for r in review)
    print(dict(c), "plants:", len(review))


def auto_rationale(results, action):
    bits = []
    for r in results:
        if r["role"] != "main":
            continue
        votes = ", ".join(f"{LABEL[s]}={r['accepted'][s]}" for s in SOURCES if r["accepted"][s])
        if r["action"] == "keep":
            book = collapse(norm(r["query"]), r["rank"])
            dissent = [f"{LABEL[s]}={r['accepted'][s]}" for s in SOURCES if r["accepted"][s] and r["accepted"][s] != book]
            n = r["votes"].get(book, 0)
            msg = f"{r['bookName']}: accepted by {n} of {sum(r['votes'].values())} authorities"
            bits.append(msg + (f" (minority view: {', '.join(dissent)})." if dissent else "."))
            continue
        if r["action"] == "rename":
            n = r["votes"].get(r["consensus"], 0)
            bits.append(f"{r['bookName']}: {n} of {sum(r['votes'].values())} authorities accept {r['consensus']} ({votes}).")
        else:
            amb = "; ".join(f"{LABEL[s]} has homonyms -> {', '.join(c)}" for s, c in r["ambiguous"].items())
            bits.append(f"{r['bookName']}: {'; '.join(r['reasons'])} ({votes or 'no single accepted name'}"
                        f"{'; ' + amb if amb else ''}).")
    return " ".join(bits)


if __name__ == "__main__":
    main()
