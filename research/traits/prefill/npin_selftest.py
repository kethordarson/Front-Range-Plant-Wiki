"""Offline self-test for npin.py (uses the on-disk cache; makes no network
requests when cache/npin/ is populated).  Run:  python npin_selftest.py"""

import types

import npin

SPECIES = {  # symbol -> expected page name
    "ASTU": "Asclepias tuberosa", "BOGR2": "Bouteloua gracilis",
    "DAPU5": "Dalea purpurea", "HEMA2": "Helianthus maximiliani",
    "JUVI": "Juniperus virginiana", "RHTR": "Rhus trilobata",
    "GAAR": "Gaillardia aristata", "PEST2": "Penstemon strictus",
}
NO_PAGE = ["CERU2", "ZZZZ9", "CHNA2", "ASCLE", "PENST"]


def main() -> None:
    cached = {p.stem for p in npin.CACHE_DIR.glob("*.html")}
    for sym, name in SPECIES.items():
        r = npin.fetch_npin(sym, [name + " L."])
        assert r and r["pageName"] == name and r["nameMatches"] is True, (sym, r and r["pageName"])
        assert not r["problems"], (sym, r["problems"])
        for sec in ("Plant Characteristics", "Bloom Information", "Distribution"):
            assert sec in r["fields"], (sym, sec)
        assert npin.fetch_npin(sym, ["Something else"])["nameMatches"] is False
        assert npin.fetch_npin(sym)["nameMatches"] is None
    for sym in NO_PAGE:
        assert npin.fetch_npin(sym) is None, sym

    a = npin.fetch_npin("ASTU")["fields"]
    assert a["Bloom Information"]["Bloom Time"] == "May, Jun, Jul, Aug, Sep"
    assert a["Growing Conditions"]["Soil Description"] == "Prefers well-drained sandy soils. Tolerates drought."
    assert a["Value to Beneficial Insects"]["_items"].startswith("Special Value to Native Bees; ")

    # name matching rules
    m = npin._name_matches
    assert m("Rhus trilobata var. trilobata", ["Rhus trilobata Nutt."])
    assert m("Achillea ×millefolium", ["Achillea millefolium"])
    assert m("Penstemon strictus", ["penstemon"])           # genus-only expected
    assert not m("Penstemon strictus", ["Penstemon virens"])

    # block handling, simulated (no network): a 403 sets the flag
    real = npin._throttled_get
    npin._throttled_get = lambda s, u: types.SimpleNamespace(status_code=403, content=b"", url=u, history=[], headers={}, encoding=None)
    try:
        for _ in range(2):
            try:
                npin._download("TEST", "https://example.invalid/")
                raise AssertionError("expected NpinBlockedError")
            except npin.NpinBlockedError:
                pass
    finally:
        npin._throttled_get = real
        npin.reset_block()

    if cached >= set(SPECIES) | set(NO_PAGE):
        assert npin.NETWORK_REQUESTS == 0, npin.NETWORK_REQUESTS
    print(f"OK - network requests this run: {npin.NETWORK_REQUESTS}")


if __name__ == "__main__":
    main()
