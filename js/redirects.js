/**
 * Pure helpers for plant-ID redirects. When an entry is merged into another, its old ID (and its
 * old numeric legacyId) stays in `meta.redirects` in plants.json, mapped to the surviving plant's ID,
 * so old URLs and saved garden lists keep working. No DOM or storage access.
 */

/**
 * Resolves a raw plant ID (current slug, numeric legacyId, or redirected old ID) to a live plant ID.
 * @param {unknown} rawId
 * @param {object} lookups
 * @param {{has: (id: string) => boolean}} lookups.liveIds Set (or Map) of current plant IDs.
 * @param {Map<string, string>|null} [lookups.legacyIds] Numeric legacyId (as a string) -> plant ID.
 * @param {Record<string, string>|null} [lookups.redirects] Old ID -> current ID (`meta.redirects`).
 * @returns {string|null} The live plant ID, or null if `rawId` matches nothing.
 */
export function resolvePlantId(rawId, { liveIds, legacyIds = null, redirects = null }) {
  if (typeof rawId !== 'string' && typeof rawId !== 'number') {
    return null;
  }
  const key = String(rawId);
  if (liveIds.has(key)) {
    return key;
  }
  if (legacyIds && legacyIds.has(key)) {
    return legacyIds.get(key);
  }
  if (redirects && Object.hasOwn(redirects, key)) {
    const target = String(redirects[key]);
    // Targets are validated as live by validate_data.py; one hop only, so a bad map can't loop.
    return liveIds.has(target) ? target : null;
  }
  return null;
}

/**
 * Maps a stored list of plant IDs through `resolveId`, dropping unknown IDs and duplicates
 * while keeping first-seen order (so an old ID and its redirect target collapse into one entry).
 * @param {Array<unknown>} rawIds
 * @param {(rawId: string|number) => string|null|undefined} resolveId
 * @returns {{ids: Array<string>, migrated: boolean}} `migrated` is true if any ID was rewritten
 *   (the caller should persist the result).
 */
export function migrateIdList(rawIds, resolveId) {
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
