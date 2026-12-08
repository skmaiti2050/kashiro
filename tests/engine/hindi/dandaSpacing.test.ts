import { describe, it, expect } from 'vitest';
import { findDandaSlips } from '@/engine/hindi/dandaSpacing';

const para = (text: string) => ({ id: 0, text });

describe('findDandaSlips', () => {
  it('flags a space before a danda', () => {
    const [c] = findDandaSlips(para('वह घर गया ।'), undefined);
    expect(c.span).toEqual({ start: 9, end: 11 });
    expect(c.replacements).toEqual(['।']);
    expect(c.kind).toBe('Punctuation');
    expect(c.message).toBe('No space before ।.');
  });

  it('flags several spaces before a double danda, naming the mark', () => {
    const [c] = findDandaSlips(para('वह आया  ॥'), undefined);
    expect(c.span).toEqual({ start: 6, end: 9 });
    expect(c.replacements).toEqual(['॥']);
    expect(c.message).toBe('No space before ॥.');
  });

  it('keeps a virama outside the span', () => {
    const [c] = findDandaSlips(para('जगत् ।'), undefined);
    expect(c.original).toBe(' ।');
    expect(c.replacements).toEqual(['।']);
  });

  it('flags a missing space after a danda', () => {
    const [c] = findDandaSlips(para('है।वह आया'), undefined);
    expect(c.span).toEqual({ start: 2, end: 3 });
    expect(c.replacements).toEqual(['। ']);
    expect(c.message).toBe('Add a space after ।.');
  });

  it('flags two dandas in a row', () => {
    const [c] = findDandaSlips(para('है।।'), undefined);
    expect(c.span).toEqual({ start: 2, end: 4 });
    expect(c.replacements).toEqual(['॥', '।']);
    expect(c.message).toBe('Two । in a row: use ॥ for a verse end, or one ।.');
  });

  it.each(['है।।।', '।  श्लोक', 'है। वह', 'है।\nवह', 'see https://x.in/a ।b'])('does not flag %j', (text) => {
    expect(findDandaSlips(para(text), undefined)).toEqual([]);
  });

  it('skips matches that overlap a lock', () => {
    expect(findDandaSlips(para('है।'), [{ start: 0, end: 3 }])).toEqual([]);
    expect(findDandaSlips(para('है।वह'), [{ start: 2, end: 3 }])).toEqual([]);
    expect(findDandaSlips(para('है ।'), [{ start: 2, end: 3 }])).toEqual([]);
    expect(findDandaSlips(para('है।।'), [{ start: 3, end: 4 }])).toEqual([]);
  });
});
