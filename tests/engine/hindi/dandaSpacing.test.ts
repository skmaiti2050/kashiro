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

  it.each(['है।।।', '।  श्लोक', 'है। वह', 'है।\nवह', 'see https://x.in/a ।b', 'धर्मक्षेत्रे कुरुक्षेत्रे ॥ १ ॥', 'धर्मक्षेत्रे कुरुक्षेत्रे ॥ 1 ॥'])('does not flag %j', (text) => {
    expect(findDandaSlips(para(text), undefined)).toEqual([]);
  });

  it('skips matches that overlap a lock', () => {
    expect(findDandaSlips(para('है।'), [{ start: 0, end: 3 }])).toEqual([]);
    expect(findDandaSlips(para('है।वह'), [{ start: 2, end: 3 }])).toEqual([]);
    expect(findDandaSlips(para('है ।'), [{ start: 2, end: 3 }])).toEqual([]);
    expect(findDandaSlips(para('है।।'), [{ start: 3, end: 4 }])).toEqual([]);
  });

  it('gives overlapping slips one fix', () => {
    expect(findDandaSlips(para('है ।।'), undefined).map((c) => [c.span, c.replacements])).toEqual([[{ start: 3, end: 5 }, ['॥', '।']]]);
    expect(findDandaSlips(para('है।।वह'), undefined).map((c) => [c.span, c.replacements])).toEqual([[{ start: 2, end: 4 }, ['॥', '।']]]);
    expect(findDandaSlips(para('है ॥वह'), undefined).map((c) => [c.span, c.replacements])).toEqual([[{ start: 2, end: 4 }, ['॥']]]);
  });

  it('skips a danda inside a locked URL', () => {
    const text = 'देखें https://x.in/aक।ख आज';
    expect(findDandaSlips(para(text), undefined)).toHaveLength(1);
    expect(findDandaSlips(para(text), [{ start: 6, end: 23 }])).toEqual([]);
  });

  it('leaves a verse number glued to a double danda alone', () => {
    expect(findDandaSlips(para('धर्मक्षेत्रे कुरुक्षेत्रे ॥१॥'), undefined)).toEqual([]);
    expect(findDandaSlips(para('है।वह'), undefined)).toHaveLength(1);
  });
});

describe('a pipe typed as a danda', () => {
  const offered = (text: string) => findDandaSlips(para(text), undefined);

  it.each([
    ['वह घर गया |', ' |', ['।']],
    ['वह घर गया|', '|', ['।']],
    ['वह गया | फिर आया।', ' |', ['।']],
    ['वह गया|फिर आया।', '|', ['। ']],
    ['क्या आप आएँगे? हाँ | नहीं', ' |', ['।']],
    ['पहली पंक्ति |\nदूसरी पंक्ति', ' |', ['।']],
    ['पहली पंक्ति |\r\nदूसरी पंक्ति', ' |', ['।']],
    ['वह करं |', ' |', ['।']],
  ])('offers %j', (text, original, replacements) => {
    const found = offered(text);
    expect(found).toHaveLength(1);
    expect(found[0].original).toBe(original);
    expect(found[0].replacements).toEqual(replacements);
    expect(found[0].kind).toBe('Punctuation');
    expect(found[0].message).toBe('Use । for a sentence end, not |.');
  });

  // Each of these is excluded by the rule itself: no lock is passed.
  it.each(['घर | समाचार | खेल', 'ls | grep', '१२ | ३४', '| शुरू यहाँ'])('does not offer %j', (text) => {
    expect(offered(text)).toEqual([]);
  });

  it('skips a pipe inside a locked span', () => {
    const text = 'वह घर गया |';
    const start = text.indexOf(' |');
    expect(offered(text)).toHaveLength(1);
    expect(findDandaSlips(para(text), [{ start, end: start + 2 }])).toEqual([]);
  });

  it('offers nothing in a Markdown pipe table without leading pipes', () => {
    expect(offered('नाम | शहर\n--- | ---\nराम | दिल्ली')).toEqual([]);
    expect(offered('नाम | शहर\n|:---|---:|\nराम | दिल्ली')).toEqual([]);
    expect(offered('नाम | शहर\n:-: | ---\nराम | दिल्ली')).toEqual([]);
  });

  // The trailing "x" makes the delimiter test fail, which is the case that used to backtrack quadratically.
  it('checks a line of 40,000 spaces around a pipe in linear time', () => {
    const text = `${' '.repeat(40_000)}-|${' '.repeat(40_000)}x`;
    const start = performance.now();
    findDandaSlips(para(text), undefined);
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('still offers a sentence-end pipe when no line is a table delimiter row', () => {
    expect(offered('वह गया |\n--- नोट')).toHaveLength(1);
  });

  it('does not offer a pipe inside locked inline code', () => {
    const text = 'चलाएँ `क | ख` अभी';
    expect(offered(text)).toHaveLength(1);
    expect(findDandaSlips(para(text), [{ start: 6, end: text.indexOf('`', 7) + 1 }])).toEqual([]);
  });

  // Option A: the rule has no quote check, so a quoted choice is offered (review-only, one dismissal).
  it('offers a quoted single choice, as option A accepts', () => {
    const found = offered('"हाँ | नहीं"');
    expect(found).toHaveLength(1);
    expect(found[0].original).toBe(' |');
  });

  it('offers one fix for two spaces before the pipe', () => {
    const found = offered('वह घर गया  |');
    expect(found).toHaveLength(1);
    expect(found[0].original).toBe('  |');
    expect(found[0].replacements).toEqual(['।']);
  });

  it('does not offer a pipe before a danda (the rule: no letter after it), so nothing doubles', () => {
    expect(offered('है | ।')).toEqual([]);
  });
});
