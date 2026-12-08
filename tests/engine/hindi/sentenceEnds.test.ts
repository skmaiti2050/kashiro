import { describe, it, expect } from 'vitest';
import { findSentenceEndMix } from '@/engine/hindi/sentenceEnds';
import type { Paragraph, Span } from '@/engine/types';

const make = (texts: string[]): Paragraph[] => texts.map((text, id) => ({ id, text }));
const rep = (text: string, n: number) => Array<string>(n).fill(text);
const none = new Map<number, Span[]>();

describe('findSentenceEndMix', () => {
  it('flags the full stops in a danda document', () => {
    const found = findSentenceEndMix(make([...rep('वह आया।', 9), ...rep('वह गया.', 2)]), none);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ kind: 'Style', replacements: ['।'], original: '.', span: { start: 6, end: 7 } });
    expect(found[0].message).toBe('This document ends 9 sentences with । and 2 with ..');
  });

  it('flags the dandas in a full-stop document', () => {
    const found = findSentenceEndMix(make([...rep('वह आया.', 9), ...rep('वह गया।', 2)]), none);
    expect(found).toHaveLength(2);
    expect(found[0].replacements).toEqual(['.']);
    expect(found[0].message).toBe('This document ends 9 sentences with . and 2 with ।.');
  });

  it('counts a mark glued to the next word', () => {
    const found = findSentenceEndMix(make([...rep('वह आया।', 3), 'है.वह']), none);
    expect(found).toHaveLength(1);
    expect(found[0].span).toEqual({ start: 2, end: 3 });
  });

  it('does not count an abbreviation full stop', () => {
    expect(findSentenceEndMix(make([...rep('डॉ. शर्मा आए।', 3)]), none)).toEqual([]);
  });

  it('does not count a locked mark or a Latin-preceded one', () => {
    const locks = new Map<number, Span[]>([[3, [{ start: 0, end: 10 }]]]);
    const paras = make([...rep('वह आया।', 3), 'मूल्य 2.5 है।', 'Hello.']);
    expect(findSentenceEndMix(paras, locks)).toEqual([]);
    expect(findSentenceEndMix(make(['मूल्य 2.5 है।', ...rep('वह आया।', 2), 'Hello.']), none)).toEqual([]);
  });

  it('stays quiet without a clear majority', () => {
    expect(findSentenceEndMix(make([...rep('वह आया।', 5), ...rep('वह गया.', 3)]), none)).toEqual([]);
  });

  it('does not treat a dot between Devanagari digits as a sentence end', () => {
    const paras = make([...rep('वह आया।', 9), 'मूल्य १.५ है।', 'कुल १२. फिर आया।']);
    expect(findSentenceEndMix(paras, none)).toEqual([]);
  });
});
