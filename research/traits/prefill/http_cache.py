"""Polite cached HTTP GET shared by the prefill scripts.

- On-disk cache under research/traits/prefill/cache/<source>/ ; reruns make no network calls.
- >= MIN_INTERVAL seconds between requests to the same host (thread-safe).
- User-Agent: FrontRangePlantWiki/1.0 (personal research project)
- Successful (2xx) and definitive 404/410 responses are cached (with a .meta.json
  holding status / final URL). Transient failures (429/5xx/timeouts) are NOT cached; they raise.
"""
import hashlib
import json
import pathlib
import re
import threading
import time

import requests

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE / "cache"
UA = {"User-Agent": "FrontRangePlantWiki/1.0 (personal research project)"}
MIN_INTERVAL = {"default": 1.1, "plants.ces.ncsu.edu": 1.5}
_last = {}
_locks = {}
_glock = threading.Lock()
NETWORK = {"count": 0}


class FetchError(RuntimeError):
    pass


def slug(s):
    s2 = re.sub(r"[^A-Za-z0-9._-]+", "_", s)[:80]
    return s2 + "_" + hashlib.md5(s.encode("utf-8")).hexdigest()[:6]


def get(source, key, url, params=None, kind="json", offline=False, attempts=4):
    """Return (status, body, final_url). body is parsed JSON for kind='json' (None on 404), text otherwise."""
    ext = ".json" if kind == "json" else ".html"
    p = CACHE / source / (slug(key) + ext)
    meta_p = p.with_suffix(".meta.json")
    if p.exists():
        meta = json.loads(meta_p.read_text(encoding="utf-8")) if meta_p.exists() else {}
        txt = p.read_text(encoding="utf-8")
        body = (json.loads(txt) if txt.strip() else None) if kind == "json" else txt
        return meta.get("status", 200), body, meta.get("finalUrl", url)
    if offline:
        raise FetchError(f"offline and not cached: {url} {params}")
    host = re.match(r"https?://([^/]+)", url).group(1)
    with _glock:
        lock = _locks.setdefault(host, threading.Lock())
    with lock:
        r = None
        err = None
        for attempt in range(attempts):
            wait = MIN_INTERVAL.get(host, MIN_INTERVAL["default"]) - (time.time() - _last.get(host, 0))
            if wait > 0:
                time.sleep(wait)
            try:
                NETWORK["count"] += 1
                r = requests.get(url, params=params, headers=UA, timeout=60)
                _last[host] = time.time()
                if r.status_code in (429, 500, 502, 503, 504):
                    err = f"HTTP {r.status_code}"
                    if attempt + 1 < attempts:
                        time.sleep(5 * (attempt + 1))
                    continue
                break
            except requests.RequestException as e:
                _last[host] = time.time()
                err = repr(e)
                r = None
                time.sleep(5 * (attempt + 1))
        if r is None:
            raise FetchError(f"{url} {params}: {err}")
        if r.status_code not in (200, 404, 410):
            raise FetchError(f"{url} {params}: HTTP {r.status_code}")
    p.parent.mkdir(parents=True, exist_ok=True)
    meta = {"url": url, "params": params, "status": r.status_code, "finalUrl": r.url,
            "fetched": time.strftime("%Y-%m-%dT%H:%M:%S")}
    if kind == "json":
        try:
            body = r.json() if r.status_code == 200 and r.text.strip() else None
        except ValueError:
            raise FetchError(f"{url} {params}: non-JSON response")
        p.write_text(json.dumps(body, ensure_ascii=False, indent=1) if body is not None else "", encoding="utf-8")
    else:
        body = r.text
        p.write_text(body, encoding="utf-8")
    meta_p.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return r.status_code, body, r.url
