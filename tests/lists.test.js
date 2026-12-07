import test from 'node:test';
import assert from 'node:assert/strict';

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
  listHasPlant,
  listNameToFileSlug,
  loadListsState,
  migrateLegacySavedIds,
  normalizeListName,
  parseListsState,
  renameList,
  serializeListsState,
  setActiveList,
  togglePlantInList,
  validateListName,
} from '../js/lists.js';

// Mirrors app.js resolvePlant: current slug IDs, plus legacy numeric IDs mapped to slugs.
const CURRENT_IDS = new Set(['artemisia', 'centranthus-ruber', 'euphorbia-myrsinites']);
const LEGACY_IDS = new Map([
  ['1', 'artemisia'],
  ['2', 'centranthus-ruber'],
]);
const resolveId = (rawId) => {
  const key = String(rawId);
  if (CURRENT_IDS.has(key)) return key;
  return LEGACY_IDS.get(key) ?? null;
};

test('storage keys: new versioned key differs from the legacy key', () => {
  assert.equal(LEGACY_SAVED_KEY, 'undaunted-saved-plants');
  assert.notEqual(LISTS_STORAGE_KEY, LEGACY_SAVED_KEY);
  assert.match(LISTS_STORAGE_KEY, /v1$/);
});

test('createListsState starts with one active "My Garden" list', () => {
  const s = createListsState();
  assert.equal(s.lists.length, 1);
  assert.equal(getActiveList(s).name, DEFAULT_LIST_NAME);
  assert.deepEqual(getActiveList(s).plantIds, []);

  const seeded = createListsState('  Patio  ', ['a', 'b', 'a', 3]);
  assert.equal(getActiveList(seeded).name, 'Patio');
  assert.deepEqual(getActiveList(seeded).plantIds, ['a', 'b', '3']);
});

test('normalizeListName trims, collapses whitespace, and caps length', () => {
  assert.equal(normalizeListName('  Back   yard\tbed '), 'Back yard bed');
  assert.equal(normalizeListName('   '), '');
  assert.equal(normalizeListName(null), '');
  assert.equal(normalizeListName('x'.repeat(100)).length, MAX_LIST_NAME_LENGTH);
});

test('validateListName rejects empty and case-insensitive duplicate names', () => {
  const s = createListsState();
  assert.equal(validateListName(s, '').ok, false);
  assert.equal(validateListName(s, 'my garden').ok, false);
  assert.match(validateListName(s, 'MY GARDEN').error, /already exists/);
  assert.deepEqual(validateListName(s, ' Patio '), { ok: true, name: 'Patio', error: '' });
  // Renaming a list to its own name (or a case variant) is allowed.
  assert.equal(validateListName(s, 'My garden', s.lists[0].id).ok, true);
});

test('createList adds a uniquely-identified list and activates it by default', () => {
  const s0 = createListsState();
  const s1 = createList(s0, 'Patio');
  assert.notEqual(s1, s0);
  assert.equal(s0.lists.length, 1, 'input state is not mutated');
  assert.equal(s1.lists.length, 2);
  assert.equal(getActiveList(s1).name, 'Patio');
  assert.notEqual(s1.lists[0].id, s1.lists[1].id);

  const s2 = createList(s1, 'Hell strip', { activate: false });
  assert.equal(getActiveList(s2).name, 'Patio');
  assert.equal(new Set(s2.lists.map((l) => l.id)).size, 3);

  assert.equal(createList(s2, 'patio'), s2, 'duplicate name is a no-op');
  assert.equal(createList(s2, '   '), s2, 'empty name is a no-op');
});

test('renameList renames, but ignores unknown IDs, duplicates, and empty names', () => {
  const s1 = createList(createListsState(), 'Patio');
  const patioId = getActiveList(s1).id;
  const s2 = renameList(s1, patioId, 'Patio pots');
  assert.equal(getList(s2, patioId).name, 'Patio pots');
  assert.equal(getList(s1, patioId).name, 'Patio', 'input state is not mutated');

  assert.equal(renameList(s2, 'nope', 'X'), s2);
  assert.equal(renameList(s2, patioId, 'my garden'), s2);
  assert.equal(renameList(s2, patioId, ''), s2);
  assert.equal(renameList(s2, patioId, 'Patio pots'), s2);
});

test('deleteList keeps at least one list and re-points the active list', () => {
  const only = createListsState();
  assert.equal(deleteList(only, only.lists[0].id), only, 'cannot delete the last list');

  let s = createList(createListsState(), 'B');
  s = createList(s, 'C');
  const [a, b, c] = s.lists.map((l) => l.id);
  s = setActiveList(s, b);

  const delB = deleteList(s, b);
  assert.deepEqual(delB.lists.map((l) => l.id), [a, c]);
  assert.equal(delB.activeId, a, 'previous list becomes active');

  const delFirst = deleteList(setActiveList(s, a), a);
  assert.equal(delFirst.activeId, b, 'deleting the first active list activates the new first list');

  const delInactive = deleteList(s, c);
  assert.equal(delInactive.activeId, b, 'deleting an inactive list keeps the active list');

  assert.equal(deleteList(s, 'missing'), s);
  // New IDs never collide with remaining ones after a delete.
  const reAdded = createList(delB, 'D');
  assert.equal(new Set(reAdded.lists.map((l) => l.id)).size, reAdded.lists.length);
});

test('setActiveList switches lists and ignores unknown IDs', () => {
  const s1 = createList(createListsState(), 'Patio', { activate: false });
  const patioId = s1.lists[1].id;
  const s2 = setActiveList(s1, patioId);
  assert.equal(s2.activeId, patioId);
  assert.equal(setActiveList(s2, patioId), s2);
  assert.equal(setActiveList(s2, 'missing'), s2);
});

test('togglePlantInList adds/removes only in the given list', () => {
  let s = createList(createListsState(), 'Patio', { activate: false });
  const [gardenId, patioId] = s.lists.map((l) => l.id);
  s = togglePlantInList(s, gardenId, 'artemisia');
  s = togglePlantInList(s, gardenId, 'centranthus-ruber');
  s = togglePlantInList(s, patioId, 'artemisia');

  assert.deepEqual(getList(s, gardenId).plantIds, ['artemisia', 'centranthus-ruber']);
  assert.equal(listHasPlant(getList(s, patioId), 'artemisia'), true);
  assert.deepEqual(
    getListsContainingPlant(s, 'artemisia').map((l) => l.id),
    [gardenId, patioId]
  );

  const removed = togglePlantInList(s, gardenId, 'artemisia');
  assert.deepEqual(getList(removed, gardenId).plantIds, ['centranthus-ruber']);
  assert.equal(listHasPlant(getList(removed, patioId), 'artemisia'), true);
  assert.equal(listHasPlant(getList(s, gardenId), 'artemisia'), true, 'input state is not mutated');
  assert.equal(togglePlantInList(s, 'missing', 'artemisia'), s);
  assert.equal(listHasPlant(null, 'artemisia'), false);
});

test('serializeListsState and parseListsState round-trip', () => {
  let s = createList(createListsState(), 'Patio');
  s = togglePlantInList(s, s.activeId, 'euphorbia-myrsinites');
  s = togglePlantInList(s, s.lists[0].id, 'artemisia');

  const raw = serializeListsState(s);
  const data = JSON.parse(raw);
  assert.equal(data.version, 1);
  assert.equal(data.activeId, s.activeId);
  assert.deepEqual(data.lists[0], { id: s.lists[0].id, name: 'My Garden', plantIds: ['artemisia'] });

  const parsed = parseListsState(raw, resolveId);
  assert.deepEqual(parsed.state, s);
  assert.equal(parsed.migrated, false);
});

test('parseListsState rejects unusable input', () => {
  assert.equal(parseListsState(null), null);
  assert.equal(parseListsState(''), null);
  assert.equal(parseListsState('{not json'), null);
  assert.equal(parseListsState('["artemisia"]'), null);
  assert.equal(parseListsState('{"version":1,"lists":[]}'), null);
  assert.equal(parseListsState('{"version":2,"lists":[{"id":"list-1","name":"A","plantIds":[]}]}'), null);
});

test('parseListsState drops unknown plants, migrates legacy IDs, and repairs structure', () => {
  const raw = JSON.stringify({
    version: 1,
    activeId: 'gone',
    lists: [
      { id: 'list-1', name: 'My Garden', plantIds: ['artemisia', 1, 'deleted-plant', 'artemisia', null] },
      { id: 'list-1', name: '  my garden ', plantIds: ['2'] },
      { name: '', plantIds: 'not-an-array' },
      'junk',
    ],
  });
  const parsed = parseListsState(raw, resolveId);
  assert.ok(parsed);
  assert.equal(parsed.migrated, true);
  const { state } = parsed;
  assert.equal(state.lists.length, 3);
  assert.equal(new Set(state.lists.map((l) => l.id)).size, 3, 'list IDs are unique');
  assert.equal(state.activeId, 'list-1', 'stale activeId falls back to the first list');
  assert.deepEqual(state.lists[0].plantIds, ['artemisia']);
  assert.equal(state.lists[1].name, 'my garden (2)');
  assert.deepEqual(state.lists[1].plantIds, ['centranthus-ruber']);
  assert.equal(state.lists[2].name, 'Untitled list');
  assert.deepEqual(state.lists[2].plantIds, []);
});

test('migrateLegacySavedIds turns the legacy saved array into "My Garden"', () => {
  const s = migrateLegacySavedIds('["artemisia", 2, "1", "deleted-plant"]', resolveId);
  assert.equal(s.lists.length, 1);
  assert.equal(getActiveList(s).name, 'My Garden');
  assert.deepEqual(getActiveList(s).plantIds, ['artemisia', 'centranthus-ruber']);

  assert.deepEqual(getActiveList(migrateLegacySavedIds('[]', resolveId)).plantIds, []);
  assert.equal(migrateLegacySavedIds(null, resolveId), null);
  assert.equal(migrateLegacySavedIds('{"a":1}', resolveId), null);
  assert.equal(migrateLegacySavedIds('oops', resolveId), null);
});

test('loadListsState prefers the versioned key, then legacy migration, then a default list', () => {
  const current = serializeListsState(createList(createListsState(), 'Patio'));

  const fromCurrent = loadListsState({ current, legacy: '["artemisia"]' }, resolveId);
  assert.equal(fromCurrent.source, 'current');
  assert.equal(fromCurrent.needsPersist, false);
  assert.equal(fromCurrent.state.lists.length, 2, 'legacy key is ignored once migrated');

  const fromLegacy = loadListsState({ current: null, legacy: '[1, "centranthus-ruber"]' }, resolveId);
  assert.equal(fromLegacy.source, 'legacy');
  assert.equal(fromLegacy.needsPersist, true);
  assert.deepEqual(getActiveList(fromLegacy.state).plantIds, ['artemisia', 'centranthus-ruber']);
  assert.equal(getActiveList(fromLegacy.state).name, 'My Garden');

  const corruptCurrent = loadListsState({ current: '{bad', legacy: '["artemisia"]' }, resolveId);
  assert.equal(corruptCurrent.source, 'legacy');
  assert.equal(corruptCurrent.needsPersist, false, 'unreadable current value is not overwritten on load');

  const futureCurrent = loadListsState(
    { current: '{"version":2,"lists":[{"id":"list-1","name":"A","plantIds":[]}]}', legacy: '["artemisia"]' },
    resolveId
  );
  assert.equal(futureCurrent.source, 'legacy');
  assert.equal(futureCurrent.needsPersist, false);

  const fresh = loadListsState({}, resolveId);
  assert.equal(fresh.source, 'default');
  assert.equal(fresh.needsPersist, false);
  assert.equal(getActiveList(fresh.state).name, 'My Garden');

  const withLegacyIdInCurrent = loadListsState(
    { current: JSON.stringify({ version: 1, activeId: 'list-1', lists: [{ id: 'list-1', name: 'A', plantIds: [2] }] }) },
    resolveId
  );
  assert.equal(withLegacyIdInCurrent.needsPersist, true);
  assert.deepEqual(getActiveList(withLegacyIdInCurrent.state).plantIds, ['centranthus-ruber']);
});

test('listNameToFileSlug produces safe filename fragments', () => {
  assert.equal(listNameToFileSlug('My Garden'), 'my-garden');
  assert.equal(listNameToFileSlug('  Patio Pots! (2026) '), 'patio-pots-2026');
  assert.equal(listNameToFileSlug('Café crème'), 'cafe-creme');
  assert.equal(listNameToFileSlug('***'), 'garden-list');
  assert.ok(listNameToFileSlug('a'.repeat(80)).length <= 50);
});
