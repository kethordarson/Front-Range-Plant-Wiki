/**
 * Formatting, escaping, severity classification, and CSV export helpers
 * for The Undaunted Garden plant database.
 */

import { getPlantTraits } from './filter.js';

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const INVASIVE_SEVERITY_MAP = {
  'CO List A': 'list-a',
  'CO List B': 'list-bc',
  'CO List C': 'list-bc',
  'CO Watch List': 'watch',
  'Federal noxious weed': 'watch',
  'Aggressive': 'aggressive',
  'Some spp. aggressive': 'aggressive',
  'Genus has listed spp.': 'aggressive',
};

/** Three-letter month abbreviations, index 0 = January. */
export const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Full month names, index 0 = January. */
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Labels for `traits.flowering` values. */
export const FLOWERING_LABELS = {
  showy: 'Showy',
  inconspicuous: 'Inconspicuous',
  none: 'Non-flowering',
};

/** Labels for `traits.growthRate` values. */
export const GROWTH_RATE_LABELS = { fast: 'Fast', medium: 'Medium', slow: 'Slow' };

/** Labels for `traits.soilPreferences.texture` values. */
export const SOIL_TEXTURE_LABELS = {
  sandy: 'Sandy',
  loamy: 'Loamy',
  clay: 'Clay',
  'rocky/gravelly': 'Rocky / gravelly',
};

/** Labels for `traits.soilPreferences.fertility` values. */
export const FERTILITY_LABELS = { lean: 'Lean', average: 'Average', rich: 'Rich' };

/** Readable phrases for `traits.plantingMethods` values. */
export const PLANTING_METHOD_LABELS = {
  'transplant-mature': 'Transplant a mature (nursery-grown) plant',
  'transplant-seedling': 'Transplant seedlings or plugs',
  'direct-seed-spring': 'Sow seed directly in spring/summer (no cold stratification)',
  'direct-seed-fall': 'Sow seed directly in fall/winter (needs cold stratification)',
  'plant-bulb': 'Plant bulbs, corms, or tubers',
};

/** Compact planting-method labels (filters and chips), with an optional hint. */
export const PLANTING_METHOD_SHORT_LABELS = {
  'transplant-mature': { label: 'Transplant (mature plant)' },
  'transplant-seedling': { label: 'Transplant (seedling/plug)' },
  'direct-seed-spring': { label: 'Sow in spring/summer', hint: 'no cold stratification' },
  'direct-seed-fall': { label: 'Sow in fall/winter', hint: 'cold stratification' },
  'plant-bulb': { label: 'Plant bulbs/corms' },
};

/** Labels for gallery photo `stage` values. */
export const PHOTO_STAGE_LABELS = {
  seedling: 'Seedling',
  flowering: 'Flowering',
  foliage: 'Foliage',
  fruit: 'Fruit',
};

const PHOTO_FRAMING_LABELS = { close: 'close-up', wide: 'wide shot' };

/** Research fields of a traits record (mirrors RESEARCH_FIELDS in scripts/traits_schema.py). */
export const TRAIT_RESEARCH_FIELDS = [
  'nativeRange',
  'habitat',
  'flowering',
  'bloomMonths',
  'grass',
  'fallColor',
  'japaneseBeetle',
  'hostsBirds',
  'beneficialInsects',
  'soilHealth',
  'soilPreferences',
  'plantingMethods',
  'planting',
  'growthRate',
  'firstSeasonBloom',
  'seasonsToEstablish',
];

/**
 * Looks up a display label, ignoring inherited object keys (so "constructor" isn't a label).
 * @param {Record<string, string>} labels
 * @param {unknown} key
 * @returns {string|undefined}
 */
export function labelFor(labels, key) {
  return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : undefined;
}

/** Sub-field names of object fields, so review notes like "fertility: …" find their row. */
const TRAIT_SUBFIELD_PARENTS = {
  texture: 'soilPreferences',
  drainage: 'soilPreferences',
  pH: 'soilPreferences',
  fertility: 'soilPreferences',
  depth: 'planting',
  amendment: 'planting',
  watering: 'planting',
  season: 'planting',
};

/**
 * Formats a list of month numbers (1–12) as compact ranges, e.g. [5,6,7,8] -> "May–Aug",
 * [3,5,6] -> "Mar, May–Jun", [11,12,1] -> "Nov–Jan", all twelve -> "Year-round".
 * Invalid entries are ignored; returns '' when nothing valid remains.
 * @param {Array<number>|null|undefined} months
 * @returns {string}
 */
export function formatMonthRanges(months) {
  if (!Array.isArray(months)) {
    return '';
  }
  const set = new Set(
    months.map((m) => Number(m)).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
  );
  if (set.size === 0) {
    return '';
  }
  if (set.size === 12) {
    return 'Year-round';
  }
  const prev = (m) => (m === 1 ? 12 : m - 1);
  const next = (m) => (m === 12 ? 1 : m + 1);
  const runs = [];
  // A run starts at a month whose previous month (wrapping Dec -> Jan) isn't included.
  for (let start = 1; start <= 12; start += 1) {
    if (!set.has(start) || set.has(prev(start))) {
      continue;
    }
    let end = start;
    while (set.has(next(end))) {
      end = next(end);
    }
    runs.push(start === end ? MONTH_ABBR[start - 1] : `${MONTH_ABBR[start - 1]}–${MONTH_ABBR[end - 1]}`);
  }
  return runs.join(', ');
}

/**
 * Formats a boolean trait: true -> "Yes", false -> "No", anything else (unknown) -> ''.
 * @param {unknown} value
 * @returns {string}
 */
export function formatYesNo(value) {
  if (value === true) {
    return 'Yes';
  }
  if (value === false) {
    return 'No';
  }
  return '';
}

/**
 * Formats `traits.japaneseBeetle` ({attracts, resistant}); unknown parts are left out.
 * @param {{attracts?: boolean|null, resistant?: boolean|null}|null|undefined} beetle
 * @returns {string} e.g. "Resistant; doesn't attract beetles", or '' when nothing is known.
 */
export function formatJapaneseBeetle(beetle) {
  if (!beetle || typeof beetle !== 'object') {
    return '';
  }
  const parts = [];
  if (beetle.resistant === true) {
    parts.push('Resistant');
  } else if (beetle.resistant === false) {
    parts.push('Not resistant');
  }
  if (beetle.attracts === true) {
    parts.push('attracts beetles');
  } else if (beetle.attracts === false) {
    parts.push('doesn’t attract beetles');
  }
  if (parts.length === 0) {
    return '';
  }
  const text = parts.join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Formats planting methods (best first) as readable phrases joined by `separator`.
 * Unknown codes are shown as-is.
 * @param {Array<string>|null|undefined} methods
 * @param {string} [separator='; ']
 * @returns {string}
 */
export function formatPlantingMethods(methods, separator = '; ') {
  if (!Array.isArray(methods)) {
    return '';
  }
  return methods
    .filter((m) => typeof m === 'string' && m)
    .map((m) => labelFor(PLANTING_METHOD_LABELS, m) || m)
    .join(separator);
}

/**
 * Formats `traits.seasonsToEstablish`: a bare number or range gets a unit ("1–3" -> "1–3 seasons",
 * "1" -> "1 season"); other text is returned unchanged.
 * @param {string|number|null|undefined} value
 * @returns {string}
 */
export function formatSeasonsToEstablish(value) {
  if (value === null || value === undefined) {
    return '';
  }
  const text = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    return `${text} ${Number(text) === 1 ? 'season' : 'seasons'}`;
  }
  if (/^\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?$/.test(text)) {
    return `${text.replace(/\s*[–-]\s*/, '–')} seasons`;
  }
  return text;
}

/**
 * Reads `traits.needsReview`: free-text notes that each start with the field (or dotted
 * sub-field) they concern, e.g. "bloomMonths: CSU says Jul–Aug" or "soilPreferences.pH: …".
 * Bare sub-field names ("fertility …") and slash lists ("planting.depth/season …") are
 * understood too; a note is listed under its first path and flags the others. A bare field
 * name (older records) flags the field without a note.
 * @param {object|null|undefined} traits
 * @returns {{byPath: Map<string, Array<string>>, general: Array<string>}} `byPath` maps a field
 *   ("growthRate") or sub-field ("soilPreferences.pH") to its notes; `general` holds notes that
 *   don't start with a known field name.
 */
export function parseTraitsReview(traits) {
  const byPath = new Map();
  const general = [];
  const entries = traits && Array.isArray(traits.needsReview) ? traits.needsReview : [];
  for (const entry of entries) {
    if (typeof entry !== 'string' || !entry.trim()) {
      continue;
    }
    const text = entry.trim();
    const lead = text.match(/^([A-Za-z]+)(?:\.([A-Za-z]+(?:\/[A-Za-z]+)*))?/);
    let paths = [];
    if (lead && TRAIT_RESEARCH_FIELDS.includes(lead[1])) {
      paths = lead[2] ? lead[2].split('/').map((sub) => `${lead[1]}.${sub}`) : [lead[1]];
    } else if (lead && !lead[2] && Object.hasOwn(TRAIT_SUBFIELD_PARENTS, lead[1])) {
      paths = [`${TRAIT_SUBFIELD_PARENTS[lead[1]]}.${lead[1]}`];
    }
    if (paths.length === 0) {
      general.push(text);
      continue;
    }
    for (const path of paths) {
      if (!byPath.has(path)) {
        byPath.set(path, []);
      }
    }
    if (text !== lead[0] || paths.length > 1) {
      byPath.get(paths[0]).push(text);
    }
  }
  return { byPath, general };
}

/**
 * Returns the review paths that apply to a field (or one sub-field) of a parsed review map.
 * A whole-field entry covers its sub-fields; without `sub`, sub-field entries count too.
 * @param {Map<string, Array<string>>} byPath From `parseTraitsReview`.
 * @param {string} field
 * @param {string} [sub]
 * @returns {Array<string>}
 */
export function getTraitReviewPaths(byPath, field, sub) {
  return [...byPath.keys()].filter((path) =>
    sub ? path === field || path === `${field}.${sub}` : path === field || path.startsWith(`${field}.`)
  );
}

/**
 * Returns the fields that don't apply to the plant: those listed in `traits.notApplicable`
 * (e.g. bloom months for a conifer), plus bloom months and first-season bloom when the plant is
 * non-flowering (`flowering: "none"`). Such fields stay null and show as "Not applicable".
 * @param {object|null|undefined} traits
 * @returns {Set<string>}
 */
export function getNotApplicableFields(traits) {
  const list = traits && Array.isArray(traits.notApplicable) ? traits.notApplicable : [];
  const fields = new Set(list.filter((f) => typeof f === 'string' && TRAIT_RESEARCH_FIELDS.includes(f)));
  if (traits && traits.flowering === 'none') {
    for (const field of ['bloomMonths', 'firstSeasonBloom']) {
      if (traits[field] === null || traits[field] === undefined) {
        fields.add(field);
      }
    }
  }
  return fields;
}

/**
 * Returns a gallery photo's stage caption, e.g. "Flowering · close-up", "Wide shot", or ''.
 * @param {{stage?: string, framing?: string}|null|undefined} item
 * @returns {string}
 */
export function formatPhotoStageLabel(item) {
  if (!item) {
    return '';
  }
  const stage = typeof item.stage === 'string' ? item.stage.trim() : '';
  const framing = typeof item.framing === 'string' ? item.framing.trim() : '';
  const stageLabel = stage ? labelFor(PHOTO_STAGE_LABELS, stage) || stage.charAt(0).toUpperCase() + stage.slice(1) : '';
  const framingLabel = framing ? labelFor(PHOTO_FRAMING_LABELS, framing) || framing : '';
  if (stageLabel && framingLabel) {
    return `${stageLabel} · ${framingLabel}`;
  }
  const only = stageLabel || framingLabel;
  return only ? only.charAt(0).toUpperCase() + only.slice(1) : '';
}

/**
 * Returns the caption for a missing-stage placeholder tile.
 * @param {string} stage e.g. "seedling"
 * @returns {string} e.g. "Seedling photo needed — manual image search may be needed"
 */
export function formatMissingStageCaption(stage) {
  const label = formatPhotoStageLabel({ stage }) || 'Growth-stage';
  return `${label} photo needed — manual image search may be needed`;
}

/**
 * Normalizes a botanical name for comparison: drops "(aka …)" notes, unifies hybrid "x"/"×",
 * collapses whitespace, and lower-cases.
 * @param {string} name
 * @returns {string}
 */
function normalizeTaxonName(name) {
  return String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s[x×]\s/gi, ' × ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Whether a photo's exact `taxon` should be shown: when the entry is genus-only or lists several
 * taxa (commas, slashes, "spp."), or the taxon differs from the entry's botanical name.
 * @param {object} plant
 * @param {{taxon?: string}|null|undefined} item
 * @returns {boolean}
 */
export function shouldShowPhotoTaxon(plant, item) {
  const taxon = item && typeof item.taxon === 'string' ? item.taxon.trim() : '';
  if (!taxon) {
    return false;
  }
  const botanical = plant && plant.botanical ? String(plant.botanical) : '';
  if (plant && plant.isGenusOnly) {
    return true;
  }
  if (/[,/]|\bspp?\./i.test(botanical.replace(/\([^)]*\)/g, ''))) {
    return true;
  }
  return normalizeTaxonName(taxon) !== normalizeTaxonName(botanical);
}

/**
 * Joins list values with "; " for CSV cells (blank entries dropped).
 * @param {unknown} list
 * @param {(v: string) => string} [map]
 * @returns {string}
 */
function joinList(list, map = (v) => v) {
  return Array.isArray(list) ? list.filter((v) => v !== null && v !== undefined && v !== '').map(map).join('; ') : '';
}

/**
 * CSV columns for researched traits (blank = unknown / not researched). `field` is the research
 * field a column shows, so fields listed in `notApplicable` export as "Not applicable".
 */
const TRAIT_CSV_COLUMNS = [
  { header: 'Traits research scope', get: (t) => (t.researchScope === 'genus' ? 'Genus' : t.researchScope === 'species' ? 'Species' : '') },
  { header: 'Native range', field: 'nativeRange', get: (t) => t.nativeRange },
  { header: 'Habitat', field: 'habitat', get: (t) => joinList(t.habitat) },
  { header: 'Flowering', field: 'flowering', get: (t) => labelFor(FLOWERING_LABELS, t.flowering) || t.flowering },
  { header: 'Bloom months', field: 'bloomMonths', get: (t) => formatMonthRanges(t.bloomMonths) },
  { header: 'First-season bloom', field: 'firstSeasonBloom', get: (t) => formatYesNo(t.firstSeasonBloom) },
  { header: 'Grass', field: 'grass', get: (t) => formatYesNo(t.grass) },
  { header: 'Fall color', field: 'fallColor', get: (t) => formatYesNo(t.fallColor) },
  { header: 'Fall color note', get: (t) => t.fallColorNote },
  { header: 'Japanese beetle resistant', field: 'japaneseBeetle', get: (t) => formatYesNo(t.japaneseBeetle?.resistant) },
  { header: 'Attracts Japanese beetle', field: 'japaneseBeetle', get: (t) => formatYesNo(t.japaneseBeetle?.attracts) },
  { header: 'Hosts birds', field: 'hostsBirds', get: (t) => formatYesNo(t.hostsBirds) },
  { header: 'Birds note', get: (t) => t.birdsNote },
  { header: 'Hosts beneficial insects', field: 'beneficialInsects', get: (t) => formatYesNo(t.beneficialInsects) },
  { header: 'Insects note', get: (t) => t.insectsNote },
  { header: 'Soil texture', field: 'soilPreferences', get: (t) => joinList(t.soilPreferences?.texture, (v) => labelFor(SOIL_TEXTURE_LABELS, v) || v) },
  { header: 'Soil drainage', field: 'soilPreferences', get: (t) => t.soilPreferences?.drainage },
  { header: 'Soil pH', field: 'soilPreferences', get: (t) => t.soilPreferences?.pH },
  { header: 'Soil fertility', field: 'soilPreferences', get: (t) => labelFor(FERTILITY_LABELS, t.soilPreferences?.fertility) || t.soilPreferences?.fertility },
  { header: 'Soil health', field: 'soilHealth', get: (t) => t.soilHealth },
  { header: 'Planting methods (best first)', field: 'plantingMethods', get: (t) => formatPlantingMethods(t.plantingMethods) },
  { header: 'Planting season', field: 'planting', get: (t) => t.planting?.season },
  { header: 'Planting depth', field: 'planting', get: (t) => t.planting?.depth },
  { header: 'Planting amendment', field: 'planting', get: (t) => t.planting?.amendment },
  { header: 'Watering after planting', field: 'planting', get: (t) => t.planting?.watering },
  { header: 'Growth rate', field: 'growthRate', get: (t) => labelFor(GROWTH_RATE_LABELS, t.growthRate) || t.growthRate },
  { header: 'Seasons to establish', field: 'seasonsToEstablish', get: (t) => t.seasonsToEstablish },
  { header: 'Traits notes', get: (t) => t.notes },
  { header: 'Traits needing review', get: (t) => joinList(t.needsReview) },
  {
    header: 'Traits sources',
    get: (t) =>
      joinList(
        Array.isArray(t.sources) ? t.sources.filter((s) => s && (s.title || s.url)) : [],
        (s) => [s.title, s.url ? `<${s.url}>` : ''].filter(Boolean).join(' ')
      ),
  },
];

const CSV_COLUMNS = [
  { header: 'Botanical name', get: (p) => p.botanical },
  { header: 'Common name', get: (p) => p.common },
  { header: 'Category', get: (p) => p.category },
  { header: 'Very dry (D)', get: (p) => p.veryDry },
  { header: 'Ground cover (GC)', get: (p) => p.groundCover },
  { header: 'Biennial (B)', get: (p) => p.biennial },
  {
    header: 'Plant portrait (PP)',
    get: (p) => (p.plantPortrait === true ? 'Yes' : p.plantPortrait || ''),
  },
  { header: 'CO native', get: (p) => p.coNative },
  { header: 'Evergreen / winter interest', get: (p) => p.winterInterest },
  { header: 'Invasive / aggressive', get: (p) => p.invasive },
  { header: 'Status notes', get: (p) => p.statusNotes },
  { header: 'Book notes', get: (p) => p.bookNotes },
  { header: 'Source', get: (p) => p.source },
  { header: 'Mature height', get: (p) => p.matureHeight },
  { header: 'Mature width', get: (p) => p.matureWidth },
  { header: 'Size notes', get: (p) => p.sizeNote },
  { header: 'CO native species', get: (p) => p.nativeSpp },
  { header: 'Non-native species', get: (p) => p.nonNativeSpp },
  ...TRAIT_CSV_COLUMNS.map(({ header, field, get }) => ({
    header,
    get: (p) => {
      const traits = getPlantTraits(p);
      if (!traits) {
        return '';
      }
      if (field && getNotApplicableFields(traits).has(field)) {
        return 'Not applicable';
      }
      return get(traits);
    },
  })),
  {
    header: 'Missing photo stages',
    get: (p) =>
      joinList(Array.isArray(p.missingStages) ? p.missingStages : [], (s) => formatPhotoStageLabel({ stage: s }) || s),
  },
];

const NON_ITALIC_RANKS = new Set(['var.', 'subsp.', 'ssp.', 'f.', 'cv.', 'spp.', 'sp.']);

/**
 * Returns a compact label for a source citation, for narrow table cells and badges:
 * "The Undaunted Garden, p. 42" -> "p. 42"; other sources are shortened to 24 characters.
 * @param {string|null|undefined} source
 * @returns {string}
 */
export function formatSourceShort(source) {
  if (!source) {
    return '';
  }
  const text = String(source).trim();
  if (/^The Undaunted Garden, p\. ?\d+/i.test(text)) {
    return text.replace(/^The Undaunted Garden, /i, '');
  }
  return text.length > 24 ? `${text.slice(0, 23).trimEnd()}…` : text;
}

/**
 * Escapes HTML special characters so untrusted strings render safely as text.
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) {
    return '';
  }
  return String(str).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Formats a botanical segment (without `(aka ...)` annotations) using `<i>` tags
 * for Latin genus/species words while keeping cultivars, ranks, and `×` unitalicized.
 * @param {string} segment
 * @returns {string}
 */
function formatBotanicalSegment(segment) {
  const tokens = segment.match(/'[^']*'|\s+|,|[^\s,']+/g);
  if (!tokens) {
    return '';
  }

  let html = '';
  let latinRun = [];

  const flushLatinRun = () => {
    if (latinRun.length === 0) {
      return;
    }
    html += `<i>${escapeHtml(latinRun.join(' '))}</i>`;
    latinRun = [];
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];

    if (/^\s+$/.test(token)) {
      if (latinRun.length === 0) {
        html += token;
      }
      continue;
    }

    if (token === ',' || token.startsWith("'")) {
      flushLatinRun();
      // Preserve single space before a cultivar quote if preceded by Latin text
      if (token.startsWith("'") && html && !html.endsWith(' ')) {
        html += ' ';
      }
      if (token.startsWith("'") && token.endsWith("'") && token.length >= 2) {
        html += `'${escapeHtml(token.slice(1, -1))}'`;
      } else {
        html += escapeHtml(token);
      }
      continue;
    }

    if (token === 'x' || token === '×') {
      flushLatinRun();
      if (html && !html.endsWith(' ')) {
        html += ' ';
      }
      html += '×';
      continue;
    }

    if (NON_ITALIC_RANKS.has(token.toLowerCase())) {
      flushLatinRun();
      if (html && !html.endsWith(' ')) {
        html += ' ';
      }
      html += escapeHtml(token);
      continue;
    }

    // Latin word (genus, species, epithet, or abbreviated genus like "R.")
    if (latinRun.length === 0 && html && !html.endsWith(' ') && !html.endsWith(',')) {
      html += ' ';
    }
    latinRun.push(token);
  }

  flushLatinRun();
  return html;
}

/**
 * Formats a botanical name with `<i>` tags for Latin names, styled `(aka ...)`
 * annotations, `×` for hybrids, and unitalicized cultivar quotes and ranks.
 * @param {string|null|undefined} name
 * @returns {string}
 */
export function formatBotanicalHtml(name) {
  if (!name) {
    return '';
  }

  const trimmed = String(name).trim();
  const akaMatch = trimmed.match(/^(.*?)\s*\(aka\s+([^)]+)\)(.*)$/i);
  if (!akaMatch) {
    return formatBotanicalSegment(trimmed);
  }

  const [, mainPart, akaPart, trailing] = akaMatch;
  const mainHtml = formatBotanicalSegment(mainPart.trim());
  const akaHtml = formatBotanicalSegment(akaPart.trim());
  const trailingHtml = trailing ? formatBotanicalSegment(trailing) : '';

  return `${mainHtml} <span class="aka">(aka ${akaHtml})</span>${trailingHtml}`;
}

/**
 * Maps an invasive/aggressive status string to a severity key for styling.
 * @param {string|null|undefined} invasive
 * @returns {'list-a'|'list-bc'|'watch'|'aggressive'|null}
 */
export function getInvasiveSeverity(invasive) {
  if (!invasive) {
    return null;
  }
  return INVASIVE_SEVERITY_MAP[invasive] || null;
}

/**
 * Escapes a single value according to RFC-4180 CSV rules.
 * @param {unknown} value
 * @returns {string}
 */
function escapeCsvField(value) {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes an array of plant objects into an RFC-4180 compliant CSV string: the spreadsheet
 * columns, size data, researched traits (lists joined with "; ", unknown left blank), and
 * missing photo stages.
 * @param {Array<object>} plants
 * @returns {string}
 */
export function plantsToCsv(plants) {
  const headerRow = CSV_COLUMNS.map((col) => escapeCsvField(col.header)).join(',');
  const dataRows = plants.map((plant) =>
    CSV_COLUMNS.map((col) => escapeCsvField(col.get(plant))).join(',')
  );
  return [headerRow, ...dataRows].join('\r\n');
}

/**
 * Formats an array of plants into a readable plain-text nursery shopping / garden list.
 * @param {Array<object>} plants
 * @returns {string}
 */
export function plantsToPlainText(plants) {
  return plants
    .map((p) => {
      const common = p.common ? ` (${p.common})` : '';
      const size =
        p.matureHeight || p.matureWidth
          ? `${p.matureHeight || '?'} × ${p.matureWidth || '?'}`
          : '';
      const parts = [
        `${p.botanical}${common}`,
        size,
        p.category,
        p.coNative ? `CO Native: ${p.coNative}` : '',
        p.invasive ? `Status: ${p.invasive}` : '',
      ].filter(Boolean);
      return parts.join(' | ');
    })
    .join('\n');
}

/**
 * Extracts a clean botanical search term for external reference links (strips `(aka ...)`,
 * takes the first entry in comma/slash lists, and removes cultivar quotes).
 * @param {string|null|undefined} botanical
 * @returns {string}
 */
export function getReferenceSearchTerm(botanical) {
  if (!botanical) {
    return '';
  }
  let term = String(botanical)
    .replace(/\([^)]*\)/g, '')
    .split(',')[0]
    .split('/')[0]
    .replace(/'[^']*'/g, '')
    .replace(/\s+×\s+/g, ' ')
    .replace(/\s+x\s+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return term;
}
