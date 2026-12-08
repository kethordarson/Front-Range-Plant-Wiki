# Trait prefill: scripted candidate data (unverified)

`prefill.json` holds **candidate** values for all 429 plants in `data/plants.json`, keyed by plant id. Scripts produced every value. A person or agent has verified none of them. Research agents should use the file as a starting point: open the recorded URL, confirm the taxon and value, then cite the page. **Do not copy values from this file into verified data unchecked.**

Nothing here is interpreted beyond light normalization:

- tags are stripped;
- HTML entities are decoded;
- runs of whitespace are collapsed to one space.

The script derives only four values from taxonomy: `grass`, `gymnosperm`, `fern` and `flowering: "none"`. The Japanese beetle values come from lookups in `../japanese_beetle_reference.json`. Every other value is raw page or API text.

## Coverage (run of 2026-12-08)

The 429 plants contain 458 main components, because list entries have more than one component and "aka" names are folded in.

| Source | Plants (any component) | Components | Notes |
|---|---|---|---|
| GBIF match, EXACT with confidence 90 or higher, on the plant's own name | 422 | 450 of 458 | 8 components fall below (table below). With a fallback name added, 454 components (425 plants) are resolved; 4 components stay unresolved. |
| NCSU Plant Toolbox page, verified | **194** (186 with every component) | 202 | 141 of 267 species entries; 53 of 162 genus-only entries have a genus page. Taxon matches: 193 `exact`, 6 `synonym`, 3 `species-of-infra`. 69 candidate pages were rejected as the wrong taxon. |
| NPIN page, verified by name | **125** | 137 | Mostly North American natives. 33 pages or USDA records are for an infraspecific taxon, which is flagged. |
| USDA PLANTS symbol and profile | **379** | 398 | 397 come from the names-agent cache, and 1 (VEEN) is a search hit only. All 397 non-partial symbols match the symbols in `name_review.json`. |
| USDA characteristics | **0** | 0 | 78 components have `HasCharacteristics=true`, but the endpoint returned HTTP 500. |
| No NCSU, NPIN or USDA page at all | 45 | | These are mostly Eurasian rock-garden species and bulbs. |

**Derived candidates:**

- `grass`: true for 13 plants and null for 4, where the name is unresolved or a component disagrees.
- `flowering: "none"`: 15 plants (12 conifers, `juniperus`, `ephedra`, `juniperus-virginiana`).
- **Japanese beetle:** non-null for 58 plants, 21 with `attracts: true` and 37 with `resistant: true`. Of the 58, 50 rest on a genus listing and 8 on a species listing (`hibiscus-syriacus`, `ipomoea-purpurea`, `parthenocissus-quinquefolia`, `polygonum-aubertii`, `portulaca-grandiflora`, `tropaeolum-majus`, …).
- **Japanese beetle left null although listed:** 3 plants. `clematis-…` has a conflicting entry. `quercus-gambelii` and `quercus-macrocarpa` hit the genus-vs-species conflict rule.

**GBIF names not matched EXACT with confidence 90 or higher:**

| Plant | Name | GBIF result | Fallback used |
|---|---|---|---|
| campanula-aucheri-… | Campanula thessala | HIGHERRANK → Campanula | none (**unresolved**) |
| lathyrus-polymorphos | Lathyrus polymorphos | HIGHERRANK → Lathyrus | none (**unresolved**) |
| thermopsis-fabacea | Thermopsis fabacea | HIGHERRANK → Thermopsis | none (**unresolved**) |
| cowania-neomexicana | Cowania neomexicana | HIGHERRANK → Cowania | none (**unresolved**) |
| gaura | Gaura | HIGHERRANK (homonyms, all synonyms) | Oenothera (name_review consensus) |
| petalostemon-purpureum | Petalostemon purpureum | FUZZY 97 → Petalostemon purpureus | Dalea purpurea (consensus) |
| helipterum | Helipterum | HIGHERRANK → Asteraceae | Syncarpha (name_review:powo) |
| silene-armeria | Silene armeria | HIGHERRANK → Caryophyllaceae | Atocion armeria (name_review:wfo) |

`kniphofia` and `sternbergia` were HIGHERRANK only because of homonym genera. The script resolved each from GBIF's alternatives (the single EXACT ACCEPTED plant genus) and recorded `resolvedFromAlternatives`.

**Multi-component disagreements:** 1, `campanula-aucheri-…`. C. thessala is unresolved, so the plant-level grass/gymnosperm/fern values are null. No resolved components disagree.


## Record shape (`prefill.json[plantId]`)

```
botanical        current data/plants.json name (renamed to current names on 2026-12-08, commit 3b08244)
bookName         name as printed in the book (from name_review.json / statusNotes "Book name: ...")
nameReview       {proposedName, action} from research/names/name_review.json
lookupNames      [{component, names:[{name, origin}]}]
taxonomy         [per component: name, matched, matchType, confidence, status, rank, accepted, family, order,
                  class, kingdom, gbifKey, acceptedKey, gbifUrl, fallbackMatch?, resolvedFromAlternatives?, cultivars?]
candidates       {grass, gymnosperm, fern, flowering ("none" | null), japaneseBeetle {attracts, resistant, basis,
                  refs[], notes[]}, componentDisagreements[]}
components       [per component: derived values + japaneseBeetle]
ncsu             [per component with a verified page: url, pageName, taxonMatch, matchedLookupName, matchedNameOrigin,
                  synonymsOnPage, commonNames, attributes{group:{label:[values]}}, tags, cultivarsOnPage, description, tried]
npin             [per component: url, finalUrl, symbol, pageName, pageCommonName, nameMatches, fields{section:{label:value}}]
usda             [per component: symbol, acceptedSymbol, acceptedName, url, family, durations, growthHabits,
                  nativeStatuses, plantGuideUrls, hasCharacteristics, characteristics (null), characteristicsError,
                  coNativeStatus (null), provenance]
pagesFound       {components, ncsu, npin, usda, usdaCharacteristics}
problems         [strings; multi-component entries are prefixed "[component] "]
```
`ncsu`, `npin` and `usda` are always lists, even for single-component plants. An empty list means no page was found.

## Files

| File | What |
|---|---|
| `prefill.py` | Main pipeline. `python prefill.py` does the full run and writes `prefill.json` and `prefill_meta.json`. `python prefill.py <id> …` writes only `prefill_subset.json`, for testing. |
| `names.py` | Parses book names into components and compares names. |
| `sources.py` | GBIF match and USDA PLANTS lookups. |
| `ncsu.py` | NC State Plant Toolbox: slug lookup, search fallback, page parser and taxon check. |
| `npin.py` | Lady Bird Johnson Wildflower Center NPIN scraper. `npin_selftest.py` is its offline test. |
| `http_cache.py` | Polite cached GET. Requests to one host are at least 1.1 s apart (1.5 s for NCSU). The User-Agent is `FrontRangePlantWiki/1.0 (personal research project)`. |
| `stats.py` | Coverage counts. `python stats.py sample <seed>` prints 10 random ids. |
| `cache/` | Every raw response: `gbif/`, `ncsu/` and `npin/`, each with a `.meta.json` giving status and final URL; about 68 MB. A rerun makes about 1 network request, the USDA availability probe. |
| `prefill_meta.json` | Run metadata: generation time, whether the USDA API was live, and whether name_review was used. |
| `run.log` | Log of the last full run. |

## Method

1. **Components.** `names.parse_book_name` splits each book name. Its output matches `research/names/components.json` for all 429 entries.
   - Lists ("Morus alba, M. rubra") become one component per name.
   - Slash pairs ("Gilia/Ipomopsis") become one genus component each.
   - Cultivars are recorded but not looked up.
   - "(aka X)" names are folded into the main component as extra lookup names, because they are the same taxon.
   - "R. x 'Idaho'" becomes a genus-level component ("hybrid-cultivar").
   - "Iris oncocyclus group" becomes the genus Iris.
2. **Lookup names**, recorded per component in `lookupNames` with their `origin`:
   - `book`
   - `aka`
   - `gbif-accepted`, the GBIF accepted name, used only when the match is EXACT with confidence 90 or higher
   - `usda-accepted`, the accepted name from USDA PLANTS
   - `name_review:consensus` and `name_review:<powo|wfo|usda|itis|gbif|seinet>`, taken from `research/names/name_review.json` when that file exists. These come from the separate name-research agent, which is still in progress.

   If a page was matched only through a `name_review:*` name, the problem list says so.
3. **Taxonomy** comes from the GBIF `GET https://api.gbif.org/v1/species/match?name=…&kingdom=Plantae&verbose=true`, with `rank=GENUS` added for genus components.
   - Synonyms are followed through `GET /v1/species/{acceptedUsageKey}` to get the accepted name and its classification.
   - If the book name is not an EXACT match with confidence 90 or higher, the other lookup names are tried. A hit is recorded as `taxonomy[].fallbackMatch`.
   - **Derived values per component** (only from an EXACT match with confidence 90 or higher):
     - `grass` is true when the family is Poaceae.
     - `gymnosperm` is true for class Pinopsida, Cycadopsida, Ginkgoopsida or Gnetopsida.
     - `fern` is true for class Polypodiopsida or Lycopodiopsida.
     - `flowering` is set to `"none"` when the plant is a gymnosperm or fern, and is left null otherwise. "showy" and "inconspicuous" are never derived.
   - **Plant-level value:** set only when every component has the same non-null value. Otherwise it is null and the difference is listed in `candidates.componentDisagreements`.
4. **Japanese beetle** (`candidates.japaneseBeetle`; per component in `components[].japaneseBeetle`). These are the owner-approved rules:
   - An exact species entry, matched under any tier-1 or consensus name, applies to that species.
   - A `rank: genus` entry applies to every species of the genus. It is used only when no species entry matched.
   - A species entry is never applied to other species of the same genus. Such entries are listed in `notes` as "NOT applied".
   - "Resistant" or "seldom damaged" listings give `attracts: false`. The reference summary already encodes this, and a note records the inference.
   - Conflicts give null with a note. Three cases count as conflicts:
     - (a) the reference entry has `conflict: true` (Malus, Clematis, Tilia americana);
     - (b) different names of the same taxon hit entries that disagree;
     - (c) a genus-level entry is contradicted by a species-level entry in the same genus. The reference's own usageRules cite "Quercus genus vs Q. palustris". Rule (c) is my conservative reading, so `Quercus gambelii` and `Q. macrocarpa` stay null.
   - Genus entries that rest only on common-name mappings ("oak" → Quercus) are flagged.
   - `refs` records the entries used, with their `listedAs` strings and sources.
   - A plant absent from the reference gets null. Absence is not evidence.
   - **Multi-component entries:** the plant-level value is set only when all components agree.
5. **NCSU Plant Toolbox** (`ncsu`, a list with one item per component that has a verified page).
   - **Lookup:** the script tries `https://plants.ces.ncsu.edu/plants/<genus>-<epithet>/` for each lookup name; genus components use `/plants/<genus>/`. Old names 301-redirect to the current one; for example, `centranthus-ruber` redirects to `valeriana-rubra`, and the final URL is recorded. If no slug works, it falls back to `https://plants.ces.ncsu.edu/find_a_plant/?q=<name>` and opens up to 3 non-cultivar result cards.
   - **Verification** (`taxonMatch`) has three outcomes:
     - `exact`: the page `<h1>` equals a lookup name.
     - `synonym`: a lookup name appears under the page's "Previously known as".
     - `species-of-infra`: the page is the species of an infraspecific name, which is flagged.

     Pages that fail this check are not used, and are listed in `problems`.
   - **Saved values:**
     - `attributes`, as `{group: {label: [values]}}` exactly as shown. The groups are Attributes, Whole Plant Traits, Describe Your Garden, Flowers, Leaves, Fruit, Stem, Bark and Landscape. Labels include Growth Rate, Flower Bloom Time, Soil Texture, Soil pH, Soil Drainage, Leaf Fall Color, Wildlife Value, Recommended Propagation Strategy, Country Or Region Of Origin, Distribution, Flower Value To Gardener, Attracts, Resistance To Challenges, Problems and others.
     - The page's synonyms, common names, tags, cultivar list, description and the slugs tried.
6. **NPIN** (`npin`, species components only, because NPIN has no genus pages).
   - **Symbol:** the page is `https://www.wildflower.org/plants/result.php?id_plant=<USDA accepted symbol>`, with the symbol taken from step 7. NPIN 302-redirects to its search page when it has no page for a symbol; that case is recorded as no page.
   - **Name check:** a page is used only when `nameMatches` is true, meaning the page name matches a lookup name.
   - **`fields`** is `{section: {label: value}}` as shown on the page:
     - `_header`: Family, Synonym(s), USDA Symbol, USDA Native Status, Description
     - Plant Characteristics
     - Bloom Information: Bloom Color, Bloom Time
     - Distribution: USA, Canada, Native Distribution, Native Habitat
     - Growing Conditions: Water Use, Light, Soil Moisture, Soil pH, CaCO3 Tolerance, Drought Tolerance, Soil Description, Conditions Comments
     - Benefit: Use Wildlife, Attracts, Larval Host, Nectar Source, Deer Resistant…
     - Value to Beneficial Insects: the Xerces items, as `_items`
     - BAMONA larval hosts
     - Propagation
     - National Wetland Indicator Status
     - Metadata
7. **USDA PLANTS** (`usda`) uses the services API behind plants.usda.gov:
   - `GET https://plantsservices.sc.egov.usda.gov/api/PlantSearch?searchText=<name>` returns candidates. A hit counts only when the result's italic name equals the query exactly.
   - `GET …/api/PlantProfile?symbol=<SYM>` returns the profile. The accepted symbol and name come from the profile.
   - **Saved:** symbol, accepted symbol and name, URL, family, durations, growth habits, `nativeStatuses` (regional codes such as L48 N/I), Plant Guide and fact sheet URLs, `hasCharacteristics`, and `provenance`.
   - **Characteristics** come from `GET …/api/PlantCharacteristics/{Id}` (the endpoint the plants.usda.gov frontend uses). The script calls it only when `hasCharacteristics` is true.

## Known problems: read before using

- **The USDA PLANTS API was down for the whole run.** On 2026-12-08, every database-backed endpoint returned `HTTP 500 "Failed to generate SSPI context."`. That covers PlantSearch, PlantProfile, PlantCharacteristics, PlantPollinator, StateSearch and plantsDownload/GetGSATByState. As a result:
  - **Symbols and profiles** come from the name-research agent's cache of earlier successful responses. It used the same endpoints earlier on 2026-12-08, and its cache files use the identical naming scheme. Those records have `provenance: "names-agent-cache …"`.
  - **No USDA characteristics were retrieved.** That means no growth rate, bloom period, fall conspicuous, soil textures, pH or propagation. `usda[].characteristics` is null, and `characteristicsError` records the failure.
  - **`coNativeStatus` is null everywhere.** State-level distribution was not retrievable, and only regional `nativeStatuses` are present.
  - **To fill these later:** rerun `python prefill.py` once the API recovers. Failures are not cached, so the rerun fetches only what is missing.
- **NPIN's page for a symbol is the USDA *accepted* taxon's page.** NPIN does not redirect from old symbols (CHNA2 gives no page; ERNA10 has one).
- **NCSU often uses newer names** (Valeriana rubra, Tripidium ravennae, Symphyotrichum…). A `synonym` match means NCSU itself lists the book name as "Previously known as".
- **The NCSU search fallback** can return pages for a related taxon. These are rejected unless the name check passes, and the rejected URLs are listed in `problems`.
- **NCSU attributes describe North Carolina conditions.** Examples are "NC Region", "Distribution" (US states where it occurs) and bloom seasons. They are not Front Range observations.
- **GBIF's backbone** still lists some renamed taxa as accepted (Centranthus ruber, for instance). Compare `taxonomy[].accepted` with `nameReview.proposedName`.
- **`data/plants.json` was renamed during this work.** Commit 3b08244 updated 42 botanical names to the current consensus. The prefill reads the current `botanical` (origin `botanical`) and also looks up the printed book name (origin `book-original`). Both are recorded.
- **Bugs in the names agent's USDA parsing** (in `research/names/scripts/lookup.py`; I fixed my copy in `sources.py`):
  - (a) The "f." in author strings like "Hook. f." was taken as a forma marker. As a result, *Verbesina encelioides* is `found: false` in `research/names/lookups.json`.
  - (b) The names cache stores the hybrid sign × as U+FFFD, so names like "Calamagrostis ×acutiflora" never matched there.
- **Matches that need a look:**
  - **pulsatilla:** the NCSU match is the *Anemone* genus page, reached through `name_review:itis`. It is a broader genus.
  - **salvia-lavandulifolia:** the NCSU match is *Salvia officinalis* subsp. *lavandulifolia*, reached through `name_review:powo`.

  Both are flagged in `problems`.
- **The Japanese beetle conflict rule (c)** (genus listing vs a contradicting species listing in the same genus gives null) is my reading of the reference's own usageRules. If the owner prefers to apply the genus listing anyway, `quercus-gambelii` and `quercus-macrocarpa` would become resistant (UMN "oak").
- Every value here is unverified. 367 of 429 plants carry at least one `problems` entry; most are simply "no NPIN page" or "no NCSU page".
- **Genus-only entries** get taxonomy, the beetle lookup, a USDA genus profile and an NCSU genus page when one exists. Species-specific scraping is skipped.

## Hand-check (10 random plants, `python stats.py sample 8`)

**Method.** The recorded URLs were reopened independently with a separate web fetcher, a different code path from these parsers, and the values were compared field by field.

**NCSU pages: all match.**

| Plant | URL | Checked fields | Result |
|---|---|---|---|
| dyssodia-tenuiloba | `/plants/thymophylla-tenuiloba/` | name, "Previously known as Dyssodia tenuiloba; Hymenatherum tenuilobum", Growth Rate, Bloom Time, Soil Drainage, Soil Texture, Origin, Propagation, Resistance | ✓ |
| iris | `/plants/iris/` (genus page) | Bloom Time, Soil pH, Soil Drainage, Origin, Propagation, Resistance | ✓ |
| caryopteris-x-clandonensis | `/plants/caryopteris-x-clandonensis/` | Growth Rate, Bloom Time, Soil Drainage, Soil Texture, Attracts, Resistance | ✓ |
| salvia-coccinea | `/plants/salvia-coccinea/` | Growth Rate, Bloom Time, Soil pH (3 values), Soil Texture (4 values), Origin, Propagation, Attracts, Resistance | ✓ |
| erianthus-ravennae | `/plants/erianthus-ravennae/` | 301 to `tripidium-ravennae`; synonyms; Growth Rate, Bloom Time, Drainage, Origin, Resistance | ✓ |

**NPIN pages: both match.**

- salvia-coccinea (SACO5): name, Bloom Color, Bloom Time, Soil Description, Water Use, Light, Attracts and Propagation Material all ✓. "Use Wildlife" is also correct, and the page has no Xerces block, which the record correctly shows as absent.
- dyssodia-tenuiloba (THTET): this page is var. tenuiloba, flagged as infraspecific. Bloom Color and Bloom Time ✓.

**"No page" claims: all confirmed.**

- NCSU `/plants/anthemis/`, `/plants/crambe/` and `/plants/centaurea/` return 404.
- NCSU search finds no *Incarvillea olgae*, only the genus and *I. delavayi*.
- NCSU search for Ballota returns 0 plants.

**USDA.** USDA could not be reopened independently, because the API was down and the plants.usda.gov profile page is rendered by JavaScript. Instead, every recorded symbol (397 of 397 non-partial) was cross-checked against the USDA URL that the names agent recorded in `name_review.json`, and all agree. The symbols for the sample are THTET, INOL, IRIS, CACL7, CRAMB, SACO5, ANTHE, BALLO, CENTA and SARA3. All are the expected taxa; SARA3 is Saccharum ravennae, USDA's name for Tripidium ravennae.

**Result:** 10 of 10 plants were consistent, with no parse errors found.

