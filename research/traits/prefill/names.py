"""Book-name parsing and name comparison helpers (no network)."""
import re

HYB = {"x", "×", "X"}


def parse_book_name(botanical):
    """Split a book botanical string into components.

    Returns list of dicts: {bookName, query, rank, cultivars, role, note}
      rank: genus | species | hybrid | infraspecies | hybrid-cultivar
      role: main | aka
    """
    s = botanical.strip()
    comps = []
    aka = None
    m = re.search(r"\(aka\s+([^)]+)\)", s)
    if m:
        aka = m.group(1).strip()
        s = (s[: m.start()] + s[m.end():]).strip()
    # Group names ("Iris oncocyclus group") -> genus
    m = re.match(r"^([A-Z][a-z]+)\s+([a-z]+)\s+group$", s, re.I)
    if m:
        return [{"bookName": botanical, "query": m.group(1), "rank": "genus", "cultivars": [], "role": "main",
                 "note": f"horticultural group '{m.group(2)}' treated as genus {m.group(1)}"}]
    if "/" in s and " " not in s:  # Gilia/Ipomopsis
        return [{"bookName": g, "query": g, "rank": "genus", "cultivars": [], "role": "main", "note": "slash pair"}
                for g in s.split("/")]
    parts = [p.strip() for p in s.split(",") if p.strip()]
    genus = parts[0].split()[0]
    for p in parts:
        if p.startswith("'"):  # bare cultivar of previous component
            comps[-1]["cultivars"].append(p)
            continue
        cv = re.findall(r"'[^']+'", p)
        base = re.sub(r"'[^']+'", "", p).strip()
        base = re.sub(r"^([A-Z])\.\s+", genus + " ", base)  # abbreviation "M. rubra"
        toks = base.split()
        if len(toks) == 1:
            rank = "genus"
        elif len(toks) == 2 and toks[1] in HYB:
            rank = "hybrid-cultivar"  # "Robinia x 'Idaho'" -> genus-level
            base = toks[0]
        elif toks[1] in HYB:
            rank = "hybrid"
        elif len(toks) > 2:
            rank = "infraspecies"
        else:
            rank = "species"
        comps.append({"bookName": base if not cv else base, "query": base, "rank": rank, "cultivars": cv,
                      "role": "main", "note": None})
    if aka:
        a = re.sub(r"^([A-Z])\.\s+", genus + " ", aka)
        comps.append({"bookName": a, "query": a, "rank": "species" if len(a.split()) == 2 else "genus",
                      "cultivars": [], "role": "aka", "note": None})
    return comps


def key(name, level=None):
    """Comparison key: lowercase tokens, hybrid signs dropped, ssp.->subsp.
    level='species' -> first two tokens only (genus epithet); 'genus' -> first token."""
    if not name:
        return None
    n = name.replace("×", " x ").replace("×", " x ")
    toks = [t for t in re.split(r"\s+", n.strip()) if t]
    toks = [t.lower().replace("ssp.", "subsp.") for t in toks if t.lower() not in ("x",)]
    toks = [re.sub(r"[^a-z.\-]", "", t) for t in toks]
    toks = [t for t in toks if t]
    if level == "genus":
        return toks[0] if toks else None
    if level == "species":
        return " ".join(toks[:2])
    return " ".join(toks)


def strip_author(name):
    """'Asclepias tuberosa L.' -> 'Asclepias tuberosa'; keeps var./subsp. epithets."""
    if not name:
        return name
    toks = name.replace("×", " × ").split()
    out = []
    i = 0
    while i < len(toks):
        t = toks[i]
        if i == 0 or (t[:1].islower() and re.match(r"^[a-z\-]+$", t)) or t in ("×",):
            out.append(t)
        elif t in ("var.", "subsp.", "ssp.", "f.") and i + 1 < len(toks):
            out += [t, toks[i + 1]]
            i += 1
        else:
            pass  # author token
        i += 1
    return " ".join(out)
