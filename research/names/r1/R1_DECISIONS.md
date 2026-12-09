# R-1 decisions: genus-only entries

Owner rule (2026-12-08): if a Colorado native or borderline native species exists, it takes the main title, and the notes say the book listed it at genus level. Otherwise the entry stays at genus level, with the genus name modernized by majority vote (ties go to the Colorado source).

Applied by `apply_r1.py` from the agent decisions (`r1-A/B/C.json`) plus orchestrator edits (`orchestrator_overrides.json`). The old genus rows, sizes and species lists are kept in `genus_archive.json`.

**Totals (158 entries):** 58 retitled to a species · 78 kept at genus level (no Colorado native) · 22 kept at genus level although a native exists, because it doesn't fit the entry (reasons below).

**Still genus-level research:** the traits (Growing & ecology) and photos of the 58 retitled entries describe the old genus, not the new species. The site's note names the genus that was researched.

## Retitled to a Colorado native species (58)

| Entry | Name before R-1 | New title | Common name | CO native |
|---|---|---|---|---|
| `artemisia` | Artemisia | *Artemisia filifolia* | sand sagebrush | Yes |
| `oenothera-perennial` | Oenothera | *Oenothera cespitosa* | tufted evening primrose | Yes |
| `callirhoe` | Callirhoe | *Callirhoe involucrata* | buffalo rose, purple poppy mallow, winecups | Yes |
| `erigeron` | Erigeron | *Erigeron speciosus* | showy fleabane, aspen daisy | Yes |
| `festuca` | Festuca | *Festuca arizonica* | Arizona fescue | Yes |
| `heliopsis` | Heliopsis | *Heliopsis helianthoides* | oxeye sunflower, false sunflower | Borderline |
| `opuntia` | Opuntia | *Opuntia polyacantha* | plains pricklypear | Yes |
| `penstemon` | Penstemon | *Penstemon secundiflorus* | sidebells penstemon | Yes |
| `pulsatilla` | Pulsatilla | *Pulsatilla patens subsp. multifida* | American pasqueflower | Yes |
| `schrankia` | Mimosa | *Mimosa nuttallii* | catclaw sensitive briar | Borderline |
| `sphaeralcea` | Sphaeralcea | *Sphaeralcea coccinea* | scarlet globemallow | Yes |
| `townsendia` | Townsendia | *Townsendia exscapa* | Easter daisy | Yes |
| `allium` | Allium | *Allium cernuum* | nodding onion | Yes |
| `arctostaphylos` | Arctostaphylos | *Arctostaphylos coloradensis* | Colorado manzanita, mock bearberry manzanita | Yes |
| `chrysothamnus` | Chrysothamnus | *Ericameria nauseosa* | rubber rabbitbrush, chamisa | Yes |
| `philadelphus` | Philadelphus | *Philadelphus microphyllus* | littleleaf mock orange | Yes |
| `cleome` | Cleome | *Cleomella serrulata* | Rocky Mountain bee plant | Yes |
| `mentzelia` | Mentzelia | *Mentzelia decapetala* | ten-petal blazing star | Yes |
| `talinum` | Talinum | *Phemeranthus parviflorus* | small-flowered fameflower | Yes |
| `achillea` | Achillea | *Achillea millefolium* | common yarrow | Yes |
| `sedum` | Sedum | *Sedum lanceolatum* | lanceleaf stonecrop | Yes |
| `agastache` | Agastache | *Agastache foeniculum* | anise hyssop, blue giant hyssop | Yes |
| `argemone` | Argemone | *Argemone polyanthemos* | crested prickly poppy | Yes |
| `castilleja` | Castilleja | *Castilleja integra* | wholeleaf Indian paintbrush | Yes |
| `echinacea` | Echinacea | *Echinacea angustifolia* | narrowleaf purple coneflower | Yes |
| `eriogonum` | Eriogonum | *Eriogonum umbellatum* | sulphur-flower buckwheat | Yes |
| `gaillardia` | Gaillardia | *Gaillardia aristata* | blanketflower, common gaillardia | Yes |
| `hymenoxys` | Hymenoxys | *Tetraneuris acaulis* | stemless four-nerve daisy, perky Sue | Yes |
| `oxytropis` | Oxytropis | *Oxytropis lambertii* | Lambert's locoweed, purple locoweed | Yes |
| `physaria` | Physaria | *Physaria montana* | mountain bladderpod | Yes |
| `ratibida` | Ratibida | *Ratibida columnifera* | prairie coneflower, Mexican hat | Yes |
| `scutellaria` | Scutellaria | *Scutellaria brittonii* | Britton's skullcap | Yes |
| `stanleya` | Stanleya | *Stanleya pinnata* | desert prince's plume | Yes |
| `verbena-perennial` | Verbena | *Verbena stricta* | hoary vervain | Yes |
| `calochortus` | Calochortus | *Calochortus gunnisonii* | Gunnison's mariposa lily | Yes |
| `atriplex` | Atriplex | *Atriplex canescens* | fourwing saltbush | Yes |
| `ephedra` | Ephedra | *Ephedra viridis* | green Mormon tea | Yes |
| `yucca` | Yucca | *Yucca glauca* | soapweed yucca | Yes |
| `gilia-ipomopsis` | Gilia/Ipomopsis | *Ipomopsis aggregata* | scarlet gilia, skyrocket | Yes |
| `oenothera-annual-biennial` | Oenothera | *Oenothera albicaulis* | prairie evening primrose, whitest evening primrose | Yes |
| `thelesperma` | Thelesperma | *Thelesperma filifolium* | stiff greenthread | Yes |
| `cosmos` | Cosmos | *Cosmos parviflorus* | southwestern cosmos | Yes |
| `salvia-perennial` | Salvia | *Salvia azurea* | pitcher sage | Borderline |
| `cerastium` | Cerastium | *Cerastium arvense* | field chickweed | Yes |
| `antennaria` | Antennaria | *Antennaria parvifolia* | small-leaf pussytoes | Yes |
| `astragalus` | Astragalus | *Astragalus crassicarpus* | groundplum milkvetch | Yes |
| `chrysopsis` | Chrysopsis | *Heterotheca villosa* | hairy golden aster | Yes |
| `echinocereus` | Echinocereus | *Echinocereus triglochidiatus* | claret cup cactus | Yes |
| `erysimum` | Erysimum | *Erysimum capitatum* | western wallflower | Yes |
| `haplopappus` | Haplopappus | *Xanthisma spinulosum* | spiny goldenweed | Yes |
| `linum` | Linum | *Linum lewisii* | blue flax | Yes |
| `psilostrophe` | Psilostrophe | *Psilostrophe bakeri* | Colorado paperflower | Yes |
| `teucrium` | Teucrium | *Teucrium laciniatum* | cutleaf germander | Yes |
| `amorpha` | Amorpha | *Amorpha canescens* | leadplant | Yes |
| `cercocarpus` | Cercocarpus | *Cercocarpus montanus* | mountain mahogany | Yes |
| `juniperus` | Juniperus | *Juniperus communis* | common juniper | Yes |
| `abronia` | Abronia | *Abronia fragrans* | sweet sand verbena | Yes |
| `machaeranthera` | Machaeranthera | *Machaeranthera tanacetifolia* | Tahoka daisy | Yes |

## Kept at genus level although a Colorado native exists (22)

Each one is a judgment call you may want to look at. The reason is the agent's, checked by the orchestrator.

| Entry | Title | Why the native(s) weren't used |
|---|---|---|
| `iris` | Iris | Two reasons. The only native, Iris missouriensis, is a wetland plant of wet meadows. It is also a different kind of plant from the entry, which means arilbred hybrid irises (aril x bearded crosses). The genus already has 13 species entries, so a species title… |
| `papaver-annual-biennial` | Papaver | Reason: the only Colorado native poppy is a rare, alpine-only perennial. It is unsuited to a dry plains garden and is a different life form from this annual/biennial entry (P. rhoeas, P. somniferum). Keep the genus. The papaver-perennial entry has the same… |
| `zauschneria` | Epilobium | Epilobium has many Colorado natives, but none is a California fuchsia (sect. Zauschneria). They are wetland or montane willowherbs, or a tall annual: a different kind of plant from this orange-flowered dry-garden perennial. Keep the genus, under its modern… |
| `convolvulus` | Convolvulus | Reason: the only native, C. equitans, is a different kind of plant from the entry and weedy in habit. It is a sprawling, bindweed-like vine of disturbed ground that isn't grown in gardens, whereas the book's 'several noninvasive species' are mounding or… |
| `cirsium` | Cirsium | Reason: the natives are weedy-looking rangeland or montane thistles, not garden plants, and none has the garden track record or horticultural data a title species needs. This is a judgment call: native thistles are not aggressive invaders (Xerces) and are… |
| `lonicera-shrub` | Lonicera | Reason: the only native, L. involucrata, is a moist, shady, montane shrub (CSU 7.422: Montane-Subalpine, moisture M-H, shade-tolerant), not a dry, sunny Front Range shrub. Keep the genus. |
| `arabis` | Arabis | Reason: the only native in Arabis as now defined, A. pycnocarpa, is an upright, weedy-looking biennial, a different kind of plant from the entry's low, mat-forming rock-garden rock cress. The native rockcresses are now Boechera, which is a separate genus.… |
| `dracocephalum` | Dracocephalum | Reason: the only native, D. parviflorum, is a different kind of plant: a small-flowered, short-lived (often annual or biennial) weedy dragonhead, not the showy perennial garden dragonheads the entry means. Keep the genus. |
| `hypericum` | Hypericum | Colorado has two native St. John's worts, but both are moist-soil plants: H. scouleri grows along streams and in wet mountain meadows, and H. majus in wet meadows and on shores. Neither suits a dry, sunny Front Range garden, and the book's drought-tolerant… |
| `enceliopsis` | Enceliopsis | The child agent picked E. nudicaulis as a species title; the parent agent changed it to genus-exception after a spot-check. The one Colorado Enceliopsis is a rare badlands specialist known only from Moffat County, and the Utah Native Plant Society could not… |
| `helianthemum` | Helianthemum | Ackerfield's checklist lists one native, Helianthemum bicknellii, so the coNative 'No' is not strictly true under Colorado's own flora. But by the majority of sources that plant is Crocanthemum bicknellii, and in any case it is a different kind of plant from… |
| `nemophila` | Nemophila | A native exists, Nemophila breviflora, so this resolves the earlier flag ('wild records in western Colorado'): it is native, not borderline. But it does not fit the entry, which means the showy Californian bedding annuals baby blue-eyes (N. menziesii) and… |
| `pennisetum` | Cenchrus | Colorado natives exist in the modern genus Cenchrus, but they are sandburs, so the reason is: the natives are weedy and a different kind of plant than the entry, which means annual ornamental fountain grass. (Sandburs are not on Colorado's noxious-weed lists:… |
| `salvia-annual-biennial` | Salvia | The only native annual sage, Salvia reflexa, is a small-flowered plant of dry, sparsely vegetated ground with no ornamental use, and is toxic to livestock in hay. It does not fit an entry for showy tender sages grown as annuals, so keep the genus (reason: the… |
| `stachys` | Stachys | Colorado's only native Stachys is the moist-site hairy hedgenettle, so keep the genus (reason: every native is wetland-only). All 6 sources accept Stachys, and all 6 accept the name Stachys pilosa. |
| `papaver-perennial` | Papaver | The only Colorado native poppy is a rare alpine plant of fellfields above about 11,800 ft, so keep the genus (reason: every native is alpine-only). All 6 sources accept Papaver. The paired papaver-annual-biennial entry has no native annual poppy either. |
| `rudbeckia` | Rudbeckia | The one dry-garden native black-eyed Susan, R. hirta, already has its own entry, and the other natives (R. laciniata var. ampla, R. montana) grow in seeps and moist places. So keep the genus (reason: every suitable native already has its own entry). All 6… |
| `sidalcea` | Sidalcea | Both Colorado checkermallows are plants of wet meadows and streambanks, so neither suits a dry, sunny garden; keep the genus (reason: every native is wetland/moist-site only). OWNER_FLAGS already noted the Sidalcea natives are a poor dry-garden fit. All 6… |
| `veronica` | Veronica | Every Colorado native speedwell is a wetland, moist-meadow or alpine plant (or a weedy moist-site annual), while the book means the 'shorter and mat-forming' dry-garden speedwells, which are Eurasian. Keep the genus (reason: every native is wetland or… |
| `verbena-annual-biennial` | Verbena | The only annual/biennial Verbena in Colorado, V. bracteata, is a weedy prostrate plant with tiny flowers, and its native status is itself disputed (Ackerfield's checklist says non-native). The other natives are perennials for the verbena-perennial entry. Keep… |
| `lonicera-vine` | Lonicera | Colorado has no native climbing honeysuckle; its native Lonicera are moist-site montane shrubs. Keep the genus for this vine entry (reason: the natives are a different kind of plant). All 6 sources accept Lonicera. The separate lonicera-shrub entry is handled… |
| `armeria` | Armeria | The only Colorado native thrift is a rare alpine subspecies known from one ridge system, so under the brief it is an alpine-only native (reason: every native is alpine-only) and the genus stays. All 6 sources accept Armeria. Owner decision point: because the… |

## Kept at genus level: no Colorado native (78)

Miscanthus, Echium, Galega, Saponaria, Verbascum, Malva, Muscari, Aethionema, Aubrieta, Carlina, Delosperma, Echinops, Ferula, Ononis, Phlomis, Sempervivum, Crocus, Tulipa, Genista, Lavandula, Santolina, Arctotis, Dimorphotheca, Michauxia, Lavatera, Clarkia, Buddleja, Onopordum, Anthemis, Erodium, Verbascum, Alyssum, Marrubium, Scilla, Alcea, Pseudodictamnus (before R-1: Ballota), Catananche, Dianthus, Helichrysum, Jurinea, Limonium, Onosma, Pterocephalus, Sideritis, Asphodeline, Eremurus, Acantholimon, Onobrychis, Syringa, Eschscholzia, Rhodanthe (before R-1: Helipterum), Caragana, Gypsophila, Centaurea, Linaria, Cytisus, Hemerocallis, Origanum, Clinopodium, Crambe, Dictamnus, Eryngium, Iberis, Kniphofia, Nepeta, Paeonia, Ruellia, Colchicum, Sternbergia, Chamaecytisus, Hyssopus, Diascia, Glaucium, Layia, Nigella, Thymus, Thymus, Perovskia

## Orchestrator changes to the agents' picks

- `scutellaria`: *Scutellaria brittonii* (true native) instead of the agent's borderline *S. resinosa* ('Smoky Hills'), per the standing rule that borderline natives default to the true native.
- Widths no source gave were filled with a cited relative or an estimate, and the size note says so: townsendia, talinum, astragalus, psilostrophe, teucrium, oxytropis, castilleja, oenothera-annual-biennial, cosmos, physaria, calochortus.
- Genus entries marked CO native "No" although the genus has Colorado natives now say "Some spp." with the natives listed: iris, papaver-annual-biennial, zauschneria, convolvulus, armeria, lonicera-vine, enceliopsis, nemophila, pennisetum.
- Common names were rewritten as comma lists (house style); any book common name dropped from the title is kept in the notes as "Book common name: …".
