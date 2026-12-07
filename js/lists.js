/**
 * Pure helpers for named garden lists (create, rename, delete, toggle plants,
 * serialize/parse, and legacy single-list migration). No DOM or storage access:
 * every function takes a lists state and returns a new one (or the same object
 * when nothing changed), so callers can detect no-ops with `===`.
 */

/** localStorage key for the versioned multi-list format. */
export const LISTS_STORAGE_KEY = 'undaunted-garden-lists-v1';

/** Legacy localStorage key holding a JSON array of saved plant IDs (read only for migration). */
export const LEGACY_SAVED_KEY = 'undaunted-saved-plants';

/** Format version written into serialized lists state. */
export const LISTS_FORMAT_VERSION = 1;

/** Name given to the first list (and to migrated legacy saved plants). */
export const DEFAULT_LIST_NAME = 'My Garden';

/** Maximum list name length, in characters. */
export const MAX_LIST_NAME_LENGTH = 60;

const FALLBACK_LIST_NAME = 'Untitled list';

/**
 * @typedef {object} GardenList
 * @property {string} id
 * @property {string} name
 * @property {Array<string>} plantIds Plant IDs in the order they were added.
 */

/**
 * @typedef {object} ListsState
 * @property {string} activeId ID of the list that save buttons and "Saved only" act on.
 * @property {Array<GardenList>} lists Always at least one list.
 */

/**
 * Trims, collapses internal whitespace, and caps a list name at `MAX_LIST_NAME_LENGTH` characters.
 * @param {unknown} name
 * @returns {string} The cleaned name, or `''` if nothing usable remains.
 */
export function normalizeListName(name) {
  if (typeof name !== 'string') {
    return '';
  }
  const collapsed = name.replace(/\s+/g, ' ').trim();
  return [...collapsed].slice(0, MAX_LIST_NAME_LENGTH).join('').trim();
}

/**
 * Validates a proposed list name: it must be non-empty and unique (case-insensitive)
 * among lists other than `excludeId`.
 * @param {ListsState} state
 * @param {unknown} name
 * @param {string|null} [excludeId=null] List being renamed, which may keep its own name.
 * @returns {{ok: boolean, name: string, error: string}}
 */
export function validateListName(state, name, excludeId = null) {
  const normalized = normalizeListName(name);
  if (!normalized) {
    return { ok: false, name: '', error: 'Enter a list name.' };
  }
  const lower = normalized.toLocaleLowerCase();
  const duplicate = state.lists.some(
    (list) => list.id !== excludeId && list.name.toLocaleLowerCase() === lower
  );
  if (duplicate) {
    return { ok: false, name: normalized, error: `A list named “${normalized}” already exists.` };
  }
  return { ok: true, name: normalized, error: '' };
}

/**
 * Returns the next free `list-N` ID for `lists`.
 * @param {Array<{id: string}>} lists
 * @returns {string}
 */
function nextListId(lists) {
  let max = 0;
  for (const list of lists) {
    const match = /^list-(\d+)$/.exec(list.id);
    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return `list-${max + 1}`;
}

/**
 * Returns `ids` as unique strings, preserving first-seen order.
 * @param {Iterable<string|number>} ids
 * @returns {Array<string>}
 */
function uniqueIds(ids) {
  return [...new Set([...ids].map(String))];
}

/**
 * Creates a fresh lists state holding a single list.
 * @param {string} [name=DEFAULT_LIST_NAME]
 * @param {Iterable<string|number>} [plantIds=[]]
 * @returns {ListsState}
 */
export function createListsState(name = DEFAULT_LIST_NAME, plantIds = []) {
  const list = {
    id: 'list-1',
    name: normalizeListName(name) || DEFAULT_LIST_NAME,
    plantIds: uniqueIds(plantIds),
  };
  return { activeId: list.id, lists: [list] };
}

/**
 * Finds a list by ID.
 * @param {ListsState} state
 * @param {string} listId
 * @returns {GardenList|null}
 */
export function getList(state, listId) {
  return state.lists.find((list) => list.id === listId) || null;
}

/**
 * Returns the active list (falling back to the first list if `activeId` is stale).
 * @param {ListsState} state
 * @returns {GardenList|null}
 */
export function getActiveList(state) {
  return getList(state, state.activeId) || state.lists[0] || null;
}

/**
 * Adds a new empty list. Invalid or duplicate names leave the state unchanged
 * (check with `validateListName` first to show an error).
 * @param {ListsState} state
 * @param {string} name
 * @param {{activate?: boolean}} [options] `activate` (default true) makes the new list active.
 * @returns {ListsState}
 */
export function createList(state, name, { activate = true } = {}) {
  const check = validateListName(state, name);
  if (!check.ok) {
    return state;
  }
  const list = { id: nextListId(state.lists), name: check.name, plantIds: [] };
  return {
    activeId: activate ? list.id : state.activeId,
    lists: [...state.lists, list],
  };
}

/**
 * Renames a list. Unknown IDs, invalid/duplicate names, or unchanged names leave the state unchanged.
 * @param {ListsState} state
 * @param {string} listId
 * @param {string} name
 * @returns {ListsState}
 */
export function renameList(state, listId, name) {
  const list = getList(state, listId);
  const check = validateListName(state, name, listId);
  if (!list || !check.ok || list.name === check.name) {
    return state;
  }
  return {
    ...state,
    lists: state.lists.map((l) => (l.id === listId ? { ...l, name: check.name } : l)),
  };
}

/**
 * Deletes a list. The last remaining list can never be deleted. If the active list is
 * deleted, the list before it (or the new first list) becomes active.
 * @param {ListsState} state
 * @param {string} listId
 * @returns {ListsState}
 */
export function deleteList(state, listId) {
  const idx = state.lists.findIndex((list) => list.id === listId);
  if (idx === -1 || state.lists.length <= 1) {
    return state;
  }
  const lists = state.lists.filter((list) => list.id !== listId);
  const activeId =
    getActiveList(state).id === listId ? lists[Math.max(0, idx - 1)].id : state.activeId;
  return { activeId, lists };
}

/**
 * Makes `listId` the active list. Unknown or already-active IDs leave the state unchanged.
 * @param {ListsState} state
 * @param {string} listId
 * @returns {ListsState}
 */
export function setActiveList(state, listId) {
  if (state.activeId === listId || !getList(state, listId)) {
    return state;
  }
  return { ...state, activeId: listId };
}

/**
 * Checks whether a list contains a plant.
 * @param {GardenList|null|undefined} list
 * @param {string|number} plantId
 * @returns {boolean}
 */
export function listHasPlant(list, plantId) {
  return Boolean(list) && list.plantIds.includes(String(plantId));
}

/**
 * Adds the plant to the list if absent, or removes it if present.
 * Unknown list IDs leave the state unchanged.
 * @param {ListsState} state
 * @param {string} listId
 * @param {string|number} plantId
 * @returns {ListsState}
 */
export function togglePlantInList(state, listId, plantId) {
  const list = getList(state, listId);
  if (!list) {
    return state;
  }
  const id = String(plantId);
  const plantIds = list.plantIds.includes(id)
    ? list.plantIds.filter((existing) => existing !== id)
    : [...list.plantIds, id];
  return {
    ...state,
    lists: state.lists.map((l) => (l.id === listId ? { ...l, plantIds } : l)),
  };
}

/**
 * Returns every list containing the plant, in list order.
 * @param {ListsState} state
 * @param {string|number} plantId
 * @returns {Array<GardenList>}
 */
export function getListsContainingPlant(state, plantId) {
  return state.lists.filter((list) => listHasPlant(list, plantId));
}

/**
 * Serializes lists state to the versioned JSON storage format:
 * `{"version":1,"activeId":"list-1","lists":[{"id":"list-1","name":"My Garden","plantIds":[...]}]}`.
 * @param {ListsState} state
 * @returns {string}
 */
export function serializeListsState(state) {
  return JSON.stringify({
    version: LISTS_FORMAT_VERSION,
    activeId: state.activeId,
    lists: state.lists.map(({ id, name, plantIds }) => ({ id, name, plantIds: [...plantIds] })),
  });
}

/**
 * Maps raw stored IDs through `resolveId`, dropping unknown IDs and duplicates.
 * @param {Array<unknown>} rawIds
 * @param {(rawId: string|number) => string|null} resolveId
 * @returns {{ids: Array<string>, migrated: boolean}} `migrated` is true if any ID was rewritten.
 */
function resolveIds(rawIds, resolveId) {
  const ids = new Set();
  let migrated = false;
  for (const rawId of rawIds) {
    if (typeof rawId !== 'string' && typeof rawId !== 'number') {
      continue;
    }
    const resolved = resolveId(rawId);
    if (resolved === null || resolved === undefined) {
      continue;
    }
    const id = String(resolved);
    ids.add(id);
    if (id !== String(rawId)) {
      migrated = true;
    }
  }
  return { ids: [...ids], migrated };
}

/**
 * Default ID resolver: accepts every string/number ID as-is.
 * @param {string|number} rawId
 * @returns {string}
 */
const identityResolve = (rawId) => String(rawId);

/**
 * Parses the versioned storage format, repairing what it can: unknown plant IDs are dropped
 * (via `resolveId` returning null), legacy IDs are rewritten, missing/duplicate list IDs are
 * reassigned, empty names get a fallback, duplicate names get a numeric suffix, and a stale
 * `activeId` falls back to the first list.
 * @param {string|null|undefined} raw
 * @param {(rawId: string|number) => string|null} [resolveId] Maps a stored ID to a current
 *   plant ID, or null if the plant no longer exists.
 * @returns {{state: ListsState, migrated: boolean}|null} null if `raw` is missing, unparseable,
 *   an unknown version, or contains no usable lists. `migrated` is true if any plant ID was rewritten.
 */
export function parseListsState(raw, resolveId = identityResolve) {
  if (typeof raw !== 'string' || !raw) {
    return null;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.lists)) {
    return null;
  }
  if (data.version !== undefined && data.version !== LISTS_FORMAT_VERSION) {
    return null;
  }

  const entries = data.lists.filter((entry) => entry && typeof entry === 'object');
  if (entries.length === 0) {
    return null;
  }

  const seenIds = new Set();
  const seenNames = new Set();
  const lists = [];
  let migrated = false;

  for (const entry of entries) {
    const id =
      typeof entry.id === 'string' && entry.id && !seenIds.has(entry.id) ? entry.id : null;
    if (id) {
      seenIds.add(id);
    }
    const baseName = normalizeListName(entry.name) || FALLBACK_LIST_NAME;
    let name = baseName;
    for (let n = 2; seenNames.has(name.toLocaleLowerCase()); n += 1) {
      const suffix = ` (${n})`;
      name = `${[...baseName].slice(0, MAX_LIST_NAME_LENGTH - suffix.length).join('').trim()}${suffix}`;
    }
    seenNames.add(name.toLocaleLowerCase());

    const resolved = resolveIds(Array.isArray(entry.plantIds) ? entry.plantIds : [], resolveId);
    migrated = migrated || resolved.migrated;
    lists.push({ id, name, plantIds: resolved.ids });
  }

  // Assign IDs to entries that lacked a usable one, avoiding every ID already taken.
  for (const list of lists) {
    if (!list.id) {
      list.id = nextListId(lists.filter((l) => l.id));
    }
  }

  const activeId = lists.some((list) => list.id === data.activeId) ? data.activeId : lists[0].id;
  return { state: { activeId, lists }, migrated };
}

/**
 * Migrates the legacy single saved list (a JSON array of plant IDs, possibly legacy numeric IDs)
 * into a lists state with one list named `DEFAULT_LIST_NAME`.
 * @param {string|null|undefined} raw
 * @param {(rawId: string|number) => string|null} [resolveId]
 * @returns {ListsState|null} null if `raw` is missing or not a JSON array.
 */
export function migrateLegacySavedIds(raw, resolveId = identityResolve) {
  if (typeof raw !== 'string' || !raw) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) {
    return null;
  }
  return createListsState(DEFAULT_LIST_NAME, resolveIds(parsed, resolveId).ids);
}

/**
 * Chooses the lists state to start with from raw stored strings: the versioned format if readable,
 * else a migration of the legacy saved list, else a fresh empty "My Garden".
 * @param {{current?: string|null, legacy?: string|null}} stored Raw localStorage values.
 * @param {(rawId: string|number) => string|null} [resolveId]
 * @returns {{state: ListsState, source: 'current'|'legacy'|'default', needsPersist: boolean}}
 *   `needsPersist` is true when the result should be written back (legacy migration or ID rewrite).
 *   An existing but unreadable versioned value (corrupt, or written by a newer format) is never
 *   flagged for overwrite on load.
 */
export function loadListsState({ current = null, legacy = null } = {}, resolveId = identityResolve) {
  const parsed = parseListsState(current, resolveId);
  if (parsed) {
    return { state: parsed.state, source: 'current', needsPersist: parsed.migrated };
  }
  const migratedState = migrateLegacySavedIds(legacy, resolveId);
  if (migratedState) {
    return { state: migratedState, source: 'legacy', needsPersist: !current };
  }
  return { state: createListsState(), source: 'default', needsPersist: false };
}

/**
 * Turns a list name into a safe, lowercase filename fragment (e.g. "Patio Pots!" → "patio-pots").
 * @param {string} name
 * @returns {string} Falls back to `'garden-list'` if nothing usable remains.
 */
export function listNameToFileSlug(name) {
  const slug = String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
  return slug || 'garden-list';
}
