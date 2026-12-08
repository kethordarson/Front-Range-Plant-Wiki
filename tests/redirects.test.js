import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { getActiveList, loadListsState, parseListsState, serializeListsState } from '../js/lists.js';
import { migrateIdList, resolvePlantId } from '../js/redirects.js';

// Mirrors app.js resolvePlant: live slug IDs, legacy numeric IDs, then meta.redirects.
const LOOKUPS = {
  liveIds: new Set(['dalea-purpurea', 'physaria', 'oenothera-perennial', 'artemisia']),
  legacyIds: new Map([
    ['1', 'artemisia'],
    ['119', 'dalea-purpurea'],
  ]),
  redirects: {
    'petalostemon-purpureum': 'dalea-purpurea',
    lesquerella: 'physaria',
    gaura: 'oenothera-perennial',
    190: 'dalea-purpurea',
    'stale-redirect': 'no-such-plant',
  },
};
const resolveId = (rawId) => resolvePlantId(rawId, LOOKUPS);

test('resolvePlantId: live IDs resolve to themselves', () => {
  assert.equal(resolveId('physaria'), 'physaria');
  assert.equal(resolveId('dalea-purpurea'), 'dalea-purpurea');
});

test('resolvePlantId: old IDs follow redirects', () => {
  assert.equal(resolveId('petalostemon-purpureum'), 'dalea-purpurea');
  assert.equal(resolveId('lesquerella'), 'physaria');
  assert.equal(resolveId('gaura'), 'oenothera-perennial');
});

test('resolvePlantId: numeric legacy IDs, live or redirected', () => {
  assert.equal(resolveId(1), 'artemisia');
  assert.equal(resolveId('119'), 'dalea-purpurea');
  assert.equal(resolveId(190), 'dalea-purpurea', "a removed plant's legacy number redirects too");
});

test('resolvePlantId: unknown, stale, or invalid input resolves to null', () => {
  assert.equal(resolveId('deleted-plant'), null);
  assert.equal(resolveId('stale-redirect'), null, 'a redirect to a missing plant is ignored');
  assert.equal(resolveId('toString'), null, 'inherited object keys are not redirects');
  assert.equal(resolveId(null), null);
  assert.equal(resolveId(undefined), null);
  assert.equal(resolveId({}), null);
  assert.equal(resolvePlantId('gaura', { liveIds: LOOKUPS.liveIds }), null, 'redirects are optional');
});

test('migrateIdList rewrites old IDs, drops unknowns, dedupes, and keeps order', () => {
  assert.deepEqual(
    migrateIdList(['artemisia', 'gaura', 'nope', 'oenothera-perennial', 'lesquerella', 'physaria'], resolveId),
    { ids: ['artemisia', 'oenothera-perennial', 'physaria'], migrated: true }
  );
  assert.deepEqual(
    migrateIdList(['dalea-purpurea', 'petalostemon-purpureum'], resolveId),
    { ids: ['dalea-purpurea'], migrated: true },
    'target already present: the old ID collapses into it'
  );
  assert.deepEqual(
    migrateIdList(['petalostemon-purpureum', 'artemisia', 'dalea-purpurea'], resolveId),
    { ids: ['dalea-purpurea', 'artemisia'], migrated: true },
    'the redirected entry keeps the old ID’s position'
  );
  assert.deepEqual(migrateIdList(['artemisia', 'physaria'], resolveId), {
    ids: ['artemisia', 'physaria'],
    migrated: false,
  });
  assert.deepEqual(migrateIdList([null, {}, 'physaria'], resolveId), { ids: ['physaria'], migrated: false });
});

test('stored garden lists with old IDs migrate and are flagged for persisting', () => {
  const stored = JSON.stringify({
    version: 1,
    activeId: 'list-2',
    lists: [
      { id: 'list-1', name: 'Front', plantIds: ['gaura', 'artemisia', 'oenothera-perennial'] },
      { id: 'list-2', name: 'Back', plantIds: ['physaria'] },
    ],
  });
  const loaded = loadListsState({ current: stored }, resolveId);
  assert.equal(loaded.source, 'current');
  assert.equal(loaded.needsPersist, true);
  assert.deepEqual(loaded.state.lists[0].plantIds, ['oenothera-perennial', 'artemisia']);
  assert.equal(getActiveList(loaded.state).id, 'list-2', 'active list is kept');

  // What app.js persists reloads cleanly with nothing left to migrate.
  const reparsed = parseListsState(serializeListsState(loaded.state), resolveId);
  assert.equal(reparsed.migrated, false);
  assert.deepEqual(reparsed.state, loaded.state);

  const legacy = loadListsState({ legacy: '[190, "lesquerella", 1]' }, resolveId);
  assert.equal(legacy.source, 'legacy');
  assert.deepEqual(getActiveList(legacy.state).plantIds, ['dalea-purpurea', 'physaria', 'artemisia']);
});

test('data/plants.json: every redirect points at a live plant and no old ID is live', () => {
  const { meta, plants } = JSON.parse(readFileSync(new URL('../data/plants.json', import.meta.url), 'utf8'));
  const live = new Set(plants.map((p) => p.id));
  const legacy = new Set(plants.filter((p) => p.legacyId != null).map((p) => String(p.legacyId)));
  const redirects = meta.redirects ?? {};
  for (const [src, target] of Object.entries(redirects)) {
    assert.ok(!live.has(src) && !legacy.has(src), `${src} is still live`);
    assert.ok(live.has(target), `${src} -> ${target}: target missing`);
    assert.equal(resolvePlantId(src, { liveIds: live, redirects }), target);
  }
});
