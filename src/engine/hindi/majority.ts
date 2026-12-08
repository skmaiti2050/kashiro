const MIN_MAJORITY_COUNT = 3;
const MAJORITY_RATIO = 2;

/** How many times each item occurs. */
export function countBy<T>(items: Iterable<T>): Map<T, number> {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

/** The form used at least 3 times and at least twice as often as all others combined; else undefined. */
export function clearMajority<T>(counts: ReadonlyMap<T, number>): T | undefined {
  if (counts.size < 2) return undefined; // one form: nothing to flag
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  for (const [form, count] of counts) {
    if (count >= MIN_MAJORITY_COUNT && count >= MAJORITY_RATIO * (total - count)) return form;
  }
  return undefined;
}
