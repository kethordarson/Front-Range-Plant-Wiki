# Owner review: flags from the roadmap research run

These are the open questions the research run (December 2026) turned up for the site owner. Nothing listed here has been changed in the data unless it is marked ✅. Each item is a suggestion or a question.

The per-value detail (every flagged trait value, with its sources) is in `research/traits/review_sheet.csv`, which has 2,471 rows. This file is the short list of what most likely needs a decision. Plant ids in `code` match the site URLs (`#/plant/<id>`).

---

## 1. Waiting on you

- **Name review (DB-1):** ✅ done. Sections B and C of `research/names/OWNER_REVIEW.md` are applied.
- **R-1, genus-only entries:** ✅ applied; see `research/names/r1/R1_DECISIONS.md`. 58 entries now carry a Colorado native species title. Still open:
  - **Species-level traits for the 58 retitled entries?** Their Growing & ecology values describe the old genus (the site says so). Re-researching them at species level is a new research run.
  - **22 genus entries whose natives were judged not to fit** (wetland, alpine, weedy, or a different kind of plant). Worth a look, especially `cirsium` (C. undulatum would be the pick), `armeria` (garden sea thrift is the same species as the rare alpine native) and `salvia-annual-biennial`.
  - **Borderline titles:** `heliopsis`, `schrankia` (Mimosa nuttallii), `salvia-perennial` (Salvia azurea; Ackerfield's checklist calls it non-native, so it could become a genus-exception).
  - **Picks with a caveat:** `talinum` (the spreadsheet size suggests T. paniculatum, jewels of Opar), `cosmos` (the book likely meant garden cosmos), `psilostrophe` (P. bakeri is small and Western Slope), `arctostaphylos` (A. coloradensis chosen over shade-loving kinnikinnick), `cerastium` (field chickweed, not snow-in-summer).
  - **Cactus genera disagree** after the majority rule: Escobaria missouriensis (tie broken by SEINet) vs Pelecyphora vivipara (plurality).
  - **Overlap:** `phlox-bryoides` is now Phlox hoodii subsp. muscoides, a subspecies of the Phlox hoodii entry.
- **Photo run (UI-1/UI-2):** on hold until you've reviewed the research. When it runs, the 58 R-1 retitled entries need new photos: their current photos are genus-level and mostly show other species.

## 2. Weeds and invasive plants

**An entry's own garden species is itself a listed weed:**
| Entry | Listing |
|---|---|
| `tamarix-ramosissima` (saltcedar) | CO List B. The 2023 rule requires removal along waterways by 2028. The planting fields are left blank. The spreadsheet's status notes are empty. |
| `elaeagnus-angustifolia` (Russian olive) | CO List B. Planting fields left blank. The spreadsheet agrees. |
| `ailanthus-altissima` (tree of heaven) | CO List C (2023). Planting fields left blank. The spreadsheet agrees. |
| `salvia-aethiopis`, `euphorbia-myrsinites` | CO List A. The spreadsheet agrees. |
| `galega` (goat's rue, G. officinalis) | Federal noxious weed (7 CFR 360.200), toxic to livestock and can kill sheep. Not on Colorado's lists. Consider dropping the entry or adding a strong warning. |
| `saponaria` | S. officinalis (bouncing bet) is CO List B. The entry also lists S. ocymoides, which isn't listed. |
| `cytisus` (Scotch broom) | On the CO Watch List (2020). |
| `gypsophila` (baby's breath) | On the CO Watch List (2020). |
| `lathyrus-latifolius` (perennial pea) | On the CO Watch List. Its planting fields are filled because the Watch List is advisory; you may want them blank. |
| `clematis-ligusticifolia-c-orientalis-c-tangutica` | The entry includes C. orientalis, which is CO List B. |
| `salvia-perennial` | Lists S. aethiopis (List A). |
| `cirsium` | Mixes natives with List B weeds (C. arvense, C. vulgare). |

**Only weedy relatives are listed, not the garden plants:** Centaurea (knapweeds), Convolvulus (field bindweed), Anthemis (A. cotula), Verbascum (V. blattaria List B, V. thapsus List C), Onopordum (O. tauricum is also List B, but the spreadsheet mentions only O. acanthium), Linaria (L. genistifolia and the vulgaris × dalmatica hybrid are also List B, missing from the status notes), Erodium cicutarium (List C), Zauschneria/Epilobium (E. hirsutum List A), Iris pseudacorus (List A, not in the iris entries).

**Spreadsheet status notes or invasive values that may need an update:**
- `koelreuteria-paniculata`: invasive is blank, but the 2024 Front Range tree list says it "reseeds aggressively". Consider "Aggressive".
- `pennisetum` (Cenchrus setaceus): invasive is blank, but it's invasive in California, Nevada and Arizona.
- `echinops`: invasive is blank, but it escapes gardens and is recorded growing wild in Colorado (Flora of North America).
- `digitalis-lanata`: invasive is blank, but it's a prohibited noxious weed in Minnesota and Wisconsin.
- `phellodendron-amurense`: the note understates it. It's also invasive in Illinois, New York, Pennsylvania and Virginia.
- `caragana`: no source found confirming "invasive in northern plains grasslands".
- `euonymus-europaeus`: the "Midwest" part of the note is weakly supported (only Ann Arbor).
- `scilla`: "invasive in the Midwest" is overstated; UMN says only "potential to become invasive".
- `malva` (M. sylvestris self-seeding) and `alyssum` ("Some spp. aggressive"): no source found.
- `miscanthus`: "less so in dry CO" is unsourced. Miscanthus is invasive in 6 southeastern states, and it's also flammable and needs moist soil.
- `centaurea`: the common name "knapweed" is the name of the listed weeds. Consider "perennial cornflower" or similar.

**Not on Colorado's lists, but invasive elsewhere** (consider a note): Rosa eglanteria (USDA "do not plant"), Japanese barberry, rose of Sharon, Lespedeza, Buddleja davidii (Pacific Northwest), Morus alba, Robinia, Wisteria, Ruellia simplex (in the `ruellia` entry), perilla, fennel.

**Corrections to my earlier briefs:** Echium vulgare and kochia are not on Colorado's 2020 or 2023 lists, and Diplodia tip blight is rare in Colorado. The agents caught all three.

## 3. Native status: possible corrections

**Probably not native to Colorado** (check the coNative value): Solidago spathulata, Sclerocactus whipplei (the Colorado plants are S. glaucus and S. parviflorus), Nemastylis acuta, Agave utahensis, Nolina microcarpa, Manfreda, Eriophyllum, Kallstroemia, Ephedra nevadensis (listed as non-native, but it is North American), Parthenocissus quinquefolia (adventive; the native is P. vitacea), Hedysarum alpinum and Phlox nana (doubtful), and Spraguea (unresolved).

**Native only far from the Front Range:**
- Western Slope only: cliffrose, Fendlera, Forestiera, Peraphyllum, Rhamnus smithii.
- Mahonia haematocarpa: the spreadsheet says "No", but the major floras include Colorado based on one 1902 specimen from far southern Las Animas County.
- Datura wrightii: native only in Montezuma County.

**Possibly native but marked "No":** Armeria maritima subsp. sibirica, and Nemophila breviflora (wild records in western Colorado).

## 4. Identity and naming (beyond `OWNER_REVIEW.md`)

- **Wrong or uncertain plant:**
  - Thermopsis fabacea: Plant Select's 'Golden Candles' is probably T. lanceolata.
  - Thermopsis rhombifolia: plains T. divaricarpa or foothills T. montana?
  - Lathyrus polymorphos: renamed L. polymorphus ✅; but the gallery photo is labeled L. decaphyllus incanus.
  - Potentilla nevadensis: ambiguous.
  - Orthocarpus purpurascens is Castilleja exserta.
  - Calandrinia umbellata is Montiopsis.
  - Hieracium lanatum and Iris orientalis are homonyms.
- **Newer names:**
  - Cowania → Purshia stansburyana ✅ applied
  - Sphaeromeria capitata → Artemisia capitata
  - Chrysothamnus → Ericameria nauseosa ✅ applied (R-1)
  - Senecio cineraria → Jacobaea maritima
  - Coreopsis verticillata → Anacis
  - Anthemis tinctoria → Cota
  - Ballota (dry species) → Pseudodictamnus ✅ applied (R-1)
  - Calamintha → Clinopodium
  - Lavatera → Malva
  - Perovskia → Salvia yangii
  - Kolkwitzia → Linnaea amabilis
  - Hyssopus → Dracocephalum (RHS and POWO)
  - Salvia lavandulifolia → S. officinalis subsp.
  - Robinia 'Idaho' → R. × ambigua 'Idahoensis'
  - Rosa hugonis → R. xanthina f. hugonis
  - Pinus leucodermis → P. heldreichii
  - Tanacetum densum var. amani → subsp. amani
  - Helipterum → Rhodanthe ✅ applied (R-1)
- **Unclear what the book means:**
  - `alyssum`: basket-of-gold (Aurinia) or sweet alyssum (Lobularia)?
  - `iris`: really arilbred hybrids, so consider renaming it.
  - `onobrychis`: no common name, filed as a Shrub.
  - `ferula`: which species?
  - `michauxia`: very few sources.
- **Common name:** "squaw apple" (`peraphyllum-ramosissimum`) is a slur. Suggest "wild crab apple".

## 5. Hardiness, fit and safety

- **Doubtful hardiness on the Front Range:**
  - Sternbergia (zones 7–10)
  - Ferula communis, Leuzea (RHS H3)
  - Calochortus (the sources are about California species)
  - Erigeron karvinskianus
  - Orthocarpus
  - Gladiolus byzantinus
  - Iris danfordiae and I. dichotoma
  - Euphorbia rigida
  - Rosa foetida (CSU: often not hardy)
  - Lespedeza (zone 6)
  - Salvia lavandulifolia
  - Convolvulus cneorum
- **Poor fit for a dry garden** (need moist soil): Diascia, Festuca (the entry includes tall fescue), the veronica, sidalcea and scutellaria natives, peony and Miscanthus (CSU moist-soil groups), and Enceliopsis (dies in ordinary garden soil).
- **Toxicity and skin warnings:** consider a site-wide warning feature for these.
  - Can be fatal: Colchicum.
  - Highly toxic: Scilla, and Galega (to livestock).
  - Locoweed: Oxytropis and Astragalus.
  - Skin burns in sunlight (phototoxic): Dictamnus (gas plant) and rue.
  - Skin irritation: Gypsophila.
  - Harmful to pets: iris, daylily (cats), and Tulipa.
  - Linseed (Linum usitatissimum) is poisonous.
- **Pines:** Scots, Austrian and mugo pine are highly susceptible to pine wilt. CSU advises limiting new plantings.
- **Wisteria** gets iron chlorosis (yellowing leaves) on alkaline soils.
- **Rare or protected:** Phlox missoulensis (G1, nursery stock only), Physaria bellii (G2), Vella spinosa (IUCN Vulnerable), Schivereckia.
- **Castilleja and Orthocarpus** are hemiparasites: transplanting kills them, so sow them with a host grass.

## 6. Data clean-up

- **Filed in the wrong category:**
  - Acanthopanax and Euonymus europaeus are filed as Tree but are shrubs.
  - Asphodeline is filed as Bulb but is rhizomatous.
  - The Iris oncocyclus entries are rhizomes filed as Bulb.
  - Abronia is filed as Annual, but A. fragrans is perennial.
  - Viola corsica is filed as Annual but is a short-lived perennial.
  - Rudbeckia triloba is filed as Annual but is biennial.
  - Dracocephalum nutans: biennial or perennial?
  - Alcea is filed as Perennial but is usually biennial.
  - `atriplex` (Shrub) lists annuals, and `papaver-perennial` lists annuals.
  - Machaeranthera has 1 species, so it could be a species entry.
- **Entries that overlap:**
  - erigeron and erigeron-karvinskianus
  - gaillardia and gaillardia-pulchella
  - dracocephalum and dracocephalum-nutans
  - erysimum and cheiranthus-allionii (a garden hybrid, Erysimum × marshallii)
  - juniperus and juniperus-virginiana
  - thymus-shrub and thymus-perennial
  - verbascum-perennial and verbascum-annual-biennial
  - lonicera-shrub, which lists L. japonica (a vine)
- **Other data issues:**
  - `nectaroscordum` (now Allium siculum): its size note still says "Genus range".
  - The Cephalaria height in the spreadsheet (4–6 ft) doesn't match RHS (1.5–2.5 m).
  - The `pennisetum` gallery photo `pennisetum-r2` shows Cenchrus alopecuroides, a perennial.
  - Geranium 'Nigricans' is G. brevicaule.
  - The Allium entry lists onion (A. cepa).

## 7. Research rules to confirm

These are judgment calls the run made consistently. Changing one means re-running that field.
- **Multi-species entries:** a value is given only where all the listed species agree, and bloom months use the overlap of their ranges. You may prefer the union.
- **Fall color:** marked true only when a source mentions fall color. Several trees were borderline: Celtis, Koelreuteria, Phellodendron, Morus and bur oak.
- **Japanese beetle:**
  - A genus listing ("Rosa spp.") applies to the whole genus, but a species listing doesn't extend to its relatives. So Alcea is blank; if the entry means A. rosea, it attracts beetles.
  - "Resistant" means attracts = false.
  - The Mahonia value is blank pending your Berberis decision.
- **Planting method:** "plant bulb" was also used for corms, rhizomes (iris), tuberous roots (Eremurus, daylily) and bare-root peony crowns. You may prefer "transplant" for some of these.
- **Listed weeds:** planting fields are left blank for List A/B/C weeds but filled for Watch List plants.
- **Weak sources:** the "Showy" ratings for several genera are judgment calls. A few values rest on a single NCSU tag, such as hostsBirds, or on Wikipedia, such as the native ranges for Ononis, Phlomis, Pterocephalus, Sideritis, Ferula, Helichrysum and Michauxia. Each one is marked in its record.

## 8. Technical follow-ups

- The USDA PLANTS API was down for the whole run. When it's back, run `python research/traits/prefill/prefill.py` again to fill in USDA leads (nativity, growth rate).
- Design choices I made during the run, in case you want any changed:
  - stable IDs in a spreadsheet ID column
  - all extra data keyed by plant id
  - "Book page" replaced by a free-text Source column
  - traits kept in `data/traits.json` rather than the spreadsheet
  - genus-only entries filled minimally
  - redirects for merged duplicates
