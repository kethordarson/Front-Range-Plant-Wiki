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
  - **Progress:** 42 renames applied. 4 old-name duplicates merged into their current entries (Petalostemon → Dalea purpurea, Lesquerella → Physaria, Jurinella → Jurinea, Gaura → Oenothera); old links and saved lists redirect. Nectaroscordum → Allium siculum. 23 names await owner review in `research/names/OWNER_REVIEW.md`; 8 split-genus entries wait on R-1.
- [x] **DB-2 · "No" option on the invasive/aggressive filter** that shows only plants not tagged invasive or aggressive.
- [x] **DB-3 · Replace "Book page" with a general "Source" field** so entries can cite other references.
  - Existing entries keep their citation, e.g. *The Undaunted Garden*, p. 42.
  - Spreadsheet "Source" column; the site's filter, sort, table, and plant page show sources. Old `?page=` links still work.
- [ ] **DB-4 · Admin editing.** *(Backburner: one of the last features.)* A way for the site administrator to replace photos and edit plant data.
  - [?] How should editing work? The site has no server or login today, so the options range from editing the spreadsheet and JSON files in GitHub to adding an admin page or a content-management tool.

## New information (needs research)

Progress: 9 of 429 plants researched (pilot) and shown on the site; the other 420 run in 32 batches, Colorado natives first. Owner decisions: hummingbird nectar counts as hosting birds; grasses are tagged "inconspicuous" flowers; bulbs get their own planting method. The site's "Growing & ecology" section and filters are built (photo run is on hold until the research is reviewed).

- [?] **R-1 · Genus-only entries.** *(To be decided later.)*
- [ ] **R-2 · Native range**
- [ ] **R-3 · Preferred habitat / biome**
- [ ] **R-4 · Flowering vs. non-flowering tag**, plus an "inconspicuous flowers" tag where it applies
- [ ] **R-5 · Bloom month(s)** (where applicable)
- [ ] **R-6 · Grass tag**
- [ ] **R-7 · Fall color tag**
- [ ] **R-8 · Attracts Japanese beetles?**
- [ ] **R-9 · Japanese beetle resistant?**
- [ ] **R-10 · Hosts birds?**
- [ ] **R-11 · Hosts beneficial insects?**
- [ ] **R-12 · Soil health benefits?**
- [ ] **R-13 · Soil preferences**
- [ ] **R-14 · Best planting method**
  - transplant (mature plant)
  - transplant (seedling)
  - direct seed: spring/summer, no cold stratification
  - direct seed: fall/winter, cold stratification needed
- [ ] **R-15 · Planting instructions** (where applicable): depth, soil amendment, watering, preferred planting season
- [ ] **R-16 · Growth rate** (fast / medium / slow)
- [ ] **R-17 · Blooms in first season?** (if applicable)
- [ ] **R-18 · Seasons until established**
