import { describe, it, expect } from 'vitest';
import { findDigitMix } from '@/engine/hindi/digitMix';
import type { Paragraph, Span } from '@/engine/types';

const make = (texts: string[]): Paragraph[] => texts.map((text, id) => ({ id, text }));
const none = new Map<number, Span[]>();
const dev = ['कक्षा १२ में', 'पृष्ठ ४५', 'वर्ष २०२४'];

describe('findDigitMix', () => {
  it('flags Western digits in a Devanagari-digit document', () => {
    const found = findDigitMix(make([...dev, 'अध्याय 7']), none);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'Style', original: '7', replacements: ['७'], span: { start: 7, end: 8 } });
    expect(found[0].message).toBe('This document writes 3 numbers in Devanagari digits and 1 in Western digits.');
  });

  it('flags Devanagari digits in a Western-digit document', () => {
    const found = findDigitMix(make(['class 12', 'page 45', 'year 2024', 'अध्याय १२']), none);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ original: '१२', replacements: ['12'] });
  });

  it('skips mixed, decimal, grouped, attached, negative and locked numbers', () => {
    const odd = ['४5', '2.5', '1,200', 'v2', 'https://x.in/7', '-3'];
    const locked = new Map<number, Span[]>([[4, [{ start: 0, end: 14 }]]]);
    expect(findDigitMix(make([...dev, ...odd]), locked)).toEqual([]);
  });

  it('needs a clear majority', () => {
    expect(findDigitMix(make(['१', '२', '3']), none)).toEqual([]);
  });
});
