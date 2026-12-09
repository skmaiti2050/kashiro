/**
 * The romanised-Indian half of the other-Latin gate (#40, spec §5): for each Indian language, the share of the
 * Dakshina test split's romanised sentences that isOtherLatinSentence calls French, Spanish, German, Portuguese
 * or Italian. Each must be at most 0.5%. Prints a table, then the marker words behind the caught sentences, and
 * exits non-zero if any language fails.
 *
 * Usage: npx tsx scripts/measure-other-latin.ts <google-dakshina.csv>
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGE_CODES, parseDataset, splitOf } from './build-romanised';
import { isOtherLatinSentence } from '../src/engine/otherLatin';
import { OTHER_LATIN_MARKERS } from '../src/engine/otherLatinWords';
import { wordsOf } from '../src/engine/sentenceWords';
import { INDIAN_LANGUAGES } from '../src/engine/romanised/modelData';

const MAX_CAUGHT_SHARE = 0.005;

/** The marker words (with their language) a caught sentence contains, as "italian:sei". */
function markersIn(sentence: string): string[] {
  const words = new Set(wordsOf(sentence.normalize('NFC').toLowerCase().replaceAll('’', "'")));
  return Object.entries(OTHER_LATIN_MARKERS).flatMap(([language, markers]) =>
    [...words].filter((word) => markers.has(word)).map((word) => `${language}:${word}`),
  );
}

function main(): void {
  const [inputPath] = process.argv.slice(2);
  if (!inputPath) throw new Error('Usage: npx tsx scripts/measure-other-latin.ts <google-dakshina.csv>');
  const rows = parseDataset(readFileSync(inputPath, 'utf8')).filter((row) => splitOf(row.roman) === 'test');

  const table = ['| Language | Test sentences | Caught | Share (≤ 0.5%) | Pass |', '|---|---|---|---|---|'];
  const markerCounts = new Map<string, number>();
  let failed = false;
  for (const language of INDIAN_LANGUAGES) {
    const sentences = rows.filter((row) => row.language === LANGUAGE_CODES[language]).map((row) => row.roman);
    const caught = sentences.filter((sentence) => isOtherLatinSentence(sentence));
    for (const marker of caught.flatMap(markersIn)) {
      const key = `${language} ${marker}`;
      markerCounts.set(key, (markerCounts.get(key) ?? 0) + 1);
    }
    const share = sentences.length ? caught.length / sentences.length : 0;
    const pass = share <= MAX_CAUGHT_SHARE;
    failed ||= !pass;
    table.push(`| ${language} | ${sentences.length} | ${caught.length} | ${(share * 100).toFixed(2)}% | ${pass ? 'yes' : '**no**'} |`);
  }
  console.log(table.join('\n'));
  const responsible = [...markerCounts].sort((a, b) => b[1] - a[1]).map(([marker, n]) => `${marker}×${n}`);
  console.log(`Marker words in caught sentences: ${responsible.join(', ') || 'none'}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
