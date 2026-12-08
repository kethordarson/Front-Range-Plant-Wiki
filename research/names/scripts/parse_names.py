"""Split each plants.json "botanical" string into name components to look up.

Output: research/names/components.json  (list, plants.json order)
Each component: {bookName, query, rank, cultivars, role}
  bookName : the component as written in the book (abbreviations expanded)
  query    : canonical name sent to the authorities (no cultivar, hybrid sign as 'x')
  rank     : 'genus' | 'species' | 'infraspecies' | 'hybrid-cultivar'
  cultivars: list of cultivar epithets attached to the component (kept verbatim)
  role     : 'main' | 'aka'  (aka = name given in parentheses as an alternative)
"""
import json, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = pathlib.Path(__file__).resolve().parents[1] / "components.json"

CULT = re.compile(r"'[^']+'")


def parse_part(part, last_genus):
    part = part.strip()
    m = re.match(r"^([A-Z])\.\s+(.*)$", part)
    if m and last_genus and last_genus[0] == m.group(1):
        part = f"{last_genus} {m.group(2)}"
    cultivars = CULT.findall(part)
    core = CULT.sub("", part).strip()
    core = re.sub(r"\s+", " ", core)
    toks = core.split(" ")
    genus = toks[0]
    rank = "genus"
    if len(toks) == 1:
        rank = "genus"
    elif toks[1] in ("x", "×") and len(toks) == 2:
        rank = "hybrid-cultivar"  # e.g. "Robinia x 'Idaho'": only the genus can be checked
        core = genus
    elif toks[1] in ("x", "×"):
        rank = "species"
        core = f"{genus} x {toks[2]}"
    elif len(toks) >= 4 and toks[2] in ("var.", "subsp.", "ssp."):
        rank = "infraspecies"
    elif toks[1] == "oncocyclus" and toks[-1] == "group":
        rank = "genus"  # "Iris oncocyclus group" = Iris sect. Oncocyclus; check the genus
        core = genus
    else:
        rank = "species"
    query = core if rank != "hybrid-cultivar" else genus
    return {"bookName": part, "query": query, "rank": rank, "cultivars": cultivars}, genus


def parse(botanical):
    comps = []
    main, aka = botanical, None
    m = re.match(r"^(.*?)\s*\(aka\s+(.*?)\)\s*$", botanical)
    if m:
        main, aka = m.group(1), m.group(2)
    if "/" in main:  # "Gilia/Ipomopsis"
        for g in main.split("/"):
            comps.append({"bookName": g.strip(), "query": g.strip(), "rank": "genus", "cultivars": [], "role": "main"})
        return comps
    last_genus = None
    for part in [p for p in main.split(",")]:
        part = part.strip()
        if not part:
            continue
        if part.startswith("'"):  # bare cultivar of previous component
            comps[-1]["cultivars"].append(part)
            continue
        c, last_genus = parse_part(part, last_genus)
        c["role"] = "main"
        comps.append(c)
    if aka:
        c, _ = parse_part(aka, last_genus)
        c["role"] = "aka"
        comps.append(c)
    return comps


def main():
    plants = json.loads((ROOT / "data" / "plants.json").read_text(encoding="utf-8"))["plants"]
    out = []
    for p in plants:
        out.append({"id": p["id"], "bookName": p["botanical"], "isGenusOnly": p["isGenusOnly"],
                    "coNative": p["coNative"], "components": parse(p["botanical"])})
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    n = sum(len(o["components"]) for o in out)
    print(f"{len(out)} plants, {n} components -> {OUT}")


if __name__ == "__main__":
    main()
