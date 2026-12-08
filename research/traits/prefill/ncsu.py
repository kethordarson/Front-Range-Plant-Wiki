"""NC State Extension Plant Toolbox scraper (plants.ces.ncsu.edu).

Page:   https://plants.ces.ncsu.edu/plants/<genus>-<epithet>/  (genus pages: /plants/<genus>/)
        Old names 301-redirect to the current name (centranthus-ruber -> valeriana-rubra).
Search: https://plants.ces.ncsu.edu/find_a_plant/?q=<name>  (result cards: <article class="plant plant-card">)

parse_page(html) -> {pageName, commonNames, synonyms, description, cultivars, tags, attributes:{group:{label:[values]}}}
Values: tags stripped, entities decoded, whitespace collapsed; nothing interpreted.
"""
import html as htmlmod
import re

import http_cache
import names as N

BASE = "https://plants.ces.ncsu.edu"


def _txt(fragment):
    t = re.sub(r"<br\s*/?>", " ", fragment or "", flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    t = htmlmod.unescape(t).replace("\xa0", " ")
    return re.sub(r"\s+", " ", t).strip()


def slugify(name):
    n = name.replace("×", " x ").replace("'", "").replace(".", "")
    return re.sub(r"[^a-z0-9]+", "-", n.lower()).strip("-")


def parse_page(page):
    out = {"pageName": None, "commonNames": [], "synonyms": [], "description": None, "cultivars": None,
           "tags": [], "attributes": {}}
    det = page.find('id="plant_detail"')
    if det < 0:
        return None
    m = re.search(r"<h1[^>]*>(.*?)</h1>", page[det:], re.S)
    if m:
        h1 = re.sub(r"<small.*?</small>", "", m.group(1), flags=re.S)
        out["pageName"] = _txt(h1)
    m = re.search(r'<ul[^>]*id="common_names"[^>]*>(.*?)</ul>', page, re.S)
    if m:
        out["commonNames"] = [_txt(x) for x in re.findall(r"<li[^>]*>(.*?)</li>", m.group(1), re.S)]
    m = re.search(r'<ul[^>]*id="synonyms"[^>]*>(.*?)</ul>', page, re.S)
    if m:
        out["synonyms"] = [_txt(x) for x in re.findall(r"<li[^>]*>(.*?)</li>", m.group(1), re.S)]
    m = re.search(r"<dt>\s*Description\s*</dt>\s*<dd[^>]*>(.*?)</dd>", page, re.S)
    if m:
        out["description"] = _txt(m.group(1))
    m = re.search(r'<dl class="m_hide">(.*?)</dl>', page, re.S)
    if m:
        blk = m.group(1)
        c = re.search(r'<dd class="d-none d-print-block">(.*?)</dd>', blk, re.S)
        if c:
            out["cultivars"] = _txt(c.group(1))
        t = re.search(r'<dd class="tags[^"]*">(.*?)</dd>', blk, re.S)
        if t:
            out["tags"] = [_txt(x) for x in re.findall(r"<a[^>]*>(.*?)</a>", t.group(1), re.S)]
    b0 = page.find('<div class="bricks">')
    b1 = page.find('<div class="detail_footer">', b0)
    if b0 >= 0:
        region = page[b0: b1 if b1 > 0 else len(page)]
        group, label = "_ungrouped", None
        for mm in re.finditer(r'<span class="group_name[^"]*">(.*?)</span>|<dt[^>]*>(.*?)</dt>|<dd[^>]*>(.*?)</dd>',
                              region, re.S):
            if mm.group(1) is not None:
                group = _txt(mm.group(1)).rstrip(":").strip()
                out["attributes"].setdefault(group, {})
                label = None
            elif mm.group(2) is not None:
                label = _txt(mm.group(2)).rstrip(":").strip()
                out["attributes"].setdefault(group, {}).setdefault(label, [])
            else:
                v = _txt(mm.group(3))
                if label is None:
                    out["attributes"].setdefault(group, {}).setdefault("_unlabeled", []).append(v)
                elif v:
                    out["attributes"][group][label].append(v)
    return out


def fetch_slug(slug):
    """-> (status, final_url, parsed|None). Raises http_cache.FetchError on transient failure."""
    url = f"{BASE}/plants/{slug}/"
    st, body, final = http_cache.get("ncsu", "plant_" + slug, url, kind="html")
    if st != 200:
        return st, final, None
    return st, final, parse_page(body)


def search(q):
    st, body, final = http_cache.get("ncsu", "search_" + q, f"{BASE}/find_a_plant/", params={"q": q}, kind="html")
    if st != 200 or not body:
        return []
    cards = []
    for m in re.finditer(r'<article class="plant plant-card">.*?<a class="plant-card_link" href="/plants/([^"/]+)/">\s*'
                         r'<h2>(.*?)</h2>', body, re.S):
        cards.append({"slug": m.group(1), "name": _txt(m.group(2))})
    return cards


def taxon_check(parsed, lookup, rank):
    """Does the page belong to one of the lookup names?
    lookup: list of (name, origin). Returns (verdict, matchedName, how)
      verdict: 'exact' (page name == lookup), 'synonym' (lookup listed under 'Previously known as'),
               'species-of-infra' (page is the species of an infraspecific lookup name), or None."""
    pn = parsed.get("pageName") or ""
    syns = parsed.get("synonyms") or []
    lvl = "genus" if rank in ("genus", "hybrid-cultivar") else None
    for nm, origin in lookup:
        if lvl == "genus":
            if len(pn.split()) == 1 and N.key(pn) == N.key(nm, "genus"):
                return "exact", nm, origin
            continue
        k = N.key(nm)
        if N.key(pn) == k or N.key(N.strip_author(pn)) == k:
            return "exact", nm, origin
        for s in syns:
            if N.key(N.strip_author(s)) == k or N.key(s) == k:
                return "synonym", nm, origin
    if lvl is None:
        for nm, origin in lookup:
            if len(nm.split()) > 2 and N.key(pn) == N.key(nm, "species") and len(N.key(pn).split()) == 2:
                return "species-of-infra", nm, origin
    return None, None, None


def lookup(lookup_names, rank, problems):
    """Find a verified NCSU page. lookup_names: list of (name, origin) in priority order.
    Returns dict or None. Appends notes to problems."""
    tried = []
    names_only = [n for n, _ in lookup_names]
    # 1) direct slugs
    slugs = []
    for nm, _ in lookup_names:
        base = nm if rank not in ("genus", "hybrid-cultivar") else nm.split()[0]
        s = slugify(base)
        if s not in slugs:
            slugs.append(s)
        if " var. " in base or " subsp. " in base:
            s2 = slugify(" ".join(base.split()[:2]))
            if s2 not in slugs:
                slugs.append(s2)
    candidates = []
    for s in slugs:
        try:
            st, final, parsed = fetch_slug(s)
        except http_cache.FetchError as e:
            problems.append(f"NCSU fetch failed for slug {s}: {e}")
            continue
        tried.append(f"/plants/{s}/ -> {st}")
        if parsed:
            v = taxon_check(parsed, lookup_names, rank)
            candidates.append((v, final, parsed, s))
            if v[0] in ("exact", "synonym"):
                break
    # 2) search fallback
    if not any(c[0][0] in ("exact", "synonym") for c in candidates):
        seen = {c[1] for c in candidates}
        qs = []
        for nm in names_only[:3]:
            q = nm.split()[0] if rank in ("genus", "hybrid-cultivar") else nm
            if q not in qs:
                qs.append(q)
        for q in qs:
            try:
                cards = search(q)
            except http_cache.FetchError as e:
                problems.append(f"NCSU search failed for {q}: {e}")
                continue
            tried.append(f"search '{q}' -> {len(cards)} cards")
            # only cards whose name is not obviously another genus/cultivar; fetch at most 3
            n = 0
            for c in cards:
                if n >= 3:
                    break
                if "'" in c["name"]:
                    continue
                # NCSU search returns an alphabetical listing of everything when nothing matches;
                # only open cards in a genus of one of the lookup names
                if N.key(c["name"], "genus") not in {N.key(x, "genus") for x in names_only}:
                    continue
                url = f"{BASE}/plants/{c['slug']}/"
                if url in seen:
                    continue
                seen.add(url)
                n += 1
                try:
                    st, final, parsed = fetch_slug(c["slug"])
                except http_cache.FetchError as e:
                    problems.append(f"NCSU fetch failed for slug {c['slug']}: {e}")
                    continue
                if parsed:
                    v = taxon_check(parsed, lookup_names, rank)
                    candidates.append((v, final, parsed, c["slug"]))
                    if v[0] in ("exact", "synonym"):
                        break
            if any(c[0][0] in ("exact", "synonym") for c in candidates):
                break
    best = None
    for pref in ("exact", "synonym", "species-of-infra"):
        best = next((c for c in candidates if c[0][0] == pref), None)
        if best:
            break
    if not best:
        unver = [f"{c[1]} (page name '{c[2].get('pageName')}')" for c in candidates]
        if unver:
            problems.append("NCSU pages found but not verified as this taxon: " + "; ".join(unver))
        return None
    (verdict, matched, origin), final, parsed, s = best
    if verdict == "species-of-infra":
        problems.append(f"NCSU page {final} is for the species '{parsed['pageName']}', not the infraspecific taxon '{matched}'")
    if origin not in ("botanical", "book-original", "aka", "gbif-accepted"):
        problems.append(f"NCSU page {final} matched via lookup name '{matched}' (origin: {origin}); confirm taxon")
    return {"url": final, "pageName": parsed["pageName"], "taxonMatch": verdict, "matchedLookupName": matched,
            "matchedNameOrigin": origin, "synonymsOnPage": parsed["synonyms"], "commonNames": parsed["commonNames"],
            "attributes": parsed["attributes"], "tags": parsed["tags"], "cultivarsOnPage": parsed["cultivars"],
            "description": parsed["description"], "tried": tried}
