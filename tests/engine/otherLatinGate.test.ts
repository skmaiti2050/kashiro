import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isOtherLatinSentence } from '../../src/engine/otherLatin';
import { sentenceSpans } from '../../src/engine/sentences';
import { OTHER_LATIN_SENTENCES } from '../fixtures/otherLatinSentences';

// The gate of #40 (spec §5): the Dakshina half lives in scripts/measure-other-latin.ts.
const ROOT = path.resolve(__dirname, '../..');
const REFERENCE = path.join(ROOT, 'trust/reference');
// The English inputs trust/make_corpus.py writes (gitignored, so only checked once generated).
const TRUST_CORPUS = ['prose.txt', 'prose.md', 'paper.txt', 'paper.md'].map((f) => path.join(ROOT, 'trust/corpus', f));

function referenceTextFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return referenceTextFiles(full);
    return /\.(md|txt)$/.test(entry.name) && entry.name !== 'README.md' ? [full] : [];
  });
}

function caughtSentences(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return sentenceSpans(text)
    .map((span) => text.slice(span.start, span.end))
    .filter((sentence) => isOtherLatinSentence(sentence));
}

describe('other-Latin gate: hand-written sentences', () => {
  it.each(Object.keys(OTHER_LATIN_SENTENCES))('catches nine in ten or more of the %s sentences', (language) => {
    const sentences = OTHER_LATIN_SENTENCES[language as keyof typeof OTHER_LATIN_SENTENCES];
    const missed = sentences.filter((sentence) => !isOtherLatinSentence(sentence));
    expect(sentences.length).toBeGreaterThanOrEqual(20);
    expect(missed.length / sentences.length, `missed: ${missed.join(' | ')}`).toBeLessThanOrEqual(0.1);
  });
});

describe('other-Latin gate: English never caught', () => {
  it.each(referenceTextFiles(REFERENCE).map((f) => path.relative(ROOT, f)))('%s', (file) => {
    expect(caughtSentences(path.join(ROOT, file))).toEqual([]);
  });

  it.skipIf(!TRUST_CORPUS.every(existsSync))('the generated trust corpus English inputs', () => {
    expect(TRUST_CORPUS.flatMap(caughtSentences)).toEqual([]);
  });
});
