# Front Range Plant Wiki

A zero-dependency field guide and searchable plant index for Colorado's Front Range, built on Lauren Springer's *The Undaunted Garden* ("Plants for Sunny, Dry Gardens", pp. 39, 42–43) as its core dataset, enriched with Colorado native status, mature size data, Colorado Department of Agriculture noxious weed flags, and multi-photo species galleries.

## Running Locally & Over Tailnet

Serve the repository root with any static HTTP server (required for ES modules and `fetch('data/plants.json')`):

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` locally, or expose it over your Tailnet with `tailscale serve 8000`.

### Media Assets (Git-Free Storage)

Optimized WebP images (`images/plants/`, `images/gallery/`, and 400 px `images/thumbs/`) are excluded from Git (`.gitignore`) so the repository stays tiny (~1.5 MB) while local and Tailnet setups serve images from disk.

To download and verify the full ~245 MB WebP media bundle from GitHub Releases onto a new machine:

```bash
python3 scripts/sync_images.py pull --tag media-v1
```

To verify local images against `data/image_manifest.json`:

```bash
python3 scripts/sync_images.py verify
```

To update the published release after adding or optimizing images:

```bash
python3 scripts/sync_images.py publish --tag media-v1
```

#### Future Public Hosting (Optional)

If deploying publicly (e.g., Cloudflare Pages + Cloudflare R2):
1. Upload `images/` to your R2 bucket or object store.
2. Set `<meta name="media-base-url" content="https://media.example.com/">` in `index.html`.

## Data Pipeline

Install Python dependencies:

```bash
pip install -r requirements.txt
```

Scripts in `scripts/`:
- `scripts/build_data.py` — Parses `The Undaunted Garden – Plants for Sunny, Dry Gardens.xlsx` and merges `sizes.json`, `some_spp.json`, `photos.json`, and `gallery.json` into `data/plants.json` with deterministic slug IDs and backwards-compatible `legacyId`s (frozen in `data/legacy_ids.json`). When an entry is merged into another, add `"old-id": "surviving-id"` to `data/redirects.json`; the build emits it as `meta.redirects`, so old `#/plant/<id>` links and saved garden lists move to the surviving plant.
- `scripts/fetch_photos.py` — Fetches and validates primary photos from Wikipedia, iNaturalist, and Wikimedia Commons.
- `scripts/fetch_gallery.py` — Fetches 2–3 additional deduplicated gallery photos per taxon.
- `scripts/backfill_attributions.py` — Backfills verified `sourceUrl`, `attribution`, and `license` metadata from Wikipedia, Wikimedia Commons, and iNaturalist.
- `scripts/optimize_images.py` — Converts photos to ≤1400 px WebP and generates 400 px WebP thumbnails.
- `scripts/sync_images.py` — Generates/verifies `data/image_manifest.json` and packs/publishes/pulls the image bundle via GitHub Releases.
- `scripts/validate_data.py` — Validates schema invariants, redirects, size bounds, `Some spp.` splits, WebP integrity, and manifest hashes.
- `scripts/fetch_stage_photos.py` — Stage-aware iNaturalist photo pipeline (seedling / flowering / foliage). The full run is on hold until the trait research is reviewed.
- `scripts/traits_schema.py` — Schema and checker for researched traits (`python scripts/traits_schema.py <file>`).
- `scripts/merge_traits.py` — Merges researched trait batches into `data/traits.json` and writes `research/traits/review_sheet.csv`.

### Editing plant data

- **Spreadsheet** (`Plant list` sheet): each row has a fixed **ID** column that never changes when a plant is renamed. A new row without an ID gets a slug of its botanical name, and the build prints a note so you can copy it into the ID column. The **Source** column cites where an entry comes from (e.g. *The Undaunted Garden*, p. 42). Renamed plants keep the book name in Status notes ("Book name: …").
- **Merging duplicates:** delete the duplicate row, then add `"old-id": "surviving-id"` to `data/redirects.json` (see `build_data.py` above).
- After any edit, run `python scripts/build_data.py`, then `python scripts/validate_data.py`.
- If you add or remove images, run `python scripts/sync_images.py publish --tag media-v1` **before pushing**. Otherwise the CI data job fails on the manifest check.

### Researched traits

`data/traits.json` holds each plant's native range, habitat, flowering and bloom months, Japanese beetle status, wildlife value, soil, planting, and growth data, keyed by plant id. Every value cites its sources, and the site shows it in each plant's "Growing & ecology" section. How the research was done:

- **Method and rules:** `research/traits/METHOD.md` and `research/traits/BATCH_BRIEF.md`. Owner decisions, the genus-entry rules, and the multi-species rule are in the brief.
- **Batches:** `research/traits/pilot.json` and `research/traits/batches/batch-NN.json`. `batches/plan.json` lists each batch and its status. Only batches marked `"merged"` are merged.
- **Review:** `research/traits/review_sheet.csv` lists every flagged value (plant, field, note) for owner review.
- **To change a value:** edit it in its batch file, then run `python scripts/traits_schema.py <batch file>`, `python scripts/merge_traits.py`, and `python scripts/build_data.py`.
- **Name review:** `research/names/` holds the scientific-name research (DB-1). Open questions are in `OWNER_REVIEW.md`.

## Verification & Tests

Run the Python dataset validator:

```bash
python3 scripts/validate_data.py
```

Run the Node.js unit tests (`node:test`, Node 20+):

```bash
node --test tests/*.test.js
```

## Photo Licensing & Attribution

Plant photos are sourced from Wikipedia, Wikimedia Commons, and iNaturalist under their respective Creative Commons / public domain licenses, with verified source URLs and attributions displayed below each gallery photo and inside the fullscreen lightbox.
