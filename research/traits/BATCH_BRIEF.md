# Research batch brief (traits R-2 … R-18)

You are researching horticultural and ecological traits for one batch of plants in a database of
drought-tolerant plants for Colorado's Front Range (semi-arid, ~USDA zone 5b–6a, 5,000–6,000 ft,
alkaline clay-to-sandy soils, ~15 in. precipitation, hail, chinook winds).

**Accuracy is more important than completeness.** A field left `null` (unknown) is far better than a
guessed value. Never fill a field from memory alone — every non-null value must come from a source
you actually opened in this task.

## Files
- Repo: `C:\Users\kirstin.thordarson\Front Range Plant Lookup\Front-Range-Plant-Wiki`
- Plant records: `data/plants.json` (`id`, `botanical`, `common`, `category`, `isGenusOnly`,
  `coNative`, `nativeSpp`, `nonNativeSpp`, `statusNotes`).
- **Schema (source of truth):** `scripts/traits_schema.py`. Check your file with
  `python scripts/traits_schema.py research/traits/batches/<batch>.json` — it must report 0 problems.
- **Worked example:** `research/traits/pilot.json` (9 plants, same schema). Match its quality and style.
- **Lessons from the pilot:** `research/traits/METHOD.md` (which sites work; Missouri Botanical Garden
  had certificate errors, POWO has a bot check, eFloras/GrassBase return 403; compressed PDFs need text extraction).
- **Japanese beetle reference:** `research/traits/japanese_beetle_reference.json`.
- **Prefill (if present):** `research/traits/prefill/prefill.json` — scripted candidate data per plant
  (GBIF family/class, grass/gymnosperm candidates, Japanese-beetle candidates, raw NC State Plant Toolbox /
  Lady Bird Johnson NPIN / USDA PLANTS values with URLs). Treat it as leads: open the cited page and
  confirm before using a value, and cite the page itself.
- **Name research (if present):** `research/names/name_review.json` — current accepted names. Sources may
  list a plant under its newer name; use it for searching.
- Write ONLY your batch file `research/traits/batches/<batch>.json` (and, if you use one, your child's
  part file `research/traits/batches/<batch>.partB.json`, merged into yours before you finish).
  Don't edit anything else, don't commit, and keep any helper scripts inside `research/traits/batches/tools/`
  (never put `.py` files in a shared scratch folder).
- Be polite to websites: no hammering; generic User-Agent `FrontRangePlantWiki/1.0 (personal research project)`;
  no personal information in any request.

## Output
A JSON object keyed by plant id — one record per plant in your batch — exactly following
`scripts/traits_schema.py`: `researchScope`, the research fields, note fields, `sources`
(`[{id, title, url}]`), `fieldSources` (`{field: [source ids]}`), `needsReview` (free-text notes, each
starting with the field name, e.g. `"bloomMonths: CSU says Jul–Aug, USDA Sep–Oct; used CSU."`),
`notApplicable` (fields that don't apply, e.g. `bloomMonths` for a conifer), `notes`.

## Fields and the owner's decisions
- `nativeRange` — concise text; say if/where it's native in Colorado.
- `habitat` — list; for non-natives, describe the **native** habitat (not where it invades; mention invasion in `notes`).
- `flowering` — `"showy"` | `"inconspicuous"` | `"none"` (gymnosperms, ferns). **Grasses are always
  `"inconspicuous"`** (owner decision); mention showy plumes in `notes`.
- `bloomMonths` — month numbers. Prefer Colorado/Front Range sources (CSU Extension, Plant Select, Denver
  Botanic Gardens, CO Native Plant Society, Wild Ones Front Range); if sources disagree by more than a month,
  pick the regional one and add a `needsReview` note listing the others. `notApplicable` for non-flowering plants.
- `grass` — true only for Poaceae.
- `fallColor` (+`fallColorNote`) — true only when a source notes notable fall color; false when a source
  says there is none or the plant is evergreen without color change; otherwise null.
- `japaneseBeetle` `{attracts, resistant}` — from the reference lists only. Owner-approved rules: an exact
  species listing applies to that species; a genus listing ("Genus spp.") applies to every species of the
  genus; a species listing must not be applied to other species; "resistant / seldom damaged" ⇒
  `attracts: false`; conflicting lists ⇒ null + note. Not on any list ⇒ both null.
- `hostsBirds` (+`birdsNote`) — any documented bird food or shelter: seeds, fruit, insects, cover, nesting,
  **and hummingbird nectar** (owner decision). Say which in the note.
- `beneficialInsects` (+`insectsNote`) — pollinators, larval host, predators/parasitoids.
- `soilHealth` — documented benefits only (nitrogen fixing, deep roots breaking compaction, erosion control…); else null.
- `soilPreferences` — `{texture: [sandy|loamy|clay|rocky/gravelly], drainage, pH, fertility: lean|average|rich}`.
- `plantingMethods` — best first, from: `transplant-mature`, `transplant-seedling`, `direct-seed-spring`
  (spring/summer, no cold stratification), `direct-seed-fall` (fall/winter, cold stratification needed),
  **`plant-bulb`** (bulbs, corms, tubers — owner decision). Some plants are sown in fall but don't need
  cold stratification (e.g. cornflower): pick the option a source supports and explain in `needsReview`.
- `planting` — `{depth, amendment, watering, season}`, short strings, Front Range–specific where a regional
  source supports it. Category-level guidance (e.g. CSU's general tree or bulb sheets) is fine when cited —
  say so in the text (e.g. "(CSU general bulb guidance)").
- `growthRate` — fast | medium | slow; note conflicts in `needsReview`.
- `firstSeasonBloom` — from seed or first year after planting (say which in `notes`); `notApplicable` for trees and non-flowering plants.
- `seasonsToEstablish` — string like "2–3".

## Genus-only entries (`isGenusOnly: true`)
The owner hasn't decided how these should work yet. Set `"researchScope": "genus"` and fill ONLY fields that
are uniform across the genus's commonly grown dry-garden species (typically `grass`, `flowering`, sometimes
`japaneseBeetle`, soil drainage/fertility, `soilHealth` such as nitrogen fixing). Leave species-variable fields
null and add one `needsReview` note explaining that the listed species differ. Keep these records brief.

## Multi-species entries (e.g. "Morus alba, M. rubra")
Use `"researchScope": "species"`. Give a value only when it's true for all listed species (with sources);
otherwise null + a note.

## Good sources
CSU Extension, Plant Select, Denver Botanic Gardens, Colorado Native Plant Society, NC State Extension Plant
Toolbox, Lady Bird Johnson Wildflower Center (NPIN), USDA PLANTS (plant guides, fact sheets), USFS FEIS,
Xerces Society, Audubon, university extension sites, Utah State / other western extension. Avoid nursery
marketing copy unless nothing else exists (flag it in `needsReview`).

## Self-check (required before finishing)
1. For every plant, re-open the source for at least one field and confirm the recorded value matches; fix and note discrepancies.
2. `python scripts/traits_schema.py research/traits/batches/<batch>.json` → 0 problems.
3. Every plant id in your batch is present exactly once.

## Final report (keep it short)
Plants done, fill rate per field, the most important `needsReview` items, sites that failed, and anything
the orchestrator should know (e.g. a plant whose record looks wrong).
