import { describe, it, expect } from 'vitest';
import { createHindiEngine } from '@/engine/hindi/hindiEngine';
import { hindiCandidate, overlapsAny } from '@/engine/hindi/candidate';
import { createScriptEngines } from '@/engine/scriptEngines';
import { CheckSession } from '@/engine/session';
import { findSharedText } from '@/engine/sharedText';
import type { CheckOptions } from '@/engine/sessionTypes';

const opts: CheckOptions = { preset: 'business', variant: 'Indian', fallbackVariant: 'Indian', language: 'plaintext', dictionary: [] };
const paras = [{ id: 0, text: 'यह एक परीक्षण है।' }];

describe('createHindiEngine', () => {
  it('declares the Hindi capabilities', () => {
    expect(createHindiEngine().capabilities).toEqual({
      id: 'hi',
      proofreads: true,
      variants: [],
      hasCase: false,
      script: 'Devanagari',
      language: 'hi',
      trust: { zeroClick: true, safeKinds: 'layoutOnly', ticks: 'none' },
    });
  });

  it('finds nothing in a clean sentence', async () => {
    const result = await createHindiEngine().check(paras, opts, findSharedText(paras, opts.language, new Set()));
    expect(result).toEqual({ found: [], uncheckedParagraphs: [] });
  });
});

describe('the registry', () => {
  it('routes Devanagari to the Hindi engine', () => {
    expect(createScriptEngines().get('Devanagari')!.capabilities.id).toBe('hi');
  });

  it('a session with it no longer sets a Hindi paragraph aside', async () => {
    const s = await CheckSession.start(paras, opts, { scriptEngines: createScriptEngines() });
    expect(s.otherScriptParagraphs()).toEqual([]);
  });
});

describe('hindiCandidate and overlapsAny', () => {
  it('builds a rules candidate from the paragraph slice', () => {
    expect(hindiCandidate(paras[0]!, { start: 3, end: 6 }, ['x'], 'K', 'm')).toEqual({
      id: '0:3:6:K', paraId: 0, span: { start: 3, end: 6 }, original: 'एक ', replacements: ['x'], kind: 'K', message: 'm', source: 'rules',
    });
  });

  it('overlaps are end-exclusive', () => {
    const locks = [{ start: 5, end: 8 }];
    expect(overlapsAny({ start: 8, end: 9 }, locks)).toBe(false);
    expect(overlapsAny({ start: 7, end: 9 }, locks)).toBe(true);
    expect(overlapsAny({ start: 0, end: 5 }, locks)).toBe(false);
    expect(overlapsAny({ start: 0, end: 9 }, undefined)).toBe(false);
  });
});

describe('createHindiEngine danda rule', () => {
  it('reports a danda slip through check', async () => {
    const slip = [{ id: 0, text: 'वह घर गया ।' }];
    const result = await createHindiEngine().check(slip, opts, findSharedText(slip, opts.language, new Set()));
    expect(result.found.map((c) => c.kind)).toEqual(['Punctuation']);
  });
});

describe('overlapping rules', () => {
  it('keeps only the space-before-danda fix where a sentence-end flag would overlap it', async () => {
    const texts = [...Array<string>(9).fill('वह आया.'), 'वह गया ।', 'वह गया ।'];
    const ps = texts.map((text, id) => ({ id, text }));
    const { found } = await createHindiEngine().check(ps, opts, findSharedText(ps, opts.language, new Set()));
    for (const id of [9, 10]) {
      const inPara = found.filter((c) => c.paraId === id);
      expect(inPara).toHaveLength(1);
      expect(inPara[0].kind).toBe('Punctuation');
    }
  });
});
