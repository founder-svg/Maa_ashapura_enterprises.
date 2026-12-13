/**
 * Safe sequential document numbering.
 *
 * Bug fixed: document numbers were derived from `collection.length + offset`
 * (e.g. `BK-2026-${String(bookings.length + 92)}`). Deleting any record made
 * the next record REUSE an existing number (duplicate BK/REC/DEL/VCH codes,
 * which breaks audit/Tally references). Numbers must be based on the maximum
 * existing suffix + 1 — and for invoices, also on a persisted high-water
 * counter so deleting the newest invoice cannot reuse its number either.
 */

/** Extracts the trailing integer from codes like "BK-2026-092" / "REC-0083". */
export function trailingNumber(code: unknown): number {
  if (code === null || code === undefined) return 0;
  const match = String(code).match(/(\d+)\s*$/);
  if (!match) return 0;
  const n = Number(match[1]);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Next code = max(existing trailing numbers, floor) + 1, formatted by `make`.
 * `floor` preserves legacy series offsets (pass offset-1 to keep continuity).
 */
export function nextSequentialCode(
  existingCodes: Array<string | null | undefined>,
  make: (n: number) => string,
  floor = 0
): string {
  let max = floor;
  for (const code of existingCodes || []) {
    const n = trailingNumber(code);
    if (n > max) max = n;
  }
  return make(max + 1);
}

/**
 * GAPLESS GST invoice numbering (compliance requirement):
 * returns the LOWEST missing positive integer among active invoice numbers.
 * Example: active {001, 002, 004} -> 003 (a deleted 003 is reused, NOT skipped
 * to 005). Once 003 is filled, next is 005.
 *
 * Width: preserves the trailing-digit width already in use (existing series
 * like MAE/2026-27/00029 stays zero-padded to 5); a fresh series uses 3
 * (001, 002, ...). Pass `existingNumbers` = ACTIVE invoices only
 * (non-deleted; callers should also exclude Cancelled).
 */
export function getNextAvailableInvoiceNumber(
  existingNumbers: Array<string | null | undefined>,
  opts?: { prefix?: string; width?: number }
): string {
  const prefix = opts?.prefix ?? 'MAE/2026-27/';
  const used = new Set<number>();
  let detectedWidth = 0;
  for (const code of existingNumbers || []) {
    if (!code) continue;
    const normCode = String(code).trim();
    if (prefix && normCode.includes('/') && !normCode.startsWith(prefix)) continue;
    const m = normCode.match(/(\d+)\s*$/);
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) {
      used.add(n);
      if (m[1].length > detectedWidth) detectedWidth = m[1].length;
    }
  }
  let next = 1;
  while (used.has(next)) next++;
  const width = opts?.width ?? Math.max(3, detectedWidth);
  return `${prefix}${next.toString().padStart(width, '0')}`;
}

const COUNTER_PREFIX = 'mae_number_counter:';

/**
 * Monotonic persisted counter combined with the max existing suffix.
 * Used for GST invoice numbers, which must never be reused even if the
 * latest invoice is deleted.
 */
export function nextPersistedNumber(
  counterKey: string,
  existingCodes: Array<string | null | undefined>,
  floor = 0
): number {
  let max = floor;
  for (const code of existingCodes || []) {
    const n = trailingNumber(code);
    if (n > max) max = n;
  }
  try {
    const stored = Number(localStorage.getItem(COUNTER_PREFIX + counterKey) || 0);
    if (Number.isFinite(stored) && stored > max) max = stored;
    const next = max + 1;
    localStorage.setItem(COUNTER_PREFIX + counterKey, String(next));
    return next;
  } catch {
    return max + 1;
  }
}
