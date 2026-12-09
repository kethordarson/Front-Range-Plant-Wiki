# Roadmap

Planned changes for this fork. Items are added, removed, and reworded as work goes on.
Status: `[ ]` not started · `[~]` in progress · `[x]` done · `[?]` needs a decision first

IDs (UI-1, DB-2, …) are for referring to items; they don't imply order.

---

## UI updates

- [~] **UI-1 · Growth-stage photos.** Each entry's gallery covers:
  - **Stages:** seedling, flowering, and foliage.
  - **Framing:** a mix of close-up and zoomed-out (whole plant / in setting) shots.
  - **Accuracy beats completeness.** Only use a photo when the ID is reliable; a gap is better than a wrong picture.
  - **Missing photos:** use one generic placeholder image that reminds the admin a manual image search may be needed. This also marks the entry for manual review.
- [~] **UI-2 · Label the exact species or variety in each photo** where an entry covers more than one species or variety.
  - Where both native and non-native species exist, show only the native ones, including species marked "borderline".
- [x] **UI-3 · Multiple garden lists.** Create, rename, delete, and switch lists ("List" menu + "Manage lists"). The old saved list became "My Garden".

- [x] **UI-4 · Adjustable section widths.** Manually resize page sections (e.g. the filter sidebar vs. the plant list) and/or have the layout auto-fit the screen size.

## Database updates

- [~] **DB-1 · Current scientific names.** Update outdated botanical names from the book to current accepted names; put the old name in "Status notes".
  - **Authority:** the general consensus of national and state sources (e.g. POWO/World Flora Online, USDA PLANTS, and Colorado sources such as SEINet). Where they disagree, flag the name for review rather than guessing.
  - **Progress:** 42 renames applied. 4 old-name duplicates merged into their current entries (Petalostemon → Dalea purpurea, Lesquerella → Physaria, Jurinella → Jurinea, Gaura → Oenothera); old links and saved lists redirect. Nectaroscordum → Allium siculum. The owner's review of the remaining 23 names is applied (sections B and C of `research/names/OWNER_REVIEW.md`: misapplied names fixed, split votes go to the majority with ties to the Colorado source). The 8 split-genus entries were settled by R-1.
- [x] **DB-2 · "No" option on the invasive/aggressive filter** that shows only plants not tagged invasive or aggressive.
- [x] **DB-3 · Replace "Book page" with a general "Source" field** so entries can cite other references.
  - Existing entries keep their citation, e.g. *The Undaunted Garden*, p. 42.
  - Spreadsheet "Source" column; the site's filter, sort, table, and plant page show sources. Old `?page=` links still work.
- [ ] **DB-4 · Admin editing.** *(Backburner: one of the last features.)* A way for the site administrator to replace photos and edit plant data.
  - [?] How should editing work? The site has no server or login today, so the options range from editing the spreadsheet and JSON files in GitHub to adding an admin page or a content-management tool.

## New information (needs research)

Progress: **first research pass complete: all 425 plants** (pilot + 32 batches) are researched, merged into `data/traits.json`, and shown in the site's "Growing & ecology" section and filters. Every value cites its sources. Fields are left blank where sources disagree, or where a genus-only entry's species differ too much to give one value. **Next: owner review**: 2,471 needsReview notes are in `research/traits/review_sheet.csv` (one row per note: id, botanical name, field, note, batch file). The photo run stays on hold until the research is reviewed. Owner decisions: hummingbird nectar counts as hosting birds; grasses are tagged "inconspicuous" flowers; bulbs (and rhizomes/corms) get the "plant bulb" planting method; seedling stage includes young plants.

- [x] **R-1 · Genus-only entries.** Owner rule: if a Colorado native or borderline native species exists, it takes the title, and the notes say the book listed it at genus level; otherwise the entry stays at genus level with a modernized name. Of 158 genus-only entries, 58 were retitled to a native species and 100 stay genus-level (22 of those have natives that don't fit the entry; reasons in `research/names/r1/R1_DECISIONS.md`). Traits and photos of the 58 retitled entries are still genus-level.
- [x] **R-2 · Native range** *(filled: 324/425)*
- [x] **R-3 · Preferred habitat / biome** *(filled: 231/425)*
- [x] **R-4 · Flowering vs. non-flowering tag**, plus an "inconspicuous flowers" tag where it applies *(filled: 407/425)*
- [x] **R-5 · Bloom month(s)** (where applicable) *(filled: 242/425)*
- [x] **R-6 · Grass tag** *(filled: 425/425)*
- [x] **R-7 · Fall color tag** *(filled: 148/425)*
- [x] **R-8 · Attracts Japanese beetles?** *(filled: 59/425)*
- [x] **R-9 · Japanese beetle resistant?** *(filled: 59/425)*
- [x] **R-10 · Hosts birds?** *(filled: 140/425)*
- [x] **R-11 · Hosts beneficial insects?** *(filled: 259/425)*
- [x] **R-12 · Soil health benefits?** *(filled: 68/425)*
- [x] **R-13 · Soil preferences** *(filled: 368/425)*
- [x] **R-14 · Best planting method** *(filled: 271/425)*
  - transplant (mature plant)
  - transplant (seedling)
  - direct seed: spring/summer, no cold stratification
  - direct seed: fall/winter, cold stratification needed
  - plant bulb (also rhizomes, corms, bare-root crowns)
- [x] **R-15 · Planting instructions** (where applicable): depth, soil amendment, watering, preferred planting season *(filled: 268/425)*
- [x] **R-16 · Growth rate** (fast / medium / slow) *(filled: 150/425)*
- [x] **R-17 · Blooms in first season?** (if applicable) *(filled: 101/425)*
- [x] **R-18 · Seasons until established** *(filled: 77/425)*
