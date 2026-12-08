"""Scraper for Lady Bird Johnson Wildflower Center NPIN species pages.

Page URL: https://www.wildflower.org/plants/result.php?id_plant=<USDA SYMBOL>

Public API
----------
    fetch_npin(symbol, expected_names=None) -> dict | None

Returns ``None`` when NPIN has no species page for the symbol.  NPIN answers
an unknown symbol (e.g. ``ZZZZ9``) or a non-native species it does not carry
(e.g. ``CERU2``) with an HTTP 302 redirect to the database search page
``https://www.wildflower.org/plants/``; a "not found" is therefore detected
as: final URL (after redirects) no longer points at ``result.php``, or HTTP
404.  The redirect target page is cached like any other response, so a rerun
returns ``None`` again without touching the network.

Otherwise returns::

    {
      "url": <requested page url>,
      "finalUrl": <url after redirects>,
      "symbol": <symbol, upper-cased>,
      "pageName": <scientific name heading, plain text, e.g. "Asclepias tuberosa">,
      "pageCommonName": <common-name line as shown, e.g. "Butterflyweed, Butterfly Weed, ...">,
      "nameMatches": True | False | None,
      "fields": {<section heading>: {<label>: <value text>, ...}, ...},
      "problems": [<parse warnings>, ...],
    }

``fields`` keys
    * Section keys are the page's own ``<h4>`` headings (e.g. "Plant
      Characteristics", "Bloom Information", "Distribution", "Growing
      Conditions", "Benefit", "Value to Beneficial Insects", "Butterflies and
      Moths of North America (BAMONA)", "Propagation", "Metadata").
    * Labels are the page's own ``<strong>Label:</strong>`` texts with the
      trailing colon removed.
    * ``"_header"`` is a synthesized section for the untitled block at the top
      of the page: "Scientific Name" (with author), "Common Names", "Family",
      "Synonym(s)", "USDA Symbol", "USDA Native Status", "Description" (the
      unlabeled intro paragraphs, joined by a blank line).
    * Sections whose content is an unlabeled list (e.g. "Value to Beneficial
      Insects") are stored as ``{"_items": "A; B; C", "_note": <attribution>}``.
      ``_items`` uses "; " to join the separate lines shown on the page.
    * BAMONA entries are stored as ``{"Monarch (Danaus plexippus)": "Larval Host"}``.
    * Labeled pairs found outside any recognized section go in ``"_other"``.
    * Boilerplate/link sections (image gallery, seed sources, Mr. Smarty
      Plants, organization directory, bibliography, web/literature references,
      archive, recommended lists, additional resources) are skipped.

Value normalization (light, nothing interpreted): HTML tags stripped (glossary
links keep their visible text, not the definition tooltip), entities decoded,
runs of whitespace (incl. &nbsp;) collapsed to one space, the stray space NPIN
puts before list commas/semicolons removed ("Orange ,  Yellow" -> "Orange,
Yellow").  A value consisting only of an image is recorded as the image's
alt/title text.  Lists stay as the single string shown.

``nameMatches``: compares genus + epithet of ``pageName`` (case-insensitive,
hybrid sign "x"/"×" ignored, author / var. / ssp. tails ignored) against each
of ``expected_names``; True if any matches, False if none, None if
``expected_names`` is not given.  If one side has only a genus, only the genus
is compared.

Failure signaling (chosen: exceptions, nothing cached)
    * ``NpinFetchError`` is raised for transient failures (HTTP 429/5xx after
      retries, timeouts, connection errors) and unexpected HTTP statuses.
      Nothing is written to the cache, so a later run retries.
    * ``NpinBlockedError`` (a subclass of ``NpinFetchError``) is raised for
      HTTP 403, bot-check / captcha / challenge pages and TLS errors.  After
      the first block the module sets a flag and every later call that would
      need the network raises ``NpinBlockedError`` immediately without
      contacting the site (cached pages are still served).  Call
      ``reset_block()`` to clear the flag deliberately.

Politeness: module-level throttle (lock-protected, thread-safe) of at most one
request per 1.5 s to wildflower.org; fixed User-Agent; 60 s timeout; up to 3
attempts with exponential backoff on 429/5xx/connection errors.

Cache: ``<this dir>/cache/npin/<SYMBOL>.html`` (raw response bytes) plus
``<SYMBOL>.meta.json`` (requested URL, final URL, status code, redirect chain,
content type, fetch time).  When both exist the network is never used.
``NETWORK_REQUESTS`` counts real HTTP requests made by this process.

Requires only Python 3.11 standard library + ``requests``.
"""

from __future__ import annotations

import html
import json
import re
import threading
import time
from html.parser import HTMLParser
from pathlib import Path

import requests

__all__ = ["fetch_npin", "NpinFetchError", "NpinBlockedError", "reset_block",
           "CACHE_DIR", "NETWORK_REQUESTS"]

BASE_URL = "https://www.wildflower.org/plants/result.php?id_plant={symbol}"
USER_AGENT = "FrontRangePlantWiki/1.0 (personal research project)"
TIMEOUT = 60
MIN_INTERVAL = 1.5          # seconds between requests to wildflower.org
MAX_ATTEMPTS = 3
CACHE_DIR = Path(__file__).resolve().parent / "cache" / "npin"

NETWORK_REQUESTS = 0        # real HTTP requests made (for verifying cache use)

_throttle_lock = threading.Lock()
_last_request = 0.0
_blocked_reason: str | None = None

# Sections that are links/boilerplate rather than plant data.
_SKIP_SECTIONS = {
    "from the image gallery",
    "find seed or plants",
    "mr. smarty plants says",
    "from the national organizations directory",
    "bibliography",
    "web reference",
    "research literature",
    "from the archive",
    "recommended species lists",
    "additional resources",
    "herbarium specimen(s)",
}


class NpinFetchError(RuntimeError):
    """Transient or unexpected failure fetching an NPIN page (not cached)."""


class NpinBlockedError(NpinFetchError):
    """wildflower.org refused us (403, bot check, TLS error). Stop fetching."""


def reset_block() -> None:
    """Clear the 'site is blocking us' flag set by a previous NpinBlockedError."""
    global _blocked_reason
    _blocked_reason = None


# --------------------------------------------------------------------------
# HTTP + cache
# --------------------------------------------------------------------------

def _throttled_get(session: requests.Session, url: str) -> requests.Response:
    global _last_request, NETWORK_REQUESTS
    with _throttle_lock:
        wait = _last_request + MIN_INTERVAL - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        try:
            NETWORK_REQUESTS += 1
            return session.get(url, timeout=TIMEOUT, allow_redirects=True)
        finally:
            _last_request = time.monotonic()


_BOT_MARKERS = re.compile(
    r"captcha|cf-challenge|challenge-platform|cf-browser-verification|"
    r"attention required|access denied|are you a robot|unusual traffic",
    re.I)


def _download(symbol: str, url: str) -> tuple[bytes, dict]:
    global _blocked_reason
    if _blocked_reason:
        raise NpinBlockedError(f"NPIN fetching disabled after block: {_blocked_reason}")
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})
    last_err = "unknown error"
    for attempt in range(MAX_ATTEMPTS):
        if attempt:
            time.sleep(5 * 2 ** (attempt - 1))       # 5 s, 10 s
        try:
            r = _throttled_get(session, url)
        except requests.exceptions.SSLError as e:
            _blocked_reason = f"TLS error: {e}"
            raise NpinBlockedError(_blocked_reason) from e
        except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as e:
            last_err = f"{type(e).__name__}: {e}"
            continue
        if r.status_code == 403:
            _blocked_reason = f"HTTP 403 for {url}"
            raise NpinBlockedError(_blocked_reason)
        if r.status_code == 429 or r.status_code >= 500:
            last_err = f"HTTP {r.status_code} for {url}"
            continue
        if r.status_code not in (200, 404):
            raise NpinFetchError(f"unexpected HTTP {r.status_code} for {url}")
        body = r.content
        head = body[:20000].decode("latin-1", "replace")
        if r.status_code == 200 and "wildflower" not in head.lower() and _BOT_MARKERS.search(head):
            _blocked_reason = f"bot-check page returned for {url}"
            raise NpinBlockedError(_blocked_reason)
        meta = {
            "symbol": symbol,
            "url": url,
            "final_url": r.url,
            "status": r.status_code,
            "redirects": [{"status": h.status_code, "url": h.url} for h in r.history],
            "content_type": r.headers.get("content-type"),
            "encoding": r.encoding,
            "fetched_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        return body, meta
    raise NpinFetchError(f"giving up after {MAX_ATTEMPTS} attempts: {last_err}")


def _get_page(symbol: str, url: str) -> tuple[bytes, dict]:
    html_path = CACHE_DIR / f"{symbol}.html"
    meta_path = CACHE_DIR / f"{symbol}.meta.json"
    if html_path.exists() and meta_path.exists():
        return html_path.read_bytes(), json.loads(meta_path.read_text(encoding="utf-8"))
    body, meta = _download(symbol, url)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    html_path.write_bytes(body)
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return body, meta


def _decode(body: bytes, meta: dict) -> str:
    # NPIN declares iso-8859-1; browsers treat that as windows-1252.
    enc = (meta.get("encoding") or "").lower()
    if enc in ("", "iso-8859-1", "latin-1", "latin1", "windows-1252", "cp1252"):
        enc = "cp1252"
    try:
        return body.decode(enc)
    except (LookupError, UnicodeDecodeError):
        return body.decode("cp1252", "replace")


# --------------------------------------------------------------------------
# HTML -> text
# --------------------------------------------------------------------------

_BLOCK_TAGS = {"br", "p", "div", "tr", "td", "li", "ul", "ol", "table",
               "h1", "h2", "h3", "h4", "h5", "h6"}


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.img_alts: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._skip += 1
        elif tag in _BLOCK_TAGS:
            self.parts.append("\n")
        elif tag == "img":
            a = dict(attrs)
            alt = (a.get("alt") or a.get("title") or "").strip()
            if alt:
                self.img_alts.append(alt)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self._skip = max(0, self._skip - 1)
        elif tag in _BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self._skip:
            self.parts.append(data)


def _clean_line(s: str) -> str:
    s = re.sub(r"\s+", " ", s).strip()          # \s also matches \xa0 (&nbsp;)
    s = re.sub(r" ([,;])", r"\1", s)
    return s


def _lines(fragment: str) -> tuple[list[str], list[str]]:
    """Visible text lines of an HTML fragment, and image alt/title texts."""
    p = _TextExtractor()
    p.feed(fragment)
    p.close()
    lines = [_clean_line(x) for x in "".join(p.parts).split("\n")]
    return [x for x in lines if x], p.img_alts


def _text(fragment: str, joiner: str = " ") -> str:
    lines, alts = _lines(fragment)
    if lines:
        return joiner.join(lines)
    return "; ".join(alts)


# --------------------------------------------------------------------------
# Parsing
# --------------------------------------------------------------------------

_H4_RE = re.compile(r"<h4\b[^>]*>(.*?)</h4\s*>", re.I | re.S)
_LABEL_RE = re.compile(r"<(strong|b)\b[^>]*>\s*([^<>]{1,100}?)\s*:\s*</\1\s*>", re.I | re.S)
_H3_RE = re.compile(r"<h3\b[^>]*class=\"tax\"[^>]*>(.*?)</h3\s*>", re.I | re.S)
_H2_RE = re.compile(r"<h2\b[^>]*class=\"tax_sn\"[^>]*>(.*?)</h2\s*>", re.I | re.S)


def _content_region(page: str, problems: list[str]) -> str:
    start = page.find('id="fullpage_content"')
    if start < 0:
        problems.append("fullpage_content block not found; parsing whole page")
        start = 0
    end = page.find("javascript:history.go(-1)", start)
    if end >= 0:                       # back up to the enclosing "<p><a href="
        end = page.rfind("<p", start, end)
    if end < 0:
        end = page.find("<!-- full content end", start)
    if end < 0:
        end = page.find("<footer", start)
    if end < 0:
        problems.append("end of content block not found")
        end = len(page)
    return page[start:end]


def _parse_header(region: str, first_h4: int, problems: list[str]) -> tuple[str | None, str | None, dict]:
    head = region[:first_h4] if first_h4 >= 0 else region
    out: dict[str, str] = {}
    m = _H2_RE.search(head)
    page_name = _text(m.group(1)) if m else None
    if not page_name:
        problems.append("scientific-name heading (h2.tax_sn) not found")
    h3s = [h for h in _H3_RE.findall(head)]
    common = None
    unlabeled: list[str] = []
    for raw in h3s:
        t = _text(raw)
        lm = re.match(r"^(Synonym\(s\)|USDA Symbol|USDA Native Status)\s*:\s*(.*)$", t, re.S)
        if lm:
            out[lm.group(1)] = lm.group(2).strip()
        elif "search.php?family=" in raw:
            out["Family"] = t
        else:
            unlabeled.append(t)
    # Order on page: "<i>Genus species</i> Author", then the common names.
    if unlabeled:
        out["Scientific Name"] = unlabeled[0]
        if page_name and not unlabeled[0].lower().startswith(page_name.lower().split(" ")[0]):
            problems.append(f"first header line does not start with page name: {unlabeled[0]!r}")
    if len(unlabeled) > 1:
        common = unlabeled[1]
        out["Common Names"] = common
    if len(unlabeled) > 2:
        for i, extra in enumerate(unlabeled[2:], 1):
            out[f"Header line {i + 2}"] = extra
            problems.append(f"unrecognized header line: {extra!r}")
    paras = []
    for pm in re.finditer(r"<p\b[^>]*>(.*?)</p\s*>", head, re.I | re.S):
        t = _text(pm.group(1))
        if t:
            paras.append(t)
    if paras:
        out["Description"] = "\n\n".join(paras)
    return page_name, common, out


def _parse_labeled(body: str, section: str, problems: list[str]) -> tuple[dict, str]:
    """Return ({label: value}, leftover-html-before-first-label)."""
    out: dict[str, str] = {}
    matches = list(_LABEL_RE.finditer(body))
    lead = body[:matches[0].start()] if matches else body
    for i, m in enumerate(matches):
        label = _clean_line(html.unescape(m.group(2)))
        end = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        val_html = body[m.end():end]
        # a labeled value never contains block markup; stop at a div boundary
        dm = re.search(r"</?div\b", val_html, re.I)
        tail = ""
        if dm:
            val_html, tail = val_html[:dm.start()], val_html[dm.start():]
        lines, alts = _lines(val_html)
        value = " ".join(lines) if lines else "; ".join(alts)
        if label in out:
            n = 2
            while f"{label} ({n})" in out:
                n += 1
            problems.append(f"{section}: duplicate label {label!r}")
            label = f"{label} ({n})"
        out[label] = value
        tail_text = _text(tail, "; ")
        if tail_text:
            problems.append(f"{section}: unlabeled text after {label!r}: {tail_text[:120]!r}")
    return out, lead


def _parse_bamona(body: str) -> dict:
    out: dict[str, str] = {}
    for td in re.findall(r"<td\b[^>]*>(.*?)</td\s*>", body, re.I | re.S):
        nm = re.search(r"<strong>(.*?)</strong>", td, re.I | re.S)
        if not nm:
            continue
        name = _text(nm.group(1))
        em = re.search(r"<em>(.*?)</em>", td, re.I | re.S)
        sci = _text(em.group(1)) if em else ""
        key = f"{name} ({sci})" if sci else name
        rest = td[nm.end():]
        rest = re.sub(r"<em>.*?</em>", "", rest, count=1, flags=re.I | re.S)
        rest = re.sub(r"<a\b[^>]*>\s*Learn more at BAMONA\s*</a>", "", rest, flags=re.I)
        lines, _ = _lines(rest)
        lines = [x for x in lines if x not in ("()", "( )")]
        out[key] = "; ".join(lines)
    return out


def _parse_table_section(body: str, section: str, problems: list[str]) -> dict:
    """Wetland-indicator style table: first row headers, later rows values."""
    out: dict[str, str] = {}
    tm = re.search(r"<table\b.*?</table\s*>", body, re.I | re.S)
    rows = []
    for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr\s*>", tm.group(0), re.I | re.S):
        rows.append([_text(td) for td in re.findall(r"<td\b[^>]*>(.*?)</td\s*>", tr, re.I | re.S)])
    if len(rows) >= 2:
        hdr = rows[0]
        for row in rows[1:]:
            if len(row) != len(hdr):
                problems.append(f"{section}: table row length mismatch")
            row_label = row[0].rstrip(":") if row else ""
            for h, v in zip(hdr[1:], row[1:]):
                if v:
                    key = h if len(rows) == 2 else f"{row_label} {h}"
                    out[key] = v
    else:
        problems.append(f"{section}: unexpected table shape")
    note = _text(body[:tm.start()] + body[tm.end():])
    if note:
        out["_note"] = note
    return out


def _parse_list_section(body: str) -> dict:
    lines, alts = _lines(body)
    items, notes = [], []
    for ln in lines:
        (notes if re.match(r"^This information was provided", ln, re.I) or notes else items).append(ln)
    out: dict[str, str] = {}
    if items:
        out["_items"] = "; ".join(items)
    elif alts:
        out["_items"] = "; ".join(alts)
    if notes:
        out["_note"] = " ".join(notes)
    return out


def _parse_sections(region: str, problems: list[str]) -> tuple[dict, int]:
    fields: dict[str, dict] = {}
    heads = list(_H4_RE.finditer(region))
    first = heads[0].start() if heads else -1
    for i, h in enumerate(heads):
        name = _clean_line(_text(h.group(1)))
        body = region[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(region)]
        if not name or name.lower() in _SKIP_SECTIONS:
            continue
        if name in fields:
            problems.append(f"duplicate section heading {name!r}")
            name = f"{name} (2)"
        if "bamona" in name.lower():
            data = _parse_bamona(body)
            if not data:
                problems.append(f"{name}: no entries parsed")
        elif re.search(r"<table\b", body, re.I) and not _LABEL_RE.search(body):
            data = _parse_table_section(body, name, problems)
        else:
            data, lead = _parse_labeled(body, name, problems)
            if not data:
                data = _parse_list_section(body)
            else:
                lead_text = _text(lead, "; ")
                if lead_text:
                    data["_unlabeled"] = lead_text
                    problems.append(f"{name}: unlabeled text before first label: {lead_text[:120]!r}")
        if data:
            fields[name] = data
        else:
            problems.append(f"section {name!r} is empty")
    return fields, first


def _norm_name_tokens(name: str) -> list[str]:
    s = name.replace("×", " ").lower()
    toks = [t for t in re.split(r"[\s]+", s.strip()) if t]
    toks = [t for t in toks if t not in ("x",)]
    return [re.sub(r"[^a-z\-]", "", t) for t in toks[:2]]


def _name_matches(page_name: str | None, expected: list[str] | None) -> bool | None:
    if expected is None:
        return None
    if not page_name:
        return False
    a = _norm_name_tokens(page_name)
    for e in expected:
        if not e:
            continue
        b = _norm_name_tokens(e)
        n = min(len(a), len(b))
        if n and a[:n] == b[:n] and (n == 2 or len(a) == len(b) or n == 1):
            return True
    return False


def parse_npin_html(page: str, symbol: str, url: str, final_url: str,
                    expected_names: list[str] | None = None) -> dict:
    """Parse a decoded NPIN species page (exposed for tests)."""
    problems: list[str] = []
    region = _content_region(page, problems)
    fields, first_h4 = _parse_sections(region, problems)
    page_name, common, header = _parse_header(region, first_h4, problems)
    out_fields = {"_header": header}
    out_fields.update(fields)
    # labeled pairs that are outside any h4 section (between header and first h4)
    head = region[:first_h4] if first_h4 >= 0 else region
    stray, _ = _parse_labeled(re.sub(r"<h[23]\b.*?</h[23]\s*>", "", head, flags=re.I | re.S),
                              "_other", [])
    stray.pop("_unlabeled", None)
    if stray:
        out_fields["_other"] = stray
        problems.append(f"labeled pairs outside sections: {sorted(stray)}")
    if not fields:
        problems.append("no data sections found")
    sym_on_page = header.get("USDA Symbol")
    if sym_on_page and sym_on_page.upper() != symbol:
        problems.append(f"page USDA Symbol {sym_on_page!r} differs from requested {symbol!r}")
    return {
        "url": url,
        "finalUrl": final_url,
        "symbol": symbol,
        "pageName": page_name,
        "pageCommonName": common,
        "nameMatches": _name_matches(page_name, expected_names),
        "fields": out_fields,
        "problems": problems,
    }


def fetch_npin(symbol: str, expected_names: list[str] | None = None) -> dict | None:
    """Fetch (or load from cache) and parse the NPIN page for a USDA symbol.

    Returns None if NPIN has no page (302 redirect to /plants/ or 404).
    Raises NpinFetchError / NpinBlockedError on network failure (see module doc).
    """
    sym = (symbol or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9]{2,12}", sym):
        raise ValueError(f"not a USDA PLANTS symbol: {symbol!r}")
    url = BASE_URL.format(symbol=sym)
    body, meta = _get_page(sym, url)
    final_url = meta.get("final_url") or url
    if meta.get("status") == 404 or "result.php" not in final_url:
        return None
    page = _decode(body, meta)
    if not _H2_RE.search(page) and not _H4_RE.search(page):
        # result.php served but with no species content: treat as no page,
        # but only if it looks like a normal wildflower.org page.
        if "wildflower" in page.lower():
            return None
    return parse_npin_html(page, sym, url, final_url, expected_names)


if __name__ == "__main__":
    import sys
    for s in sys.argv[1:] or ["ASTU"]:
        print(json.dumps(fetch_npin(s), indent=1, ensure_ascii=False))
    print(f"network requests: {NETWORK_REQUESTS}", file=sys.stderr)
