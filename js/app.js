import {
  escapeHtml,
  formatBotanicalHtml,
  formatSourceShort,
  getInvasiveSeverity,
  getReferenceSearchTerm,
  plantsToCsv,
  plantsToPlainText,
} from './format.js';
import {
  computeFacetCounts,
  createDefaultState,
  getRelatedInGenus,
  INVASIVE_NONE,
  matchesPlant,
  queryStringToState,
  sortPlants,
  stateToQueryString,
} from './filter.js';
import {
  DEFAULT_LIST_NAME,
  LEGACY_SAVED_KEY,
  LISTS_STORAGE_KEY,
  MAX_LIST_NAME_LENGTH,
  createList,
  createListsState,
  deleteList,
  getActiveList,
  getList,
  getListsContainingPlant,
  listNameToFileSlug,
  loadListsState,
  parseListsState,
  renameList,
  serializeListsState,
  setActiveList,
  togglePlantInList,
  validateListName,
} from './lists.js';

const RAW_MEDIA_BASE_URL = (
  document.querySelector('meta[name="media-base-url"]')?.getAttribute('content') || ''
).trim();
const MEDIA_BASE_URL = RAW_MEDIA_BASE_URL
  ? `${RAW_MEDIA_BASE_URL.replace(/\/+$/, '')}/`
  : '';

/**
 * Resolves a relative media asset path against optional `<meta name="media-base-url">`.
 * @param {string|null|undefined} relPath
 * @returns {string}
 */
function mediaUrl(relPath) {
  if (!relPath) {
    return '';
  }
  const str = String(relPath);
  if (!MEDIA_BASE_URL || /^(?:https?:|data:|blob:)/i.test(str)) {
    return str;
  }
  return `${MEDIA_BASE_URL}${str.replace(/^\/+/, '')}`;
}

const TRAIT_OPTIONS = [
  { value: 'D', label: 'Very dry (D)' },
  { value: 'GC', label: 'Ground cover (GC)' },
  { value: 'B', label: 'Biennial (B)' },
  { value: 'PP', label: 'Plant portrait (PP)' },
  { value: 'genusOnly', label: 'Genus-only entry' },
];

const SIZE_OPTIONS = [
  { value: 'under-1ft', label: 'Under 1 ft' },
  { value: '1-3ft', label: '1–3 ft' },
  { value: '3-6ft', label: '3–6 ft' },
  { value: '6-15ft', label: '6–15 ft' },
  { value: '15ft-plus', label: '15+ ft' },
];

const NATIVE_ORDER = ['Yes', 'Some spp.', 'Borderline', 'No'];
const WINTER_ORDER = ['Evergreen', 'Semi-evergreen', 'Some evergreen', 'Winter interest'];
const INVASIVE_ORDER = [
  'CO List A',
  'CO List B',
  'CO List C',
  'Federal noxious weed',
  'CO Watch List',
  'Aggressive',
  'Some spp. aggressive',
  'Genus has listed spp.',
];
const INVASIVE_NONE_HINT = 'not invasive or aggressive';

let allPlants = [];
let plantById = new Map();
let plantByLegacyId = new Map();
let metaData = { source: '', total: 0, key: [] };
let state = createDefaultState();
let listsState = createListsState();
// False until stored lists are loaded; blocks writes so a placeholder can't overwrite real lists.
let listsLoaded = false;
let listsStorageWritable = true;
/** @type {{type: 'rename'|'delete', listId: string}|null} Row being renamed or confirmed for deletion. */
let listsModalMode = null;
let listSwitcherSignature = '';
// Plant IDs in the active garden list (derived from `listsState` by `syncSavedIds`).
let savedIds = new Set();
let currentFiltered = [];
let activeSpeciesPlantId = null;
let activeGalleryIndex = 0;
let activeGalleryMode = 'stage';
let savedIndexScrollY = 0;
let lastFocusedBeforeSpecies = null;
let lastFocusedBeforeModal = null;
let activeModalEl = null;
let searchDebounceTimer = null;
let isHydrated = false;

const PRESETS = {
  'co-native-safe': {
    coNative: ['Yes', 'Some spp.'],
    hideNoxious: true,
  },
  'very-dry-gc': {
    traits: ['D', 'GC'],
    hideNoxious: true,
  },
  'winter-interest': {
    winter: ['Evergreen', 'Semi-evergreen', 'Some evergreen', 'Winter interest'],
    hideNoxious: true,
  },
  'listed-weeds': {
    invasive: ['CO List A', 'CO List B', 'CO List C', 'CO Watch List', 'Federal noxious weed'],
    hideNoxious: false,
  },
};

const SITE_TITLE = 'Front Range Plant Wiki';

const TABLE_SORT_COLUMN_MAP = {
  'botanical-asc': { col: 'botanical', dir: 'ascending' },
  'botanical-desc': { col: 'botanical', dir: 'descending' },
  'common-asc': { col: 'common', dir: 'ascending' },
  'common-desc': { col: 'common', dir: 'descending' },
  category: { col: 'category', dir: 'ascending' },
  'height-asc': { col: 'height', dir: 'ascending' },
  'height-desc': { col: 'height', dir: 'descending' },
  'co-native': { col: 'co-native', dir: 'ascending' },
  invasive: { col: 'invasive', dir: 'ascending' },
  source: { col: 'source', dir: 'ascending' },
};

/**
 * Queries a DOM element by ID.
 * @param {string} id
 * @returns {HTMLElement|null}
 */
const $ = (id) => document.getElementById(id);

/**
 * Orders distinct values from `allPlants` using a preferred order list first.
 * @param {Array<string>} preferred
 * @param {(p: object) => string|number|null|undefined} getter
 * @param {boolean} numeric
 * @returns {Array<string>}
 */
function collectOptions(preferred, getter, numeric = false) {
  const present = new Set();
  for (const p of allPlants) {
    const val = getter(p);
    if (val !== null && val !== undefined && val !== '') {
      present.add(String(val));
    }
  }
  const ordered = preferred.filter((v) => present.has(v));
  const rest = [...present].filter((v) => !preferred.includes(v));
  rest.sort((a, b) =>
    numeric ? Number(a) - Number(b) : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
  return [...ordered, ...rest];
}

/**
 * Resolves a plant by current slug ID or backwards-compatible numeric `legacyId`.
 * @param {string|number|null|undefined} rawId
 * @returns {object|null}
 */
function resolvePlant(rawId) {
  if (rawId === null || rawId === undefined) {
    return null;
  }
  const key = String(rawId);
  return plantById.get(key) || plantByLegacyId.get(key) || null;
}

/**
 * Reads a localStorage value, returning null when storage is unavailable or throws.
 * @param {string} key
 * @returns {string|null}
 */
function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Writes a localStorage value safely.
 * @param {string} key
 * @param {string} value
 * @returns {boolean} Whether the write succeeded.
 */
function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // Storage disabled, full, or in a privacy mode: keep working in memory.
    return false;
  }
}

/**
 * Checks whether localStorage can be written at all (it may be missing or throw in privacy modes).
 * @returns {boolean}
 */
function probeStorageWritable() {
  const probeKey = '__frpw_storage_probe__';
  try {
    window.localStorage.setItem(probeKey, '1');
    window.localStorage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Maps a stored plant ID (current slug or legacy numeric ID) to the current slug ID,
 * or null if the plant no longer exists in plants.json.
 * @param {string|number} rawId
 * @returns {string|null}
 */
function resolveStoredPlantId(rawId) {
  const plant = resolvePlant(rawId);
  return plant ? String(plant.id) : null;
}

/**
 * Recomputes `savedIds` from the active garden list.
 */
function syncSavedIds() {
  savedIds = new Set(getActiveList(listsState)?.plantIds ?? []);
}

/**
 * Persists garden lists to localStorage, remembering whether the write succeeded.
 */
function persistLists() {
  listsStorageWritable = writeStorage(LISTS_STORAGE_KEY, serializeListsState(listsState));
}

/**
 * Loads garden lists from localStorage. On first run, migrates the legacy single saved list
 * (`undaunted-saved-plants`, including legacy numeric IDs) into a list named "My Garden".
 * Falls back to in-memory lists when storage is unavailable.
 */
function loadLists() {
  listsStorageWritable = probeStorageWritable();
  const { state: loaded, needsPersist } = loadListsState(
    { current: readStorage(LISTS_STORAGE_KEY), legacy: readStorage(LEGACY_SAVED_KEY) },
    resolveStoredPlantId
  );
  listsState = loaded;
  listsLoaded = true;
  if (needsPersist && listsStorageWritable) {
    persistLists();
  }
  syncSavedIds();
}

/**
 * Replaces the lists state, persisting and re-deriving `savedIds` when it actually changed.
 * Ignored until stored lists have been loaded.
 * @param {object} nextListsState
 * @returns {boolean} Whether anything changed.
 */
function commitLists(nextListsState) {
  if (!listsLoaded || nextListsState === listsState) {
    return false;
  }
  listsState = nextListsState;
  persistLists();
  syncSavedIds();
  return true;
}

/**
 * Returns the active garden list's name.
 * @returns {string}
 */
function activeListName() {
  return getActiveList(listsState)?.name ?? DEFAULT_LIST_NAME;
}

/**
 * Returns the visible label for the Species Page save button.
 * @param {boolean} isSaved
 * @param {string} listName
 * @returns {string}
 */
function speciesSaveLabel(isSaved, listName) {
  return isSaved ? `★ Saved to ${listName}` : `☆ Save to ${listName}`;
}

/**
 * Returns the (state-independent) accessible name for a row/card star button;
 * the saved state itself is conveyed by `aria-pressed`.
 * @param {object|null|undefined} plant
 * @param {string} listName
 * @returns {string}
 */
function saveButtonAriaLabel(plant, listName) {
  return plant ? `Save ${plant.botanical} to ${listName}` : `Save to ${listName}`;
}

/**
 * Returns the tooltip for a row/card star button.
 * @param {boolean} isSaved
 * @param {string} listName
 * @returns {string}
 */
function saveButtonTitle(isSaved, listName) {
  return isSaved ? `In ${listName} (click to remove)` : `Save to ${listName}`;
}

/**
 * Returns the inner HTML for the Species Page note listing which garden lists contain `plant`.
 * @param {object} plant
 * @returns {string}
 */
function speciesListsNoteHtml(plant) {
  const lists = getListsContainingPlant(listsState, plant.id);
  if (lists.length === 0) {
    return 'Not in any of your garden lists';
  }
  const label = lists.length === 1 ? 'In your list:' : 'In your lists:';
  return `${label} ${lists
    .map((list) => `<span class="species-list-name">${escapeHtml(list.name)}</span>`)
    .join(', ')}`;
}

/**
 * Refreshes the Species Page "in your lists" note if the species page is showing `plantId`.
 * @param {string|number} plantId
 */
function updateSpeciesListsNote(plantId) {
  if (activeSpeciesPlantId === null || String(activeSpeciesPlantId) !== String(plantId)) {
    return;
  }
  const note = $('species-lists-note');
  const plant = plantById.get(String(plantId));
  if (note && plant) {
    note.innerHTML = speciesListsNoteHtml(plant);
  }
}

/**
 * Updates save buttons and row/card `.is-saved` classes in place without rebuilding the DOM.
 * @param {string|number} plantId
 */
function updateSaveButtonsInPlace(plantId) {
  const idStr = String(plantId);
  const isSaved = savedIds.has(idStr);
  const listName = activeListName();
  const plant = plantById.get(idStr);

  const savedCountEl = $('saved-count');
  if (savedCountEl) {
    savedCountEl.textContent = String(savedIds.size);
  }

  for (const btn of document.querySelectorAll('[data-action="toggle-save"]')) {
    if (btn.dataset.plantId !== idStr) {
      continue;
    }
    btn.setAttribute('aria-pressed', String(isSaved));
    btn.classList.toggle('is-saved', isSaved);
    if (btn.closest('#species-page-content')) {
      btn.classList.toggle('btn-primary', isSaved);
      btn.classList.toggle('btn-secondary', !isSaved);
      btn.textContent = speciesSaveLabel(isSaved, listName);
    } else {
      btn.setAttribute('aria-label', saveButtonAriaLabel(plant, listName));
      btn.setAttribute('title', saveButtonTitle(isSaved, listName));
      btn.textContent = isSaved ? '★' : '☆';
    }
  }

  for (const el of document.querySelectorAll('#plant-tbody [data-plant-id], #plant-cards [data-plant-id]')) {
    if (el.dataset.plantId === idStr) {
      el.classList.toggle('is-saved', isSaved);
    }
  }

  updateSpeciesListsNote(idStr);
}

/**
 * Toggles a plant in the active garden list and updates UI.
 * @param {string|number} rawId
 */
function toggleSaved(rawId) {
  const plant = resolvePlant(rawId);
  const activeList = getActiveList(listsState);
  if (!plant || !activeList) {
    return;
  }
  commitLists(togglePlantInList(listsState, activeList.id, plant.id));

  if (state.savedOnly) {
    renderAll();
    updateSaveButtonsInPlace(plant.id);
  } else {
    updateSaveButtonsInPlace(plant.id);
  }
}

/**
 * Builds the checkbox HTML for a single facet container.
 * @param {string} containerId
 * @param {string} facetKey
 * @param {Array<{value: string, label: string, hint?: string}>} options
 */
function buildFacetGroup(containerId, facetKey, options) {
  const container = $(containerId);
  if (!container) {
    return;
  }
  container.innerHTML = options
    .map(
      ({ value, label, hint }) => `
      <label class="filter-option">
        <input type="checkbox" data-facet="${escapeHtml(facetKey)}" value="${escapeHtml(value)}" />
        <span class="filter-label">${escapeHtml(label)}${
          hint ? ` <span class="filter-hint">(${escapeHtml(hint)})</span>` : ''
        }</span>
        <span class="filter-count" data-count-for="${escapeHtml(facetKey)}:${escapeHtml(value)}">0</span>
      </label>`
    )
    .join('');
}

/**
 * Initializes all dynamic sidebar filter groups from the loaded dataset.
 */
function initFacetGroups() {
  const categoryOpts = collectOptions([], (p) => p.category).map((v) => ({
    value: v,
    label: v,
  }));
  const nativeOpts = collectOptions(NATIVE_ORDER, (p) => p.coNative).map((v) => ({
    value: v,
    label: v,
  }));
  const winterOpts = collectOptions(WINTER_ORDER, (p) => p.winterInterest).map((v) => ({
    value: v,
    label: v,
  }));
  const invasiveOpts = collectOptions(INVASIVE_ORDER, (p) => p.invasive).map((v) => ({
    value: v,
    label: v,
  }));
  invasiveOpts.push({ value: INVASIVE_NONE, label: 'No', hint: INVASIVE_NONE_HINT });
  const sourceOpts = collectOptions([], (p) => p.source).map((v) => ({
    value: v,
    label: v,
  }));

  buildFacetGroup('category-filters', 'categories', categoryOpts);
  buildFacetGroup('size-filters', 'sizes', SIZE_OPTIONS);
  buildFacetGroup('width-filters', 'widths', SIZE_OPTIONS);
  buildFacetGroup('native-filters', 'coNative', nativeOpts);
  buildFacetGroup('trait-filters', 'traits', TRAIT_OPTIONS);
  buildFacetGroup('winter-filters', 'winter', winterOpts);
  buildFacetGroup('invasive-filters', 'invasive', invasiveOpts);
  buildFacetGroup('source-filters', 'sources', sourceOpts);
}

/**
 * Updates checkbox checked states and facet counts in-place.
 * @param {object} counts
 */
function updateFacetControls(counts) {
  const form = $('filter-form');
  if (form) {
    const checkboxes = form.querySelectorAll('input[type="checkbox"][data-facet]');
    for (const cb of checkboxes) {
      const facet = cb.dataset.facet;
      const val = cb.value;
      cb.checked = state[facet] instanceof Set && state[facet].has(val);
    }

    const countEls = form.querySelectorAll('[data-count-for]');
    for (const el of countEls) {
      const sepIdx = el.dataset.countFor.indexOf(':');
      const facet = el.dataset.countFor.slice(0, sepIdx);
      const val = el.dataset.countFor.slice(sepIdx + 1);
      const count = counts[facet]?.[val] ?? 0;
      el.textContent = String(count);
      const label = el.closest('.filter-option');
      if (label) {
        label.classList.toggle('is-zero', count === 0);
      }
    }
  }

  const hideNoxious = $('hide-noxious-toggle');
  if (hideNoxious) {
    hideNoxious.checked = state.hideNoxious;
  }
}

/**
 * Updates the header garden-list switcher and the list-related button tooltips.
 * Options are only rebuilt when list IDs or names change.
 */
function renderListSwitcher() {
  const listName = activeListName();
  const select = $('active-list-select');
  if (select) {
    const signature = JSON.stringify(listsState.lists.map((list) => [list.id, list.name]));
    if (signature !== listSwitcherSignature) {
      select.innerHTML = listsState.lists
        .map((list) => `<option value="${escapeHtml(list.id)}">${escapeHtml(list.name)}</option>`)
        .join('');
      listSwitcherSignature = signature;
    }
    select.value = getActiveList(listsState)?.id ?? '';
  }

  const savedToggle = $('saved-only-toggle');
  if (savedToggle) {
    savedToggle.title = `Show only plants in “${listName}”`;
  }
  const copyBtn = $('copy-list-btn');
  if (copyBtn) {
    copyBtn.title = state.savedOnly
      ? `Copy the plants shown from “${listName}” as text`
      : 'Copy the plants currently shown as text';
  }
  const exportBtn = $('export-csv-btn');
  if (exportBtn) {
    exportBtn.title = state.savedOnly
      ? `Download the plants shown from “${listName}” as a CSV file`
      : 'Download the plants currently shown as a CSV file';
  }
}

/**
 * Updates header saved-only toggle, saved count, search clear button, and view toggles.
 */
function updateToolbarAndHeader() {
  const savedCountEl = $('saved-count');
  if (savedCountEl) {
    savedCountEl.textContent = String(savedIds.size);
  }

  renderListSwitcher();

  const savedToggle = $('saved-only-toggle');
  if (savedToggle) {
    if (savedToggle.tagName === 'INPUT') {
      savedToggle.checked = state.savedOnly;
    } else {
      savedToggle.setAttribute('aria-pressed', String(state.savedOnly));
      savedToggle.classList.toggle('active', state.savedOnly);
      savedToggle.classList.toggle('is-active', state.savedOnly);
    }
  }

  const searchInput = $('search-input');
  if (searchInput && searchInput.value !== state.search) {
    searchInput.value = state.search;
  }

  const clearSearch = $('clear-search');
  if (clearSearch) {
    clearSearch.hidden = !state.search;
  }

  const sortSelect = $('sort-select');
  if (sortSelect && sortSelect.value !== state.sort) {
    sortSelect.value = state.sort;
  }

  updateTableSortHeaders();

  const resultCount = $('result-count');
  if (resultCount) {
    const total = allPlants.length;
    const shown = currentFiltered.length;
    resultCount.textContent =
      shown === total
        ? `Showing all ${total} plants`
        : `Showing ${shown} of ${total} plants`;
  }

  const tableBtn = $('view-table-btn');
  const cardsBtn = $('view-cards-btn');
  if (tableBtn) {
    const isTable = state.view === 'table';
    tableBtn.setAttribute('aria-pressed', String(isTable));
    tableBtn.classList.toggle('active', isTable);
    tableBtn.classList.toggle('is-active', isTable);
  }
  if (cardsBtn) {
    const isCards = state.view === 'cards';
    cardsBtn.setAttribute('aria-pressed', String(isCards));
    cardsBtn.classList.toggle('active', isCards);
    cardsBtn.classList.toggle('is-active', isCards);
  }
}

/**
 * Renders active filter chips with individual remove buttons.
 */
function renderActiveChips() {
  const container = $('active-chips');
  if (!container) {
    return;
  }

  const chips = [];
  if (state.search.trim()) {
    chips.push({
      type: 'search',
      value: '',
      label: `Search: "${state.search.trim()}"`,
    });
  }
  if (state.savedOnly) {
    chips.push({ type: 'savedOnly', value: '', label: `Saved in: ${activeListName()}` });
  }
  if (state.hideNoxious) {
    chips.push({ type: 'hideNoxious', value: '', label: 'Hide noxious weeds' });
  }

  const traitLabelMap = Object.fromEntries(TRAIT_OPTIONS.map((t) => [t.value, t.label]));
  const sizeLabelMap = Object.fromEntries(SIZE_OPTIONS.map((s) => [s.value, s.label]));

  for (const val of state.categories) {
    chips.push({ type: 'categories', value: val, label: `Category: ${val}` });
  }
  for (const val of state.sizes) {
    chips.push({ type: 'sizes', value: val, label: `Height: ${sizeLabelMap[val] || val}` });
  }
  for (const val of state.widths) {
    chips.push({ type: 'widths', value: val, label: `Width: ${sizeLabelMap[val] || val}` });
  }
  for (const val of state.coNative) {
    chips.push({ type: 'coNative', value: val, label: `CO Native: ${val}` });
  }
  for (const val of state.traits) {
    chips.push({ type: 'traits', value: val, label: traitLabelMap[val] || val });
  }
  for (const val of state.winter) {
    chips.push({ type: 'winter', value: val, label: `Winter: ${val}` });
  }
  for (const val of state.invasive) {
    chips.push({
      type: 'invasive',
      value: val,
      label: val === INVASIVE_NONE ? 'Status: Not invasive or aggressive' : `Status: ${val}`,
    });
  }
  for (const val of state.sources) {
    chips.push({ type: 'sources', value: val, label: `Source: ${val}` });
  }

  if (chips.length === 0) {
    container.innerHTML = '';
    container.hidden = true;
    return;
  }

  container.hidden = false;
  container.innerHTML = chips
    .map(
      (chip) => `
      <span class="filter-chip">
        <span class="chip-label">${escapeHtml(chip.label)}</span>
        <button
          type="button"
          class="chip-remove"
          data-chip-type="${escapeHtml(chip.type)}"
          data-chip-value="${escapeHtml(chip.value)}"
          aria-label="Remove ${escapeHtml(chip.label)} filter"
        >&times;</button>
      </span>`
    )
    .join('');
}

/**
 * Renders the save star button HTML for a plant.
 * @param {object} plant
 * @returns {string}
 */
function renderSaveButton(plant) {
  const isSaved = savedIds.has(plant.id);
  const listName = activeListName();
  return `
    <button
      type="button"
      class="save-btn ${isSaved ? 'is-saved' : ''}"
      data-action="toggle-save"
      data-plant-id="${escapeHtml(plant.id)}"
      aria-pressed="${isSaved}"
      aria-label="${escapeHtml(saveButtonAriaLabel(plant, listName))}"
      title="${escapeHtml(saveButtonTitle(isSaved, listName))}"
    >${isSaved ? '★' : '☆'}</button>`;
}

/**
 * Renders inline trait badges (D, GC, B, PP) for a plant.
 * @param {object} plant
 * @returns {string}
 */
function renderTraitBadges(plant) {
  const badges = [];
  if (plant.veryDry) {
    badges.push(
      `<span class="badge trait-badge trait-d" title="Very dry: ${escapeHtml(plant.veryDry)}">D${
        plant.veryDry !== 'Yes' ? ` (${escapeHtml(plant.veryDry)})` : ''
      }</span>`
    );
  }
  if (plant.groundCover) {
    badges.push(
      `<span class="badge trait-badge trait-gc" title="Ground cover: ${escapeHtml(plant.groundCover)}">GC${
        plant.groundCover !== 'Yes' ? ` (${escapeHtml(plant.groundCover)})` : ''
      }</span>`
    );
  }
  if (plant.biennial) {
    badges.push(
      `<span class="badge trait-badge trait-b" title="Biennial: ${escapeHtml(plant.biennial)}">B${
        plant.biennial !== 'Yes' ? ` (${escapeHtml(plant.biennial)})` : ''
      }</span>`
    );
  }
  if (plant.plantPortrait) {
    badges.push(
      `<span class="badge trait-badge trait-pp" title="Plant portrait in book">PP</span>`
    );
  }
  return badges.join(' ');
}

/**
 * Renders the invasive/aggressive badge for a plant if applicable.
 * @param {object} plant
 * @returns {string}
 */
function renderInvasiveBadge(plant) {
  if (!plant.invasive) {
    return '<span class="muted">—</span>';
  }
  const severity = getInvasiveSeverity(plant.invasive);
  return `<span class="badge invasive-badge ${severity ? `badge-${severity}` : ''}">${escapeHtml(
    plant.invasive
  )}</span>`;
}

/**
 * Renders a styled CO native badge (with species summary tooltip for `Some spp.`).
 * @param {object} plant
 * @param {boolean} [includePrefix=false]
 * @returns {string}
 */
function renderCoNativeBadge(plant, includePrefix = false) {
  const val = plant.coNative;
  if (!val) {
    return '<span class="muted">—</span>';
  }
  const prefix = includePrefix ? 'CO Native: ' : '';
  if (val === 'Yes') {
    return `<span class="badge native-badge badge-native">${prefix}${escapeHtml(val)}</span>`;
  }
  if (val === 'Some spp.') {
    const titleAttr = plant.nativeSpp ? ` title="CO Native spp.: ${escapeHtml(plant.nativeSpp)}"` : '';
    return `<span class="badge native-badge badge-some-native"${titleAttr}>${prefix}${escapeHtml(val)}</span>`;
  }
  if (includePrefix) {
    return `<span class="badge native-badge">${prefix}${escapeHtml(val)}</span>`;
  }
  return escapeHtml(val);
}

/**
 * Renders table rows and/or cards and manages empty-state visibility.
 */
function renderResults() {
  const tableView = $('table-view');
  const tbody = $('plant-tbody');
  const cardsContainer = $('plant-cards');
  const emptyState = $('empty-state');

  const isEmpty = currentFiltered.length === 0;
  if (emptyState) {
    emptyState.hidden = !isEmpty;
  }

  if (tableView) {
    tableView.hidden = isEmpty || state.view !== 'table';
  }
  if (cardsContainer) {
    cardsContainer.hidden = isEmpty || state.view !== 'cards';
  }

  if (isEmpty) {
    if (tbody) tbody.innerHTML = '';
    if (cardsContainer) cardsContainer.innerHTML = '';
    return;
  }

  if (state.view === 'table' && tbody) {
    tbody.innerHTML = currentFiltered
      .map((plant) => {
        const severity = getInvasiveSeverity(plant.invasive);
        const rowClass = [
          'plant-row',
          severity ? `row-${severity}` : '',
          savedIds.has(plant.id) ? 'is-saved' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return `
          <tr
            class="${rowClass}"
            data-plant-id="${escapeHtml(plant.id)}"
            ${severity ? `data-severity="${severity}"` : ''}
            tabindex="0"
          >
            <td class="col-botanical">
              <div class="table-plant-cell">
                <img class="table-thumb" src="${escapeHtml(mediaUrl(plant.thumb || plant.photo))}" alt="" loading="lazy">
                <div class="table-plant-text">
                  <span class="botanical-name">${formatBotanicalHtml(plant.botanical)}</span>
                  ${plant.isGenusOnly ? '<span class="badge genus-badge">Genus</span>' : ''}
                </div>
              </div>
            </td>
            <td class="col-common">${escapeHtml(plant.common || '—')}</td>
            <td class="col-category">${escapeHtml(plant.category || '—')}</td>
            <td class="col-size">${escapeHtml(plant.matureHeight)} × ${escapeHtml(plant.matureWidth)}</td>
            <td class="col-native">${renderCoNativeBadge(plant, false)}</td>
            <td class="col-traits"><div class="traits-wrap">${renderTraitBadges(plant) || '<span class="muted">—</span>'}</div></td>
            <td class="col-winter">${escapeHtml(plant.winterInterest || '—')}</td>
            <td class="col-invasive">${renderInvasiveBadge(plant)}</td>
            <td class="col-source"${plant.source ? ` title="${escapeHtml(plant.source)}"` : ''}>${
              plant.source ? escapeHtml(formatSourceShort(plant.source)) : '—'
            }</td>
            <td class="col-save">${renderSaveButton(plant)}</td>
          </tr>`;
      })
      .join('');
  }

  if (state.view === 'cards' && cardsContainer) {
    cardsContainer.innerHTML = currentFiltered
      .map((plant) => {
        const severity = getInvasiveSeverity(plant.invasive);
        const notesPreview = plant.statusNotes || plant.bookNotes || '';
        const cardClass = [
          'plant-card',
          severity ? `row-${severity}` : '',
          savedIds.has(plant.id) ? 'is-saved' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return `
          <article
            class="${cardClass}"
            data-plant-id="${escapeHtml(plant.id)}"
            ${severity ? `data-severity="${severity}"` : ''}
            tabindex="0"
          >
            <div class="card-media">
              <img src="${escapeHtml(mediaUrl(plant.thumb || plant.photo))}" alt="${escapeHtml(plant.botanical)}" loading="lazy">
            </div>
            <div class="card-body">
              <div class="card-header">
                <div>
                  <h3 class="card-botanical">${formatBotanicalHtml(plant.botanical)}</h3>
                  <p class="card-common">${escapeHtml(plant.common || 'No common name listed')}</p>
                </div>
                ${renderSaveButton(plant)}
              </div>
              <div class="card-size">H: ${escapeHtml(plant.matureHeight)} · W: ${escapeHtml(plant.matureWidth)}</div>
              <div class="card-meta">
                <span class="badge category-badge">${escapeHtml(plant.category || '')}</span>
                ${plant.coNative ? renderCoNativeBadge(plant, true) : ''}
                ${plant.winterInterest ? `<span class="badge winter-badge">${escapeHtml(plant.winterInterest)}</span>` : ''}
                ${
                  plant.source
                    ? `<span class="badge source-badge" title="${escapeHtml(plant.source)}">${escapeHtml(
                        formatSourceShort(plant.source)
                      )}</span>`
                    : ''
                }
              </div>
              <div class="card-traits">
                ${renderTraitBadges(plant)}
                ${plant.invasive ? renderInvasiveBadge(plant) : ''}
              </div>
              ${
                plant.nativeSpp || plant.nonNativeSpp
                  ? `<div class="card-native-split">
                      ${
                        plant.nativeSpp
                          ? `<div class="native-split-row"><span class="native-split-label is-native">CO Native</span> <span class="native-split-spp">${escapeHtml(plant.nativeSpp)}</span></div>`
                          : ''
                      }
                      ${
                        plant.nonNativeSpp
                          ? `<div class="native-split-row"><span class="native-split-label is-nonnative">Non-native</span> <span class="native-split-spp">${escapeHtml(plant.nonNativeSpp)}</span></div>`
                          : ''
                      }
                    </div>`
                  : ''
              }
              ${notesPreview ? `<p class="card-notes">${escapeHtml(notesPreview)}</p>` : ''}
            </div>
          </article>`;
      })
      .join('');
  }
}

/**
 * Checks if two Sets contain the exact same items.
 * @param {Set<string>} set
 * @param {Array<string>} arr
 * @returns {boolean}
 */
function setsEqual(set, arr) {
  if (!(set instanceof Set) || set.size !== arr.length) {
    return false;
  }
  return arr.every((v) => set.has(v));
}

/**
 * Checks whether the current filter state matches a named preset.
 * @param {object} preset
 * @returns {boolean}
 */
function isPresetActive(preset) {
  const facetKeys = [
    ['categories', preset.categories || []],
    ['sizes', preset.sizes || []],
    ['widths', preset.widths || []],
    ['coNative', preset.coNative || []],
    ['traits', preset.traits || []],
    ['winter', preset.winter || []],
    ['invasive', preset.invasive || []],
    ['sources', preset.sources || []],
  ];
  return (
    !state.search.trim() &&
    !state.savedOnly &&
    state.hideNoxious === Boolean(preset.hideNoxious) &&
    facetKeys.every(([key, vals]) => setsEqual(state[key], vals))
  );
}

/**
 * Updates `aria-pressed` on preset bar buttons.
 */
function updatePresetButtons() {
  for (const btn of document.querySelectorAll('#preset-bar [data-preset]')) {
    const preset = PRESETS[btn.dataset.preset];
    btn.setAttribute('aria-pressed', String(Boolean(preset && isPresetActive(preset))));
  }
}

/**
 * Applies (or toggles off) a named preset while preserving sort & view.
 * @param {string} presetId
 */
function applyPreset(presetId) {
  const preset = PRESETS[presetId];
  if (!preset) {
    return;
  }
  if (isPresetActive(preset)) {
    resetFilters();
    return;
  }
  const { view, sort } = state;
  state = createDefaultState();
  state.view = view;
  state.sort = sort;
  state.hideNoxious = Boolean(preset.hideNoxious);
  for (const [key, val] of Object.entries(preset)) {
    if (key !== 'hideNoxious' && state[key] instanceof Set && Array.isArray(val)) {
      state[key] = new Set(val);
    }
  }
  renderAll();
}

/**
 * Synchronizes current filter/sort/view state into URL query parameters.
 */
function syncUrlState() {
  if (!isHydrated) {
    return;
  }
  const qs = stateToQueryString(state);
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) {
    history.replaceState(null, '', nextUrl);
  }
}

/**
 * Recomputes filtered/sorted plants, facet counts, and re-renders the UI.
 */
function renderAll() {
  const matched = allPlants.filter((p) => matchesPlant(p, state, savedIds));
  currentFiltered = sortPlants(matched, state.sort);
  const counts = computeFacetCounts(allPlants, state, savedIds);

  updateFacetControls(counts);
  updateToolbarAndHeader();
  updatePresetButtons();
  renderActiveChips();
  renderResults();
  syncUrlState();
}

/**
 * Returns the standardized book trait label/value pairs for a plant.
 * @param {object} plant
 * @returns {Array<{label: string, value: string}>}
 */
function getBookTraitsList(plant) {
  return [
    { label: 'Very dry (D)', value: plant.veryDry || 'No' },
    { label: 'Ground cover (GC)', value: plant.groundCover || 'No' },
    { label: 'Biennial (B)', value: plant.biennial || 'No' },
    { label: 'Plant portrait (PP)', value: plant.plantPortrait ? 'Yes' : 'No' },
    { label: 'Genus-only entry', value: plant.isGenusOnly ? 'Yes' : 'No' },
  ];
}

/**
 * Returns escaped HTML for a gallery item's credit line (source, attribution, link).
 * @param {{source?: string, attribution?: string, sourceUrl?: string}} item
 * @returns {string}
 */
function galleryCreditHtml(item) {
  if (!item || !item.source) {
    return '';
  }
  const text = `Source: ${item.source}${item.attribution ? ` · ${item.attribution}` : ''}`;
  if (item.sourceUrl && /^https:\/\//.test(item.sourceUrl)) {
    return `<a href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;
  }
  return escapeHtml(text);
}

/**
 * Returns the normalized gallery array for a plant.
 * @param {object} plant
 * @returns {Array<{path: string, source?: string}>}
 */
function getPlantGallery(plant) {
  if (Array.isArray(plant.gallery) && plant.gallery.length > 0) {
    return plant.gallery;
  }
  return plant.photo ? [{ path: plant.photo, source: '' }] : [];
}

/**
 * Returns whether the fullscreen gallery lightbox is currently open.
 * @returns {boolean}
 */
function isLightboxOpen() {
  const lightbox = $('gallery-lightbox');
  return Boolean(lightbox && !lightbox.hidden);
}

/**
 * Updates the fullscreen lightbox image, title, caption, and nav state.
 * @param {object} plant
 */
function updateLightboxDisplay(plant) {
  const lightbox = $('gallery-lightbox');
  if (!lightbox) {
    return;
  }
  const gallery = getPlantGallery(plant);
  if (gallery.length === 0) {
    return;
  }
  activeGalleryIndex = Math.max(0, Math.min(activeGalleryIndex, gallery.length - 1));
  const activeItem = gallery[activeGalleryIndex];

  const img = $('lightbox-img');
  if (img) {
    img.src = mediaUrl(activeItem.path);
    img.alt = `${plant.botanical} — photo ${activeGalleryIndex + 1} of ${gallery.length}`;
  }

  const titleEl = $('lightbox-title');
  if (titleEl) {
    titleEl.innerHTML = formatBotanicalHtml(plant.botanical);
  }

  const metaEl = $('lightbox-meta');
  if (metaEl) {
    const credit = galleryCreditHtml(activeItem);
    metaEl.innerHTML = `Photo ${activeGalleryIndex + 1} of ${gallery.length}${
      credit ? ` · ${credit}` : ''
    }`;
  }

  const prevBtn = $('lightbox-prev');
  const nextBtn = $('lightbox-next');
  const disableNav = gallery.length <= 1;
  if (prevBtn) prevBtn.disabled = disableNav;
  if (nextBtn) nextBtn.disabled = disableNav;
}

/**
 * Synchronizes `aria-sort` attributes on sortable table column headers with `state.sort`.
 */
function updateTableSortHeaders() {
  const active = TABLE_SORT_COLUMN_MAP[state.sort] || null;
  for (const btn of document.querySelectorAll('#plant-table thead .th-sort-btn')) {
    const th = btn.closest('th');
    if (!th) {
      continue;
    }
    if (active && btn.dataset.sortCol === active.col) {
      th.setAttribute('aria-sort', active.dir);
    } else {
      th.setAttribute('aria-sort', 'none');
    }
  }
}

/**
 * Returns focusable elements within `container` that are currently visible and enabled.
 * @param {HTMLElement} container
 * @returns {Array<HTMLElement>}
 */
function getFocusableElements(container) {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return [...container.querySelectorAll(selector)].filter(
    (el) => !el.hidden && el.offsetParent !== null
  );
}

/**
 * Opens a modal/dialog with focus tracking and body scroll lock.
 * @param {HTMLElement} modalEl
 * @param {HTMLElement|null} initialFocusEl
 */
function openAccessibleModal(modalEl, initialFocusEl) {
  if (!modalEl) {
    return;
  }
  if (!activeModalEl) {
    lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  activeModalEl = modalEl;
  modalEl.hidden = false;
  modalEl.classList.add('open', 'is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');

  if (initialFocusEl && !initialFocusEl.disabled) {
    initialFocusEl.focus();
  } else {
    const focusables = getFocusableElements(modalEl);
    if (focusables.length > 0) {
      focusables[0].focus();
    }
  }
}

/**
 * Closes an accessible modal/dialog and restores focus to the opener.
 * @param {HTMLElement} modalEl
 */
function closeAccessibleModal(modalEl) {
  if (!modalEl || modalEl.hidden) {
    return;
  }
  modalEl.hidden = true;
  modalEl.classList.remove('open', 'is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  if (activeModalEl === modalEl) {
    activeModalEl = null;
  }
  document.body.classList.remove('modal-open');
  if (lastFocusedBeforeModal && lastFocusedBeforeModal.isConnected) {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}

/**
 * Opens the fullscreen gallery lightbox for the active species plant.
 * @param {number} [index]
 */
function openLightbox(index) {
  if (activeSpeciesPlantId === null) {
    return;
  }
  const plant = plantById.get(String(activeSpeciesPlantId));
  if (!plant) {
    return;
  }
  const gallery = getPlantGallery(plant);
  if (gallery.length === 0) {
    return;
  }
  if (typeof index === 'number' && Number.isInteger(index)) {
    activeGalleryIndex = Math.max(0, Math.min(index, gallery.length - 1));
    updateGalleryDisplay(plant);
  }

  const lightbox = $('gallery-lightbox');
  if (!lightbox) {
    return;
  }
  updateLightboxDisplay(plant);
  openAccessibleModal(lightbox, $('lightbox-close'));
}

/**
 * Closes the fullscreen gallery lightbox.
 */
function closeLightbox() {
  closeAccessibleModal($('gallery-lightbox'));
}

/**
 * Updates the active gallery stage image, metadata bar, and thumbnail highlight.
 * @param {object} plant
 */
function updateGalleryDisplay(plant) {
  const container = $('species-page-content');
  if (!container) {
    return;
  }
  const gallery = getPlantGallery(plant);
  if (gallery.length === 0) {
    return;
  }
  activeGalleryIndex = Math.max(0, Math.min(activeGalleryIndex, gallery.length - 1));
  const activeItem = gallery[activeGalleryIndex];

  const stageImg = container.querySelector('.gallery-stage img');
  if (stageImg && stageImg.getAttribute('src') !== mediaUrl(activeItem.path)) {
    stageImg.classList.add('is-transitioning');
    stageImg.src = mediaUrl(activeItem.path);
    stageImg.alt = `${plant.botanical} — photo ${activeGalleryIndex + 1} of ${gallery.length}`;
    requestAnimationFrame(() => {
      stageImg.classList.remove('is-transitioning');
    });
  }

  const counterEl = container.querySelector('.gallery-counter');
  if (counterEl) {
    counterEl.textContent = `${activeGalleryIndex + 1} / ${gallery.length}`;
  }

  const creditEl = container.querySelector('.gallery-credit');
  if (creditEl) {
    creditEl.innerHTML = galleryCreditHtml(activeItem);
  }

  const thumbs = container.querySelectorAll('.gallery-thumb');
  for (const thumb of thumbs) {
    const idx = Number(thumb.dataset.galleryIndex);
    thumb.classList.toggle('is-active', idx === activeGalleryIndex);
  }

  if (isLightboxOpen()) {
    updateLightboxDisplay(plant);
  }
}

/**
 * Renders the `.species-gallery` markup for either Stage View or 4-Photo Grid mode.
 * @param {object} plant
 * @returns {string}
 */
function renderSpeciesGallery(plant) {
  const gallery = getPlantGallery(plant);
  activeGalleryIndex = Math.max(0, Math.min(activeGalleryIndex, Math.max(0, gallery.length - 1)));
  const activeItem = gallery[activeGalleryIndex] || { path: plant.photo || '', source: '' };
  const isGrid = activeGalleryMode === 'grid';

  return `
    <div class="species-gallery">
      <div class="gallery-header">
        <div class="gallery-mode-toggle" role="group" aria-label="Gallery view mode">
          <button
            type="button"
            class="btn btn-secondary"
            data-action="gallery-mode"
            data-mode="stage"
            aria-pressed="${!isGrid}"
          >Stage View</button>
          <button
            type="button"
            class="btn btn-secondary"
            data-action="gallery-mode"
            data-mode="grid"
            aria-pressed="${isGrid}"
          >4-Photo Grid</button>
        </div>
        <button
          type="button"
          class="btn btn-secondary gallery-expand-btn"
          data-action="open-lightbox"
          ${gallery.length === 0 ? 'disabled' : ''}
        >Expand</button>
      </div>

      ${
        gallery.length === 0
          ? '<div class="gallery-empty">No photos available</div>'
          : isGrid
            ? `<div class="gallery-grid-2x2">
                ${gallery
                  .map(
                    (item, idx) => `
                    <button
                      type="button"
                      class="gallery-grid-item"
                      data-action="open-lightbox"
                      data-gallery-index="${idx}"
                      aria-label="Open photo ${idx + 1} of ${gallery.length} in fullscreen"
                    >
                      <img src="${escapeHtml(mediaUrl(item.path))}" alt="${escapeHtml(plant.botanical)} — photo ${idx + 1}" loading="lazy">
                      <span class="gallery-grid-badge">${idx + 1} / ${gallery.length}${
                        item.source ? ` · ${escapeHtml(item.source)}` : ''
                      }</span>
                    </button>`
                  )
                  .join('')}
              </div>`
            : `<div class="gallery-stage">
                <button
                  type="button"
                  class="gallery-stage-trigger"
                  data-action="open-lightbox"
                  aria-label="Open photo in fullscreen lightbox"
                >
                  ${
                    activeItem.path
                      ? `<img src="${escapeHtml(mediaUrl(activeItem.path))}" alt="${escapeHtml(plant.botanical)} — photo ${activeGalleryIndex + 1} of ${gallery.length}">`
                      : ''
                  }
                </button>
                <button
                  type="button"
                  class="gallery-nav gallery-prev"
                  data-action="gallery-prev"
                  aria-label="Previous photo"
                  ${gallery.length <= 1 ? 'disabled' : ''}
                >‹</button>
                <button
                  type="button"
                  class="gallery-nav gallery-next"
                  data-action="gallery-next"
                  aria-label="Next photo"
                  ${gallery.length <= 1 ? 'disabled' : ''}
                >›</button>
              </div>
              <div class="gallery-meta-bar">
                <span class="gallery-counter">${activeGalleryIndex + 1} / ${gallery.length}</span>
                <span class="gallery-credit">${galleryCreditHtml(activeItem)}</span>
              </div>
              <div class="gallery-thumbs">
                ${gallery
                  .map(
                    (item, idx) => `
                    <button
                      type="button"
                      class="gallery-thumb ${idx === activeGalleryIndex ? 'is-active' : ''}"
                      data-action="gallery-select"
                      data-gallery-index="${idx}"
                      aria-label="View photo ${idx + 1}"
                    >
                      <img src="${escapeHtml(mediaUrl(item.path))}" alt="" loading="lazy">
                    </button>`
                  )
                  .join('')}
              </div>`
      }
    </div>`;
}

/**
 * Cycles the active gallery photo by `delta` (+1 or -1).
 * @param {number} delta
 */
function stepGallery(delta) {
  if (activeSpeciesPlantId === null) {
    return;
  }
  const plant = plantById.get(String(activeSpeciesPlantId));
  if (!plant) {
    return;
  }
  const gallery = getPlantGallery(plant);
  if (gallery.length <= 1) {
    return;
  }
  activeGalleryIndex = (activeGalleryIndex + delta + gallery.length) % gallery.length;
  updateGalleryDisplay(plant);
}

/**
 * Cycles to the previous or next plant in `currentFiltered`.
 * @param {number} delta
 */
function stepSpeciesPlant(delta) {
  if (activeSpeciesPlantId === null || currentFiltered.length <= 1) {
    return;
  }
  const idx = currentFiltered.findIndex((p) => String(p.id) === String(activeSpeciesPlantId));
  if (idx === -1) {
    return;
  }
  const target = currentFiltered[(idx + delta + currentFiltered.length) % currentFiltered.length];
  if (target) {
    openSpeciesPage(target.id);
  }
}

/**
 * Renders the full-page species detail view into `#species-page-content`.
 * @param {object} plant
 */
function renderSpeciesPage(plant) {
  const container = $('species-page-content');
  if (!container) {
    return;
  }

  const isSaved = savedIds.has(plant.id);
  const severity = getInvasiveSeverity(plant.invasive);
  const related = getRelatedInGenus(allPlants, plant);
  const bookTraits = getBookTraitsList(plant);
  const currentIdx = currentFiltered.findIndex((p) => String(p.id) === String(plant.id));
  const canCycle = currentFiltered.length > 1 && currentIdx !== -1;

  container.innerHTML = `
    <div class="species-topbar">
      <button type="button" class="btn btn-secondary species-back-btn" data-action="back-to-index">
        ← Back to Plant Index
      </button>
      <div class="species-topbar-actions">
        <div class="species-pager">
          <button
            type="button"
            class="btn btn-secondary"
            data-action="prev-plant"
            ${canCycle ? '' : 'disabled'}
          >Previous</button>
          <button
            type="button"
            class="btn btn-secondary"
            data-action="next-plant"
            ${canCycle ? '' : 'disabled'}
          >Next</button>
        </div>
        <button
          type="button"
          class="btn species-save-btn ${isSaved ? 'btn-primary is-saved' : 'btn-secondary'}"
          data-action="toggle-save"
          data-plant-id="${escapeHtml(plant.id)}"
          aria-pressed="${isSaved}"
        >${escapeHtml(speciesSaveLabel(isSaved, activeListName()))}</button>
      </div>
    </div>

    <div class="species-hero-grid">
      ${renderSpeciesGallery(plant)}

      <div class="species-summary">
        <h2 id="species-page-title" class="species-botanical" tabindex="-1">${formatBotanicalHtml(plant.botanical)}</h2>
        <p class="species-common">${escapeHtml(plant.common || 'No common name listed')}</p>
        <div class="species-badges">
          <span class="badge category-badge">${escapeHtml(plant.category || 'Uncategorized')}</span>
          ${plant.source ? `<span class="badge source-badge">Source: ${escapeHtml(plant.source)}</span>` : ''}
          ${plant.isGenusOnly ? '<span class="badge genus-badge">Genus-only entry</span>' : ''}
        </div>
        <p id="species-lists-note" class="species-lists-note">${speciesListsNoteHtml(plant)}</p>

        <div class="size-cards">
          <div class="size-card">
            <span class="size-card-label">Mature Height</span>
            <strong class="size-card-value">${escapeHtml(plant.matureHeight || '—')}</strong>
          </div>
          <div class="size-card">
            <span class="size-card-label">Mature Width</span>
            <strong class="size-card-value">${escapeHtml(plant.matureWidth || '—')}</strong>
          </div>
        </div>
        ${plant.sizeNote ? `<p class="size-note">${escapeHtml(plant.sizeNote)}</p>` : ''}

        ${
          plant.invasive
            ? `<div class="species-warning ${severity ? `badge-${severity}` : ''}" role="note">
                <strong>Invasive / Aggressive Status:</strong> ${escapeHtml(plant.invasive)}
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="species-sections">
      <section class="species-section">
        <h3>Book Traits</h3>
        <dl class="detail-grid">
          ${bookTraits
            .map(
              (item) => `
              <div class="detail-item">
                <dt>${escapeHtml(item.label)}</dt>
                <dd>${escapeHtml(item.value)}</dd>
              </div>`
            )
            .join('')}
        </dl>
      </section>

      <section class="species-section">
        <h3>Ecological Profile</h3>
        <dl class="detail-grid">
          <div class="detail-item">
            <dt>CO native</dt>
            <dd>${escapeHtml(plant.coNative || '—')}</dd>
          </div>
          <div class="detail-item">
            <dt>Evergreen / winter interest</dt>
            <dd>${escapeHtml(plant.winterInterest || 'None listed')}</dd>
          </div>
        </dl>
        ${
          plant.nativeSpp || plant.nonNativeSpp
            ? `<div class="native-split-box">
                ${
                  plant.nativeSpp
                    ? `<div class="native-split-row"><span class="native-split-label is-native">Colorado-native spp.</span> <span class="native-split-spp">${escapeHtml(plant.nativeSpp)}</span></div>`
                    : ''
                }
                ${
                  plant.nonNativeSpp
                    ? `<div class="native-split-row"><span class="native-split-label is-nonnative">Non-native / garden spp.</span> <span class="native-split-spp">${escapeHtml(plant.nonNativeSpp)}</span></div>`
                    : ''
                }
              </div>`
            : ''
        }
      </section>

      ${
        plant.statusNotes || plant.bookNotes
          ? `<section class="species-section species-section-full">
              <h3>Notes</h3>
              ${
                plant.statusNotes
                  ? `<div class="detail-note"><strong>Status notes:</strong> ${escapeHtml(plant.statusNotes)}</div>`
                  : ''
              }
              ${
                plant.bookNotes
                  ? `<div class="detail-note"><strong>Book notes:</strong> ${escapeHtml(plant.bookNotes)}</div>`
                  : ''
              }
            </section>`
          : ''
      }

      ${
        related.length > 0
          ? `<section class="species-section species-section-full">
              <h3>Other Entries in <i>${escapeHtml(plant.genus)}</i> (${related.length})</h3>
              <div class="related-grid">
                ${related
                  .map(
                    (rel) => `
                    <button
                      type="button"
                      class="related-card"
                      data-related-id="${escapeHtml(rel.id)}"
                    >
                      <img class="related-thumb" src="${escapeHtml(mediaUrl(rel.thumb || rel.photo))}" alt="" loading="lazy">
                      <div class="related-card-text">
                        <span class="related-botanical">${formatBotanicalHtml(rel.botanical)}</span>
                        ${rel.common ? `<span class="related-common">${escapeHtml(rel.common)}</span>` : ''}
                        <span class="badge category-badge">${escapeHtml(rel.category || '')}</span>
                      </div>
                    </button>`
                  )
                  .join('')}
              </div>
            </section>`
          : ''
      }

      ${renderExternalReferencesSection(plant)}
    </div>
  `;
}

/**
 * Renders external botanical/regional reference links for a plant on the Species Page.
 * @param {object} plant
 * @returns {string}
 */
function renderExternalReferencesSection(plant) {
  const term = getReferenceSearchTerm(plant.botanical);
  if (!term) {
    return '';
  }
  const encoded = encodeURIComponent(term);
  const links = [
    {
      label: 'iNaturalist (Colorado)',
      url: `https://www.inaturalist.org/observations?place_id=34&taxon_name=${encoded}`,
    },
    {
      label: 'Plant Select',
      url: `https://plantselect.org/?s=${encoded}`,
    },
    {
      label: 'CSU Extension',
      url: `https://extension.colostate.edu/?s=${encoded}`,
    },
    {
      label: 'Wikipedia',
      url: `https://en.wikipedia.org/w/index.php?search=${encoded}`,
    },
  ];
  return `
    <section class="species-section species-section-full">
      <h3>External References (${escapeHtml(term)})</h3>
      <div class="reference-links">
        ${links
          .map(
            (item) => `
            <a
              class="reference-link"
              href="${escapeHtml(item.url)}"
              target="_blank"
              rel="noopener noreferrer"
            >${escapeHtml(item.label)} ↗</a>`
          )
          .join('')}
      </div>
    </section>`;
}

/**
 * Opens the full-page species view for `rawId`.
 * @param {string|number} rawId
 * @param {boolean} [updateHash=true]
 */
function openSpeciesPage(rawId, updateHash = true) {
  const plant = resolvePlant(rawId);
  if (!plant) {
    return;
  }

  const speciesPage = $('species-page');
  const appLayout = document.querySelector('.app-layout');
  if (!speciesPage) {
    return;
  }

  if (activeSpeciesPlantId === null) {
    savedIndexScrollY = window.scrollY;
    lastFocusedBeforeSpecies =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  activeSpeciesPlantId = plant.id;
  activeGalleryIndex = 0;

  if (appLayout) {
    appLayout.hidden = true;
  }
  speciesPage.hidden = false;
  renderSpeciesPage(plant);
  document.title = `${plant.botanical} — ${SITE_TITLE}`;

  if (updateHash) {
    const targetHash = `#/plant/${encodeURIComponent(String(plant.id))}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }

  window.scrollTo(0, 0);
  const titleEl = $('species-page-title');
  if (titleEl) {
    titleEl.focus({ preventScroll: true });
  }
}

/**
 * Closes the full-page species view and returns to the Plant Index.
 * @param {boolean} [updateHash=true]
 */
function closeSpeciesPage(updateHash = true) {
  closeLightbox();
  const speciesPage = $('species-page');
  const appLayout = document.querySelector('.app-layout');

  activeSpeciesPlantId = null;
  if (speciesPage) {
    speciesPage.hidden = true;
  }
  if (appLayout) {
    appLayout.hidden = false;
  }
  document.title = SITE_TITLE;

  if (updateHash && window.location.hash.startsWith('#/plant/')) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }

  window.scrollTo(0, savedIndexScrollY);
  if (lastFocusedBeforeSpecies && lastFocusedBeforeSpecies.isConnected) {
    lastFocusedBeforeSpecies.focus({ preventScroll: true });
  }
  lastFocusedBeforeSpecies = null;
}

/**
 * Synchronizes the species page view with `window.location.hash`.
 */
function handleHashChange() {
  if (isLightboxOpen()) {
    closeLightbox();
  }
  const match = window.location.hash.match(/^#\/plant\/(.+)$/);
  if (match) {
    let id = null;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      id = null;
    }
    const plant = resolvePlant(id);
    if (plant) {
      const canonicalHash = `#/plant/${encodeURIComponent(String(plant.id))}`;
      if (id !== String(plant.id) && window.location.hash !== canonicalHash) {
        history.replaceState(null, '', `${window.location.pathname}${window.location.search}${canonicalHash}`);
      }
      openSpeciesPage(plant.id, false);
      return;
    }
  }
  if (activeSpeciesPlantId !== null) {
    closeSpeciesPage(false);
  }
}

/**
 * Renders the Key / Legend modal content from `metaData.key`.
 */
function renderKeyModal() {
  const container = $('key-content');
  if (!container) {
    return;
  }

  const items = Array.isArray(metaData.key) ? metaData.key : [];
  container.innerHTML = `
    ${metaData.source ? `<p class="key-source">Source: ${escapeHtml(metaData.source)}</p>` : ''}
    <dl class="key-list">
      ${items
        .map(
          (entry) => `
          <div class="key-entry">
            <dt>${escapeHtml(entry.term)}</dt>
            <dd>${escapeHtml(entry.description)}</dd>
          </div>`
        )
        .join('')}
    </dl>
  `;
}

/**
 * Opens the Key / Legend modal.
 */
function openKeyModal() {
  openAccessibleModal($('key-modal'), $('close-key'));
}

/**
 * Closes the Key / Legend modal.
 */
function closeKeyModal() {
  closeAccessibleModal($('key-modal'));
}

/**
 * Returns whether the modal element with `id` is currently shown.
 * @param {string} id
 * @returns {boolean}
 */
function isModalShown(id) {
  const el = $(id);
  return Boolean(el && !el.hidden);
}

/**
 * Re-renders everything that depends on the active list or list names after a lists change.
 */
function refreshAfterListsChange() {
  renderAll();
  if (activeSpeciesPlantId !== null) {
    updateSaveButtonsInPlace(activeSpeciesPlantId);
  }
}

/**
 * Formats a plant count, e.g. "1 plant" / "3 plants".
 * @param {number} n
 * @returns {string}
 */
function formatPlantCount(n) {
  return `${n} ${n === 1 ? 'plant' : 'plants'}`;
}

/**
 * Returns a CSS selector for a list row in the Garden Lists dialog.
 * @param {string} listId
 * @returns {string}
 */
function listRowSelector(listId) {
  return `[data-list-id="${CSS.escape(listId)}"]`;
}

/**
 * Sets the Garden Lists dialog's polite live-region message.
 * @param {string} message
 */
function announceListsStatus(message) {
  const status = $('lists-status');
  if (status) {
    status.textContent = message;
  }
}

/**
 * Shows a validation error under a text field and focuses it.
 * @param {string} inputId
 * @param {string} errorId
 * @param {string} message
 */
function showFieldError(inputId, errorId, message) {
  const input = $(inputId);
  const error = $(errorId);
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }
}

/**
 * Clears a validation error shown by `showFieldError`.
 * @param {string} inputId
 * @param {string} errorId
 */
function clearFieldError(inputId, errorId) {
  const input = $(inputId);
  const error = $(errorId);
  if (error) {
    error.textContent = '';
    error.hidden = true;
  }
  if (input) {
    input.removeAttribute('aria-invalid');
  }
}

/**
 * Renders one row of the Garden Lists dialog: normal (radio + Rename/Delete),
 * inline rename form, or inline delete confirmation.
 * @param {object} list
 * @param {boolean} isOnlyList
 * @returns {string}
 */
function renderListRow(list, isOnlyList) {
  const isActive = list.id === getActiveList(listsState)?.id;
  const count = formatPlantCount(list.plantIds.length);
  const idAttr = escapeHtml(list.id);
  const nameHtml = escapeHtml(list.name);
  const mode = listsModalMode && listsModalMode.listId === list.id ? listsModalMode.type : null;

  if (mode === 'rename') {
    return `
      <li class="list-row is-editing" data-list-id="${idAttr}">
        <form class="list-rename-form" data-list-form="rename" novalidate>
          <label class="visually-hidden" for="rename-list-input">New name for ${nameHtml}</label>
          <input
            id="rename-list-input"
            class="list-name-input"
            type="text"
            value="${nameHtml}"
            maxlength="${MAX_LIST_NAME_LENGTH}"
            autocomplete="off"
            aria-describedby="rename-list-error"
          >
          <div class="list-row-actions">
            <button type="submit" class="btn btn-primary btn-small">Save</button>
            <button type="button" class="btn btn-secondary btn-small" data-list-action="cancel">Cancel</button>
          </div>
          <p id="rename-list-error" class="field-error" role="alert" hidden></p>
        </form>
      </li>`;
  }

  if (mode === 'delete') {
    return `
      <li class="list-row is-confirming" data-list-id="${idAttr}">
        <div class="list-delete-confirm" role="group" aria-labelledby="delete-list-message">
          <p id="delete-list-message" class="list-delete-message">
            Delete “${nameHtml}” (${count})? This can’t be undone.
          </p>
          <div class="list-row-actions">
            <button type="button" class="btn btn-danger btn-small" data-list-action="confirm-delete">Delete list</button>
            <button type="button" class="btn btn-secondary btn-small" data-list-action="cancel">Cancel</button>
          </div>
        </div>
      </li>`;
  }

  return `
    <li class="list-row${isActive ? ' is-active' : ''}" data-list-id="${idAttr}">
      <label class="list-row-choice">
        <input type="radio" name="active-list-choice" value="${idAttr}" ${isActive ? 'checked' : ''}>
        <span class="list-row-text">
          <span class="list-row-name">${nameHtml}</span>
          <span class="list-row-count">${count}</span>
          <span class="list-row-badge" ${isActive ? '' : 'hidden'}>Active</span>
        </span>
      </label>
      <div class="list-row-actions">
        <button
          type="button"
          class="btn btn-secondary btn-small"
          data-list-action="rename"
          aria-label="Rename ${nameHtml}"
        >Rename</button>
        <button
          type="button"
          class="btn btn-secondary btn-small"
          data-list-action="delete"
          aria-label="Delete ${nameHtml}"
          ${isOnlyList ? 'disabled title="You need at least one list"' : ''}
        >Delete</button>
      </div>
    </li>`;
}

/**
 * Re-renders the Garden Lists dialog rows and optionally moves focus inside the dialog.
 * @param {string|null} [focusSelector=null] Selector (within `#lists-modal`) of the element to focus.
 */
function renderListsManager(focusSelector = null) {
  const container = $('lists-manager');
  if (!container) {
    return;
  }
  if (listsModalMode && !getList(listsState, listsModalMode.listId)) {
    listsModalMode = null;
  }
  const isOnlyList = listsState.lists.length <= 1;
  container.innerHTML = listsState.lists.map((list) => renderListRow(list, isOnlyList)).join('');

  const warning = $('lists-storage-warning');
  if (warning) {
    warning.hidden = listsStorageWritable;
  }

  if (focusSelector) {
    const target = $('lists-modal')?.querySelector(focusSelector);
    if (target instanceof HTMLElement) {
      target.focus();
      if (target instanceof HTMLInputElement && target.type === 'text') {
        target.select();
      }
    }
  }
}

/**
 * Opens the Garden Lists dialog with focus on the active list's radio button.
 */
function openListsModal() {
  const modal = $('lists-modal');
  if (!modal || !listsLoaded) {
    return;
  }
  listsModalMode = null;
  announceListsStatus('');
  clearFieldError('new-list-name', 'new-list-error');
  renderListsManager();
  openAccessibleModal(modal, modal.querySelector('input[name="active-list-choice"]:checked'));
}

/**
 * Closes the Garden Lists dialog, discarding any in-progress rename or delete confirmation.
 */
function closeListsModal() {
  listsModalMode = null;
  closeAccessibleModal($('lists-modal'));
}

/**
 * Enters rename/delete-confirm mode for a row and focuses its first control.
 * @param {{type: 'rename'|'delete', listId: string}} mode
 */
function setListsModalMode(mode) {
  listsModalMode = mode;
  renderListsManager(
    mode.type === 'rename'
      ? '#rename-list-input'
      : `${listRowSelector(mode.listId)} [data-list-action="cancel"]`
  );
}

/**
 * Leaves rename/delete-confirm mode, returning focus to the button that started it.
 */
function cancelListsModalMode() {
  const previous = listsModalMode;
  listsModalMode = null;
  renderListsManager(
    previous ? `${listRowSelector(previous.listId)} [data-list-action="${previous.type}"]` : null
  );
}

/**
 * Handles Rename / Delete / Cancel / confirm-delete clicks in the Garden Lists dialog.
 * @param {MouseEvent} e
 */
function handleListsManagerClick(e) {
  const btn = e.target.closest('[data-list-action]');
  const listId = btn?.closest('[data-list-id]')?.dataset.listId;
  if (!btn || !listId) {
    return;
  }
  const { listAction } = btn.dataset;
  if (!getList(listsState, listId)) {
    // Row is stale (list deleted in another tab): redraw and keep focus in the dialog.
    listsModalMode = null;
    renderListsManager('input[name="active-list-choice"]:checked');
    return;
  }
  if (listAction === 'rename' || listAction === 'delete') {
    setListsModalMode({ type: listAction, listId });
    return;
  }
  if (listAction === 'cancel') {
    cancelListsModalMode();
    return;
  }
  if (listAction === 'confirm-delete') {
    const list = getList(listsState, listId);
    listsModalMode = null;
    if (list && commitLists(deleteList(listsState, listId))) {
      announceListsStatus(`Deleted “${list.name}”. “${activeListName()}” is the active list.`);
      refreshAfterListsChange();
    }
    renderListsManager('input[name="active-list-choice"]:checked');
  }
}

/**
 * Switches the active list when a radio button in the Garden Lists dialog changes.
 * Updates rows in place so keyboard focus stays on the radio group.
 * @param {Event} e
 */
function handleListsManagerChange(e) {
  const target = e.target;
  if (!(target instanceof HTMLInputElement) || target.name !== 'active-list-choice') {
    return;
  }
  if (!commitLists(setActiveList(listsState, target.value))) {
    return;
  }
  const activeId = getActiveList(listsState)?.id;
  for (const row of document.querySelectorAll('#lists-manager [data-list-id]')) {
    const isActive = row.dataset.listId === activeId;
    row.classList.toggle('is-active', isActive);
    const badge = row.querySelector('.list-row-badge');
    if (badge) {
      badge.hidden = !isActive;
    }
  }
  announceListsStatus(`“${activeListName()}” is now the active list.`);
  refreshAfterListsChange();
}

/**
 * Validates and applies an inline rename in the Garden Lists dialog.
 * @param {SubmitEvent} e
 */
function handleListsManagerSubmit(e) {
  const form = e.target.closest('[data-list-form="rename"]');
  if (!form) {
    return;
  }
  e.preventDefault();
  const listId = form.closest('[data-list-id]')?.dataset.listId;
  const input = $('rename-list-input');
  if (!listId || !input) {
    return;
  }
  const check = validateListName(listsState, input.value, listId);
  if (!check.ok) {
    showFieldError('rename-list-input', 'rename-list-error', check.error);
    return;
  }
  listsModalMode = null;
  if (commitLists(renameList(listsState, listId, check.name))) {
    announceListsStatus(`Renamed to “${check.name}”.`);
    refreshAfterListsChange();
  }
  renderListsManager(`${listRowSelector(listId)} [data-list-action="rename"]`);
}

/**
 * Validates and creates a new list (which becomes active) from the Garden Lists dialog form.
 * @param {SubmitEvent} e
 */
function handleNewListSubmit(e) {
  e.preventDefault();
  const input = $('new-list-name');
  if (!input) {
    return;
  }
  const check = validateListName(listsState, input.value);
  if (!check.ok) {
    showFieldError('new-list-name', 'new-list-error', check.error);
    return;
  }
  clearFieldError('new-list-name', 'new-list-error');
  listsModalMode = null;
  commitLists(createList(listsState, check.name));
  input.value = '';
  announceListsStatus(`Created “${check.name}”. It is now the active list.`);
  refreshAfterListsChange();
  renderListsManager();
  input.focus();
}

/**
 * Applies garden-list changes saved by another tab, keeping this tab's active list if it still exists.
 * @param {StorageEvent} e
 */
function handleListsStorageEvent(e) {
  if (!isHydrated || e.key !== LISTS_STORAGE_KEY) {
    return;
  }
  const parsed = parseListsState(e.newValue, resolveStoredPlantId);
  if (!parsed) {
    return;
  }
  const previousActiveId = getActiveList(listsState)?.id;
  listsState = getList(parsed.state, previousActiveId)
    ? setActiveList(parsed.state, previousActiveId)
    : parsed.state;
  syncSavedIds();
  if (listsModalMode && !getList(listsState, listsModalMode.listId)) {
    listsModalMode = null;
  }
  if (isModalShown('lists-modal') && !listsModalMode) {
    const hadFocus = Boolean($('lists-manager')?.contains(document.activeElement));
    renderListsManager(hadFocus ? 'input[name="active-list-choice"]:checked' : null);
  }
  refreshAfterListsChange();
}

/**
 * Resets all active filters while preserving current view mode and sort order.
 */
function resetFilters() {
  const { view, sort } = state;
  state = createDefaultState();
  state.view = view;
  state.sort = sort;
  renderAll();
}

/**
 * Downloads the currently filtered/sorted plants as an RFC-4180 CSV file. When "Saved only"
 * is on, the file is named after the active garden list.
 */
function exportCurrentCsv() {
  const csv = plantsToCsv(currentFiltered);
  // BOM so Excel reads the file as UTF-8 (en dashes, ×).
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = state.savedOnly
    ? `front-range-plant-wiki-${listNameToFileSlug(activeListName())}.csv`
    : 'front-range-plant-wiki-plants.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Copies the currently filtered/sorted plants to the clipboard as a plain-text nursery list.
 * When "Saved only" is on, the text starts with the active garden list's name.
 */
async function copyCurrentList() {
  const btn = $('copy-list-btn');
  const body = plantsToPlainText(currentFiltered);
  if (!body) {
    return;
  }
  const text = state.savedOnly
    ? `${activeListName()} (${formatPlantCount(currentFiltered.length)})\n\n${body}`
    : body;
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(ta);
  }
  if (btn && copied) {
    const original = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => {
      btn.textContent = original;
    }, 1800);
  }
}

/**
 * Handles click delegation on `#plant-tbody` and `#plant-cards`.
 * @param {MouseEvent} e
 */
function handleResultsClick(e) {
  const saveBtn = e.target.closest('[data-action="toggle-save"]');
  if (saveBtn) {
    e.stopPropagation();
    toggleSaved(saveBtn.dataset.plantId);
    return;
  }

  const rowOrCard = e.target.closest('[data-plant-id]');
  if (rowOrCard) {
    openSpeciesPage(rowOrCard.dataset.plantId);
  }
}

/**
 * Handles Enter/Space keyboard activation on focused rows or cards.
 * @param {KeyboardEvent} e
 */
function handleResultsKeydown(e) {
  if (e.key !== 'Enter' && e.key !== ' ') {
    return;
  }
  if (e.target.closest('button')) {
    return;
  }
  const rowOrCard = e.target.closest('[data-plant-id]');
  if (rowOrCard) {
    e.preventDefault();
    openSpeciesPage(rowOrCard.dataset.plantId);
  }
}

/**
 * Wires up all DOM event listeners.
 */
function bindEvents() {
  const searchInput = $('search-input');
  const clearSearch = $('clear-search');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      if (clearSearch) {
        clearSearch.hidden = !searchInput.value;
      }
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        state.search = searchInput.value;
        renderAll();
      }, 120);
    });
  }

  if (clearSearch) {
    clearSearch.addEventListener('click', () => {
      clearTimeout(searchDebounceTimer);
      state.search = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      renderAll();
    });
  }

  const sortSelect = $('sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      state.sort = sortSelect.value;
      renderAll();
    });
  }

  const plantTableHead = document.querySelector('#plant-table thead');
  if (plantTableHead) {
    plantTableHead.addEventListener('click', (e) => {
      const btn = e.target.closest('.th-sort-btn');
      if (!btn) {
        return;
      }
      const col = btn.dataset.sortCol;
      if (col === 'botanical') {
        state.sort = state.sort === 'botanical-asc' ? 'botanical-desc' : 'botanical-asc';
      } else if (col === 'common') {
        state.sort = state.sort === 'common-asc' ? 'common-desc' : 'common-asc';
      } else if (col === 'height') {
        state.sort = state.sort === 'height-asc' ? 'height-desc' : 'height-asc';
      } else if (col) {
        state.sort = col;
      }
      renderAll();
    });
  }

  const viewTableBtn = $('view-table-btn');
  if (viewTableBtn) {
    viewTableBtn.addEventListener('click', () => {
      if (state.view !== 'table') {
        state.view = 'table';
        renderAll();
      }
    });
  }

  const viewCardsBtn = $('view-cards-btn');
  if (viewCardsBtn) {
    viewCardsBtn.addEventListener('click', () => {
      if (state.view !== 'cards') {
        state.view = 'cards';
        renderAll();
      }
    });
  }

  const savedToggle = $('saved-only-toggle');
  if (savedToggle) {
    const evt = savedToggle.tagName === 'INPUT' ? 'change' : 'click';
    savedToggle.addEventListener(evt, () => {
      state.savedOnly =
        savedToggle.tagName === 'INPUT' ? savedToggle.checked : !state.savedOnly;
      renderAll();
    });
  }

  const activeListSelect = $('active-list-select');
  if (activeListSelect) {
    activeListSelect.addEventListener('change', () => {
      if (commitLists(setActiveList(listsState, activeListSelect.value))) {
        refreshAfterListsChange();
      }
    });
  }

  const manageListsBtn = $('manage-lists-btn');
  if (manageListsBtn) {
    manageListsBtn.addEventListener('click', openListsModal);
  }

  const listsModal = $('lists-modal');
  if (listsModal) {
    listsModal.addEventListener('click', (e) => {
      if (e.target === listsModal) {
        closeListsModal();
      }
    });
  }

  const closeListsBtn = $('close-lists');
  if (closeListsBtn) {
    closeListsBtn.addEventListener('click', closeListsModal);
  }

  const listsManager = $('lists-manager');
  if (listsManager) {
    listsManager.addEventListener('click', handleListsManagerClick);
    listsManager.addEventListener('change', handleListsManagerChange);
    listsManager.addEventListener('submit', handleListsManagerSubmit);
  }

  const newListForm = $('new-list-form');
  if (newListForm) {
    newListForm.addEventListener('submit', handleNewListSubmit);
  }

  const newListInput = $('new-list-name');
  if (newListInput) {
    newListInput.addEventListener('input', () => clearFieldError('new-list-name', 'new-list-error'));
  }

  window.addEventListener('storage', handleListsStorageEvent);

  const copyListBtn = $('copy-list-btn');
  if (copyListBtn) {
    copyListBtn.addEventListener('click', copyCurrentList);
  }

  const exportBtn = $('export-csv-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportCurrentCsv);
  }

  const presetBar = $('preset-bar');
  if (presetBar) {
    presetBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset]');
      if (btn) {
        applyPreset(btn.dataset.preset);
      }
    });
  }

  const filterForm = $('filter-form');
  if (filterForm) {
    filterForm.addEventListener('submit', (e) => e.preventDefault());
    filterForm.addEventListener('change', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) {
        return;
      }
      if (target.id === 'hide-noxious-toggle') {
        state.hideNoxious = target.checked;
        renderAll();
        return;
      }
      const facet = target.dataset.facet;
      if (facet && state[facet] instanceof Set) {
        if (target.checked) {
          state[facet].add(target.value);
        } else {
          state[facet].delete(target.value);
        }
        renderAll();
      }
    });
  }

  const resetBtn = $('reset-filters');
  if (resetBtn) {
    resetBtn.addEventListener('click', resetFilters);
  }

  const emptyResetBtn = $('empty-reset-btn');
  if (emptyResetBtn) {
    emptyResetBtn.addEventListener('click', resetFilters);
  }

  const toggleFiltersBtn = $('toggle-filters-btn');
  const filterSidebar = $('filter-sidebar');
  if (toggleFiltersBtn && filterSidebar) {
    toggleFiltersBtn.addEventListener('click', () => {
      const isOpen = filterSidebar.classList.toggle('open');
      filterSidebar.classList.toggle('is-open', isOpen);
      toggleFiltersBtn.setAttribute('aria-expanded', String(isOpen));
    });
  }

  const activeChips = $('active-chips');
  if (activeChips) {
    activeChips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-chip-type]');
      if (!btn) {
        return;
      }
      const { chipType, chipValue } = btn.dataset;
      if (chipType === 'search') {
        state.search = '';
      } else if (chipType === 'savedOnly') {
        state.savedOnly = false;
      } else if (chipType === 'hideNoxious') {
        state.hideNoxious = false;
      } else if (state[chipType] instanceof Set) {
        state[chipType].delete(chipValue);
      }
      renderAll();
    });
  }

  const tbody = $('plant-tbody');
  if (tbody) {
    tbody.addEventListener('click', handleResultsClick);
    tbody.addEventListener('keydown', handleResultsKeydown);
  }

  const cards = $('plant-cards');
  if (cards) {
    cards.addEventListener('click', handleResultsClick);
    cards.addEventListener('keydown', handleResultsKeydown);
  }

  const speciesPageContent = $('species-page-content');
  if (speciesPageContent) {
    speciesPageContent.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        const { action } = actionEl.dataset;
        if (action === 'back-to-index') {
          closeSpeciesPage(true);
          return;
        }
        if (action === 'prev-plant') {
          stepSpeciesPlant(-1);
          return;
        }
        if (action === 'next-plant') {
          stepSpeciesPlant(1);
          return;
        }
        if (action === 'toggle-save') {
          toggleSaved(actionEl.dataset.plantId);
          return;
        }
        if (action === 'gallery-prev') {
          stepGallery(-1);
          return;
        }
        if (action === 'gallery-next') {
          stepGallery(1);
          return;
        }
        if (action === 'gallery-select') {
          const idx = Number(actionEl.dataset.galleryIndex);
          const plant = plantById.get(String(activeSpeciesPlantId));
          if (plant && Number.isInteger(idx)) {
            activeGalleryIndex = idx;
            updateGalleryDisplay(plant);
          }
          return;
        }
        if (action === 'gallery-mode') {
          const mode = actionEl.dataset.mode === 'grid' ? 'grid' : 'stage';
          if (activeGalleryMode !== mode) {
            activeGalleryMode = mode;
            const plant = plantById.get(String(activeSpeciesPlantId));
            const galleryEl = speciesPageContent.querySelector('.species-gallery');
            if (plant && galleryEl) {
              galleryEl.outerHTML = renderSpeciesGallery(plant);
            }
          }
          return;
        }
        if (action === 'open-lightbox') {
          const rawIdx = actionEl.dataset.galleryIndex;
          const idx = rawIdx !== undefined ? Number(rawIdx) : undefined;
          openLightbox(idx);
          return;
        }
      }

      const relatedBtn = e.target.closest('[data-related-id]');
      if (relatedBtn) {
        openSpeciesPage(relatedBtn.dataset.relatedId);
      }
    });
  }

  const lightbox = $('gallery-lightbox');
  if (lightbox) {
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) {
        closeLightbox();
      }
    });
  }

  const lightboxClose = $('lightbox-close');
  if (lightboxClose) {
    lightboxClose.addEventListener('click', closeLightbox);
  }

  const lightboxPrev = $('lightbox-prev');
  if (lightboxPrev) {
    lightboxPrev.addEventListener('click', () => stepGallery(-1));
  }

  const lightboxNext = $('lightbox-next');
  if (lightboxNext) {
    lightboxNext.addEventListener('click', () => stepGallery(1));
  }

  window.addEventListener('hashchange', handleHashChange);

  const openKeyBtn = $('open-key-btn');
  if (openKeyBtn) {
    openKeyBtn.addEventListener('click', openKeyModal);
  }

  const closeKeyBtn = $('close-key');
  if (closeKeyBtn) {
    closeKeyBtn.addEventListener('click', closeKeyModal);
  }

  const keyModal = $('key-modal');
  if (keyModal) {
    keyModal.addEventListener('click', (e) => {
      if (e.target === keyModal) {
        closeKeyModal();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    const keyModalOpen = isModalShown('key-modal');
    const listsModalOpen = isModalShown('lists-modal');
    const modalOpen = keyModalOpen || listsModalOpen;

    if (e.key === 'Tab' && activeModalEl && !activeModalEl.hidden) {
      const focusables = getFocusableElements(activeModalEl);
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isLightboxOpen()) {
        closeLightbox();
        return;
      }
      if (listsModalOpen) {
        if (listsModalMode) {
          cancelListsModalMode();
        } else {
          closeListsModal();
        }
        return;
      }
      if (keyModalOpen) {
        closeKeyModal();
        return;
      }
      if (activeSpeciesPlantId !== null) {
        closeSpeciesPage(true);
      }
      return;
    }

    const active = document.activeElement;
    const isTyping =
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable);

    if (
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      (isLightboxOpen() || (activeSpeciesPlantId !== null && activeGalleryMode === 'stage'))
    ) {
      if (!modalOpen && !isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        stepGallery(e.key === 'ArrowLeft' ? -1 : 1);
      }
      return;
    }

    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!isTyping && !modalOpen && searchInput && activeSpeciesPlantId === null) {
        e.preventDefault();
        searchInput.focus();
      }
    }
  });
}

/**
 * Fetches `data/plants.json` and initializes the application.
 */
async function init() {
  bindEvents();

  try {
    const response = await fetch('data/plants.json');
    if (!response.ok) {
      throw new Error(`Failed to load plant data (${response.status})`);
    }
    const data = await response.json();
    metaData = data.meta || { source: '', total: 0, key: [] };
    allPlants = Array.isArray(data.plants) ? data.plants : [];
    for (const p of allPlants) {
      p._searchText = [
        p.botanical,
        p.common,
        p.statusNotes,
        p.bookNotes,
        p.category,
        p.genus,
        p.nativeSpp,
        p.nonNativeSpp,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    }
    plantById = new Map(allPlants.map((p) => [String(p.id), p]));
    plantByLegacyId = new Map(
      allPlants.filter((p) => p.legacyId != null).map((p) => [String(p.legacyId), p])
    );
    loadLists();
    state = queryStringToState(window.location.search);
    isHydrated = true;

    initFacetGroups();
    renderKeyModal();
    renderAll();
    handleHashChange();
  } catch (err) {
    const resultCount = $('result-count');
    if (resultCount) {
      resultCount.textContent = 'Unable to load plant database.';
    }
    // eslint-disable-next-line no-console
    console.error(err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
