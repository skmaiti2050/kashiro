import { describe, it, expect } from 'vitest';
import { transliterateWord, type XlitModel } from '@/engine/xlit/transliterate';

// Target ids: 0 eos, 1 banned, 2 क, 3 ि, 4 ी, 5 ल, 6 क़ (precomposed), 7 क + nukta (decomposed)
const EOS = 0;
const BANNED = 1;
const target = ['</s>', 'X', 'क', 'ि', 'ी', 'ल', 'क़', 'क़'];
const NONE = -Infinity; // ids a row leaves out can never be chosen

/** Builds a fake model from a table: generated tokens so far ("2,3") -> { tokenId: logProb }. */
function fakeModel(table: Record<string, Record<number, number>>, seen: number[][] = []): XlitModel {
  return {
    vocab: { source: { k: 1, i: 2, l: 3, a: 4 }, target, eos: EOS, hindiTag: 9, banned: [BANNED] },
    encode: async () => null,
    step: async (_encoded, prefixes) =>
      prefixes.map((prefix) => {
        seen.push(prefix);
        const row = table[prefix.slice(1).join(',')] ?? {};
        return target.map((_, id) => row[id] ?? NONE);
      }),
  };
}

describe('transliterateWord', () => {
  it('returns the best candidates first', async () => {
    const model = fakeModel({
      '': { 2: 0 },
      '2': { 3: -0.1, 4: -0.5 },
      '2,3': { [EOS]: 0 },
      '2,4': { [EOS]: 0 },
    });
    const found = await transliterateWord(model, 'ki', { results: 2 });
    expect(found.map((c) => c.text)).toEqual(['कि', 'की']);
    expect(found[0].score).toBeGreaterThan(found[1].score);
  });

  it('gives no candidates for a character outside the source vocabulary', async () => {
    expect(await transliterateWord(fakeModel({}), 'ki9')).toEqual([]);
  });

  it('does not finish a low-ranked end token', async () => {
    const model = fakeModel({
      '': { 2: -1, 5: -1.1, [EOS]: -1.2 }, // eos is rank 2, width is 2
      '2': { [EOS]: -0.1 },
      '5': { [EOS]: -0.1 },
    });
    const found = await transliterateWord(model, 'k', { width: 2 });
    expect(found.map((c) => c.text)).toEqual(['क', 'ल']);
  });

  it('divides by the generated tokens including the final eos, not the start eos', async () => {
    const model = fakeModel({
      '': { 2: -0.3 },
      '2': { 5: -0.3 },
      '2,5': { [EOS]: -0.3 },
    });
    const [best] = await transliterateWord(model, 'kal', { width: 1 });
    expect(best.text).toBe('कल');
    expect(best.score).toBeCloseTo(-0.3, 10);
  });

  it('never generates a banned id', async () => {
    const seen: number[][] = [];
    const model = fakeModel({ '': { [BANNED]: 0, 2: -1 }, '2': { [BANNED]: 0, [EOS]: -1 } }, seen);
    const found = await transliterateWord(model, 'k');
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((c) => !c.text.includes('X'))).toBe(true);
    expect(seen.flat()).not.toContain(BANNED);
  });

  it('forces an end at maxLength', async () => {
    const seen: number[][] = [];
    const row = { 2: -0.1 }; // the model never ends on its own
    const model = fakeModel({ '': row, '2': row, '2,2': { 2: -0.1, [EOS]: -5 } }, seen);
    const found = await transliterateWord(model, 'k', { width: 2, maxLength: 3 });
    expect(found[0].text).toBe('कक'); // two symbols plus the forced eos make 3 tokens
    expect(Math.max(...seen.map((prefix) => prefix.length))).toBe(3); // start eos + 2 symbols
  });

  it('returns NFC text without duplicates', async () => {
    const model = fakeModel({
      '': { 6: -0.1, 7: -0.2 },
      '6': { [EOS]: 0 },
      '7': { [EOS]: 0 },
    });
    const found = await transliterateWord(model, 'k');
    const texts = found.map((c) => c.text);
    expect(texts.filter((t) => t === 'क़')).toHaveLength(1);
    expect(texts.every((t) => t === t.normalize('NFC'))).toBe(true);
  });
});
