/**
 * Local-calendar date helpers.
 *
 * `new Date().toISOString().split('T')[0]` is the UTC date — in India
 * (UTC+5:30) it reports "yesterday" between 00:00 and 05:29 local time,
 * which put GST invoice/booking/payment dates a day early. Always build
 * yyyy-mm-dd strings from LOCAL components instead.
 */
export function toLocalISODate(input: Date = new Date()): string {
  const base = input instanceof Date && !Number.isNaN(input.getTime()) ? input : new Date();
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayLocalISO(): string {
  return toLocalISODate(new Date());
}

/** yyyy-mm-dd for "now minus N days" in local time. */
export function localISODateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toLocalISODate(d);
}
