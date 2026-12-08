const MIN_MAJORITY_COUNT = 3;
const MAJORITY_RATIO = 2;

/** The form used at least 3 times and at least twice as often as all others combined; else undefined. */
export function clearMajority<T>(counts: ReadonlyMap<T, number>): T | undefined {
  if (counts.size < 2) return undefined;
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  for (const [form, count] of counts) {
    if (count >= MIN_MAJORITY_COUNT && count >= MAJORITY_RATIO * (total - count)) return form;
  }
  return undefined;
}
