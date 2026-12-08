import { describe, it, expect } from 'vitest';
import { findDoubledWords } from '@/engine/hindi/doubledWords';

const para = (text: string) => ({ id: 0, text });

describe('findDoubledWords', () => {
  it('flags a doubled postposition', () => {
    const [c] = findDoubledWords(para('वह घर में में गया'), undefined);
    expect(c.span).toEqual({ start: 6, end: 13 });
    expect(c.replacements).toEqual(['में']);
    expect(c.kind).toBe('Repetition');
    expect(c.message).toBe('“में” twice in a row.');
  });

  it('flags a double space between the words', () => {
    const [c] = findDoubledWords(para('यह है  है'), undefined);
    expect(c.replacements).toEqual(['है']);
  });

  it.each(['धीरे धीरे से', 'कभी कभी', 'बार बार', 'में\nमें', 'मेंमें'])('leaves %j alone', (text) => {
    expect(findDoubledWords(para(text), undefined)).toEqual([]);
  });

  it('skips a pair whose second word is locked', () => {
    expect(findDoubledWords(para('में में'), [{ start: 4, end: 7 }])).toEqual([]);
  });

  it('compares after NFC but keeps the paragraph slice as original', () => {
    const text = 'म\u0947\u0902 म\u0947\u0902';
    const [c] = findDoubledWords(para(text), undefined);
    expect(c.original).toBe(text);
  });
});
