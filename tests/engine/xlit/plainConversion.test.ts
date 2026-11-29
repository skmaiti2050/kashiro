import { describe, it, expect } from 'vitest';
import type { ConversionSentence } from '@/engine/xlit/convertible';
import type { SpellingCandidate } from '@/engine/xlit/transliterate';
import { plainConversion } from '@/engine/xlit/plainConversion';

/** A sentence with every word token listed; `protectedWords` are the ones that do not convert. */
function sentence(text: string, protectedWords: string[] = []): ConversionSentence {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({
    span: { start: m.index!, end: m.index! + m[0].length },
    text: m[0],
    convertible: !protectedWords.includes(m[0]),
  }));
  return { paraId: 0, span: { start: 0, end: text.length }, text, words };
}

const top = (pairs: Array<[string, string]>) =>
  new Map<string, SpellingCandidate[]>(pairs.map(([w, h]) => [w, [{ text: h, score: -0.1 }, { text: `${h}x`, score: -2 }]]));

describe('plainConversion', () => {
  it('converts every word and turns the final "." into "।" when all converted', () => {
    const candidates = top([['kal', 'कल'], ['hum', 'हम'], ['bazaar', 'बाज़ार'], ['gaye', 'गए'], ['the', 'थे']]);
    expect(plainConversion(sentence('kal hum bazaar gaye the.'), candidates)).toBe('कल हम बाज़ार गए थे।');
  });

  it('keeps protected words byte-identical and the final "." when not every word converted', () => {
    const candidates = top([['kal', 'कल'], ['ne', 'ने'], ['kar', 'कर'], ['di', 'दी']]);
    const s = sentence('kal Ravi ne meeting cancel kar di.', ['Ravi', 'meeting', 'cancel']);
    expect(plainConversion(s, candidates)).toBe('कल Ravi ने meeting cancel कर दी.');
  });

  it('leaves a word with no candidates in Roman letters, and the "." with it', () => {
    const candidates = top([['kal', 'कल'], ['hum', 'हम'], ['gaye', 'गए'], ['the', 'थे']]);
    candidates.set('bazaar', []);
    expect(plainConversion(sentence('kal hum bazaar gaye the.'), candidates)).toBe('कल हम bazaar गए थे.');
  });
});
