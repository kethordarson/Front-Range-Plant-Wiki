import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  computeFacetCounts,
  createDefaultState,
  ECOLOGY_FACET_KEYS,
  getEcologyFacetValues,
  getMissingPhotoStages,
  getPlantTraits,
  matchesPlant,
  queryStringToState,
  stateToQueryString,
} from '../js/filter.js';
import {
  FLOWERING_LABELS,
  formatJapaneseBeetle,
  formatMissingStageCaption,
  formatMonthRanges,
  formatPhotoStageLabel,
  formatPlantingMethods,
  formatSeasonsToEstablish,
  formatYesNo,
  getNotApplicableFields,
  getTraitReviewPaths,
  labelFor,
  parseTraitsReview,
  PLANTING_METHOD_LABELS,
  PLANTING_METHOD_SHORT_LABELS,
  plantsToCsv,
  shouldShowPhotoTaxon,
} from '../js/format.js';

// Real plant records with traits from research/traits/pilot.json (see the fixture's meta.note).
const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/plants-traits.json', import.meta.url), 'utf8'));
const PLANTS = FIXTURE.plants;
const byId = (id) => PLANTS.find((p) => p.id === id);

/** Returns ids of fixture plants matching a state built by `setup`. */
function idsMatching(setup, plants = PLANTS) {
  const state = createDefaultState();
  setup(state);
  return plants.filter((p) => matchesPlant(p, state, new Set())).map((p) => p.id);
}

test('fixture: every plant but the null-traits control has researched traits', () => {
  assert.equal(PLANTS.length, 10);
  assert.equal(getPlantTraits(byId('penstemon')), null);
  assert.equal(PLANTS.filter((p) => getPlantTraits(p)).length, 9);
});

test('createDefaultState has an empty Set for every researched-trait facet', () => {
  const s = createDefaultState();
  for (const key of ECOLOGY_FACET_KEYS) {
    assert.ok(s[key] instanceof Set && s[key].size === 0, key);
  }
  assert.deepEqual(getEcologyFacetValues('beetle'), ['resistant', 'attracts']);
  assert.deepEqual(getEcologyFacetValues('nope'), []);
});

test('flowering facet ORs options; null flowering never matches', () => {
  assert.deepEqual(idsMatching((s) => s.flowering.add('none')), ['juniperus-virginiana']);
  assert.deepEqual(
    idsMatching((s) => {
      s.flowering.add('inconspicuous');
      s.flowering.add('none');
    }),
    ['juniperus-virginiana', 'celtis-occidentalis', 'artemisia']
  );
  assert.equal(idsMatching((s) => s.flowering.add('showy')).includes('penstemon'), false);
});

test('bloom-month facet matches plants blooming in any selected month', () => {
  assert.deepEqual(idsMatching((s) => s.bloomMonths.add('4')), ['celtis-occidentalis']);
  assert.deepEqual(
    idsMatching((s) => {
      s.bloomMonths.add('4');
      s.bloomMonths.add('10');
    }),
    ['centaurea-cyanus', 'celtis-occidentalis']
  );
  // Juniper's bloomMonths is null (not applicable), so it never matches any month.
  const all = idsMatching((s) => {
    for (const m of getEcologyFacetValues('bloomMonths')) {
      s.bloomMonths.add(m);
    }
  });
  assert.equal(all.includes('juniperus-virginiana'), false);
  assert.equal(all.includes('artemisia'), false);
  assert.equal(all.length, 7);
});

test('feature and wildlife tags AND together and need an explicit true', () => {
  assert.deepEqual(idsMatching((s) => s.features.add('grass')), ['erianthus-ravennae']);
  assert.deepEqual(idsMatching((s) => s.features.add('fallColor')), [
    'helianthus-maximiliani',
    'erianthus-ravennae',
    'rosa-rugosa',
    'celtis-occidentalis',
  ]);
  assert.deepEqual(
    idsMatching((s) => {
      s.features.add('grass');
      s.features.add('fallColor');
    }),
    ['erianthus-ravennae']
  );
  const birds = idsMatching((s) => s.wildlife.add('birds'));
  const insects = idsMatching((s) => s.wildlife.add('insects'));
  const both = idsMatching((s) => {
    s.wildlife.add('birds');
    s.wildlife.add('insects');
  });
  assert.equal(birds.includes('ornithogalum-umbellatum'), false); // hostsBirds null
  assert.equal(insects.includes('ornithogalum-umbellatum'), true);
  assert.deepEqual(both, birds.filter((id) => insects.includes(id)));
  assert.equal(both.length, 6);
});

test('Japanese beetle, growth rate, planting method, and soil texture facets', () => {
  assert.deepEqual(idsMatching((s) => s.beetle.add('resistant')), ['juniperus-virginiana']);
  assert.deepEqual(idsMatching((s) => s.beetle.add('attracts')), ['rosa-rugosa']);
  assert.deepEqual(idsMatching((s) => s.growthRate.add('slow')), ['juniperus-virginiana']);
  assert.deepEqual(
    idsMatching((s) => s.plantingMethods.add('direct-seed-spring')),
    ['centranthus-ruber', 'centaurea-cyanus']
  );
  assert.deepEqual(
    idsMatching((s) => {
      s.plantingMethods.add('direct-seed-spring');
      s.plantingMethods.add('transplant-mature');
    }),
    ['centranthus-ruber', 'juniperus-virginiana', 'centaurea-cyanus', 'rosa-rugosa', 'celtis-occidentalis']
  );
  assert.deepEqual(idsMatching((s) => s.soilTexture.add('rocky/gravelly')), [
    'centranthus-ruber',
    'juniperus-virginiana',
    'celtis-occidentalis',
  ]);
});

test('review facet: researched traits and missing growth-stage photos', () => {
  assert.equal(idsMatching((s) => s.review.add('researched')).length, 9);
  assert.deepEqual(idsMatching((s) => s.review.add('needsPhotos')), [
    'juniperus-virginiana',
    'centaurea-cyanus',
    'artemisia',
  ]);
  assert.deepEqual(getMissingPhotoStages({ missingStages: [' seedling', 'seedling', '', null, 'fruit'] }), [
    'seedling',
    'fruit',
  ]);
  assert.deepEqual(getMissingPhotoStages({}), []);
  assert.deepEqual(getMissingPhotoStages({ missingStages: [] }), []);
});

test('unresearched plants (traits: null, no stage fields) never match a positive filter', () => {
  const plain = [
    { id: 'a', traits: null, gallery: [{ path: 'x.webp' }] },
    { id: 'b' },
    { id: 'c', traits: { researchScope: 'species' } },
  ];
  for (const key of ECOLOGY_FACET_KEYS) {
    for (const value of getEcologyFacetValues(key)) {
      const matched = idsMatching((s) => s[key].add(value), plain);
      const expected = key === 'review' && value === 'researched' ? ['c'] : [];
      assert.deepEqual(matched, expected, `${key}=${value}`);
    }
  }
  // With no trait filters active, unresearched plants still show.
  assert.deepEqual(idsMatching(() => {}, plain), ['a', 'b', 'c']);
  const counts = computeFacetCounts(plain, createDefaultState(), new Set());
  assert.equal(counts.flowering.showy, 0);
  assert.equal(counts.review.needsPhotos, 0);
});

test('computeFacetCounts: OR facets relax their own selection, AND facets intersect', () => {
  const s = createDefaultState();
  let counts = computeFacetCounts(PLANTS, s, new Set());
  assert.deepEqual(counts.flowering, { showy: 6, inconspicuous: 2, none: 1 });
  assert.equal(counts.bloomMonths['8'], 5);
  assert.equal(counts.bloomMonths['1'], 0);
  assert.deepEqual(counts.features, { grass: 1, fallColor: 4 });
  assert.deepEqual(counts.beetle, { resistant: 1, attracts: 1 });
  assert.deepEqual(counts.growthRate, { fast: 3, medium: 4, slow: 1 });
  assert.equal(counts.soilTexture.loamy, 6);
  assert.deepEqual(counts.review, { researched: 9, needsPhotos: 3 });

  // OR facet: selecting "showy" keeps the other flowering counts (own selection relaxed)...
  s.flowering.add('showy');
  counts = computeFacetCounts(PLANTS, s, new Set());
  assert.deepEqual(counts.flowering, { showy: 6, inconspicuous: 2, none: 1 });
  // ...while other facets are narrowed to showy plants.
  assert.deepEqual(counts.growthRate, { fast: 3, medium: 3, slow: 0 });
  assert.deepEqual(counts.features, { grass: 1, fallColor: 3 });

  // AND facet: counts are intersections with the current selection.
  s.flowering.clear();
  s.features.add('fallColor');
  counts = computeFacetCounts(PLANTS, s, new Set());
  assert.deepEqual(counts.features, { grass: 1, fallColor: 4 });
  assert.equal(counts.review.needsPhotos, 0);
});

test('researched-trait facets round-trip through the URL and drop unknown values', () => {
  const s = createDefaultState();
  s.flowering.add('showy');
  s.bloomMonths.add('6');
  s.bloomMonths.add('12');
  s.features.add('fallColor');
  s.wildlife.add('birds');
  s.beetle.add('resistant');
  s.growthRate.add('slow');
  s.plantingMethods.add('direct-seed-fall');
  s.soilTexture.add('rocky/gravelly');
  s.review.add('needsPhotos');
  s.sources.add('The Undaunted Garden, p. 39');
  const qs = stateToQueryString(s);
  const params = new URLSearchParams(qs);
  assert.equal(params.get('bloom'), '6,12');
  assert.equal(params.get('soil'), 'rocky/gravelly');
  assert.equal(params.get('method'), 'direct-seed-fall');

  const back = queryStringToState(`?${qs}`);
  for (const key of ECOLOGY_FACET_KEYS) {
    assert.deepEqual([...back[key]], [...s[key]], key);
  }
  assert.deepEqual([...back.sources], ['The Undaunted Garden, p. 39']);

  const junk = queryStringToState('?bloom=13,6,,x&flower=showy,pretty&review=needsPhotos,admin&feature=');
  assert.deepEqual([...junk.bloomMonths], ['6']);
  assert.deepEqual([...junk.flowering], ['showy']);
  assert.deepEqual([...junk.review], ['needsPhotos']);
  assert.equal(junk.features.size, 0);

  assert.equal(stateToQueryString(createDefaultState()), '');
});

test('formatMonthRanges collapses runs, wraps around December, and handles junk', () => {
  assert.equal(formatMonthRanges([5, 6, 7, 8]), 'May–Aug');
  assert.equal(formatMonthRanges([6]), 'Jun');
  assert.equal(formatMonthRanges([4, 5]), 'Apr–May');
  assert.equal(formatMonthRanges([3, 5, 6, 7, 10]), 'Mar, May–Jul, Oct');
  assert.equal(formatMonthRanges([12, 1, 2]), 'Dec–Feb');
  assert.equal(formatMonthRanges([1, 2, 6, 11, 12]), 'Jun, Nov–Feb');
  assert.equal(formatMonthRanges([8, 6, 7, 7]), 'Jun–Aug');
  assert.equal(formatMonthRanges([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'Year-round');
  assert.equal(formatMonthRanges([0, 13, 'x']), '');
  assert.equal(formatMonthRanges(null), '');
  assert.equal(formatMonthRanges([]), '');
});

test('planting-method labels, yes/no, beetle, and establishment formatting', () => {
  assert.equal(
    formatPlantingMethods(['direct-seed-fall', 'transplant-seedling']),
    'Sow seed directly in fall/winter (needs cold stratification); Transplant seedlings or plugs'
  );
  assert.equal(formatPlantingMethods(['transplant-mature', 'mystery'], ' / '), 'Transplant a mature (nursery-grown) plant / mystery');
  assert.equal(formatPlantingMethods(null), '');
  for (const method of getEcologyFacetValues('plantingMethods')) {
    assert.ok(PLANTING_METHOD_LABELS[method], method);
    assert.ok(PLANTING_METHOD_SHORT_LABELS[method].label, method);
  }
  assert.match(PLANTING_METHOD_LABELS['direct-seed-spring'], /no cold stratification/);

  assert.equal(formatYesNo(true), 'Yes');
  assert.equal(formatYesNo(false), 'No');
  assert.equal(formatYesNo(null), '');
  assert.equal(formatYesNo(undefined), '');

  assert.equal(formatJapaneseBeetle({ attracts: false, resistant: true }), 'Resistant; doesn’t attract beetles');
  assert.equal(formatJapaneseBeetle({ attracts: true, resistant: false }), 'Not resistant; attracts beetles');
  assert.equal(formatJapaneseBeetle({ attracts: true, resistant: null }), 'Attracts beetles');
  assert.equal(formatJapaneseBeetle({ attracts: null, resistant: null }), '');
  assert.equal(formatJapaneseBeetle(null), '');

  assert.equal(formatSeasonsToEstablish('1–3'), '1–3 seasons');
  assert.equal(formatSeasonsToEstablish('2 - 3'), '2–3 seasons');
  assert.equal(formatSeasonsToEstablish('1'), '1 season');
  assert.equal(formatSeasonsToEstablish('about 2 years'), 'about 2 years');
  assert.equal(formatSeasonsToEstablish(null), '');
});

test('parseTraitsReview attaches free-text notes to the field they start with', () => {
  const { byPath, general } = parseTraitsReview({
    needsReview: [
      'bloomMonths: CSU says Jul–Aug, USDA Sep–Oct',
      'soilPreferences.pH: NCSU says acidic-to-neutral',
      "japaneseBeetle.attracts=false is inferred from the APHIS list",
      'growthRate',
      'Taxonomy: accepted name is now Tripidium ravennae',
      'fertility left null: no source',
      'planting.depth/season rest on a UK magazine',
      'Japanese beetle: APHIS lists sunflower',
      'constructor: not a field',
      '',
      42,
    ],
  });
  assert.deepEqual(byPath.get('bloomMonths'), ['bloomMonths: CSU says Jul–Aug, USDA Sep–Oct']);
  assert.deepEqual(byPath.get('soilPreferences.pH'), ['soilPreferences.pH: NCSU says acidic-to-neutral']);
  assert.ok(byPath.has('japaneseBeetle.attracts'));
  assert.deepEqual(byPath.get('growthRate'), []); // bare field name: flagged, no note
  // Bare sub-field names find their parent; slash lists flag each sub-field, note listed once.
  assert.deepEqual(byPath.get('soilPreferences.fertility'), ['fertility left null: no source']);
  assert.deepEqual(byPath.get('planting.depth'), ['planting.depth/season rest on a UK magazine']);
  assert.deepEqual(byPath.get('planting.season'), []);
  assert.deepEqual(general, [
    'Taxonomy: accepted name is now Tripidium ravennae',
    'Japanese beetle: APHIS lists sunflower',
    'constructor: not a field',
  ]);

  assert.deepEqual(getTraitReviewPaths(byPath, 'soilPreferences'), ['soilPreferences.pH', 'soilPreferences.fertility']);
  assert.deepEqual(getTraitReviewPaths(byPath, 'soilPreferences', 'pH'), ['soilPreferences.pH']);
  assert.deepEqual(getTraitReviewPaths(byPath, 'soilPreferences', 'drainage'), []);
  assert.deepEqual(getTraitReviewPaths(byPath, 'japaneseBeetle'), ['japaneseBeetle.attracts']);
  assert.deepEqual(getTraitReviewPaths(byPath, 'grass'), []);

  // Every pilot note either attaches to a field or is kept as a general note.
  for (const plant of PLANTS.filter((p) => p.traits)) {
    const parsed = parseTraitsReview(plant.traits);
    const attached = [...parsed.byPath.values()].flat().length;
    assert.equal(attached + parsed.general.length, plant.traits.needsReview.length, plant.id);
  }
  assert.deepEqual(parseTraitsReview(null), { byPath: new Map(), general: [] });
});

test('getNotApplicableFields keeps known fields and implies bloom fields for non-flowering plants', () => {
  assert.deepEqual([...getNotApplicableFields(byId('juniperus-virginiana').traits)], ['bloomMonths', 'firstSeasonBloom']);
  assert.deepEqual([...getNotApplicableFields({ notApplicable: ['grass', 'bogus', 3] })], ['grass']);
  assert.equal(getNotApplicableFields(null).size, 0);
  // flowering "none" without an explicit list: bloom fields still don't apply.
  assert.deepEqual([...getNotApplicableFields({ flowering: 'none', bloomMonths: null })], ['bloomMonths', 'firstSeasonBloom']);
  assert.deepEqual([...getNotApplicableFields({ flowering: 'showy', bloomMonths: null })], []);
});

test('labelFor ignores inherited object keys', () => {
  assert.equal(labelFor(FLOWERING_LABELS, 'none'), 'Non-flowering');
  assert.equal(labelFor(FLOWERING_LABELS, 'constructor'), undefined);
  assert.equal(labelFor(FLOWERING_LABELS, null), undefined);
  assert.equal(formatPhotoStageLabel({ stage: 'constructor' }), 'Constructor');
});

test('plantsToCsv marks every column of a not-applicable object field', () => {
  const plant = {
    botanical: 'Testus plantus',
    traits: {
      researchScope: 'species',
      notApplicable: ['soilPreferences', 'planting'],
      soilPreferences: null,
      planting: null,
      growthRate: null,
    },
  };
  const [headerLine, rowLine] = plantsToCsv([plant]).split('\r\n');
  const header = headerLine.split(',');
  const row = rowLine.split(',');
  const value = (col) => row[header.indexOf(col)];
  for (const col of ['Soil texture', 'Soil drainage', 'Soil pH', 'Soil fertility',
    'Planting season', 'Planting depth', 'Planting amendment', 'Watering after planting']) {
    assert.equal(value(col), 'Not applicable', col);
  }
  assert.equal(value('Growth rate'), '');
  assert.equal(value('Soil health'), '');
});

test('photo stage captions, placeholder captions, and when to show the exact taxon', () => {
  assert.equal(formatPhotoStageLabel({ stage: 'flowering', framing: 'close' }), 'Flowering · close-up');
  assert.equal(formatPhotoStageLabel({ stage: 'seedling' }), 'Seedling');
  assert.equal(formatPhotoStageLabel({ framing: 'wide' }), 'Wide shot');
  assert.equal(formatPhotoStageLabel({ stage: 'bark' }), 'Bark');
  assert.equal(formatPhotoStageLabel({ path: 'x.webp' }), '');
  assert.equal(formatPhotoStageLabel(null), '');
  assert.equal(formatMissingStageCaption('seedling'), 'Seedling photo needed — manual image search may be needed');
  assert.equal(formatMissingStageCaption('fruit'), 'Fruit photo needed — manual image search may be needed');

  const species = { botanical: 'Helianthus maximiliani', isGenusOnly: false };
  assert.equal(shouldShowPhotoTaxon(species, { taxon: 'Helianthus maximiliani' }), false);
  assert.equal(shouldShowPhotoTaxon(species, { taxon: ' helianthus  maximiliani ' }), false);
  assert.equal(shouldShowPhotoTaxon(species, {}), false);
  assert.equal(shouldShowPhotoTaxon({ botanical: 'Rosa eglanteria' }, { taxon: 'Rosa rubiginosa' }), true);
  assert.equal(shouldShowPhotoTaxon({ botanical: 'Artemisia', isGenusOnly: true }, { taxon: 'Artemisia frigida' }), true);
  assert.equal(
    shouldShowPhotoTaxon({ botanical: "Berberis thunbergii, 'Atropurpurea', 'Aurea'" }, { taxon: 'Berberis thunbergii' }),
    true
  );
  assert.equal(shouldShowPhotoTaxon({ botanical: 'Gilia/Ipomopsis' }, { taxon: 'Ipomopsis aggregata' }), true);
  assert.equal(
    shouldShowPhotoTaxon({ botanical: 'Euphorbia epithymoides (aka E. polychroma)' }, { taxon: 'Euphorbia epithymoides' }),
    false
  );
  assert.equal(
    shouldShowPhotoTaxon({ botanical: 'Calamagrostis x acutiflora' }, { taxon: 'Calamagrostis × acutiflora' }),
    false
  );
});

test('plantsToCsv adds readable trait columns, "Not applicable", and missing photo stages', () => {
  const rows = plantsToCsv([byId('juniperus-virginiana'), byId('rosa-rugosa'), byId('penstemon')]).split('\r\n');
  const parseRow = (line) => {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          quoted = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const header = parseRow(rows[0]);
  const record = (line) => Object.fromEntries(parseRow(line).map((v, i) => [header[i], v]));
  assert.equal(rows.length, 4);
  for (const col of ['Flowering', 'Bloom months', 'Grass', 'Fall color', 'Japanese beetle resistant',
    'Hosts birds', 'Hosts beneficial insects', 'Growth rate', 'Planting methods (best first)', 'Soil texture',
    'Traits sources', 'Missing photo stages']) {
    assert.ok(header.includes(col), col);
  }

  const juniper = record(rows[1]);
  assert.equal(juniper['Traits research scope'], 'Species');
  assert.equal(juniper.Flowering, 'Non-flowering');
  assert.equal(juniper['Bloom months'], 'Not applicable');
  assert.equal(juniper['First-season bloom'], 'Not applicable');
  assert.equal(juniper.Grass, 'No');
  assert.equal(juniper['Japanese beetle resistant'], 'Yes');
  assert.equal(juniper['Attracts Japanese beetle'], 'No');
  assert.equal(juniper['Soil texture'], 'Sandy; Loamy; Clay; Rocky / gravelly');
  assert.equal(
    juniper['Planting methods (best first)'],
    'Transplant seedlings or plugs; Transplant a mature (nursery-grown) plant; Sow seed directly in fall/winter (needs cold stratification)'
  );
  assert.equal(juniper['Growth rate'], 'Slow');
  assert.equal(juniper['Soil fertility'], ''); // null = unknown, never "No"
  assert.equal(juniper['Missing photo stages'], 'Seedling');
  assert.match(juniper['Traits sources'], /^Lady Bird Johnson Wildflower Center.*<https:\/\/www\.wildflower\.org\/.*>; /);

  const rose = record(rows[2]);
  assert.equal(rose['Bloom months'], 'Jun–Sep');
  assert.equal(rose['Attracts Japanese beetle'], 'Yes');
  assert.equal(rose['Missing photo stages'], '');

  const unresearched = record(rows[3]);
  assert.equal(unresearched['Botanical name'], 'Penstemon');
  for (const col of header.slice(header.indexOf('Traits research scope'))) {
    assert.equal(unresearched[col], '', col);
  }
});

test('plant-bulb planting method has labels and is a filter value', async () => {
  const { PLANTING_METHOD_VALUES } = await import('../js/filter.js');
  const { PLANTING_METHOD_LABELS, PLANTING_METHOD_SHORT_LABELS } = await import('../js/format.js');
  assert.ok(PLANTING_METHOD_VALUES.includes('plant-bulb'));
  assert.equal(PLANTING_METHOD_LABELS['plant-bulb'], 'Plant bulbs, corms, or tubers');
  assert.equal(PLANTING_METHOD_SHORT_LABELS['plant-bulb'].label, 'Plant bulbs/corms');
});
