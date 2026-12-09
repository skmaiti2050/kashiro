import { describe, it, expect } from 'vitest';
import { VETTED_TYPOS } from '@/engine/wordlists/typos';
import { createLinter } from '@/engine/linter';
import { isSlipFix } from '@/engine/wordFlags';

const VARIANTS = ['American', 'British', 'Canadian', 'Australian', 'Indian'] as const;

describe('VETTED_TYPOS', () => {
  it('holds exactly the six vetted entries', () => {
    expect([...VETTED_TYPOS]).toEqual([
      ['teh', 'the'],
      ['neccessary', 'necessary'],
      ['succesful', 'successful'],
      ['apparantly', 'apparently'],
      ['knowlege', 'knowledge'],
      ['responsability', 'responsibility'],
    ]);
  });

  // Guards against Harper upgrades: if Harper stops flagging a typo or suggests more than the fix, this fails.
  it('is still flagged by Harper with exactly the table fix in every variant (guards against Harper upgrades)', async () => {
    for (const variant of VARIANTS) {
      const linter = await createLinter(variant);
      try {
        for (const [typo, fix] of VETTED_TYPOS) {
          const found = await linter.lintParagraphs([{ id: 0, text: `We said ${typo} yesterday.` }], 'plaintext');
          const c = found.find((x) => x.original === typo);
          const label = `${variant}: ${typo}`;
          expect(c, label).toBeDefined();
          expect(['Spelling', 'Typo'], label).toContain(c!.kind);
          expect(c!.replacements, label).toEqual([fix]);
          expect(isSlipFix(c!), label).toBe(true);
        }
      } finally {
        linter.dispose?.();
      }
    }
  }, 120_000);
});
