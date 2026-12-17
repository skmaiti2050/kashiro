import type { Candidate, Span } from './types';
import { isRomanisedIndic, loadRomanisedModel } from './romanised/classifier';
import { nearbyWords } from './suggestions/frequency';
import { sentenceSpans } from './sentences';
import { isOtherLatinSentence } from './otherLatin';
import { wordsOf } from './sentenceWords';
import { WORD_REWRITE_KINDS } from './wordFlags';

/** A word written all in lowercase a-z: "chalo" (not "Chalo", "chalo's" or "चलो"). */
const LOWERCASE_WORD = /^[a-z]+$/;

/**
 * A card word one edit from an English word at least this common (Zipf 4: ten per million words, "join",
 * "boys", "poor") may be a slip of it, so it starts unticked on the card.
 */
const EVERYDAY_WORD_ZIPF = 4;

/** How many words `text` has, counted the same way for the foreign-sentence rule and for reporting it. */
export function countWords(text: string): number {
  return wordsOf(text).length;
}

/** A Spelling/Typo flag of a lowercase a-z word: the only flags the classifier judges. */
function isLowercaseWordFlag(c: Candidate): boolean {
  return WORD_REWRITE_KINDS.has(c.kind) && LOWERCASE_WORD.test(c.original);
}

/**
 * Loads the classifier's model when `candidates` (all of a check's) hold a lowercase word flag, so
 * isRomanisedIndic works for the rest of the check. A check of plain English never loads it.
 */
export async function loadModelIfNeeded(candidates: Candidate[]): Promise<void> {
  if (candidates.some(isLowercaseWordFlag)) await loadRomanisedModel();
}

/**
 * paraId → the sentences the English checker mostly doesn't know: more than half of their words are flagged
 * Spelling/Typo ("ami kal school te jabo"). They are in another language, so a "slip" there is not one:
 * "te" is Bengali "at", not "the".
 */
export function findForeignSentences(candidates: Candidate[], paraText: ReadonlyMap<number, string>): Map<number, Span[]> {
  return sentencesWhere(candidates, paraText, (flags, sentence) => flags.length * 2 > countWords(sentence));
}

/** The foreign sentences (findForeignSentences) that are recognisably another Latin-script language (isOtherLatinSentence). */
export function findOtherLatinSentences(foreign: ReadonlyMap<number, Span[]>, paraText: ReadonlyMap<number, string>): Map<number, Span[]> {
  const found = new Map<number, Span[]>();
  for (const [paraId, spans] of foreign) {
    const text = paraText.get(paraId) ?? '';
    const kept = spans.filter((s) => isOtherLatinSentence(text.slice(s.start, s.end)));
    if (kept.length) found.set(paraId, kept);
  }
  return found;
}

/**
 * The foreign sentences whose language we can name: those also in one of the `recognised` maps (other-Latin or
 * romanised sentences). All of them come from the same sentenceSpans, so spans match exactly.
 */
export function findRecognisedForeignSentences(
  foreign: ReadonlyMap<number, Span[]>,
  recognised: ReadonlyArray<ReadonlyMap<number, Span[]> | undefined>,
): Map<number, Span[]> {
  const found = new Map<number, Span[]>();
  for (const [paraId, spans] of foreign) {
    const known = recognised.flatMap((map) => map?.get(paraId) ?? []);
    const kept = spans.filter((s) => known.some((k) => k.start === s.start && k.end === s.end));
    if (kept.length) found.set(paraId, kept);
  }
  return found;
}

/**
 * paraId → the sentences with a Spelling/Typo flag of a romanised Indian-language word ("dhaba te ate makki di
 * roti"). A two-letter "slip" there is more likely a word of that language (Punjabi "te", "and") than a typo.
 */
export function findRomanisedSentences(candidates: Candidate[], paraText: ReadonlyMap<number, string>): Map<number, Span[]> {
  return sentencesWhere(candidates, paraText, (flags) => flags.some((c) => isLowercaseWordFlag(c) && isRomanisedIndic(c.original)));
}

/** paraId → the sentences with a Spelling/Typo flag of a lowercase a-z word, whatever language it is in. */
export function findSentencesWithWordFlag(candidates: Candidate[], paraText: ReadonlyMap<number, string>): Map<number, Span[]> {
  return sentencesWhere(candidates, paraText, (flags) => flags.some(isLowercaseWordFlag));
}

/** paraId → the sentences whose Spelling/Typo flags (and text) satisfy `keep`. */
function sentencesWhere(
  candidates: Candidate[],
  paraText: ReadonlyMap<number, string>,
  keep: (flags: Candidate[], sentence: string) => boolean,
): Map<number, Span[]> {
  const flagsByPara = new Map<number, Candidate[]>();
  for (const c of candidates) {
    if (!WORD_REWRITE_KINDS.has(c.kind)) continue;
    const flags = flagsByPara.get(c.paraId);
    if (flags) flags.push(c);
    else flagsByPara.set(c.paraId, [c]);
  }
  const found = new Map<number, Span[]>();
  for (const [paraId, flags] of flagsByPara) {
    const text = paraText.get(paraId) ?? '';
    const spans = sentenceSpans(text).filter((s) =>
      keep(
        flags.filter((c) => s.start <= c.span.start && c.span.end <= s.end),
        text.slice(s.start, s.end),
      ),
    );
    if (spans.length) found.set(paraId, spans);
  }
  return found;
}

/**
 * The words among `flags` (review-tier flags) that are romanised Indian-language words (spec §5 words in
 * Indian languages), lowercased. Only a word the document writes in lowercase somewhere counts: a capitalised
 * word alone is more likely a name ("Venkatraman"). Words in `typoWords` (the user said they are typos) and
 * `exclude` (already on the terms card) are left out. `foreignSentences` (findForeignSentences) lets a word
 * common in English ("ki", "mom") count there. `paraText` is for skipping a flag inside a French, Spanish or
 * similar sentence (isOtherLatinSentence).
 */
export function findOtherLanguageWords(
  flags: Candidate[],
  typoWords: ReadonlySet<string>,
  exclude: ReadonlySet<string>,
  foreignSentences: ReadonlyMap<number, Span[]>,
  paraText: ReadonlyMap<number, string>,
): Set<string> {
  const words = new Set<string>();
  const otherLatinByPara = new Map<number, Span[]>();
  for (const c of flags) {
    if (!isLowercaseWordFlag(c)) continue;
    if (typoWords.has(c.original) || exclude.has(c.original)) continue;
    if (inOtherLatinSentence(c, paraText, otherLatinByPara)) continue;
    const inForeignSentence = (foreignSentences.get(c.paraId) ?? []).some((s) => s.start <= c.span.start && c.span.end <= s.end);
    if (isRomanisedIndic(c.original, inForeignSentence)) words.add(c.original);
  }
  return words;
}

/** True when the flag sits in a sentence that reads as French, Spanish or the like (#40). `cache` holds each paragraph's such sentences, found once. */
function inOtherLatinSentence(flag: Candidate, paraText: ReadonlyMap<number, string>, cache: Map<number, Span[]>): boolean {
  const text = paraText.get(flag.paraId);
  if (text === undefined) return false;
  let spans = cache.get(flag.paraId);
  if (!spans) {
    spans = sentenceSpans(text).filter((s) => isOtherLatinSentence(text.slice(s.start, s.end)));
    cache.set(flag.paraId, spans);
  }
  return spans.some((s) => s.start <= flag.span.start && flag.span.end <= s.end);
}

/** The most common everyday English word one edit from `word` ("jion" → "join"), if there is one. */
export function everydayWordNear(word: string): string | undefined {
  // nearbyWords lists the closest first, then the most common.
  return nearbyWords(word, 1).find((near) => near.zipf >= EVERYDAY_WORD_ZIPF)?.word;
}
