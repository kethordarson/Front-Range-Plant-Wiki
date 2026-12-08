#!/usr/bin/env python3
"""Stage-aware gallery pipeline: seedling / flowering / foliage / fruit photos from iNaturalist.

Accuracy over completeness: every photo is a *research-grade* iNaturalist observation with an
open (non-ND) license, and every photo must pass a human/agent visual review before it can be
selected. Stages that cannot be filled reliably are reported in ``missingStages`` so the site can
show a "manual search needed" placeholder.

The pipeline is split so the visual review happens between script runs:

  1. candidates  Resolve iNat taxa for each plant (native species only where the plant record says
                 natives and non-natives exist), query research-grade observations by phenology
                 annotation / seedling keywords, download 500 px "medium" candidates into a scratch
                 folder and write ``candidates.json``. Resumable: API responses are cached on disk,
                 finished plants are skipped unless --force.
  2. queue       List candidates that still lack a review (optionally split into N batches so the
                 review can be parallelized). Reviewers write ``reviews*.json`` files:
                   {"reviews": {"<plantId>:<photoId>": {"stage": "flowering", "framing": "close",
                                 "ok": true, "reason": "..."}}}
                 stage in {seedling, flowering, foliage, fruit, cones}; framing in {close, wide}.
  3. merge       Merge partial review files into ``reviews.json``.
  4. select      Fill stage/framing slots from approved photos -> ``selection.json``.
  5. download    Re-verify each chosen observation (research grade + license) via the API, download
                 the original, write ``images/gallery/<id>--<stage>-<n>.webp`` (<=1400 px) and
                 ``images/thumbs/<id>--<stage>-<n>.webp`` (<=400 px), and emit the gallery JSON
                 plus a markdown contact sheet.

Example (pilot):
  python scripts/fetch_stage_photos.py candidates --ids centranthus-ruber,artemisia
  python scripts/fetch_stage_photos.py queue --split 2
  # ... visual review writes research/photos/pilot/reviews_part*.json ...
  python scripts/fetch_stage_photos.py merge
  python scripts/fetch_stage_photos.py select
  python scripts/fetch_stage_photos.py download
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import threading
import time
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any

import requests
from PIL import Image

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from optimize_images import (  # noqa: E402
    DISPLAY_QUALITY,
    MAX_DISPLAY_EDGE,
    MAX_THUMB_EDGE,
    THUMB_QUALITY,
    to_rgb,
    verify_webp,
)

ROOT = SCRIPTS_DIR.parent
PLANTS_JSON = ROOT / "data" / "plants.json"
DEFAULT_OUT_DIR = ROOT / "research" / "photos" / "pilot"
# Review candidates + API cache. Gitignored, and deliberately outside images/ so that
# scripts/sync_images.py does not pick scratch files up into the media manifest.
SCRATCH_DIR = ROOT / "research" / "photos" / "_scratch"
CACHE_DIR = SCRATCH_DIR / "_api_cache"
GALLERY_DIR = ROOT / "images" / "gallery"
THUMBS_DIR = ROOT / "images" / "thumbs"

API = "https://api.inaturalist.org/v1"
USER_AGENT = "FrontRangePlantWiki/1.0 (personal research project)"
MIN_INTERVAL_S = 1.05  # <= 1 request/second to iNat (API and media)
REQUEST_TIMEOUT = 30

ALLOWED_LICENSES = ("cc0", "cc-by", "cc-by-sa", "cc-by-nc", "cc-by-nc-sa")
LICENSE_LABELS = {
    "cc0": "CC0", "cc-by": "CC BY", "cc-by-sa": "CC BY-SA",
    "cc-by-nc": "CC BY-NC", "cc-by-nc-sa": "CC BY-NC-SA",
}
COLORADO_PLACE_ID = 34

# Controlled terms (verified against /v1/controlled_terms at runtime, see verify_terms()).
TERM_FLOWERS_FRUITS = 12
VAL_FLOWERS = 13
VAL_FRUITS = 14
VAL_BUDS = 15
VAL_NO_FLOWERS = 21
EXPECTED_TERMS = {
    TERM_FLOWERS_FRUITS: {VAL_FLOWERS: "flowers", VAL_FRUITS: "fruits or seeds",
                          VAL_BUDS: "flower buds", VAL_NO_FLOWERS: "no flowers or fruits"},
}

# Candidate pools: (pool name, extra params, observations wanted, photos per observation).
ANNOTATED_POOLS = [
    ("flowering", {"term_id": TERM_FLOWERS_FRUITS, "term_value_id": VAL_FLOWERS}, 5, 2),
    ("foliage", {"term_id": TERM_FLOWERS_FRUITS, "term_value_id": VAL_NO_FLOWERS}, 5, 2),
    ("fruit", {"term_id": TERM_FLOWERS_FRUITS, "term_value_id": VAL_FRUITS}, 3, 1),
]
GENERAL_POOL = ("general", {}, 4, 2)
CONIFER_GENERAL_POOL = ("general", {}, 10, 2)
# There is no seedling annotation for plants; these free-text / observation-field queries are
# ordered by expected precision. Results are only *hints* - the visual review decides.
SEEDLING_QUERIES: list[dict[str, str]] = [
    {"q": "seedling"},
    {"q": "cotyledons"},
    {"field:Plant life stage": "Seedling"},
    {"field:Seedling?": "yes"},
    {"q": "sapling"},
    {"q": "juvenile"},
    {"q": "sprout"},
    {"q": "germination"},
    {"q": "semis"},
    {"q": "young"},
]
SEEDLING_MAX_PHOTOS = 10
SEEDLING_PHOTOS_PER_OBS = 2

STAGES = ("seedling", "flowering", "foliage", "fruit", "cones")
FRAMINGS = ("close", "wide")
MAX_GALLERY = 6
MIN_GALLERY = 4

# ---------------------------------------------------------------------------
# HTTP: polite, throttled, cached
# ---------------------------------------------------------------------------

_session: requests.Session | None = None
_throttle_lock = threading.Lock()
_last_request = 0.0
STATS = {"api_calls": 0, "api_cache_hits": 0, "media_downloads": 0}


def _get_session() -> requests.Session:
    global _session
    if _session is None:
        _session = requests.Session()
        _session.headers.update({"User-Agent": USER_AGENT})
    return _session


def _throttle() -> None:
    global _last_request
    with _throttle_lock:
        wait = MIN_INTERVAL_S - (time.monotonic() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.monotonic()


def _http_get(url: str, params: dict[str, Any] | None = None, max_retries: int = 4) -> requests.Response | None:
    for attempt in range(max_retries):
        _throttle()
        try:
            resp = _get_session().get(url, params=params, timeout=REQUEST_TIMEOUT)
        except requests.RequestException:
            time.sleep(2 + 2 * attempt)
            continue
        if resp.status_code == 200:
            return resp
        if resp.status_code == 429 or resp.status_code >= 500:
            time.sleep(5 * (attempt + 1))
            continue
        return None
    return None


def api_get(path: str, use_cache: bool = True, **params: Any) -> dict[str, Any]:
    """GET an iNat API v1 endpoint with on-disk caching (makes runs resumable)."""
    params = {k: v for k, v in params.items() if v is not None}
    key_src = path + "?" + json.dumps(params, sort_keys=True, default=str)
    cache_path = CACHE_DIR / (hashlib.sha1(key_src.encode("utf-8")).hexdigest() + ".json")
    if use_cache and cache_path.exists():
        STATS["api_cache_hits"] += 1
        return json.loads(cache_path.read_text(encoding="utf-8"))
    resp = _http_get(f"{API}/{path}", params=params)
    STATS["api_calls"] += 1
    if resp is None:
        raise RuntimeError(f"iNat API request failed: {path} {params}")
    data = resp.json()
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(data), encoding="utf-8")
    return data


def download_bytes(url: str) -> bytes | None:
    resp = _http_get(url)
    STATS["media_downloads"] += 1
    return resp.content if resp is not None else None


# ---------------------------------------------------------------------------
# Plant records -> target taxa
# ---------------------------------------------------------------------------

def load_plants() -> dict[str, dict[str, Any]]:
    data = json.loads(PLANTS_JSON.read_text(encoding="utf-8"))
    return {p["id"]: p for p in data["plants"]}


def _split_top_level(text: str, seps: str = ",;/") -> list[str]:
    """Split on separators that are not inside parentheses."""
    parts, depth, cur = [], 0, []
    for ch in text:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        if ch in seps and depth == 0:
            parts.append("".join(cur))
            cur = []
        else:
            cur.append(ch)
    parts.append("".join(cur))
    return [p.strip() for p in parts if p.strip()]


def parse_species_list(text: str, default_genus: str | None) -> list[str]:
    """Parse 'A. tridentata (big sagebrush), A. frigida, Gilia sinuata' into full binomials."""
    genus_by_initial: dict[str, str] = {}
    if default_genus:
        genus_by_initial[default_genus[0].upper()] = default_genus
    names: list[str] = []
    for part in _split_top_level(text):
        part = re.sub(r"\([^)]*\)", "", part)          # drop common names / notes
        part = re.sub(r"'[^']*'", "", part)            # drop cultivar names
        part = re.sub(r"\b(?:incl|aka|syn|formerly)\b.*$", "", part, flags=re.I)
        part = " ".join(part.split()).strip(" .;")
        if not part:
            continue
        m = re.match(r"^([A-Z])\.\s+(.+)$", part)
        if m:
            genus = genus_by_initial.get(m.group(1))
            if not genus:
                continue
            part = f"{genus} {m.group(2)}"
        tokens = part.split()
        if len(tokens) < 2 or tokens[1] in ("x", "×") and len(tokens) < 3:
            continue  # bare genus or unnamed hybrid cultivar ("R. x")
        genus_by_initial[tokens[0][0].upper()] = tokens[0]
        names.append(part)
    seen: set[str] = set()
    return [n for n in names if not (n in seen or seen.add(n))]


def _normalize_name(name: str) -> str:
    name = name.replace(" x ", " × ")
    name = re.sub(r"\b(?:var|ssp|subsp|f)\.\s*", "", name)
    return " ".join(name.split()).lower()


def resolve_taxon(name: str, want_genus: bool = False) -> dict[str, Any] | None:
    """Resolve a name to an active iNat plant taxon by exact name or exact synonym match."""
    target = _normalize_name(name)
    data = api_get("taxa", q=target, per_page=10, is_active="true")
    results = [t for t in data.get("results", []) if t.get("iconic_taxon_name") == "Plantae"]
    ranks_ok = ("genus",) if want_genus else ("species", "subspecies", "variety", "form", "hybrid")
    for t in results:
        if t.get("rank") in ranks_ok and _normalize_name(t.get("name", "")) == target:
            return t
    for t in results:  # accepted name differs (e.g. Erianthus ravennae -> Tripidium ravennae)
        if t.get("rank") in ranks_ok and _normalize_name(t.get("matched_term") or "") == target:
            return t
    return None


def stage_scheme_for(taxon_id: int) -> str:
    data = api_get(f"taxa/{taxon_id}")
    res = (data.get("results") or [{}])[0]
    names = {a.get("name") for a in res.get("ancestors", [])} | {res.get("name")}
    if names & {"Pinopsida", "Pinales", "Cupressaceae", "Pinaceae", "Gnetopsida", "Ephedraceae"}:
        return "conifer"
    if names & {"Polypodiopsida"}:
        return "fern"
    if "Poaceae" in names:
        return "grass"
    return "flowering"


REQUIRED_STAGES = {
    "flowering": ["seedling", "flowering", "foliage"],
    "grass": ["seedling", "flowering", "foliage"],  # flowering = inflorescence / seed heads
    "conifer": ["seedling", "foliage", "cones"],    # flowering not applicable
    "fern": ["seedling", "foliage"],
}


def plan_plant(plant: dict[str, Any]) -> dict[str, Any]:
    """Decide which taxa to photograph for a plant record, and whether to prefer Colorado."""
    plan: dict[str, Any] = {
        "botanical": plant["botanical"], "coNative": plant.get("coNative"),
        "isGenusOnly": bool(plant.get("isGenusOnly")), "targetTaxa": [], "notes": [],
    }
    co = plant.get("coNative")
    if co == "Borderline":
        plan["skipped"] = "coNative=Borderline: rules pending owner decision"
        return plan
    genus = plant.get("genus") or plant["botanical"].split()[0]

    if co == "Some spp.":
        if not plant.get("nativeSpp"):
            plan["skipped"] = "coNative='Some spp.' but nativeSpp is empty"
            return plan
        names = parse_species_list(plant["nativeSpp"], genus)
        plan["natives"] = True
        plan["notes"].append("Some spp.: only species listed in nativeSpp are photographed")
    elif plant.get("isGenusOnly"):
        names = []
        plan["natives"] = co == "Yes"
    else:
        names = parse_species_list(plant["botanical"], genus)
        plan["natives"] = co == "Yes"

    if names:
        for n in names:
            t = resolve_taxon(n)
            if t is None:
                plan["notes"].append(f"could not resolve '{n}' to an exact iNat taxon - skipped")
                continue
            plan["targetTaxa"].append({"id": t["id"], "name": t["name"], "rank": t["rank"], "query": n})
        plan["genusQuery"] = False
    else:
        t = resolve_taxon(genus, want_genus=True)
        if t is not None:
            plan["targetTaxa"].append({"id": t["id"], "name": t["name"], "rank": t["rank"], "query": genus})
        plan["genusQuery"] = True
        if plan["natives"]:
            plan["notes"].append("genus entry, coNative=Yes: Colorado observations with native=true only")

    if not plan["targetTaxa"]:
        plan["skipped"] = "no target taxa resolved"
        return plan
    plan["stageScheme"] = stage_scheme_for(plan["targetTaxa"][0]["id"])
    plan["requiredStages"] = REQUIRED_STAGES[plan["stageScheme"]]
    return plan


# ---------------------------------------------------------------------------
# Candidate gathering
# ---------------------------------------------------------------------------

_TERM_LABELS: dict[tuple[int, int], str] = {}


def verify_terms() -> None:
    data = api_get("controlled_terms")
    found: dict[int, dict[int, str]] = {}
    for term in data.get("results", []):
        for val in term.get("values", []):
            found.setdefault(term["id"], {})[val["id"]] = val["label"].lower()
            _TERM_LABELS[(term["id"], val["id"])] = f"{term['label']}: {val['label']}"
    for term_id, vals in EXPECTED_TERMS.items():
        for val_id, label in vals.items():
            if found.get(term_id, {}).get(val_id) != label:
                raise RuntimeError(f"iNat controlled term {term_id}={val_id} is not '{label}' "
                                   f"(got {found.get(term_id, {}).get(val_id)!r}); update constants")


def _base_obs_params(plan: dict[str, Any]) -> dict[str, Any]:
    p: dict[str, Any] = {
        "taxon_id": ",".join(str(t["id"]) for t in plan["targetTaxa"]),
        "quality_grade": "research",
        "photos": "true",
        "photo_license": ",".join(ALLOWED_LICENSES),
        "captive": "false",
        "order_by": "votes",
    }
    if plan.get("genusQuery"):
        p["hrank"] = "species"  # identified at species level or below, so the exact taxon is known
        if plan.get("natives"):
            p["place_id"] = COLORADO_PLACE_ID
            p["native"] = "true"
    return p


def _query_observations(plan: dict[str, Any], extra: dict[str, Any], want: int) -> tuple[list[dict], list[str]]:
    """Query observations, preferring Colorado for native taxa. Returns (observations, query labels)."""
    base = _base_obs_params(plan)
    base.update(extra)
    out: list[dict] = []
    labels: list[str] = []
    seen: set[int] = set()
    scopes: list[dict[str, Any]] = []
    if plan.get("natives") and "place_id" not in base:
        scopes.append({"place_id": COLORADO_PLACE_ID})
    scopes.append({})
    for scope in scopes:
        if len(out) >= want:
            break
        params = dict(base, **scope, per_page=min(200, want * 3))
        data = api_get("observations", **params)
        labels.append(("CO " if scope or "place_id" in base else "global ") + json.dumps(extra, sort_keys=True))
        for obs in data.get("results", []):
            if obs["id"] not in seen:
                seen.add(obs["id"])
                out.append(obs)
    return out, labels


def _photo_urls(photo: dict[str, Any]) -> tuple[str, str]:
    url = photo.get("url") or ""
    return url.replace("/square.", "/medium."), url.replace("/square.", "/original.")


def _obs_url(obs_id: int) -> str:
    return f"https://www.inaturalist.org/observations/{obs_id}"


def _candidate_from(plant_id: str, plan: dict[str, Any], obs: dict[str, Any], photo: dict[str, Any],
                    position: int, pool: str, query: str) -> dict[str, Any]:
    taxon = obs.get("taxon") or {}
    medium, original = _photo_urls(photo)
    annotations = []
    for a in obs.get("annotations") or []:
        if a.get("vote_score", 0) < 0:
            continue
        key = (a.get("controlled_attribute_id"), a.get("controlled_value_id"))
        annotations.append(_TERM_LABELS.get(key, f"{key[0]}={key[1]}"))
    desc = re.sub(r"<[^>]+>", " ", obs.get("description") or "")
    return {
        "key": f"{plant_id}:{photo['id']}",
        "plantId": plant_id,
        "photoId": photo["id"],
        "observationId": obs["id"],
        "observationUrl": _obs_url(obs["id"]),  # obs["uri"] is http:// for old observations
        "qualityGrade": obs.get("quality_grade"),
        "pool": pool,
        "query": query,
        "photoPosition": position,
        "photoCount": len(obs.get("photos") or []),
        "taxonId": taxon.get("id"),
        "taxon": taxon.get("name"),
        "taxonRank": taxon.get("rank"),
        "taxonCommon": taxon.get("preferred_common_name"),
        "license": photo.get("license_code"),
        "attribution": photo.get("attribution"),
        "annotations": annotations,
        "placeGuess": obs.get("place_guess"),
        "inColorado": COLORADO_PLACE_ID in (obs.get("place_ids") or []),
        "observedOn": obs.get("observed_on"),
        "faves": obs.get("faves_count", 0),
        "description": " ".join(desc.split())[:240],
        "tags": obs.get("tags") or [],
        "mediumUrl": medium,
        "originalUrl": original,
        "originalDimensions": photo.get("original_dimensions"),
        "localPath": None,
    }


def _usable_photos(obs: dict[str, Any], max_photos: int) -> list[tuple[int, dict]]:
    out = []
    for i, ph in enumerate(obs.get("photos") or []):
        if ph.get("license_code") not in ALLOWED_LICENSES or ph.get("hidden") or ph.get("flags"):
            continue
        if not ph.get("url"):
            continue
        out.append((i, ph))
        if len(out) >= max_photos:
            break
    return out


def _target_taxon_ok(plan: dict[str, Any], obs: dict[str, Any]) -> bool:
    taxon = obs.get("taxon") or {}
    ancestors = set(taxon.get("ancestor_ids") or []) | {taxon.get("id")}
    if not any(t["id"] in ancestors for t in plan["targetTaxa"]):
        return False
    if plan.get("genusQuery") and (taxon.get("rank_level") or 99) > 10:
        return False
    return obs.get("quality_grade") == "research"


def gather_candidates(plant_id: str, plan: dict[str, Any]) -> list[dict[str, Any]]:
    cands: list[dict[str, Any]] = []
    used_obs: set[int] = set()
    seen_photos: set[int] = set()

    def add_from(obs_list: list[dict], pool: str, query: str, want_obs: int, per_obs: int,
                 max_photos: int | None = None) -> None:
        taken = 0
        for obs in obs_list:
            if taken >= want_obs or (max_photos is not None and
                                     sum(c["pool"] == pool for c in cands) >= max_photos):
                return
            if obs["id"] in used_obs or not _target_taxon_ok(plan, obs):
                continue
            photos = [(i, ph) for i, ph in _usable_photos(obs, per_obs) if ph["id"] not in seen_photos]
            if max_photos is not None:
                photos = photos[:max_photos - sum(c["pool"] == pool for c in cands)]
            if not photos:
                continue
            used_obs.add(obs["id"])
            taken += 1
            for i, ph in photos:
                seen_photos.add(ph["id"])
                cands.append(_candidate_from(plant_id, plan, obs, ph, i, pool, query))

    scheme = plan["stageScheme"]
    if scheme in ("flowering", "grass"):
        for pool, extra, want, per_obs in ANNOTATED_POOLS:
            obs_list, labels = _query_observations(plan, extra, want)
            add_from(obs_list, pool, " | ".join(labels), want, per_obs)
    pool, extra, want, per_obs = CONIFER_GENERAL_POOL if scheme == "conifer" else GENERAL_POOL
    obs_list, labels = _query_observations(plan, extra, want)
    add_from(obs_list, pool, " | ".join(labels), want, per_obs)

    for extra in SEEDLING_QUERIES:
        if sum(c["pool"] == "seedling" for c in cands) >= SEEDLING_MAX_PHOTOS:
            break
        base = _base_obs_params(plan)
        base.update(extra, per_page=30)
        data = api_get("observations", **base)
        add_from(data.get("results", []), "seedling", json.dumps(extra), 99, SEEDLING_PHOTOS_PER_OBS,
                 max_photos=SEEDLING_MAX_PHOTOS)
    return cands


def download_candidate_images(cands: list[dict[str, Any]]) -> None:
    for c in cands:
        dest = SCRATCH_DIR / c["plantId"] / f"{c['photoId']}.jpg"
        rel = dest.relative_to(ROOT).as_posix()
        if dest.exists() and dest.stat().st_size > 0:
            c["localPath"] = rel
            continue
        data = download_bytes(c["mediumUrl"])
        if not data:
            continue
        try:
            with Image.open(BytesIO(data)) as im:
                rgb = to_rgb(im)
                dest.parent.mkdir(parents=True, exist_ok=True)
                rgb.save(dest, format="JPEG", quality=88)
            c["localPath"] = rel
        except Exception:
            continue


def _read_json(path: Path, default: Any) -> Any:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def cmd_candidates(args: argparse.Namespace) -> int:
    plants = load_plants()
    ids = [i.strip() for i in args.ids.split(",") if i.strip()]
    missing = [i for i in ids if i not in plants]
    if missing:
        print(f"Unknown plant ids: {missing}", file=sys.stderr)
        return 1
    out_path = args.out_dir / "candidates.json"
    doc = _read_json(out_path, {"plants": {}})
    verify_terms()
    for pid in ids:
        if pid in doc["plants"] and not args.force:
            print(f"[skip] {pid}: already in {out_path.name}")
            continue
        before = dict(STATS)
        plan = plan_plant(plants[pid])
        if plan.get("skipped"):
            print(f"[skip] {pid}: {plan['skipped']}")
            doc["plants"][pid] = dict(plan, candidates=[])
            _write_json(out_path, doc)
            continue
        cands = gather_candidates(pid, plan)
        download_candidate_images(cands)
        plan["candidates"] = [c for c in cands if c["localPath"]]
        plan["cost"] = {k: STATS[k] - before[k] for k in STATS}
        doc["plants"][pid] = plan
        doc["generatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        _write_json(out_path, doc)  # checkpoint after every plant
        by_pool: dict[str, int] = {}
        for c in plan["candidates"]:
            by_pool[c["pool"]] = by_pool.get(c["pool"], 0) + 1
        taxa = ", ".join(t["name"] for t in plan["targetTaxa"])
        print(f"[ok] {pid} ({plan['stageScheme']}; {taxa}): {len(plan['candidates'])} candidates {by_pool} "
              f"cost={plan['cost']}")
    return 0


# ---------------------------------------------------------------------------
# Review queue / merge
# ---------------------------------------------------------------------------

def _all_reviews(out_dir: Path) -> dict[str, dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for path in sorted(out_dir.glob("reviews*.json")):
        merged.update(_read_json(path, {}).get("reviews", {}))
    return merged


def cmd_queue(args: argparse.Namespace) -> int:
    doc = _read_json(args.out_dir / "candidates.json", {"plants": {}})
    reviews = _all_reviews(args.out_dir)
    pending = []
    for pid, plan in doc["plants"].items():
        for c in plan.get("candidates", []):
            if c["key"] not in reviews:
                pending.append({
                    "key": c["key"], "image": c["localPath"], "plantId": pid, "botanical": plan["botanical"],
                    "stageScheme": plan.get("stageScheme"), "taxon": c["taxon"], "pool": c["pool"],
                    "annotations": c["annotations"], "description": c["description"],
                })
    n = max(1, args.split)
    # Keep each plant's candidates in one batch so a reviewer sees the whole set for a plant.
    by_plant: dict[str, list] = {}
    for p in pending:
        by_plant.setdefault(p["plantId"], []).append(p)
    batches: list[list] = [[] for _ in range(n)]
    for pid in sorted(by_plant, key=lambda k: -len(by_plant[k])):
        min(batches, key=len).extend(by_plant[pid])
    for i, batch in enumerate(batches):
        path = args.out_dir / f"review_queue_{i + 1}.json"
        _write_json(path, {"items": batch})
        plants_in = sorted({b["plantId"] for b in batch})
        print(f"{path.relative_to(ROOT)}: {len(batch)} images, plants={plants_in}")
    print(f"Total pending: {len(pending)} (already reviewed: {len(reviews)})")
    return 0


def cmd_merge(args: argparse.Namespace) -> int:
    merged: dict[str, dict[str, Any]] = {}
    parts = [p for p in sorted(args.out_dir.glob("reviews_*.json"))]
    base = _read_json(args.out_dir / "reviews.json", {}).get("reviews", {})
    merged.update(base)
    for path in parts:
        merged.update(_read_json(path, {}).get("reviews", {}))
    bad = {k: v for k, v in merged.items()
           if v.get("ok") and (v.get("stage") not in STAGES or v.get("framing") not in FRAMINGS)}
    if bad:
        print(f"Invalid approved reviews (stage/framing): {list(bad)[:10]}", file=sys.stderr)
        return 1
    _write_json(args.out_dir / "reviews.json", {"reviews": dict(sorted(merged.items()))})
    print(f"reviews.json: {len(merged)} reviews ({sum(bool(v.get('ok')) for v in merged.values())} approved) "
          f"from {len(parts)} part files")
    return 0


# ---------------------------------------------------------------------------
# Selection
# ---------------------------------------------------------------------------

SLOTS = {
    "flowering": [("seedling", None), ("flowering", "close"), ("flowering", "wide"),
                  ("foliage", "wide"), ("foliage", "close"), ("fruit", None)],
    "grass": [("seedling", None), ("flowering", "close"), ("flowering", "wide"),
              ("foliage", "wide"), ("foliage", "close")],
    "conifer": [("seedling", None), ("foliage", "close"), ("foliage", "wide"),
                ("cones", "close"), ("cones", "wide")],
    "fern": [("seedling", None), ("foliage", "close"), ("foliage", "wide")],
}
POOL_STAGE_HINT = {"flowering": "flowering", "foliage": "foliage", "fruit": "fruit", "seedling": "seedling"}


def _norm_stage(stage: str | None, scheme: str) -> str | None:
    if scheme == "conifer" and stage == "fruit":
        return "cones"
    if scheme != "conifer" and stage == "cones":
        return "fruit"
    return stage


def select_for_plant(plan: dict[str, Any], reviews: dict[str, dict[str, Any]]) -> dict[str, Any]:
    scheme = plan["stageScheme"]
    approved = []
    for c in plan.get("candidates", []):
        r = reviews.get(c["key"])
        if not r or not r.get("ok"):
            continue
        approved.append(dict(c, stage=_norm_stage(r["stage"], scheme), framing=r["framing"],
                             reviewReason=r.get("reason", "")))

    def score(c: dict[str, Any]) -> float:
        s = 0.0
        if POOL_STAGE_HINT.get(c["pool"]) == c["stage"]:
            s += 2  # annotation / query agrees with the visual review
        if plan.get("natives") and c["inColorado"]:
            s += 1
        s += min(c.get("faves") or 0, 10) / 10
        return s

    chosen: list[dict[str, Any]] = []

    def pick(cands: list[dict[str, Any]]) -> dict[str, Any] | None:
        used_obs = {c["observationId"] for c in chosen}
        used_taxa = {c["taxonId"] for c in chosen}
        pool = [c for c in cands if c["key"] not in {x["key"] for x in chosen}]
        if not pool:
            return None
        return max(pool, key=lambda c: (c["observationId"] not in used_obs,
                                        c["taxonId"] not in used_taxa, score(c)))

    for stage, framing in SLOTS[scheme]:
        if len(chosen) >= MAX_GALLERY:
            break
        c = pick([a for a in approved if a["stage"] == stage and (framing is None or a["framing"] == framing)])
        if c:
            chosen.append(dict(c, slot=f"{stage}/{framing or 'any'}"))
    required = plan["requiredStages"]
    while len(chosen) < MIN_GALLERY:  # top up with extra required-stage photos
        c = pick([a for a in approved if a["stage"] in required])
        if not c:
            break
        chosen.append(dict(c, slot=f"{c['stage']}/extra"))

    have_stages = {c["stage"] for c in chosen}
    have_framing = {c["framing"] for c in chosen}
    order = {s: i for i, s in enumerate(STAGES)}
    chosen.sort(key=lambda c: (order.get(c["stage"], 9), c["framing"] != "wide"))
    return {
        "botanical": plan["botanical"], "coNative": plan["coNative"], "stageScheme": scheme,
        "requiredStages": required,
        "chosen": chosen,
        "missingStages": [s for s in required if s not in have_stages],
        "missingFraming": [f for f in FRAMINGS if f not in have_framing],
        "approvedCount": len(approved), "candidateCount": len(plan.get("candidates", [])),
        "approvedByStage": {s: sum(a["stage"] == s for a in approved) for s in STAGES
                            if any(a["stage"] == s for a in approved)},
    }


def cmd_select(args: argparse.Namespace) -> int:
    doc = _read_json(args.out_dir / "candidates.json", {"plants": {}})
    reviews = _read_json(args.out_dir / "reviews.json", {}).get("reviews", {})
    out: dict[str, Any] = {}
    for pid, plan in doc["plants"].items():
        if plan.get("skipped"):
            out[pid] = {"botanical": plan["botanical"], "skipped": plan["skipped"], "chosen": []}
            continue
        unreviewed = [c["key"] for c in plan.get("candidates", []) if c["key"] not in reviews]
        if unreviewed and not args.allow_unreviewed:
            print(f"{pid}: {len(unreviewed)} candidates not reviewed yet (run queue/merge)", file=sys.stderr)
            return 1
        out[pid] = select_for_plant(plan, reviews)
        s = out[pid]
        print(f"{pid}: {len(s['chosen'])} chosen ({', '.join(c['slot'] for c in s['chosen'])}); "
              f"missing stages={s['missingStages']} framing={s['missingFraming']}")
    _write_json(args.out_dir / "selection.json", out)
    return 0


# ---------------------------------------------------------------------------
# Download, verify, emit gallery JSON + summary
# ---------------------------------------------------------------------------

def _verify_observations(obs_ids: list[int]) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    for i in range(0, len(obs_ids), 100):
        chunk = obs_ids[i:i + 100]
        data = api_get("observations", use_cache=False, id=",".join(map(str, chunk)), per_page=len(chunk))
        for obs in data.get("results", []):
            out[obs["id"]] = obs
    return out


def _save_webp(img_bytes: bytes, dest: Path, max_edge: int, quality: int) -> tuple[int, int]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(BytesIO(img_bytes)) as im:
        rgb = to_rgb(im)
        if max(rgb.size) > max_edge:
            rgb.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        rgb.save(dest, format="WEBP", quality=quality, method=4)
    dims = verify_webp(dest)
    if dims is None:
        raise RuntimeError(f"WebP verification failed: {dest}")
    return dims


def cmd_download(args: argparse.Namespace) -> int:
    selection = _read_json(args.out_dir / "selection.json", {})
    all_obs = sorted({c["observationId"] for s in selection.values() for c in s.get("chosen", [])})
    live = _verify_observations(all_obs)
    ledger_path = SCRATCH_DIR / "downloaded_photo_ids.json"  # output file name -> iNat photo id
    ledger: dict[str, int] = _read_json(ledger_path, {})
    gallery: dict[str, Any] = {}
    problems: list[str] = []
    for pid, sel in selection.items():
        if sel.get("skipped"):
            gallery[pid] = {"botanical": sel["botanical"], "skipped": sel["skipped"], "items": []}
            continue
        items = []
        counters: dict[str, int] = {}
        for c in sel["chosen"]:
            obs = live.get(c["observationId"])
            photo = next((p for p in (obs or {}).get("photos", []) if p["id"] == c["photoId"]), None)
            if not obs or obs.get("quality_grade") != "research" or not photo \
                    or photo.get("license_code") not in ALLOWED_LICENSES:
                problems.append(f"{c['key']}: failed re-verification (grade/license/photo changed) - dropped")
                continue
            counters[c["stage"]] = counters.get(c["stage"], 0) + 1
            name = f"{pid}--{c['stage']}-{counters[c['stage']]}.webp"
            dest = GALLERY_DIR / name
            thumb = THUMBS_DIR / name
            stale = ledger.get(name) != c["photoId"]  # name reused for a different photo
            if args.force or stale or verify_webp(dest) is None or verify_webp(thumb) is None:
                data = download_bytes(_photo_urls(photo)[1]) or download_bytes(_photo_urls(photo)[0].replace("/medium.", "/large."))
                if not data:
                    problems.append(f"{c['key']}: download failed - dropped")
                    counters[c["stage"]] -= 1
                    continue
                w, h = _save_webp(data, dest, MAX_DISPLAY_EDGE, DISPLAY_QUALITY)
                _save_webp(data, thumb, MAX_THUMB_EDGE, THUMB_QUALITY)
                ledger[name] = c["photoId"]
                _write_json(ledger_path, ledger)
            else:
                w, h = verify_webp(dest)
            items.append({
                "path": dest.relative_to(ROOT).as_posix(),
                "thumb": thumb.relative_to(ROOT).as_posix(),
                "width": w, "height": h,
                "stage": c["stage"], "framing": c["framing"],
                "taxon": (obs.get("taxon") or {}).get("name") or c["taxon"],
                "source": "iNaturalist",
                "sourceUrl": _obs_url(c["observationId"]),
                "attribution": photo.get("attribution"),
                "license": photo.get("license_code"),
                "photoId": c["photoId"],
                "qualityGrade": obs.get("quality_grade"),
            })
        have = {it["stage"] for it in items}
        missing = [s for s in sel["requiredStages"] if s not in have]
        gallery[pid] = {
            "botanical": sel["botanical"], "coNative": sel["coNative"], "stageScheme": sel["stageScheme"],
            "requiredStages": sel["requiredStages"], "items": items, "missingStages": missing,
            "missingFraming": [f for f in FRAMINGS if f not in {it["framing"] for it in items}],
        }
    gallery_path = args.out_dir / args.gallery_name
    _write_json(gallery_path, gallery)
    write_summary(args.out_dir, gallery, selection)
    print(f"Wrote {gallery_path.relative_to(ROOT)} ({sum(len(g['items']) for g in gallery.values())} photos)")
    for p in problems:
        print("PROBLEM:", p)
    print(f"API calls: {STATS['api_calls']}, media downloads: {STATS['media_downloads']}")
    return 0 if not problems else 2


def write_summary(out_dir: Path, gallery: dict[str, Any], selection: dict[str, Any]) -> None:
    lines = ["# Stage-photo pilot: contact sheet", "",
             "Generated by `scripts/fetch_stage_photos.py`. All photos are research-grade iNaturalist "
             "observations with CC0/CC BY/CC BY-SA/CC BY-NC/CC BY-NC-SA licenses, visually reviewed for "
             "stage, framing and plausibility of the identification. Thumbnails below hot-link the "
             "iNaturalist 'small' rendition; the site uses local WebP copies.", ""]
    lines.append("| Plant | Scheme | Photos | Missing stages | Missing framing |")
    lines.append("|---|---|---|---|---|")
    for pid, g in gallery.items():
        if g.get("skipped"):
            lines.append(f"| {pid} | skipped | 0 | {g['skipped']} | |")
            continue
        lines.append(f"| {pid} | {g['stageScheme']} | {len(g['items'])} | "
                     f"{', '.join(g['missingStages']) or '-'} | {', '.join(g['missingFraming']) or '-'} |")
    for pid, g in gallery.items():
        sel = selection.get(pid, {})
        lines += ["", f"## {pid} - *{g['botanical']}* (coNative: {g.get('coNative')})", ""]
        if g.get("skipped"):
            lines.append(f"Skipped: {g['skipped']}")
            continue
        lines.append(f"Candidates reviewed: {sel.get('candidateCount')}, approved: {sel.get('approvedCount')} "
                     f"{sel.get('approvedByStage')}. Missing stages: "
                     f"**{', '.join(g['missingStages']) or 'none'}** (placeholder / manual search needed).")
        lines.append("")
        lines.append("| | Stage | Framing | Taxon | License | Attribution | Observation |")
        lines.append("|---|---|---|---|---|---|---|")
        medium_by_photo = {c["photoId"]: c["mediumUrl"] for c in sel.get("chosen", [])}
        for it in g["items"]:
            small = medium_by_photo.get(it["photoId"], "").replace("/medium.", "/small.")
            lic = LICENSE_LABELS.get(it["license"], it["license"])
            lines.append(f"| ![]({small}) | {it['stage']} | {it['framing']} | *{it['taxon']}* | {lic} | "
                         f"{it['attribution']} | [{it['sourceUrl'].rsplit('/', 1)[-1]}]({it['sourceUrl']}) |")
    (out_dir / "pilot_summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def cmd_verify(args: argparse.Namespace) -> int:
    gallery = _read_json(args.out_dir / args.gallery_name, {})
    obs_ids = []
    for g in gallery.values():
        for it in g.get("items", []):
            obs_ids.append(int(it["sourceUrl"].rsplit("/", 1)[-1]))
    live = _verify_observations(sorted(set(obs_ids)))
    errors = 0
    for pid, g in gallery.items():
        for it in g.get("items", []):
            oid = int(it["sourceUrl"].rsplit("/", 1)[-1])
            obs = live.get(oid) or {}
            checks = {
                "license": it.get("license") in ALLOWED_LICENSES,
                "attribution": bool(it.get("attribution")),
                "sourceUrl": it.get("sourceUrl", "").startswith("https://www.inaturalist.org/observations/"),
                "research": obs.get("quality_grade") == "research",
                "photo_on_obs": any(p["id"] == it["photoId"] for p in obs.get("photos", [])),
                "file": verify_webp(ROOT / it["path"]) is not None and verify_webp(ROOT / it["thumb"]) is not None,
            }
            bad = [k for k, ok in checks.items() if not ok]
            if bad:
                errors += 1
                print(f"FAIL {pid} {it['path']}: {bad}")
    print(f"Verified {len(obs_ids)} photos, {errors} failures (API calls: {STATS['api_calls']})")
    return 0 if errors == 0 else 2


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("candidates", help="resolve taxa, query iNat, download review candidates")
    p.add_argument("--ids", required=True, help="comma-separated plant ids from data/plants.json")
    p.add_argument("--force", action="store_true", help="regenerate plants already in candidates.json")
    p = sub.add_parser("queue", help="list unreviewed candidates, split into review batches")
    p.add_argument("--split", type=int, default=1)
    sub.add_parser("merge", help="merge reviews_*.json into reviews.json")
    p = sub.add_parser("select", help="fill stage/framing slots from approved reviews")
    p.add_argument("--allow-unreviewed", action="store_true")
    p = sub.add_parser("download", help="verify, download and convert chosen photos; emit gallery JSON")
    p.add_argument("--force", action="store_true")
    p.add_argument("--gallery-name", default="gallery_pilot.json")
    p = sub.add_parser("verify", help="re-check license/attribution/research grade of the gallery JSON")
    p.add_argument("--gallery-name", default="gallery_pilot.json")
    args = ap.parse_args()
    args.out_dir = args.out_dir.resolve()
    return {"candidates": cmd_candidates, "queue": cmd_queue, "merge": cmd_merge, "select": cmd_select,
            "download": cmd_download, "verify": cmd_verify}[args.cmd](args)


if __name__ == "__main__":
    raise SystemExit(main())
