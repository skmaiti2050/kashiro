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

  it('skips a pair whose first word is locked', () => {
    expect(findDoubledWords(para('में में'), [{ start: 0, end: 3 }])).toEqual([]);
  });

  it('gives one candidate for a run of three', () => {
    const found = findDoubledWords(para('वह में में में गया'), undefined);
    expect(found).toHaveLength(1);
    expect(found[0].span).toEqual({ start: 3, end: 14 });
    expect(found[0].replacements).toEqual(['में']);
    expect(found[0].message).toBe('“में” repeated 3 times in a row.');
  });
});
