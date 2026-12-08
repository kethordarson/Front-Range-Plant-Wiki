/**
 * Pure filtering, sorting, facet counting, and genus-relation helpers
 * for The Undaunted Garden plant database.
 */

const NOXIOUS_STATUSES = new Set([
  'CO List A',
  'CO List B',
  'CO List C',
  'Federal noxious weed',
]);

const CO_NATIVE_ORDER = {
  Yes: 0,
  'Some spp.': 1,
  Borderline: 2,
  No: 3,
};

const INVASIVE_ORDER = {
  'CO List A': 0,
  'CO List B': 1,
  'CO List C': 2,
  'Federal noxious weed': 3,
  'CO Watch List': 4,
  Aggressive: 5,
  'Some spp. aggressive': 6,
  'Genus has listed spp.': 7,
};

/**
 * Invasive-facet option value matching plants with no invasive/aggressive tag
 * (`invasive` null, undefined, or empty). Also used as the URL query value.
 */
export const INVASIVE_NONE = 'None';

/**
 * Returns the invasive-facet value for a plant: its status, or `INVASIVE_NONE` when untagged.
 * @param {object} plant
 * @returns {string}
 */
export function getInvasiveFacetValue(plant) {
  return plant.invasive || INVASIVE_NONE;
}

const TRAIT_MATCHERS = {
  D: (p) => p.veryDry !== null && p.veryDry !== undefined && p.veryDry !== '',
  GC: (p) => p.groundCover !== null && p.groundCover !== undefined && p.groundCover !== '',
  B: (p) => p.biennial !== null && p.biennial !== undefined && p.biennial !== '',
  PP: (p) => p.plantPortrait === true,
  genusOnly: (p) => p.isGenusOnly === true,
};

// Buckets are half-open ranges [lo, hi) in inches; a plant matches if its size range overlaps.
const rangeBucket = (minKey, maxKey, lo, hi) => (p) =>
  p[minKey] != null && p[maxKey] != null && p[minKey] < hi && p[maxKey] > lo;

const BUCKET_BOUNDS = [
  ['under-1ft', 0, 12],
  ['1-3ft', 12, 36],
  ['3-6ft', 36, 72],
  ['6-15ft', 72, 180],
  ['15ft-plus', 180, Infinity],
];

const SIZE_MATCHERS = Object.fromEntries(
  BUCKET_BOUNDS.map(([key, lo, hi]) => [key, rangeBucket('heightMinIn', 'heightMaxIn', lo, hi)])
);

const WIDTH_MATCHERS = Object.fromEntries(
  BUCKET_BOUNDS.map(([key, lo, hi]) => [key, rangeBucket('widthMinIn', 'widthMaxIn', lo, hi)])
);

/**
 * Returns a plant's researched traits record (`plant.traits`), or null when it hasn't been
 * researched yet. Inside a record, null always means "unknown", never "no".
 * @param {object|null|undefined} plant
 * @returns {object|null}
 */
export function getPlantTraits(plant) {
  const traits = plant ? plant.traits : null;
  return traits && typeof traits === 'object' && !Array.isArray(traits) ? traits : null;
}

/**
 * Returns the growth stages (e.g. "seedling") that still lack a verified photo, from
 * `plant.missingStages`, de-duplicated and with blanks dropped. Empty when absent.
 * @param {object|null|undefined} plant
 * @returns {Array<string>}
 */
export function getMissingPhotoStages(plant) {
  const raw = plant ? plant.missingStages : null;
  if (!Array.isArray(raw)) {
    return [];
  }
  const stages = [];
  for (const item of raw) {
    const stage = typeof item === 'string' ? item.trim() : '';
    if (stage && !stages.includes(stage)) {
      stages.push(stage);
    }
  }
  return stages;
}

/**
 * Builds a matcher that is true when a traits field equals `value` exactly (null never matches).
 * @param {(traits: object) => unknown} get
 * @param {unknown} value
 * @returns {(p: object) => boolean}
 */
const traitEquals = (get, value) => (p) => {
  const traits = getPlantTraits(p);
  return traits !== null && get(traits) === value;
};

/**
 * Builds a matcher that is true when a traits list field contains `value`.
 * @param {(traits: object) => unknown} get
 * @param {unknown} value
 * @returns {(p: object) => boolean}
 */
const traitListIncludes = (get, value) => (p) => {
  const traits = getPlantTraits(p);
  const list = traits !== null ? get(traits) : null;
  return Array.isArray(list) && list.includes(value);
};

/** Option values of the researched-trait facets (in display order). */
export const FLOWERING_VALUES = ['showy', 'inconspicuous', 'none'];
export const BLOOM_MONTH_VALUES = Array.from({ length: 12 }, (_, i) => String(i + 1));
export const GROWTH_RATE_VALUES = ['fast', 'medium', 'slow'];
export const PLANTING_METHOD_VALUES = [
  'transplant-mature',
  'transplant-seedling',
  'direct-seed-spring',
  'direct-seed-fall',
  'plant-bulb',
];
export const SOIL_TEXTURE_VALUES = ['sandy', 'loamy', 'clay', 'rocky/gravelly'];

const FLOWERING_MATCHERS = Object.fromEntries(
  FLOWERING_VALUES.map((v) => [v, traitEquals((t) => t.flowering, v)])
);

const BLOOM_MONTH_MATCHERS = Object.fromEntries(
  BLOOM_MONTH_VALUES.map((v) => [
    v,
    (p) => {
      const months = getPlantTraits(p)?.bloomMonths;
      return Array.isArray(months) && months.some((m) => Number(m) === Number(v));
    },
  ])
);

const FEATURE_MATCHERS = {
  grass: traitEquals((t) => t.grass, true),
  fallColor: traitEquals((t) => t.fallColor, true),
};

const BEETLE_MATCHERS = {
  resistant: traitEquals((t) => t.japaneseBeetle?.resistant, true),
  attracts: traitEquals((t) => t.japaneseBeetle?.attracts, true),
};

const WILDLIFE_MATCHERS = {
  birds: traitEquals((t) => t.hostsBirds, true),
  insects: traitEquals((t) => t.beneficialInsects, true),
};

const GROWTH_RATE_MATCHERS = Object.fromEntries(
  GROWTH_RATE_VALUES.map((v) => [v, traitEquals((t) => t.growthRate, v)])
);

const PLANTING_METHOD_MATCHERS = Object.fromEntries(
  PLANTING_METHOD_VALUES.map((v) => [v, traitListIncludes((t) => t.plantingMethods, v)])
);

const SOIL_TEXTURE_MATCHERS = Object.fromEntries(
  SOIL_TEXTURE_VALUES.map((v) => [v, traitListIncludes((t) => t.soilPreferences?.texture, v)])
);

const REVIEW_MATCHERS = {
  researched: (p) => getPlantTraits(p) !== null,
  needsPhotos: (p) => getMissingPhotoStages(p).length > 0,
};

/**
 * Facets over researched traits (`plant.traits`) and photo-review status. `and: true` facets
 * are tag-like (every checked option must match, counts are intersections); the others OR
 * their options. A plant whose value is unknown (null) never matches any option.
 * `param` is the URL query key (values never contain commas, so they are comma-joined).
 */
const ECOLOGY_FACETS = [
  { key: 'flowering', param: 'flower', and: false, matchers: FLOWERING_MATCHERS },
  { key: 'bloomMonths', param: 'bloom', and: false, matchers: BLOOM_MONTH_MATCHERS },
  { key: 'features', param: 'feature', and: true, matchers: FEATURE_MATCHERS },
  { key: 'wildlife', param: 'wildlife', and: true, matchers: WILDLIFE_MATCHERS },
  { key: 'beetle', param: 'beetle', and: false, matchers: BEETLE_MATCHERS },
  { key: 'growthRate', param: 'growth', and: false, matchers: GROWTH_RATE_MATCHERS },
  { key: 'plantingMethods', param: 'method', and: false, matchers: PLANTING_METHOD_MATCHERS },
  { key: 'soilTexture', param: 'soil', and: false, matchers: SOIL_TEXTURE_MATCHERS },
  { key: 'review', param: 'review', and: true, matchers: REVIEW_MATCHERS },
];

/** State keys of the researched-trait ("Growing & ecology") facets, in sidebar order. */
export const ECOLOGY_FACET_KEYS = ECOLOGY_FACETS.map((f) => f.key);

/**
 * Returns the option values of a researched-trait facet (e.g. `['grass', 'fallColor']`).
 * @param {string} facetKey One of `ECOLOGY_FACET_KEYS`.
 * @returns {Array<string>}
 */
export function getEcologyFacetValues(facetKey) {
  const facet = ECOLOGY_FACETS.find((f) => f.key === facetKey);
  return facet ? Object.keys(facet.matchers) : [];
}

/**
 * Creates a fresh default filter/view state object.
 * @returns {object}
 */
export function createDefaultState() {
  const state = {
    search: '',
    categories: new Set(),
    coNative: new Set(),
    traits: new Set(),
    sizes: new Set(),
    widths: new Set(),
    winter: new Set(),
    invasive: new Set(),
    sources: new Set(),
    hideNoxious: false,
    savedOnly: false,
    sort: 'botanical-asc',
    view: 'table',
  };
  for (const key of ECOLOGY_FACET_KEYS) {
    state[key] = new Set();
  }
  return state;
}

/**
 * Checks whether a plant matches any selected option in a matcher-based facet.
 * @param {object} plant
 * @param {Set<string>|undefined} selectedSet
 * @param {Record<string, (p: object) => boolean>} matchers
 * @returns {boolean}
 */
function matchesMultiFacet(plant, selectedSet, matchers) {
  if (!selectedSet || selectedSet.size === 0) {
    return true;
  }
  for (const key of selectedSet) {
    const matcher = matchers[key];
    if (matcher && matcher(plant)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a plant matches all selected options in a matcher-based facet (AND logic).
 * @param {object} plant
 * @param {Set<string>|undefined} selectedSet
 * @param {Record<string, (p: object) => boolean>} matchers
 * @returns {boolean}
 */
function matchesAllFacets(plant, selectedSet, matchers) {
  if (!selectedSet || selectedSet.size === 0) {
    return true;
  }
  for (const key of selectedSet) {
    const matcher = matchers[key];
    if (!matcher || !matcher(plant)) {
      return false;
    }
  }
  return true;
}

/**
 * Checks whether a single plant matches all active filters in `state`.
 * @param {object} plant
 * @param {object} state
 * @param {Set<string|number>} savedIds
 * @returns {boolean}
 */
export function matchesPlant(plant, state, savedIds) {
  if (state.savedOnly && (!savedIds || !savedIds.has(plant.id))) {
    return false;
  }

  if (state.hideNoxious && plant.invasive && NOXIOUS_STATUSES.has(plant.invasive)) {
    return false;
  }

  if (state.categories.size > 0 && !state.categories.has(plant.category)) {
    return false;
  }

  if (state.coNative.size > 0 && !state.coNative.has(plant.coNative)) {
    return false;
  }

  if (state.winter.size > 0 && !state.winter.has(plant.winterInterest ?? 'None')) {
    return false;
  }

  if (state.invasive.size > 0 && !state.invasive.has(getInvasiveFacetValue(plant))) {
    return false;
  }

  if (state.sources.size > 0 && !state.sources.has(plant.source ?? '')) {
    return false;
  }

  if (!matchesAllFacets(plant, state.traits, TRAIT_MATCHERS)) {
    return false;
  }

  if (!matchesMultiFacet(plant, state.sizes, SIZE_MATCHERS)) {
    return false;
  }

  if (!matchesMultiFacet(plant, state.widths, WIDTH_MATCHERS)) {
    return false;
  }

  for (const facet of ECOLOGY_FACETS) {
    const matches = facet.and ? matchesAllFacets : matchesMultiFacet;
    if (!matches(plant, state[facet.key], facet.matchers)) {
      return false;
    }
  }

  const query = state.search ? state.search.trim().toLowerCase() : '';
  if (query) {
    const haystack =
      plant._searchText ??
      [
        plant.botanical,
        plant.common,
        plant.statusNotes,
        plant.bookNotes,
        plant.category,
        plant.genus,
        plant.nativeSpp,
        plant.nonNativeSpp,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

    if (!haystack.includes(query)) {
      return false;
    }
  }

  return true;
}

/**
 * Compares two botanical names case-insensitively.
 * @param {object} a
 * @param {object} b
 * @returns {number}
 */
function compareBotanical(a, b) {
  return (a.botanical || '').localeCompare(b.botanical || '', undefined, {
    sensitivity: 'base',
  });
}

/**
 * Returns a new sorted array of plants according to `sortKey`.
 * @param {Array<object>} plants
 * @param {string} sortKey
 * @returns {Array<object>}
 */
export function sortPlants(plants, sortKey) {
  const copy = [...plants];

  switch (sortKey) {
    case 'botanical-desc':
      return copy.sort((a, b) => compareBotanical(b, a));

    case 'common-asc':
      return copy.sort((a, b) => {
        const ca = a.common || '';
        const cb = b.common || '';
        if (!ca && !cb) return compareBotanical(a, b);
        if (!ca) return 1;
        if (!cb) return -1;
        const cmp = ca.localeCompare(cb, undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : compareBotanical(a, b);
      });

    case 'common-desc':
      return copy.sort((a, b) => {
        const ca = a.common || '';
        const cb = b.common || '';
        if (!ca && !cb) return compareBotanical(a, b);
        if (!ca) return 1;
        if (!cb) return -1;
        const cmp = cb.localeCompare(ca, undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : compareBotanical(a, b);
      });

    case 'category':
      return copy.sort((a, b) => {
        const cmp = (a.category || '').localeCompare(b.category || '');
        return cmp !== 0 ? cmp : compareBotanical(a, b);
      });

    case 'co-native':
      return copy.sort((a, b) => {
        const rankA = CO_NATIVE_ORDER[a.coNative] ?? 99;
        const rankB = CO_NATIVE_ORDER[b.coNative] ?? 99;
        return rankA !== rankB ? rankA - rankB : compareBotanical(a, b);
      });

    case 'invasive':
      return copy.sort((a, b) => {
        const rankA = INVASIVE_ORDER[a.invasive] ?? 99;
        const rankB = INVASIVE_ORDER[b.invasive] ?? 99;
        return rankA !== rankB ? rankA - rankB : compareBotanical(a, b);
      });

    case 'source':
      return copy.sort((a, b) => {
        // Natural order so "p. 9" sorts before "p. 39"; plants without a source go last.
        const srcA = a.source || '';
        const srcB = b.source || '';
        if (srcA !== srcB) {
          if (!srcA || !srcB) {
            return srcA ? -1 : 1;
          }
          return srcA.localeCompare(srcB, undefined, { numeric: true, sensitivity: 'base' });
        }
        if (a.row !== b.row) {
          return (a.row ?? 0) - (b.row ?? 0);
        }
        return compareBotanical(a, b);
      });

    case 'height-asc':
      return copy.sort((a, b) => {
        const minA = a.heightMinIn != null ? Number(a.heightMinIn) : Infinity;
        const minB = b.heightMinIn != null ? Number(b.heightMinIn) : Infinity;
        if (minA !== minB) {
          return minA - minB;
        }
        const maxA = a.heightMaxIn != null ? Number(a.heightMaxIn) : Infinity;
        const maxB = b.heightMaxIn != null ? Number(b.heightMaxIn) : Infinity;
        return maxA !== maxB ? maxA - maxB : compareBotanical(a, b);
      });

    case 'height-desc':
      return copy.sort((a, b) => {
        const maxA = a.heightMaxIn != null ? Number(a.heightMaxIn) : -Infinity;
        const maxB = b.heightMaxIn != null ? Number(b.heightMaxIn) : -Infinity;
        if (maxA !== maxB) {
          return maxB - maxA;
        }
        const minA = a.heightMinIn != null ? Number(a.heightMinIn) : -Infinity;
        const minB = b.heightMinIn != null ? Number(b.heightMinIn) : -Infinity;
        return minB !== minA ? minB - minA : compareBotanical(a, b);
      });

    case 'width-asc':
      return copy.sort((a, b) => {
        const minA = a.widthMinIn != null ? Number(a.widthMinIn) : Infinity;
        const minB = b.widthMinIn != null ? Number(b.widthMinIn) : Infinity;
        if (minA !== minB) {
          return minA - minB;
        }
        const maxA = a.widthMaxIn != null ? Number(a.widthMaxIn) : Infinity;
        const maxB = b.widthMaxIn != null ? Number(b.widthMaxIn) : Infinity;
        return maxA !== maxB ? maxA - maxB : compareBotanical(a, b);
      });

    case 'width-desc':
      return copy.sort((a, b) => {
        const maxA = a.widthMaxIn != null ? Number(a.widthMaxIn) : -Infinity;
        const maxB = b.widthMaxIn != null ? Number(b.widthMaxIn) : -Infinity;
        if (maxA !== maxB) {
          return maxB - maxA;
        }
        const minA = a.widthMinIn != null ? Number(a.widthMinIn) : -Infinity;
        const minB = b.widthMinIn != null ? Number(b.widthMinIn) : -Infinity;
        return minB !== minA ? minB - minA : compareBotanical(a, b);
      });

    case 'spreadsheet':
      return copy.sort((a, b) => (a.row ?? 0) - (b.row ?? 0));

    case 'botanical-asc':
    default:
      return copy.sort(compareBotanical);
  }
}

/**
 * Tallies counts for a single-value field across plants matching all other filters.
 * @param {Array<object>} allPlants
 * @param {object} state
 * @param {Set<string|number>} savedIds
 * @param {string} facetKey
 * @param {(plant: object) => string|null|undefined} getValue
 * @returns {Record<string, number>}
 */
function countSingleValueFacet(allPlants, state, savedIds, facetKey, getValue) {
  const relaxed = { ...state, [facetKey]: new Set() };
  const counts = {};

  for (const plant of allPlants) {
    if (!matchesPlant(plant, relaxed, savedIds)) {
      continue;
    }
    const val = getValue(plant);
    if (val !== null && val !== undefined && val !== '') {
      const key = String(val);
      counts[key] = (counts[key] || 0) + 1;
    }
  }

  return counts;
}

/**
 * Tallies counts for a multi-matcher facet across plants matching all other filters.
 * @param {Array<object>} allPlants
 * @param {object} state
 * @param {Set<string|number>} savedIds
 * @param {string} facetKey
 * @param {Record<string, (p: object) => boolean>} matchers
 * @returns {Record<string, number>}
 */
function countMultiMatcherFacet(allPlants, state, savedIds, facetKey, matchers) {
  const relaxed = { ...state, [facetKey]: new Set() };
  const counts = Object.fromEntries(Object.keys(matchers).map((k) => [k, 0]));

  for (const plant of allPlants) {
    if (!matchesPlant(plant, relaxed, savedIds)) {
      continue;
    }
    for (const [key, matcher] of Object.entries(matchers)) {
      if (matcher(plant)) {
        counts[key] += 1;
      }
    }
  }

  return counts;
}

/**
 * Tallies intersection counts for an AND-combined facet across plants matching the full state.
 * @param {Array<object>} allPlants
 * @param {object} state
 * @param {Set<string|number>} savedIds
 * @param {Record<string, (p: object) => boolean>} matchers
 * @returns {Record<string, number>}
 */
function countAndFacet(allPlants, state, savedIds, matchers) {
  const counts = Object.fromEntries(Object.keys(matchers).map((k) => [k, 0]));

  for (const plant of allPlants) {
    if (!matchesPlant(plant, state, savedIds)) {
      continue;
    }
    for (const [key, matcher] of Object.entries(matchers)) {
      if (matcher(plant)) {
        counts[key] += 1;
      }
    }
  }

  return counts;
}

/**
 * Computes option counts for every facet, relaxing OR facets' own selection
 * while using intersection counts for AND facets (`traits`, `features`, `wildlife`, `review`).
 * @param {Array<object>} allPlants
 * @param {object} state
 * @param {Set<string|number>} savedIds
 * @returns {object}
 */
export function computeFacetCounts(allPlants, state, savedIds) {
  const ecologyCounts = Object.fromEntries(
    ECOLOGY_FACETS.map((facet) => [
      facet.key,
      facet.and
        ? countAndFacet(allPlants, state, savedIds, facet.matchers)
        : countMultiMatcherFacet(allPlants, state, savedIds, facet.key, facet.matchers),
    ])
  );
  return {
    ...ecologyCounts,
    categories: countSingleValueFacet(allPlants, state, savedIds, 'categories', (p) => p.category),
    coNative: countSingleValueFacet(allPlants, state, savedIds, 'coNative', (p) => p.coNative),
    traits: countAndFacet(allPlants, state, savedIds, TRAIT_MATCHERS),
    sizes: countMultiMatcherFacet(allPlants, state, savedIds, 'sizes', SIZE_MATCHERS),
    widths: countMultiMatcherFacet(allPlants, state, savedIds, 'widths', WIDTH_MATCHERS),
    winter: countSingleValueFacet(allPlants, state, savedIds, 'winter', (p) => p.winterInterest),
    invasive: countSingleValueFacet(allPlants, state, savedIds, 'invasive', getInvasiveFacetValue),
    sources: countSingleValueFacet(allPlants, state, savedIds, 'sources', (p) => p.source),
  };
}

const QUERY_SET_KEYS = [
  ['cat', 'categories'],
  ['size', 'sizes'],
  ['width', 'widths'],
  ['native', 'coNative'],
  ['trait', 'traits'],
  ['winter', 'winter'],
  ['invasive', 'invasive'],
];

/** Facets whose values may contain commas: one repeated URL parameter per value (`source=a&source=b`). */
const QUERY_REPEATED_KEYS = [['source', 'sources']];

/** Book used by the original dataset; old `?page=N` links map to its citation. */
const LEGACY_BOOK_SOURCE = 'The Undaunted Garden, p. ';

/**
 * Serializes non-default filter, sort, and view fields into a URL query string (without leading `?`).
 * @param {object} state
 * @returns {string}
 */
export function stateToQueryString(state) {
  const params = new URLSearchParams();
  if (state.search && state.search.trim()) {
    params.set('q', state.search.trim());
  }
  for (const [paramKey, stateKey] of QUERY_SET_KEYS) {
    if (state[stateKey] instanceof Set && state[stateKey].size > 0) {
      params.set(paramKey, [...state[stateKey]].join(','));
    }
  }
  for (const [paramKey, stateKey] of QUERY_REPEATED_KEYS) {
    for (const value of state[stateKey] ?? []) {
      params.append(paramKey, value);
    }
  }
  for (const facet of ECOLOGY_FACETS) {
    const selected = state[facet.key];
    if (selected instanceof Set && selected.size > 0) {
      params.set(facet.param, [...selected].join(','));
    }
  }
  if (state.hideNoxious) {
    params.set('hideNoxious', '1');
  }
  if (state.savedOnly) {
    params.set('saved', '1');
  }
  if (state.sort && state.sort !== 'botanical-asc') {
    params.set('sort', state.sort);
  }
  if (state.view && state.view !== 'table') {
    params.set('view', state.view);
  }
  return params.toString();
}

/**
 * Hydrates a fresh state object from a URL search string (`?q=...` or `q=...`).
 * @param {string} searchStr
 * @returns {object}
 */
export function queryStringToState(searchStr) {
  const state = createDefaultState();
  if (!searchStr) {
    return state;
  }
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr);
  const q = params.get('q');
  if (q) {
    state.search = q;
  }
  for (const [paramKey, stateKey] of QUERY_SET_KEYS) {
    const raw = params.get(paramKey);
    if (raw) {
      for (const item of raw.split(',')) {
        const trimmed = item.trim();
        if (trimmed) {
          state[stateKey].add(trimmed);
        }
      }
    }
  }
  for (const [paramKey, stateKey] of QUERY_REPEATED_KEYS) {
    for (const value of params.getAll(paramKey)) {
      if (value.trim()) {
        state[stateKey].add(value.trim());
      }
    }
  }
  // Researched-trait facets have fixed option sets: unknown values are dropped.
  for (const facet of ECOLOGY_FACETS) {
    const raw = params.get(facet.param);
    if (raw) {
      for (const item of raw.split(',')) {
        const value = item.trim();
        if (Object.hasOwn(facet.matchers, value)) {
          state[facet.key].add(value);
        }
      }
    }
  }
  // Backwards compatibility: `page=39` (from before the Source field) -> that book page's source.
  const legacyPages = params.get('page');
  if (legacyPages) {
    for (const item of legacyPages.split(',')) {
      const n = item.trim();
      if (/^\d+$/.test(n)) {
        state.sources.add(`${LEGACY_BOOK_SOURCE}${n}`);
      }
    }
  }
  if (params.get('hideNoxious') === '1') {
    state.hideNoxious = true;
  }
  if (params.get('saved') === '1') {
    state.savedOnly = true;
  }
  const sort = params.get('sort');
  if (sort) {
    state.sort = sort === 'page' ? 'source' : sort;
  }
  const view = params.get('view');
  if (view === 'cards' || view === 'table') {
    state.view = view;
  }
  return state;
}

/**
 * Returns other plant entries sharing the same genus as `plant`, sorted alphabetically.
 * @param {Array<object>} allPlants
 * @param {object} plant
 * @returns {Array<object>}
 */
export function getRelatedInGenus(allPlants, plant) {
  if (!plant || !plant.genus) {
    return [];
  }
  return allPlants
    .filter((other) => other.genus === plant.genus && other.id !== plant.id)
    .sort(compareBotanical);
}
