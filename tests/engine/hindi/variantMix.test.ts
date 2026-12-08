import { describe, it, expect } from 'vitest';
import { findVariantMix } from '@/engine/hindi/variantMix';
import type { Paragraph, Span } from '@/engine/types';

const make = (texts: string[]): Paragraph[] => texts.map((text, id) => ({ id, text }));
const rep = (text: string, n: number) => Array<string>(n).fill(text);
const none = new Map<number, Span[]>();

describe('findVariantMix', () => {
  it('flags the minority spelling of a word', () => {
    const found = findVariantMix(make([...rep('हिंदी', 4), 'हिन्दी']), none);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'Variant', original: 'हिन्दी', replacements: ['हिंदी'], paraId: 4 });
    expect(found[0].message).toBe('This document spells it “हिंदी” 4 times and “हिन्दी” 1 times. Use “हिंदी” if this is the same word.');
  });

  it('folds nukta spellings', () => {
    const found = findVariantMix(make([...rep('जरूर', 6), ...rep('ज़रूर', 2)]), none);
    expect(found).toHaveLength(2);
    expect(found.every((c) => c.replacements[0] === 'जरूर')).toBe(true);
  });

  it('never groups different words', () => {
    expect(findVariantMix(make([...rep('जरा', 5), 'ज़रा']), none)).toEqual([]);
    expect(findVariantMix(make([...rep('कि', 5), 'की']), none)).toEqual([]);
  });

  it('needs a clear majority', () => {
    expect(findVariantMix(make([...rep('हिंदी', 2), 'हिन्दी']), none)).toEqual([]);
  });

  it('ignores a locked minority word', () => {
    const locked = new Map<number, Span[]>([[4, [{ start: 0, end: 6 }]]]);
    expect(findVariantMix(make([...rep('हिंदी', 4), 'हिन्दी']), locked)).toEqual([]);
  });

  it('does not treat Devanagari digits as words', () => {
    expect(findVariantMix(make([...rep('१२', 4), '१३']), none)).toEqual([]);
  });
});
