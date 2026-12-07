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
