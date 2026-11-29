import { describe, it, expect } from 'vitest';
import type { ConversionSentence } from '@/engine/xlit/convertible';
import type { SpellingCandidate } from '@/engine/xlit/transliterate';
import { passesConversionGuard } from '@/engine/xlit/conversionGuard';

function sentence(text: string, protectedWords: string[] = []): ConversionSentence {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({
    span: { start: m.index!, end: m.index! + m[0].length },
    text: m[0],
    convertible: !protectedWords.includes(m[0]),
  }));
  return { paraId: 0, span: { start: 0, end: text.length }, text, words };
}

const c = (...texts: string[]): SpellingCandidate[] => texts.map((text, i) => ({ text, score: -i }));
const candidates = new Map<string, SpellingCandidate[]>([
  ['kal', c('कल')],
  ['hum', c('हम')],
  ['bazaar', c('बाज़ार')],
  ['gaye', c('गए')],
  ['the', c('थे')],
]);
const original = sentence('kal hum bazaar gaye the.');

describe('passesConversionGuard', () => {
  it('passes the plain conversion', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम बाज़ार गए थे।'.normalize('NFD'))).toBe(true);
  });
  it('passes a decomposed nukta (NFC-equal)', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम बाज\u093C\u0000'.slice(0, -1) + 'ार गए थे।'.normalize('NFD'))).toBe(true);
  });
  it('a reply that converts no word falls back (Task 9: the helper echoed the sentence)', () => {
    expect(passesConversionGuard(original, candidates, 'kal hum bazaar gaye the.')).toBe(false);
  });
  it('a reply that leaves some convertible words as written passes', () => {
    expect(passesConversionGuard(original, candidates, 'कल hum बाज़ार gaye the.')).toBe(true);
  });
  it('a dropped word falls back', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम बाज़ार गए।')).toBe(false);
  });
  it('an added word', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम सब बाज़ार गए थे।')).toBe(false);
  });
  it('reordered words', () => {
    expect(passesConversionGuard(original, candidates, 'हम कल बाज़ार गए थे।')).toBe(false);
  });
  it('an unlisted spelling falls back', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम बजार गए थे।')).toBe(false);
  });
  it('a word left unconverted passes, keeping the "."', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम bazaar गए थे.')).toBe(true);
  });
  it('a full stop turned to "।" with a word unconverted falls back', () => {
    expect(passesConversionGuard(original, candidates, 'कल हम bazaar गए थे।')).toBe(false);
  });
  it('a protected word changed', () => {
    const s = sentence('Ravi kal gaye.', ['Ravi']);
    const cands = new Map([['kal', c('कल')], ['gaye', c('गए')]]);
    expect(passesConversionGuard(s, cands, 'रवि कल गए।')).toBe(false);
    expect(passesConversionGuard(s, cands, 'Ravi कल गए.')).toBe(true);
  });
  it('a changed comma', () => {
    const s = sentence('kal, hum gaye.');
    const cands = new Map([['kal', c('कल')], ['hum', c('हम')], ['gaye', c('गए')]]);
    expect(passesConversionGuard(s, cands, 'कल, हम गए।')).toBe(true);
    expect(passesConversionGuard(s, cands, 'कल; हम गए।')).toBe(false);
  });
});
