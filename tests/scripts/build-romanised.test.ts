import { describe, expect, it } from 'vitest';
import { foldAccents, wordSplitOf } from '../../scripts/build-romanised';

describe('foldAccents', () => {
  it('drops accents and lowercases', () => {
    expect(foldAccents('être')).toBe('etre');
    expect(foldAccents('não')).toBe('nao');
    expect(foldAccents('Vivre')).toBe('vivre');
  });

  it('rejects words that do not fold to a-z', () => {
    expect(foldAccents('straße')).toBeUndefined();
    expect(foldAccents("aujourd'hui")).toBeUndefined();
  });
});

describe('wordSplitOf', () => {
  it('puts a word in the same split every time', () => {
    const split = wordSplitOf('vivre');
    expect(['test', 'tune', 'train']).toContain(split);
    expect(wordSplitOf('vivre')).toBe(split);
  });
});
