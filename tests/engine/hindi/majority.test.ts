import { describe, it, expect } from 'vitest';
import { clearMajority } from '@/engine/hindi/majority';

const m = (o: Record<string, number>) => clearMajority(new Map(Object.entries(o)));

describe('clearMajority', () => {
  it.each([
    [{ a: 9, b: 2 }, 'a'],
    [{ a: 3, b: 1 }, 'a'],
    [{ a: 2, b: 1 }, undefined],
    [{ a: 5, b: 3 }, undefined],
    [{ a: 4, b: 2 }, 'a'],
    [{ a: 6, b: 2, c: 2 }, undefined],
    [{ a: 7, b: 2, c: 1 }, 'a'],
    [{ a: 9 }, undefined],
  ])('%j -> %s', (counts, expected) => {
    expect(m(counts)).toBe(expected);
  });
});
