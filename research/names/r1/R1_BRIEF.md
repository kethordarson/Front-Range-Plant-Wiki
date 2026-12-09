# R-1 brief: genus-only entries → a Colorado native species, or a modernized genus

The site is a database of dry-garden plants from Lauren Springer's *The Undaunted Garden*. The book lists 158 entries only as a genus, e.g. "Penstemon". The book's key says: "When only the genus is listed, all species in that genus are drought tolerant."

## The owner's decision (2026-12-08), quoted

> "If a Colorado native or borderline native species exists, give the main title to that species, and note that it was listed as a genus level entry in the original book reference. Otherwise, leave it at a genus-only level. 'Modernize' names accordingly."

For name splits, the owner's rule is: **go with the majority of sources; in a tie, favor Colorado/local sources.**

## What you decide for each entry in your input file

### Step 1: Does the genus have a species native to Colorado, or borderline native?

- "Borderline" means the species is at the edge of its range in Colorado, or its Colorado records are uncertain.
- For entries with `coNative: "Some spp."`, the `nativeSpp` field lists natives the spreadsheet already knows about. Verify them, and look for others.
- For entries with `coNative: "No"`, check whether that is really true at the genus level.
- Good sources:
  - SEINet / SoRo herbaria taxon pages. They follow Ackerfield's *Flora of Colorado* and show Colorado records.
  - Ackerfield.
  - BONAP county maps.
  - USDA PLANTS plant-profile pages. The API is down, but the web pages may work.
  - The Colorado Native Plant Society.
  - Plant Select.
  - CSU Extension.
- Record what you checked.

### Step 2: Choose an outcome

**`"species"`**: a suitable Colorado native or borderline species exists. Pick ONE, in this priority order:
1. **It fits the entry.** Same kind of plant as the book's entry: growth form, category (Perennial / Shrub / Annual …), garden use, and the entry's common name. Use `statusNotes`, `sizeNote` and `bookNotes` as clues.
2. **It is best suited to a dry, sunny Front Range garden** (plains and foothills, roughly 5,000–7,500 ft, about 15 in of rain a year, alkaline clay or sandy soils). Prefer drought-tolerant plains, foothills and mesa species over alpine, wetland or shade species.
3. **It is garden-proven and obtainable:** Plant Select, CSU, Denver Botanic Gardens, native nurseries.
4. **A true native beats a borderline one.**
5. **It does NOT already have its own entry.** Check `existing_entries.json` (botanical names, including synonyms you know of). If the best fit already has an entry, take the next best. Say so in `candidates`.

**`"genus-exception"`**: native species exist, but none is suitable, so keep the genus. Valid reasons:
- every native is wetland-only, alpine-only or shade-only;
- the natives are noxious or weedy (e.g. the only native is a sandbur, when the entry is an ornamental grass);
- the natives are a different kind of plant than the entry means;
- every suitable native already has its own entry.

Explain which reason applies. The owner will review these.

**`"genus"`**: no Colorado native or borderline species exists. Keep the genus, but **modernize its name**: apply the majority rule across the 6 sources (POWO, WFO, USDA, ITIS, GBIF, SEINet), and break ties with SEINet.
- If the genus was split and the garden species the entry means moved to another genus (e.g. garden strawflowers from Helipterum to Rhodanthe), decide from the species the entry actually means, and explain.
- `research/names/name_review.json` already holds the 6-source votes for the book's genus names. Reuse them, and re-check only the split cases.

### Step 3: Name the chosen species with the same rule

Use the current accepted name by majority of the 6 sources, with ties going to SEINet. Record the votes. `research/names/name_review.json` shows the format and the URLs the earlier name run used.

## Notes on special entries

- **gilia-ipomopsis** ("Gilia/Ipomopsis") is a slash pair.
- **Overlapping entries** — check these against `existing_entries.json`:
  - erigeron and erigeron-karvinskianus
  - gaillardia and gaillardia-pulchella
  - dracocephalum and dracocephalum-nutans
  - erysimum and cheiranthus-allionii
  - juniperus and juniperus-virginiana
  - thymus-shrub and thymus-perennial
  - verbascum-perennial and verbascum-annual-biennial
  - oenothera-perennial and oenothera-annual-biennial
  - salvia-perennial and salvia-annual-biennial
  - verbena-perennial and verbena-annual-biennial
  - papaver-perennial and papaver-annual-biennial

  Where a genus has two entries (perennial and annual/biennial), each picks a species of its own kind, and they must pick different species.
- **iris:** the entry means arilbred hybrids.
- **Weed checks:** never assert a plant's weed status from memory. Check it against Colorado's lists if it matters. ag.colorado.gov returns 403. County-hosted copies of the 2020 list and the 2023 rule 8 CCR 1206-2 on coloradosos.gov work.
- **Earlier research:** `research/OWNER_FLAGS.md` and the trait batch files (`research/traits/batches/*.json`) already hold research on these genera, including native-status doubts (e.g. Armeria maritima subsp. sibirica, Nemophila breviflora in western Colorado). Reuse it, but verify.

## Output

Write your output file, e.g. `research/names/r1/r1-A.json`. It is a JSON object keyed by entry id, and you write each entry as soon as you finish it, so progress survives interruptions:

```json
{
  "penstemon": {
    "decision": "species",
    "bookName": "Penstemon",
    "newBotanical": "Penstemon secundiflorus",
    "nameVotes": {"powo": "...", "wfo": "...", "usda": "...", "itis": "...", "gbif": "...", "seinet": "..."},
    "newCommon": "sidebells penstemon",
    "coNative": "Yes",
    "coRange": "plains and foothills, east slope, 5,000-9,000 ft (SEINet)",
    "category": "Perennial",
    "sizes": {"matureHeight": "1–2 ft", "matureWidth": "6–12 in", "heightMinIn": 12, "heightMaxIn": 24, "widthMinIn": 6, "widthMaxIn": 12, "sizeNote": "short-lived clumping perennial", "sourceUrls": ["..."]},
    "invasive": null,
    "proposedStatusNotes": "Listed in the book as a genus-level entry (Penstemon); ...keep any still-relevant warning from the old notes...",
    "candidates": [{"name": "Penstemon strictus", "status": "native", "why": "already has its own entry"}],
    "rationale": "2-4 sentences: why this species best fits the entry and a dry sunny Front Range garden.",
    "sources": ["url", "..."]
  }
}
```

For `"genus"` and `"genus-exception"` decisions:
- Give `newBotanical` (the modernized genus, which may equal the book's name), `nameVotes`, `candidates` (the natives found, with why each is unsuitable, or "none found" plus what you checked), `rationale` and `sources`.
- Set `newCommon`, `coNative`, `sizes` and `proposedStatusNotes` to null, unless the name changes. Then put "Book name: X" in `proposedStatusNotes`.

Fill in every field from sources you actually opened. Put "unknown" or null where you can't confirm something; never guess.

## Rules

- Only write your output file, its part file (`r1-X.partB.json`, if you use a child agent) and helper scripts prefixed `r1X_` in the scratchpad given in your prompt.
- Don't edit the spreadsheet, data/, or anything else. Don't commit.
- If you use a child agent for half your list, merge its part file into your output, delete the part file, and spot-check 2 of its decisions yourself.
- Finish by checking that your output parses as JSON, has exactly the ids in your input file, and that every `"species"` record has `newBotanical`, `newCommon`, `coNative`, `sizes` (with numbers) and `sources`.
- Report back:
  - counts by decision;
  - every `genus-exception`, with its reason;
  - names that changed by the majority rule;
  - anything you're unsure of.
