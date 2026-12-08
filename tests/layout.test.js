import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LAYOUT_STORAGE_KEY,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_STEP,
  SIDEBAR_STEP_LARGE,
  SPECIES_SPLIT_DEFAULT,
  SPECIES_SPLIT_MAX,
  SPECIES_SPLIT_MIN,
  clamp,
  clampSidebarWidth,
  clampSpeciesSplit,
  createDefaultLayout,
  getSidebarMaxWidth,
  getSplitterKeyValue,
  isDefaultLayout,
  normalizeLayout,
  parseLayoutState,
  serializeLayoutState,
} from '../js/layout.js';

const SIDEBAR_RANGE = {
  min: SIDEBAR_MIN_WIDTH,
  max: SIDEBAR_MAX_WIDTH,
  step: SIDEBAR_STEP,
  largeStep: SIDEBAR_STEP_LARGE,
  defaultValue: SIDEBAR_DEFAULT_WIDTH,
};

test('storage key is versioned and namespaced like the lists key', () => {
  assert.equal(LAYOUT_STORAGE_KEY, 'undaunted-garden-layout-v1');
});

test('clamp bounds numbers and falls back for non-finite input', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-1, 0, 10), 0);
  assert.equal(clamp(11, 0, 10), 10);
  assert.equal(clamp(NaN, 0, 10, 7), 7);
  assert.equal(clamp(Infinity, 0, 10, 7), 7);
  assert.equal(clamp('5', 0, 10, 3), 3);
  assert.equal(clamp(undefined, 0, 10), 0);
  assert.equal(clamp(null, 0, 10, 99), 10, 'fallback is clamped too');
});

test('getSidebarMaxWidth caps at 40% of the viewport within 200–480px', () => {
  assert.equal(getSidebarMaxWidth(), SIDEBAR_MAX_WIDTH);
  assert.equal(getSidebarMaxWidth(Infinity), SIDEBAR_MAX_WIDTH);
  assert.equal(getSidebarMaxWidth(2560), SIDEBAR_MAX_WIDTH);
  assert.equal(getSidebarMaxWidth(1000), 400);
  assert.equal(getSidebarMaxWidth(901), 360);
  assert.equal(getSidebarMaxWidth(300), SIDEBAR_MIN_WIDTH, 'never below the minimum');
});

test('clampSidebarWidth rounds, clamps, and applies the viewport cap', () => {
  assert.equal(clampSidebarWidth(300), 300);
  assert.equal(clampSidebarWidth(300.6), 301);
  assert.equal(clampSidebarWidth(50), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(9000), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(470, 1000), 400);
  assert.equal(clampSidebarWidth('wide'), SIDEBAR_DEFAULT_WIDTH);
  assert.equal(clampSidebarWidth(undefined), SIDEBAR_DEFAULT_WIDTH);
});

test('clampSpeciesSplit clamps to 0.3–0.7 and rounds to 3 decimals', () => {
  assert.equal(clampSpeciesSplit(0.5), 0.5);
  assert.equal(clampSpeciesSplit(0.12345), SPECIES_SPLIT_MIN);
  assert.equal(clampSpeciesSplit(0.95), SPECIES_SPLIT_MAX);
  assert.equal(clampSpeciesSplit(0.45678), 0.457);
  assert.equal(clampSpeciesSplit(NaN), SPECIES_SPLIT_DEFAULT);
  assert.equal(clampSpeciesSplit('0.5'), SPECIES_SPLIT_DEFAULT);
});

test('parseLayoutState returns defaults for missing or corrupt data', () => {
  const defaults = createDefaultLayout();
  assert.deepEqual(parseLayoutState(null), defaults);
  assert.deepEqual(parseLayoutState(undefined), defaults);
  assert.deepEqual(parseLayoutState(''), defaults);
  assert.deepEqual(parseLayoutState('{not json'), defaults);
  assert.deepEqual(parseLayoutState('null'), defaults);
  assert.deepEqual(parseLayoutState('[1,2]'), defaults);
  assert.deepEqual(parseLayoutState('"fit"'), defaults);
});

test('parseLayoutState validates and clamps each field independently', () => {
  assert.deepEqual(
    parseLayoutState(JSON.stringify({ sidebarWidth: 320, speciesSplit: 0.6, widthMode: 'fit' })),
    { sidebarWidth: 320, speciesSplit: 0.6, widthMode: 'fit' }
  );
  assert.deepEqual(
    parseLayoutState(JSON.stringify({ sidebarWidth: 5000, speciesSplit: -1, widthMode: 'huge' })),
    { sidebarWidth: SIDEBAR_MAX_WIDTH, speciesSplit: SPECIES_SPLIT_MIN, widthMode: 'fixed' }
  );
  assert.deepEqual(
    parseLayoutState(JSON.stringify({ sidebarWidth: '300px', widthMode: 'fit', extra: true })),
    { sidebarWidth: SIDEBAR_DEFAULT_WIDTH, speciesSplit: SPECIES_SPLIT_DEFAULT, widthMode: 'fit' }
  );
});

test('serializeLayoutState round-trips through parseLayoutState', () => {
  const state = { sidebarWidth: 360, speciesSplit: 0.42, widthMode: 'fit' };
  assert.deepEqual(parseLayoutState(serializeLayoutState(state)), state);
  assert.deepEqual(JSON.parse(serializeLayoutState({ sidebarWidth: 1 })), {
    sidebarWidth: SIDEBAR_MIN_WIDTH,
    speciesSplit: SPECIES_SPLIT_DEFAULT,
    widthMode: 'fixed',
  });
});

test('normalizeLayout and isDefaultLayout', () => {
  assert.deepEqual(normalizeLayout(undefined), createDefaultLayout());
  assert.equal(isDefaultLayout(createDefaultLayout()), true);
  assert.equal(isDefaultLayout({}), true, 'missing fields mean defaults');
  assert.equal(isDefaultLayout({ ...createDefaultLayout(), widthMode: 'fit' }), false);
  assert.equal(isDefaultLayout({ ...createDefaultLayout(), sidebarWidth: 266 }), false);
  assert.equal(isDefaultLayout({ ...createDefaultLayout(), speciesSplit: 0.6 }), false);
});

test('createDefaultLayout matches the original fixed layout', () => {
  assert.deepEqual(createDefaultLayout(), {
    sidebarWidth: 250,
    speciesSplit: 0.535,
    widthMode: 'fixed',
  });
  // Returns a fresh object each time.
  assert.notEqual(createDefaultLayout(), createDefaultLayout());
});

test('getSplitterKeyValue steps, jumps, resets, and ignores other keys', () => {
  assert.equal(getSplitterKeyValue('ArrowRight', false, 250, SIDEBAR_RANGE), 266);
  assert.equal(getSplitterKeyValue('ArrowLeft', false, 250, SIDEBAR_RANGE), 234);
  assert.equal(getSplitterKeyValue('ArrowRight', true, 250, SIDEBAR_RANGE), 314);
  assert.equal(getSplitterKeyValue('ArrowLeft', true, 250, SIDEBAR_RANGE), SIDEBAR_MIN_WIDTH);
  assert.equal(getSplitterKeyValue('ArrowRight', false, 475, SIDEBAR_RANGE), SIDEBAR_MAX_WIDTH);
  assert.equal(getSplitterKeyValue('Home', false, 300, SIDEBAR_RANGE), SIDEBAR_MIN_WIDTH);
  assert.equal(getSplitterKeyValue('End', false, 300, SIDEBAR_RANGE), SIDEBAR_MAX_WIDTH);
  assert.equal(getSplitterKeyValue('Enter', false, 400, SIDEBAR_RANGE), SIDEBAR_DEFAULT_WIDTH);
  assert.equal(getSplitterKeyValue('ArrowUp', false, 300, SIDEBAR_RANGE), null);
  assert.equal(getSplitterKeyValue('ArrowDown', false, 300, SIDEBAR_RANGE), null);
  assert.equal(getSplitterKeyValue('a', false, 300, SIDEBAR_RANGE), null);
  assert.equal(getSplitterKeyValue('Escape', false, 300, SIDEBAR_RANGE), null);
});

test('getSplitterKeyValue respects a viewport-reduced maximum', () => {
  const narrow = { ...SIDEBAR_RANGE, max: getSidebarMaxWidth(1000) };
  assert.equal(getSplitterKeyValue('End', false, 250, narrow), 400);
  assert.equal(getSplitterKeyValue('ArrowRight', true, 380, narrow), 400);
});
