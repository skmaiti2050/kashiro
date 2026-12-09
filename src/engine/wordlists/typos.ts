/**
 * The vetted typo table: misspellings that may start ticked on the simple-fixes card. Each entry is safe because the
 * typo is not an English word, a name or an identifier in any variant, so the one fix is never a wrong guess.
 *
 * To add one: add it here, then make tests/engine/typos.test.ts pass for all five variants (Harper must flag it
 * with exactly one replacement, the fix below). That test also guards against Harper upgrades changing a result.
 */
export const VETTED_TYPOS: ReadonlyMap<string, string> = new Map([
  ['teh', 'the'],
  ['neccessary', 'necessary'],
  ['succesful', 'successful'],
  ['apparantly', 'apparently'],
  ['knowlege', 'knowledge'],
  ['responsability', 'responsibility'],
]);
