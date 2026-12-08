/**
 * Adjustable page layout: a draggable splitter between the filter sidebar and the results,
 * a splitter between the species gallery and its key facts, and a "Fit to screen" page-width
 * mode that lifts the fixed max-width caps. Preferences persist in localStorage.
 *
 * The pure helpers at the top (clamping, parsing, keyboard stepping) touch no DOM or storage
 * and are unit-tested; `initLayout()` and `renderSpeciesSplitter()` do the browser wiring.
 *
 * CSS reads the values from custom properties on <html> (`--sidebar-width`,
 * `--species-split`) and the `data-layout-width="fit"` attribute, and re-clamps them itself,
 * so a stale or hand-edited value can never break the grid. A tiny inline script in
 * index.html applies the saved values before first paint to avoid a width flash.
 */

/** localStorage key for layout preferences (also read by the inline script in index.html). */
export const LAYOUT_STORAGE_KEY = 'undaunted-garden-layout-v1';

/** Filter sidebar width limits, in CSS pixels (mirrored in styles/main.css). */
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 250;
/** The sidebar may never take more than this fraction of the viewport (mirrored in CSS as 40vw). */
export const SIDEBAR_MAX_VIEWPORT_FRACTION = 0.4;
export const SIDEBAR_STEP = 16;
export const SIDEBAR_STEP_LARGE = 64;

/** Species page: fraction of the hero row given to the photo gallery (mirrored in CSS). */
export const SPECIES_SPLIT_MIN = 0.3;
export const SPECIES_SPLIT_MAX = 0.7;
/** Matches the original `1.15fr 1fr` columns. */
export const SPECIES_SPLIT_DEFAULT = 0.535;
export const SPECIES_SPLIT_STEP = 0.02;
export const SPECIES_SPLIT_STEP_LARGE = 0.1;

/** Page width modes: `fixed` keeps the 1480px / 1120px caps, `fit` uses the full window. */
export const WIDTH_MODES = Object.freeze(['fixed', 'fit']);
export const DEFAULT_WIDTH_MODE = 'fixed';

/** Splitters only exist above the 900px breakpoint, where the layout has two columns. */
const DESKTOP_QUERY = '(min-width: 901px)';

/**
 * @typedef {object} LayoutState
 * @property {number} sidebarWidth Preferred filter sidebar width in px.
 * @property {number} speciesSplit Preferred gallery fraction on the species page.
 * @property {'fixed'|'fit'} widthMode
 */

/**
 * Clamps `value` to `[min, max]`. Non-finite values return `fallback` (itself clamped).
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} [fallback=min]
 * @returns {number}
 */
export function clamp(value, min, max, fallback = min) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * The widest the sidebar may be in a viewport of `viewportWidth` px.
 * Never below `SIDEBAR_MIN_WIDTH`, never above `SIDEBAR_MAX_WIDTH`.
 * @param {number} [viewportWidth=Infinity]
 * @returns {number}
 */
export function getSidebarMaxWidth(viewportWidth = Infinity) {
  const viewportCap = Number.isFinite(viewportWidth)
    ? Math.floor(viewportWidth * SIDEBAR_MAX_VIEWPORT_FRACTION)
    : SIDEBAR_MAX_WIDTH;
  return clamp(viewportCap, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MAX_WIDTH);
}

/**
 * Clamps and rounds a sidebar width; invalid input falls back to the default.
 * @param {unknown} width
 * @param {number} [viewportWidth=Infinity] Pass the window width to apply the viewport cap.
 * @returns {number}
 */
export function clampSidebarWidth(width, viewportWidth = Infinity) {
  const max = getSidebarMaxWidth(viewportWidth);
  return Math.round(clamp(width, SIDEBAR_MIN_WIDTH, max, SIDEBAR_DEFAULT_WIDTH));
}

/**
 * Clamps a gallery fraction and rounds it to 3 decimals; invalid input falls back to the default.
 * @param {unknown} split
 * @returns {number}
 */
export function clampSpeciesSplit(split) {
  const clamped = clamp(split, SPECIES_SPLIT_MIN, SPECIES_SPLIT_MAX, SPECIES_SPLIT_DEFAULT);
  return Math.round(clamped * 1000) / 1000;
}

/**
 * @returns {LayoutState}
 */
export function createDefaultLayout() {
  return {
    sidebarWidth: SIDEBAR_DEFAULT_WIDTH,
    speciesSplit: SPECIES_SPLIT_DEFAULT,
    widthMode: DEFAULT_WIDTH_MODE,
  };
}

/**
 * Normalizes any value into a valid layout state, field by field.
 * @param {unknown} value
 * @returns {LayoutState}
 */
export function normalizeLayout(value) {
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    sidebarWidth: clampSidebarWidth(obj.sidebarWidth),
    speciesSplit: clampSpeciesSplit(obj.speciesSplit),
    widthMode: WIDTH_MODES.includes(obj.widthMode) ? obj.widthMode : DEFAULT_WIDTH_MODE,
  };
}

/**
 * Parses the stored JSON string. Missing, corrupt, or out-of-range data yields defaults
 * (per field), so a bad value never blocks the page.
 * @param {string|null|undefined} raw
 * @returns {LayoutState}
 */
export function parseLayoutState(raw) {
  if (typeof raw !== 'string' || raw === '') {
    return createDefaultLayout();
  }
  try {
    return normalizeLayout(JSON.parse(raw));
  } catch {
    return createDefaultLayout();
  }
}

/**
 * @param {LayoutState} state
 * @returns {string}
 */
export function serializeLayoutState(state) {
  return JSON.stringify(normalizeLayout(state));
}

/**
 * @param {LayoutState} state
 * @returns {boolean}
 */
export function isDefaultLayout(state) {
  const n = normalizeLayout(state);
  const d = createDefaultLayout();
  return n.sidebarWidth === d.sidebarWidth && n.speciesSplit === d.speciesSplit && n.widthMode === d.widthMode;
}

/**
 * Maps a splitter keydown to a new value, following the ARIA window-splitter pattern for a
 * vertical separator. Left/Right step (Shift for a large step), Home/End jump to min/max,
 * Enter resets. Up/Down are left alone so they still scroll the page.
 * @param {string} key `KeyboardEvent.key`
 * @param {boolean} shiftKey
 * @param {number} current
 * @param {{min: number, max: number, step: number, largeStep: number, defaultValue: number}} range
 * @returns {number|null} The new (clamped) value, or null if the key isn't handled.
 */
export function getSplitterKeyValue(key, shiftKey, current, range) {
  const step = shiftKey ? range.largeStep : range.step;
  let next;
  switch (key) {
    case 'ArrowLeft':
      next = current - step;
      break;
    case 'ArrowRight':
      next = current + step;
      break;
    case 'Home':
      next = range.min;
      break;
    case 'End':
      next = range.max;
      break;
    case 'Enter':
      next = range.defaultValue;
      break;
    default:
      return null;
  }
  return clamp(next, range.min, range.max, range.defaultValue);
}

// ---------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------

/** @type {LayoutState} */
let layout = createDefaultLayout();

function readStoredLayout() {
  try {
    return parseLayoutState(window.localStorage.getItem(LAYOUT_STORAGE_KEY));
  } catch {
    return createDefaultLayout();
  }
}

function persistLayout() {
  try {
    if (isDefaultLayout(layout)) {
      window.localStorage.removeItem(LAYOUT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, serializeLayoutState(layout));
    }
  } catch {
    // Storage disabled or full (e.g. private mode): the layout still works for this visit.
  }
}

function viewportWidth() {
  return window.innerWidth || document.documentElement.clientWidth || Infinity;
}

/** Sidebar width actually shown (the preference, capped for the current viewport). */
function effectiveSidebarWidth() {
  return clampSidebarWidth(layout.sidebarWidth, viewportWidth());
}

function sidebarRange() {
  return {
    min: SIDEBAR_MIN_WIDTH,
    max: getSidebarMaxWidth(viewportWidth()),
    step: SIDEBAR_STEP,
    largeStep: SIDEBAR_STEP_LARGE,
    defaultValue: SIDEBAR_DEFAULT_WIDTH,
  };
}

const SPLIT_RANGE = Object.freeze({
  min: SPECIES_SPLIT_MIN,
  max: SPECIES_SPLIT_MAX,
  step: SPECIES_SPLIT_STEP,
  largeStep: SPECIES_SPLIT_STEP_LARGE,
  defaultValue: SPECIES_SPLIT_DEFAULT,
});

function speciesSplitAria(split) {
  const pct = Math.round(split * 100);
  return {
    now: String(pct),
    text: `Photos ${pct}%, details ${100 - pct}%`,
  };
}

function updateSidebarSplitterAria() {
  const el = document.getElementById('sidebar-splitter');
  if (!el) {
    return;
  }
  const width = effectiveSidebarWidth();
  el.setAttribute('aria-valuemin', String(SIDEBAR_MIN_WIDTH));
  el.setAttribute('aria-valuemax', String(getSidebarMaxWidth(viewportWidth())));
  el.setAttribute('aria-valuenow', String(width));
  el.setAttribute('aria-valuetext', `${width} pixels`);
}

function updateSpeciesSplitterAria() {
  const aria = speciesSplitAria(layout.speciesSplit);
  for (const el of document.querySelectorAll('.layout-splitter[data-splitter="species"]')) {
    el.setAttribute('aria-valuenow', aria.now);
    el.setAttribute('aria-valuetext', aria.text);
  }
}

function updateLayoutControls() {
  const fitBtn = document.getElementById('layout-fit-toggle');
  if (fitBtn) {
    fitBtn.setAttribute('aria-pressed', String(layout.widthMode === 'fit'));
  }
  const resetBtn = document.getElementById('layout-reset-btn');
  if (resetBtn) {
    resetBtn.disabled = isDefaultLayout(layout);
  }
}

/** Writes the current layout to <html> and syncs ARIA and header controls. */
function applyLayout() {
  const root = document.documentElement;
  root.style.setProperty('--sidebar-width', `${layout.sidebarWidth}px`);
  root.style.setProperty('--species-split', String(layout.speciesSplit));
  if (layout.widthMode === 'fit') {
    root.setAttribute('data-layout-width', 'fit');
  } else {
    root.removeAttribute('data-layout-width');
  }
  updateSidebarSplitterAria();
  updateSpeciesSplitterAria();
  updateLayoutControls();
}

/**
 * Updates one or more layout fields, applies them, and (optionally) saves.
 * @param {Partial<LayoutState>} patch
 * @param {boolean} [save=true]
 */
function setLayout(patch, save = true) {
  layout = normalizeLayout({ ...layout, ...patch });
  applyLayout();
  if (save) {
    persistLayout();
  }
}

/**
 * Sets a splitter's value. Sidebar values are capped for the current viewport so the
 * stored preference matches what the user sees.
 * @param {string} kind `sidebar` or `species`
 * @param {number} value
 * @param {boolean} [save=true]
 */
function setSplitterValue(kind, value, save = true) {
  if (kind === 'sidebar') {
    setLayout({ sidebarWidth: clampSidebarWidth(value, viewportWidth()) }, save);
  } else if (kind === 'species') {
    setLayout({ speciesSplit: clampSpeciesSplit(value) }, save);
  }
}

function resetSplitter(kind) {
  setSplitterValue(kind, kind === 'sidebar' ? SIDEBAR_DEFAULT_WIDTH : SPECIES_SPLIT_DEFAULT);
}

/**
 * Starts a pointer drag (mouse, touch, or pen) on a splitter using pointer capture.
 * @param {PointerEvent} e
 * @param {HTMLElement} splitter
 */
function startDrag(e, splitter) {
  if (e.button !== 0 || !window.matchMedia(DESKTOP_QUERY).matches) {
    return;
  }
  const kind = splitter.dataset.splitter;
  let startValue;
  let pxToValue;
  if (kind === 'sidebar') {
    startValue = effectiveSidebarWidth();
    pxToValue = 1;
  } else if (kind === 'species') {
    const grid = splitter.parentElement;
    const available = grid ? grid.clientWidth - splitter.offsetWidth : 0;
    if (available <= 0) {
      return;
    }
    startValue = layout.speciesSplit;
    pxToValue = 1 / available;
  } else {
    return;
  }

  e.preventDefault();
  splitter.focus({ preventScroll: true });
  try {
    splitter.setPointerCapture(e.pointerId);
  } catch {
    // Capture can fail if the pointer is already gone; the drag still works while over the splitter.
  }

  const startX = e.clientX;
  const root = document.documentElement;
  root.classList.add('is-resizing-layout');
  splitter.classList.add('is-dragging');

  let pendingX = startX;
  let frame = 0;
  const flush = () => {
    frame = 0;
    setSplitterValue(kind, startValue + (pendingX - startX) * pxToValue, false);
  };

  const onMove = (ev) => {
    if (ev.pointerId !== e.pointerId) {
      return;
    }
    pendingX = ev.clientX;
    if (!frame) {
      frame = window.requestAnimationFrame(flush);
    }
  };

  const onEnd = (ev) => {
    if (ev.pointerId !== e.pointerId) {
      return;
    }
    if (frame) {
      window.cancelAnimationFrame(frame);
      flush();
    }
    splitter.removeEventListener('pointermove', onMove);
    splitter.removeEventListener('pointerup', onEnd);
    splitter.removeEventListener('pointercancel', onEnd);
    splitter.removeEventListener('lostpointercapture', onEnd);
    root.classList.remove('is-resizing-layout');
    splitter.classList.remove('is-dragging');
    persistLayout();
  };

  splitter.addEventListener('pointermove', onMove);
  splitter.addEventListener('pointerup', onEnd);
  splitter.addEventListener('pointercancel', onEnd);
  splitter.addEventListener('lostpointercapture', onEnd);
}

function onSplitterKeydown(e, splitter) {
  if (e.ctrlKey || e.metaKey || e.altKey) {
    return;
  }
  const kind = splitter.dataset.splitter;
  const isSidebar = kind === 'sidebar';
  const current = isSidebar ? effectiveSidebarWidth() : layout.speciesSplit;
  const next = getSplitterKeyValue(e.key, e.shiftKey, current, isSidebar ? sidebarRange() : SPLIT_RANGE);
  if (next === null) {
    return;
  }
  e.preventDefault();
  // Keep the species page's global Left/Right gallery shortcut from also firing.
  e.stopPropagation();
  setSplitterValue(kind, next);
}

/**
 * Returns the species-page splitter markup (placed between the gallery and the summary
 * inside `.species-hero-grid`). Events are delegated, so re-rendering needs no rebinding.
 * @returns {string}
 */
export function renderSpeciesSplitter() {
  const aria = speciesSplitAria(layout.speciesSplit);
  return `<div
      class="layout-splitter species-splitter"
      data-splitter="species"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      aria-label="Resize photo gallery"
      aria-valuemin="${Math.round(SPECIES_SPLIT_MIN * 100)}"
      aria-valuemax="${Math.round(SPECIES_SPLIT_MAX * 100)}"
      aria-valuenow="${aria.now}"
      aria-valuetext="${aria.text}"
      title="Drag or use arrow keys to resize. Double-click to reset."
    ></div>`;
}

let initialized = false;

/**
 * Loads saved layout preferences, applies them, and wires up splitters and header controls.
 * Safe to call more than once.
 */
export function initLayout() {
  if (initialized) {
    return;
  }
  initialized = true;

  layout = readStoredLayout();
  applyLayout();

  // Delegate on <body> so species-page re-renders need no rebinding, and so a handled
  // keydown can stop before reaching app.js's document-level shortcuts.
  const body = document.body;
  body.addEventListener('pointerdown', (e) => {
    const splitter = e.target instanceof Element ? e.target.closest('.layout-splitter') : null;
    if (splitter) {
      startDrag(e, splitter);
    }
  });
  body.addEventListener('keydown', (e) => {
    const splitter = e.target instanceof Element ? e.target.closest('.layout-splitter') : null;
    if (splitter) {
      onSplitterKeydown(e, splitter);
    }
  });
  body.addEventListener('dblclick', (e) => {
    const splitter = e.target instanceof Element ? e.target.closest('.layout-splitter') : null;
    if (splitter) {
      e.preventDefault();
      resetSplitter(splitter.dataset.splitter);
    }
  });

  document.getElementById('layout-fit-toggle')?.addEventListener('click', () => {
    setLayout({ widthMode: layout.widthMode === 'fit' ? 'fixed' : 'fit' });
  });
  document.getElementById('layout-reset-btn')?.addEventListener('click', (e) => {
    setLayout(createDefaultLayout());
    // The button just disabled itself; keep keyboard focus nearby rather than on <body>.
    if (document.activeElement === e.currentTarget || document.activeElement === document.body) {
      document.getElementById('layout-fit-toggle')?.focus();
    }
  });

  // The sidebar's maximum depends on the viewport: keep its ARIA values truthful on resize.
  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    if (!resizeFrame) {
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = 0;
        updateSidebarSplitterAria();
      });
    }
  });
}
