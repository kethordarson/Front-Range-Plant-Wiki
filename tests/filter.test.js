import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeFacetCounts,
  createDefaultState,
  getRelatedInGenus,
  INVASIVE_NONE,
  matchesPlant,
  queryStringToState,
  sortPlants,
  stateToQueryString,
} from '../js/filter.js';

const SAMPLE_PLANTS = [
  {
    id: 'artemisia',
    row: 1,
    botanical: 'Artemisia',
    genus: 'Artemisia',
    common: 'sagebrush',
    category: 'Shrub',
    veryDry: 'Yes',
    groundCover: 'Yes',
    biennial: null,
    plantPortrait: true,
    isGenusOnly: true,
    coNative: 'Some spp.',
    winterInterest: 'Evergreen',
    invasive: null,
    source: 'The Undaunted Garden, p. 43',
    heightMinIn: 12,
    heightMaxIn: 36,
    widthMinIn: 24,
    widthMaxIn: 48,
    nativeSpp: 'A. tridentata',
  },
  {
    id: 'centranthus-ruber',
    row: 2,
    botanical: 'Centranthus ruber',
    genus: 'Centranthus',
    common: 'red valerian',
    category: 'Perennial',
    veryDry: 'Yes',
    groundCover: null,
    biennial: null,
    plantPortrait: false,
    isGenusOnly: false,
    coNative: 'No',
    winterInterest: null,
    invasive: 'Aggressive',
    source: 'The Undaunted Garden, p. 39',
    heightMinIn: 24,
    heightMaxIn: 36,
    widthMinIn: 18,
    widthMaxIn: 36,
  },
  {
    id: 'euphorbia-myrsinites',
    row: 3,
    botanical: 'Euphorbia myrsinites',
    genus: 'Euphorbia',
    common: 'myrtle spurge',
    category: 'Perennial',
    veryDry: null,
    groundCover: 'Yes',
    biennial: null,
    plantPortrait: false,
    isGenusOnly: false,
    coNative: 'No',
    winterInterest: 'Evergreen',
    invasive: 'CO List A',
    source: 'The Undaunted Garden, p. 42',
    heightMinIn: 4,
    heightMaxIn: 8,
    widthMinIn: 12,
    widthMaxIn: 18,
  },
];

test('matchesPlant applies AND logic for traits and intersection counts in computeFacetCounts', () => {
  const s = createDefaultState();
  s.traits.add('D');
  s.traits.add('GC');

  const matched = SAMPLE_PLANTS.filter((p) => matchesPlant(p, s, new Set()));
  assert.deepEqual(
    matched.map((p) => p.id),
    ['artemisia']
  );

  const counts = computeFacetCounts(SAMPLE_PLANTS, s, new Set());
  assert.equal(counts.traits.D, 1);
  assert.equal(counts.traits.GC, 1);
  assert.equal(counts.traits.PP, 1);
  assert.equal(counts.traits.B, 0);
});

test('matchesPlant filters by hideNoxious, width buckets, and search (without _searchText)', () => {
  const s = createDefaultState();
  s.hideNoxious = true;
  assert.equal(
    SAMPLE_PLANTS.filter((p) => matchesPlant(p, s, new Set())).some((p) => p.id === 'euphorbia-myrsinites'),
    false
  );

  const sWidth = createDefaultState();
  sWidth.widths.add('3-6ft');
  assert.deepEqual(
    SAMPLE_PLANTS.filter((p) => matchesPlant(p, sWidth, new Set())).map((p) => p.id),
    ['artemisia']
  );

  const sSearch = createDefaultState();
  sSearch.search = 'tridentata';
  assert.deepEqual(
    SAMPLE_PLANTS.filter((p) => matchesPlant(p, sSearch, new Set())).map((p) => p.id),
    ['artemisia']
  );
});

test('sortPlants supports common-asc and width-asc/width-desc', () => {
  assert.deepEqual(
    sortPlants(SAMPLE_PLANTS, 'common-asc').map((p) => p.id),
    ['euphorbia-myrsinites', 'centranthus-ruber', 'artemisia']
  );
  assert.deepEqual(
    sortPlants(SAMPLE_PLANTS, 'width-asc').map((p) => p.id),
    ['euphorbia-myrsinites', 'centranthus-ruber', 'artemisia']
  );
  assert.deepEqual(
    sortPlants(SAMPLE_PLANTS, 'width-desc').map((p) => p.id),
    ['artemisia', 'centranthus-ruber', 'euphorbia-myrsinites']
  );
});

test('stateToQueryString and queryStringToState round-trip cleanly', () => {
  const s = createDefaultState();
  s.search = 'sage';
  s.categories.add('Shrub');
  s.widths.add('1-3ft');
  s.traits.add('D');
  s.traits.add('GC');
  s.hideNoxious = true;
  s.savedOnly = true;
  s.sort = 'width-asc';
  s.view = 'cards';

  const qs = stateToQueryString(s);
  const restored = queryStringToState(`?${qs}`);

  assert.equal(restored.search, 'sage');
  assert.deepEqual([...restored.categories], ['Shrub']);
  assert.deepEqual([...restored.widths], ['1-3ft']);
  assert.deepEqual([...restored.traits], ['D', 'GC']);
  assert.equal(restored.hideNoxious, true);
  assert.equal(restored.savedOnly, true);
  assert.equal(restored.sort, 'width-asc');
  assert.equal(restored.view, 'cards');
});

test('invasive "No" option matches untagged plants and ORs with tagged statuses', () => {
  const ids = (s, plants = SAMPLE_PLANTS) =>
    plants.filter((p) => matchesPlant(p, s, new Set())).map((p) => p.id);

  const sNone = createDefaultState();
  sNone.invasive.add(INVASIVE_NONE);
  assert.deepEqual(ids(sNone), ['artemisia']);

  // Empty-string and missing statuses count as untagged too.
  const extra = [
    { id: 'empty-status', invasive: '' },
    { id: 'missing-status' },
  ];
  assert.deepEqual(ids(sNone, extra), ['empty-status', 'missing-status']);

  const sNoneOrAggressive = createDefaultState();
  sNoneOrAggressive.invasive.add(INVASIVE_NONE);
  sNoneOrAggressive.invasive.add('Aggressive');
  assert.deepEqual(ids(sNoneOrAggressive), ['artemisia', 'centranthus-ruber']);

  // Combines with hideNoxious without conflict: List A plants stay hidden, untagged remain.
  const sNoneAll = createDefaultState();
  sNoneAll.invasive.add(INVASIVE_NONE);
  sNoneAll.invasive.add('CO List A');
  sNoneAll.hideNoxious = true;
  assert.deepEqual(ids(sNoneAll), ['artemisia']);
});

test('computeFacetCounts counts untagged plants under the invasive "No" option', () => {
  const s = createDefaultState();
  let counts = computeFacetCounts(SAMPLE_PLANTS, s, new Set());
  assert.equal(counts.invasive[INVASIVE_NONE], 1);
  assert.equal(counts.invasive.Aggressive, 1);
  assert.equal(counts.invasive['CO List A'], 1);

  // Own selection is relaxed (OR facet), other facets still apply.
  s.invasive.add('Aggressive');
  s.categories.add('Perennial');
  counts = computeFacetCounts(SAMPLE_PLANTS, s, new Set());
  assert.equal(counts.invasive[INVASIVE_NONE] ?? 0, 0);
  assert.equal(counts.invasive.Aggressive, 1);

  s.categories.clear();
  s.hideNoxious = true;
  counts = computeFacetCounts(SAMPLE_PLANTS, s, new Set());
  assert.equal(counts.invasive[INVASIVE_NONE], 1);
  assert.equal(counts.invasive['CO List A'] ?? 0, 0);
});

test('invasive "No" option round-trips through the URL query string', () => {
  const s = createDefaultState();
  s.invasive.add('Aggressive');
  s.invasive.add(INVASIVE_NONE);
  const qs = stateToQueryString(s);
  assert.equal(new URLSearchParams(qs).get('invasive'), `Aggressive,${INVASIVE_NONE}`);
  const restored = queryStringToState(`?${qs}`);
  assert.deepEqual([...restored.invasive], ['Aggressive', INVASIVE_NONE]);
  assert.deepEqual(
    SAMPLE_PLANTS.filter((p) => matchesPlant(p, restored, new Set())).map((p) => p.id),
    ['artemisia', 'centranthus-ruber']
  );
});

test('getRelatedInGenus excludes the active plant', () => {
  const plants = [
    { id: 'salvia-perennial', genus: 'Salvia', botanical: 'Salvia' },
    { id: 'salvia-annual-biennial', genus: 'Salvia', botanical: 'Salvia' },
    { id: 'salvia-aethiopis', genus: 'Salvia', botanical: 'Salvia aethiopis' },
  ];
  const rel = getRelatedInGenus(plants, plants[0]);
  assert.deepEqual(
    rel.map((p) => p.id),
    ['salvia-annual-biennial', 'salvia-aethiopis']
  );
});

test('source facet filters, counts, and round-trips through the URL', () => {
  const s = createDefaultState();
  s.sources.add('The Undaunted Garden, p. 39');
  assert.deepEqual(
    SAMPLE_PLANTS.filter((p) => matchesPlant(p, s, new Set())).map((p) => p.id),
    ['centranthus-ruber']
  );
  const counts = computeFacetCounts(SAMPLE_PLANTS, createDefaultState(), new Set());
  assert.equal(counts.sources['The Undaunted Garden, p. 42'], 1);
  s.sources.add('Some other source, 2nd ed.');
  const back = queryStringToState(stateToQueryString(s));
  assert.deepEqual([...back.sources], ['The Undaunted Garden, p. 39', 'Some other source, 2nd ed.']);
});

test('legacy page= links and sort=page map to the Source field', () => {
  const s = queryStringToState('?page=39,43&sort=page');
  assert.deepEqual([...s.sources].sort(), ['The Undaunted Garden, p. 39', 'The Undaunted Garden, p. 43']);
  assert.equal(s.sort, 'source');
});

test('sortPlants source sorts naturally and puts missing sources last', () => {
  const plants = [
    { id: 'b', botanical: 'B', source: 'The Undaunted Garden, p. 39', row: 2 },
    { id: 'none', botanical: 'A', row: 1 },
    { id: 'c', botanical: 'C', source: 'The Undaunted Garden, p. 9', row: 3 },
  ];
  assert.deepEqual(sortPlants(plants, 'source').map((p) => p.id), ['c', 'b', 'none']);
});
