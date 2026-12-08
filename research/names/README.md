# Botanical name review (Undaunted Garden list, 429 plants)

Goal: for each plants.json `botanical` value, find the name currently accepted by the
"general consensus of national and state resources", proposing a rename where the book
(1994) uses an outdated name. Nothing in `data/` or the spreadsheet was changed; this folder
only holds proposals.

**Result: 351 keep, 47 rename, 31 review** (429 plants, in plants.json order in
`name_review.json`).

## Files

| File | What it is |
|---|---|
| `name_review.json` | The deliverable: one object per plant. Fields: `id`, `bookName`, `proposedName`, `action`, `components[]` (what each authority accepts for each name, the consensus, and source URLs), `rationale`, `candidates` (review only) and `overridden`. For **review** items `proposedName` is left equal to the book name so that applying it blindly changes nothing; the possible names are in `candidates`. |
| `scripts/parse_names.py` | Splits each botanical string into components (lists, `G.` abbreviations, cultivars, `(aka …)`, slash pairs, `x` hybrids, `var.`) and writes `components.json`. |
| `scripts/lookup.py` | Queries every authority for every component, plus candidate names and hand-picked names, with an on-disk cache. Writes `lookups.json`. |
| `scripts/build_review.py` | Runs the vote, applies `overrides.json` and writes `name_review.json` and `extra_queries.json`. |
| `scripts/spotcheck.py` | Self-check of every rename through independent read paths. Writes `spotcheck.json`. |
| `overrides.json` | 43 hand-checked entries, each with its reason. 17 change the automatic action; the rest only add a note or a proposed spelling. |
| `manual_queries.json` | Extra names looked up by hand: spelling fixes and representative species for genus-only entries (e.g. *Gaura coccinea*, *Cleome hassleriana*). |
| `cache/<source>/` | Raw API responses and HTML pages, so the run can be reproduced offline. |

To reproduce: `python scripts/parse_names.py`, then `python scripts/lookup.py`, then
`python scripts/build_review.py`, then run `lookup.py` again (to check candidate names) and
`build_review.py` again, then `python scripts/spotcheck.py`. The scripts are polite: one worker
per host, at least 1.1 s between requests to the same host, and the User-Agent
`FrontRangePlantWiki/1.0 (personal research project)`.

## Authorities and endpoints

| Key | Authority | How it was queried |
|---|---|---|
| `powo` | Kew POWO / World Checklist of Vascular Plants | powo.science.kew.org returns HTTP 403 (bot-verification page) to scripts and to the agent's browser, so I used **ChecklistBank dataset 2000**, the POWO/WCVP export (version 2026-12-02): `https://api.checklistbank.org/dataset/2000/match/nameusage?q=…`. When the matcher gave up (homonyms), I used `…/dataset/2000/nameusage/search?q=…&type=EXACT`. The source URLs stored are POWO taxon URLs built from the same IPNI IDs. |
| `wfo` | World Flora Online Plant List 2026-06 | ChecklistBank dataset 2004 (same calls). WFO's own `matching_rest.php` gives the same 2026-06 classification and was used to verify the setup. |
| `usda` | USDA PLANTS | `https://plantsservices.sc.egov.usda.gov/api/PlantSearch?searchText=…`, then `…/api/PlantProfile?symbol=…`. The profile of a synonym symbol returns the accepted taxon. |
| `itis` | ITIS | Solr service `https://services.itis.gov/?q=nameWOInd:…`. The accepted name is taken from `hierarchySoFar`, and every record with the same name is kept. |
| `gbif` | GBIF backbone (supporting evidence) | `https://api.gbif.org/v2/species/match?scientificName=…&kingdom=Plantae` (`taxonRank=GENUS` for single-word names). |
| `seinet` | SEINet / Consortium of Southern Rocky Mountain Herbaria (state source) | Taxon page `https://soroherbaria.org/portal/taxa/index.php?taxon=…`. The accepted name is the page title plus "redirected from". SoRo and SEINet share one taxonomic thesaurus. |

I checked the setup by hand against known cases first:
- *Aster porteri* → *Symphyotrichum porteri*: 6 of 6.
- *Erianthus ravennae*: *Tripidium* in POWO, WFO, ITIS and GBIF; *Saccharum* in USDA and SEINet.
- *Polygonum aubertii*: genuinely split. POWO and WFO now say *Fallopia aubertii*; ITIS and GBIF say *F. baldschuanica*; USDA and SEINet say *Polygonum baldschuanicum*.

## Consensus rule (as implemented)

1. Each authority that covers a component casts one vote: its accepted name, with the hybrid
   sign and `ssp.`/`subsp.` normalised. When the book name is a species and an authority
   answers with its own autonym (e.g. *Tripidium ravennae* subsp. *ravennae*), that counts as
   the species.
2. If an authority does not know the book name but lists the leading candidate as accepted
   (checked in a second lookup pass), it counts as a vote for the candidate.
3. If a name is a homonym in a source (e.g. POWO's *Gaura* L. → *Oenothera* vs *Gaura* Lam. →
   *Lechea*) and one of its meanings is the leading candidate, that counts as a vote for the
   candidate.
4. **Clear majority** means the top name has more than half of the votes **and** leads the
   runner-up by at least 2.
5. For Colorado natives (`coNative` other than "No"), SEINet must agree with the top name or be
   silent.
6. Outcome: **keep** if the clear majority is for the book name, **rename** if it is for another
   name, **review** otherwise. A plant is review if any main component is review, rename if any
   component renames, and keep otherwise.
7. Genus-only entries: a genus that was merged into another genus as a whole is a rename
   (*Gaura* → *Oenothera*, *Zauschneria* → *Epilobium*, *Pennisetum* → *Cenchrus*,
   *Lesquerella* → *Physaria*, etc.). A genus that is still accepted but whose garden or native
   species moved elsewhere is **review** (*Chrysopsis*, *Haplopappus*, *Hymenoxys*, *Talinum*,
   *Cleome*, *Chrysothamnus*, *Helipterum*, *Lavatera*). Genera with minor segregates that
   don't affect the plants meant are kept, with a note (*Sedum*, *Opuntia*, *Verbena*,
   *Papaver*, *Arabis*, *Alyssum*, *Machaeranthera*).
8. Proposed names keep the book's formatting: `G.` abbreviations in lists, cultivars in quotes
   and the ` x ` hybrid style.

## Self-check (spot-check of renames)

All 47 renames were re-verified by `scripts/spotcheck.py` (`spotcheck.json`):

- **POWO, own taxon record** (`/dataset/2000/taxon/{id}` and `/synonyms`, a different read path
  from the matcher):
  - 46 of 47 proposed names are accepted taxa.
  - 39 list the book name explicitly as a synonym.
  - The other 8 are explained:
    - Orthographic variants that POWO doesn't list: *Buddleia*, *Brachycome*, *Petalostemon
      purpureum*.
    - The book name sits under a variety or subspecies of the proposed species: *Forestiera*,
      *Senecio longilobus*, *Orthocarpus*, and *Tanacetum* (where the book's "var." does not
      exist).
    - *Spraguea umbellata*: POWO accepts *Calyptridium umbellatum* and not *Cistanthe
      umbellata*. It is still a rename under the rule (3 of 5) and is flagged as the weakest
      rename.
- **Independent WCVP release (v16, June 2026, ChecklistBank dataset 2232):** 35 give the same
  name. The rest differ only by an infraspecific rank or a genus-only/homonym match. None
  contradicts a rename except *Spraguea* (above).
- **USDA:** the USDA PLANTS service was down for the whole second day. Every API call returned
  HTTP 500 "Failed to generate SSPI context", and plants.usda.gov profile pages would not load.
  So the USDA comparison uses the responses cached on 2026-12-07, when all 453 book-name
  components were looked up successfully. POWO web pages could not be opened either (bot
  verification, which was not bypassed).
- **Changes after the spot-check:** no action changed.
  - The *Forestiera neomexicana* rationale was corrected: USDA places it in var. *pubescens*,
    POWO/WFO/GBIF in var. *parvifolia*, so only the species *F. pubescens* is proposed.
  - Notes were added to *Spraguea umbellata*, *Tanacetum densum*, *Hieracium lanatum*,
    *Calandrinia umbellata* and *Brachycome iberidifolia* (the last three rely partly on
    filled-in votes; see Known limitations).
- Every review item has a rationale (checked by script).

## Known limitations

- **SEINet is not Ackerfield.** The SoRo/SEINet thesaurus is used as the Colorado source, but it
  is not the same as Ackerfield's *Flora of Colorado* (2022). Some SEINet records are clearly
  uncurated leftovers (no synonymy, no treatment). Examples: genus pages for *Gaura* and
  *Schrankia* (their species pages redirect to *Oenothera* and *Mimosa*), and *Petalostemon
  purpureum* (SEINet's *Dalea purpurea* page is the curated one). These three were overridden to
  rename. *Prunus besseyi* and *Phlox bryoides* are left as **review**: five sources agree on
  *P. pumila* var. *besseyi* and *Phlox hoodii* subsp. *muscoides*, but SEINet still accepts the
  book names, so they should be checked against Ackerfield.
- **USDA gaps.** USDA was not queried for the second-pass candidate names (183 names) because of
  the outage. This only affects how many votes some renames show. For example, *Buddleja* shows
  4 of 5 because USDA has no record under the spelling "Buddleia". I checked the affected cases and none would change: the reviews involved would still lack a 2-vote margin.
- **Filled-in votes (rule 2).** This rule is weakest when the candidate is a genus, because
  accepting *Allium* is not the same as sinking *Nectaroscordum*. *Zauschneria*,
  *Nectaroscordum* and *Godetia* still have a clear majority without filled-in votes. Four
  renames rely on them:
  - *Buddleia* and *Brachycome*: standard spelling corrections.
  - *Hieracium lanatum* and *Calandrinia umbellata*: POWO's own synonym lists confirm the move
    (self-check), and their notes explain the homonyms involved.
- **Below species level.** Votes compare names at the rank the authorities return. Disagreements
  at variety level are reported but not voted on separately (e.g. *Forestiera*, *Senecio
  longilobus*).
- **Misapplied trade names** were only caught where known or visible in the data: *Koeleria
  cristata*, *Datura meteloides*, *Consolida ambigua*, *Cheiranthus allionii*, *Emilia
  javanica*. Other garden names could also be misapplied in ways name lookups
  can't detect.
- **Cultivars and other columns.** Cultivar epithets were not checked (registration authorities
  were not consulted). For "Some spp." genus entries, only the genus was checked, not the species
  named in `nativeSpp` or `statusNotes`.
- **Renames that create duplicates.** Several renames give an entry the same name as an existing
  entry: *Gaura* → *Oenothera*, *Petalostemon purpureum* → *Dalea purpurea*, *Lesquerella* →
  *Physaria*, *Jurinella* → *Jurinea*, *Nectaroscordum* → *Allium*. *Godetia* → *Clarkia* sits
  beside *Clarkia amoena*. The site may need a disambiguating label (e.g. "Oenothera (Gaura)").
- **Status note disagreement.** The existing status note for *Senecio longilobus* says "S.
  flaccidus var. douglasii", but POWO, ITIS, USDA and SEINet place it in var. *flaccidus*.
- **GBIF quirks.** GBIF occasionally matches odd records (e.g. *Schivereckia podolica* →
  *Draba hyperborea*). It is one vote of six and never decided an outcome on its own.
