# Trait research pilot: method notes

This pilot covered 9 plants: 8 species and 1 genus-only entry (`artemisia`). The outputs are:

- `pilot.json`: per-plant traits, with per-field sources, `needsReview` and notes.
- `japanese_beetle_reference.json`: a reusable host-preference lookup with 141 taxa.

Two agents did the work with the same brief:

- Agent A: centranthus, helianthus, erianthus, ornithogalum, artemisia, the beetle reference and this file.
- Agent B: juniperus, rosa, celtis, centaurea.

The rule throughout was that null means unknown. Every non-null field cites at least one source that was actually fetched and read.

## Fill rate (9 plants; species-only count in brackets)

| Field | Filled | Notes |
|---|---|---|
| nativeRange, habitat | 8/9 (8/8) | Artemisia is null by rule. Habitat for non-natives often describes only the introduced range. |
| flowering, grass | 9/9 | Can be derived by script (see below). |
| bloomMonths | 7/9 (7/8) | Null for the gymnosperm and the genus. Only 2 plants had a Colorado source. |
| fallColor | 8/9 | A herbaceous plant gets `false` when NCSU's structured attributes list no fall color. That convention needs sign-off. |
| japaneseBeetle | 2/9 | Only Rosa (attracts) and Juniperus (resistant) are on any list. Absence is not evidence. |
| hostsBirds | 6/9 (6/8) | |
| beneficialInsects | 7/9 (7/8) | |
| soilHealth | 2/9 | Rarely documented. Null is the honest default. |
| soil texture / drainage / pH / fertility | 6 / 9 / 5 / 7 of 9 | Drainage is easy to find. pH and texture are often missing. |
| plantingMethods | 7/9 | Bulbs fit none of the four allowed values. |
| planting.depth / amendment / watering / season | 7 / 8 / 8 / 8 of 9 | Mostly *general* regional guidance, not species-specific (see pitfalls). |
| growthRate | 8/9 | Sources conflicted for 4 of 8 species. |
| firstSeasonBloom | 3/9 | 2 of the nulls are "not applicable" (trees/gymnosperm), not "unknown". |
| seasonsToEstablish | 4/9 | The weakest field. The tree values come from CSU's general caliper rule. |

There are 46 `needsReview` items across the 9 plants, about 5 per plant.

## Sources per field: what worked

| Field | Best sources (in order) | Reliability |
|---|---|---|
| nativeRange | NCSU Plant Toolbox (origin attribute), LBJ NPIN (natives), USDA NRCS Plant Guides, USFS FEIS, RHS (non-natives) | High |
| habitat | NPIN, USDA Plant Guide, FEIS. For non-natives: Go Botany and state weed boards (introduced-range habitat only) | Medium. The native habitat of Eurasian plants is hard to find without POWO or eFloras, which are blocked. |
| flowering | NCSU ("Flower Value To Gardener: Showy"; "inconspicuous" in text), family/class | High |
| bloomMonths | CSU 7.405 table, CSU 7.231, Wild Ones Front Range sheets, NPIN (months), NCSU, Illinois Extension | Medium. Sources disagree by 1–2 months. Colorado sources exist only for common garden perennials and natives. |
| grass | GBIF family | High (script) |
| fallColor | NCSU "Fall Color" attribute; USU Tree Browser for trees | High for trees, convention-based for herbaceous plants |
| japaneseBeetle | `japanese_beetle_reference.json` (APHIS handbook, CSU 5.601, CSU/Cranshaw 2018, UNL Lancaster, UMN) | High when listed. Most plants are not listed. |
| hostsBirds / birdsNote | NPIN ("Benefit"/"Wildlife"), USDA Plant Guide "Wildlife" section, FEIS, NCSU wildlife tags | High for natives. Low for ornamentals: nothing is written, so the field stays null. |
| beneficialInsects / insectsNote | NPIN (Xerces "special value", larval hosts), NCSU (larval host names), USDA Plant Guide | High for natives. Medium for ornamentals (single "attracts bees" tags). |
| soilHealth | USDA Plant Guides (erosion control, N-fixation), FEIS | Low coverage, though entries are reliable when present |
| soilPreferences | NCSU (texture/pH/drainage attributes), RHS (soil type, pH, fertility wording), USDA "Adaptation", NPIN soil description, USU Tree Browser (alkalinity) | Medium |
| plantingMethods | USDA Plant Guide "Establishment", NPIN "Propagation", Wild Ones FR, RHS | Medium. Ranking "best first" is mostly judgment. |
| planting | **Regional general:** Plant Select/DBG *Western Best Practices* flyer (soil, watering, seeding on the Front Range); CSU GardenNotes #633/#635/#636 (trees); CSU 7.404 (roses); CSU 7.410 (bulbs); CSU 7.233 (wildflower seeding). **Species:** USDA Plant Guides (seed depth/timing) | Medium. Mostly category-level advice. |
| growthRate | NCSU, USU Tree Browser, FEIS, Texas Tech | Medium (frequent conflicts) |
| firstSeasonBloom | USDA Plant Guide establishment text, Illinois/Penn State (annuals) | Low |
| seasonsToEstablish | USDA Plant Guide ("not fully developed until the second season"), CSU GN #635 (trees: 1–1.5 yr per inch of caliper) | Low |

**Failed or unusable sources:**

- **Missouri Botanical Garden Plant Finder:** the TLS certificate error "unable to verify the first certificate" blocked WebFetch, and the site appears to have moved to plantfinder.mobot.org, which returned HTTP 500 to curl.
- **POWO:** blocked by a Cloudflare bot check (not bypassed).
- **Kew GrassBase and eFloras:** HTTP 403.
- **Some extension URLs:** Penn State and Wisconsin returned 404.
- **Old CSU county pages:** `douglas.extension.colostate.edu/?p=…` now 301-redirects to a generic page. The Douglas County Japanese beetle damage list was lost this way.
- **The Google Sites "Japanese Beetle Management in Colorado" lists:** published only as images.

**PDFs:** WebFetch cannot read compressed PDFs, including APHIS, USDA Plant Guides, Plant Select flyers and Wild Ones sheets. The workaround is reliable: WebFetch saves the binary into `tool-results`, then run `pdftotext -layout` on it (available in Git Bash). Files over 10 MB fail in WebFetch, so use curl with the generic User-Agent instead. pdftotext can misalign table columns; for example, the APHIS secondary-woody list shifted the botanical names by one row. Read rows carefully.

## What can be scripted

1. **grass**: GBIF `species/match` returns the family; Poaceae means `true`. Sedges and rushes (Cyperaceae, Juncaceae) go in notes. GBIF already worked in this pilot. Pitfalls:
   - A bare genus name ("Artemisia") matches a bogus "Artemisia spec" species. Pass `rank=GENUS&kingdom=Plantae` or include the author.
   - GBIF still accepts some names that others have renamed (Centranthus ruber is Valeriana rubra at NCSU), and lists Erianthus ravennae as a synonym of Tripidium/Saccharum. Use `acceptedUsageKey`.
2. **flowering = "none"**: GBIF class Pinopsida, Cycadopsida or Ginkgoopsida, or ferns (Polypodiopsida). **"inconspicuous"**: a curated list of wind-pollinated families and genera, such as Poaceae, Cyperaceae, Juncaceae, Artemisia, Celtis, Ulmus, Quercus, Fraxinus, Populus, Salix (some), Betula and Atriplex. Owner decision: should ornamental grasses with showy plumes be tagged "showy" (NCSU's view) or "inconspicuous" (the botanical view)?
3. **japaneseBeetle**: look up the species, then the genus, in `japanese_beetle_reference.json` (see its `usageRules`). Expect fewer than 20% of plants to get a non-null value.
4. **First-pass structured scrape of NCSU Plant Toolbox** (`plants.ces.ncsu.edu/plants/<genus>-<species>/`). Its attributes are consistent: growth rate, fall color, soil texture/pH/drainage, bloom time, flower value, wildlife and larval hosts, and origin. Watch for taxonomy redirects (it now uses Valeriana rubra and Tripidium ravennae). Also scrape **NPIN** (`wildflower.org/plants/result.php?id_plant=<USDA symbol>`; the USDA symbol comes from USDA PLANTS) for natives: bloom months, distribution, habitat, wildlife, larval hosts and propagation. Both sites have stable HTML. Rate-limit to about 1 request every 2–3 s.
5. **Category-templated planting text**: the regional sources are generic per category. Templates could be built once and reviewed once:
   - Front Range xeric perennials: Plant Select/DBG.
   - Trees: CSU GN #633/#635/#636.
   - Roses: CSU 7.404.
   - Fall bulbs: CSU 7.410.
   - Wildflower or annual seeding: CSU 7.233 and the Plant Select seeding section.

   Only species-specific overrides (seed depth, stratification, timing) then need per-plant reading.

## What needs per-plant reading

These fields need a person or agent to read and judge:

- habitat
- birdsNote / insectsNote
- soilHealth
- plantingMethods (and its ranking)
- the species-specific parts of planting
- firstSeasonBloom
- seasonsToEstablish
- reconciling bloomMonths and growthRate conflicts

## Cost per plant (observed)

- About 8–14 web calls per plant (searches plus fetches), plus 1–2 self-check re-fetches and about 1 pdftotext step when USDA PDFs are involved.
- Natives with a USDA Plant Guide and an NPIN page are the fastest and best-filled (Helianthus: about 7 calls).
- Ornamentals and invasive non-natives cost the most and come out the emptiest. Erianthus took about 11 calls, many of which failed.
- The genus-only entry costs about 2 calls, because most fields are null by rule.
- Agent B used about 160k tokens and 75 tool calls for 4 plants plus shared beetle work. Budget about 30–40k tokens per plant.

## Recommended scaling plan (429 plants)

1. **Script pass (all 429, no agent):**
   - GBIF name resolution: accepted name, family, class and USDA symbol where possible.
   - `grass`, `flowering` ("none"/"inconspicuous" via the family/genus list), and the Japanese beetle lookup.
   - Polite NCSU and NPIN attribute scrape into a candidate file, kept separate from verified values and tagged with source URLs.
2. **Agent pass, in batches of 6 plants per agent:** this keeps context under about 250k tokens with room for self-checks. Group batches by category (trees, shrubs, grasses, bulbs, perennials, annuals) so each agent reuses the same regional planting sources. Each agent verifies the scraped candidates, fills the per-plant fields above, writes `research/traits/batch_NN.json`, and self-checks one field per plant. Run about 4–6 agents in parallel, which works out to roughly 70 batches. Natives first, because their sources are richest.
3. **Merge script:**
   - Validate the schema: allowed vocabularies; every non-null field has fieldSources; source ids resolve.
   - Compute fill rates.
   - Collect all `needsReview` into one review sheet for the owner.
4. **Owner review** of needsReview: about 5 items per plant in the pilot, so expect about 2,000 at scale. Settling the convention questions below should cut that by half.

## Pitfalls encountered

- **Taxonomy renames:**
  - Centranthus ruber is now Valeriana rubra.
  - Erianthus ravennae became Saccharum ravennae and then Tripidium ravennae.
  - The Japanese beetle lists use old names: Althaea, Sedum spectabile, Polygonum pensylvanicum, "Quercus rubrum".
  - Always search under synonyms.
- **Species vs genus leakage:** APHIS names *Helianthus annuus* and *Centaurea cineraria*. These must not be applied to *H. maximiliani* or *C. cyanus*.
- **Conflicts are common:**
  - Growth rate: Juniperus slow vs medium; Celtis medium vs rapid; Erianthus medium vs rapid.
  - Bloom months: Helianthus has 4 different windows across 5 sources.
  - Colorado nativity: Celtis, where FEIS says "very limited" while CO sources say native.
- **Front Range-specific bloom months are rarely published.** Most values are general or regional.
- **Generic regional advice can contradict the plant:** CSU's bulb advice (add organic matter) vs xeric lean-soil advice. CSU 7.404 rose planting is written for grafted hybrids, not rugosa.
- **Introduced-range habitat** (rugosa on NE dunes, ravenna grass in riparian zones) is easy to find. Native habitat is not.
- **NPIN treats conifer pollen cones as "bloom"** (Juniperus "bloom Mar–May"). Ignore bloomMonths for gymnosperms.
- **Commercial sources:** a few fields had only commercial or magazine sources: Johnny's (cornflower seed depth) and Gardeners' World (Centranthus planting). These are flagged.
- **The search-result summaries from the web search tool sometimes misquote sources.** For example, a summary claimed RHS says Centranthus "flowers in the first year", but RHS does not. Always fetch and quote the page itself before recording a value.

## Decisions needed from the owner

1. **plantingMethods vocabulary:**
   - Add a bulb/corm option (e.g. `bulb-fall`).
   - Define `transplant-seedling` (plugs, quart pots, divisions) vs `transplant-mature` (large containers, B&B). Plant Select recommends small stock (1-qt perennials, 1-gal shrubs, ≤1.5 in. caliper trees) on the Front Range.
   - Redefine `direct-seed-fall` by timing only. Cornflower is fall-sown on the Front Range but needs no stratification.
2. **null vs "n/a":** `firstSeasonBloom` and `bloomMonths` are null for trees and gymnosperms, meaning "not applicable", but null elsewhere means "unknown". Consider a separate value.
3. **fallColor threshold:** Is a mild yellow (Celtis) or a minor purple (Helianthus) worth `true`? Can herbaceous plants with no documented fall color default to `false`?
4. **hostsBirds:** Does hummingbird nectar count (Centranthus)?
5. **Ornamental grass flowering tag:** showy (plumes) or inconspicuous (wind-pollinated)?
6. **Japanese beetle inference:** May a genus-level "spp." listing be applied to every species? May "resistant" imply `attracts: false`? The reference supports both, flagged.
7. **Planting fields:** Store category templates (shared, reviewed once) instead of per-plant text?
8. **Genus-only entries:** Keep them minimal as in this pilot, or split them into the listed species (Artemisia's record lists 6)?
