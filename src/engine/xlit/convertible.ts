import type { CheckSession } from '../session';
import type { Span } from '../types';
import { findForeignSentences, findRomanisedSentences, findSentencesWithWordFlag } from '../otherLanguage';
import { isOtherLatinSentence } from '../otherLatin';
import { isRomanisedIndic } from '../romanised/classifier';
import { dictionaryMatcher } from '../dictionaryWords';
import { zipfOf } from '../suggestions/frequency';

export interface ConversionWord {
  /** Relative to the sentence. */
  span: Span;
  text: string;
  convertible: boolean;
}

export interface ConversionSentence {
  paraId: number;
  /** In the paragraph text. */
  span: Span;
  text: string;
  words: ConversionWord[];
}

/** A word token: a run of letters, marks and digits ("kal", "3", "हिंदी"). */
const WORD_TOKEN = /[\p{L}\p{M}\p{N}]+/gu;
/** Plain lowercase Latin letters, two or more ("hum"); anything else is never converted. */
const LOWERCASE_LATIN_WORD = /^[a-z]{2,}$/;
/** A joiner inside a word ("it's", "ghar-wala", "example.com"): the pieces are not judged alone. */
const JOINER = /['’.,-]/;

/**
 * Inside a romanised sentence the classifier misses common Hindi words that are also short English words (hum,
 * kar, di). So a word converts unless it is a well-known English word of at least this length ("meeting").
 */
const ENGLISH_WORD_MIN_LENGTH = 4;
/** Zipf frequency from which a word counts as well-known English. */
const WELL_KNOWN_ENGLISH_ZIPF = 3.9;
const WORD_CHAR = /[\p{L}\p{N}]/u;

function isWellKnownEnglish(word: string): boolean {
  return word.length >= ENGLISH_WORD_MIN_LENGTH && zipfOf(word) >= WELL_KNOWN_ENGLISH_ZIPF;
}

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/**
 * The session's romanised sentences that have a word to convert (spec: convert romanised Hindi), each with every
 * word token listed. A word converts only when it is plain lowercase a-z of 2 or more letters, not locked, not in
 * the user's dictionary, and either the classifier calls it romanised or it is not a well-known English word of 4 or
 * more letters. A sentence with an accepted edit is skipped: its text
 * has changed, so the spans no longer match the document.
 */
export function convertibleSentences(session: CheckSession): ConversionSentence[] {
  const paraText = new Map(session.paragraphs().map((p) => [p.id, p.text]));
  const inDictionary = dictionaryMatcher(session.dictionaryWords());
  const edits = session.acceptedEdits();
  const out: ConversionSentence[] = [];
  const candidates = session.candidates();
  const romanised = findRomanisedSentences(candidates, paraText);
  // A sentence mostly spell-flagged is foreign too ("kal hum bazaar gaye the."): Harper knows hum and the.
  const foreign = findForeignSentences(candidates, paraText);
  // Paragraph context: Hinglish sentences nearly always carry an English-unknown word, while an English sentence
  // beside them usually doesn't. So once a paragraph has a detected sentence, its other flagged sentences count too.
  const flagged = findSentencesWithWordFlag(candidates, paraText);
  // The paragraph is chosen before French and Spanish sentences are dropped: a Hindi sentence beside a Spanish one
  // still counts as a Hinglish paragraph.
  for (const paraId of new Set([...romanised.keys(), ...foreign.keys()])) {
    const spans = uniqueSpans([...(romanised.get(paraId) ?? []), ...(foreign.get(paraId) ?? []), ...(flagged.get(paraId) ?? [])]);
    const text = paraText.get(paraId) ?? '';
    const locked = session.lockedSpans(paraId);
    for (const span of spans) {
      if (edits.some((e) => e.paraId === paraId && overlaps(e.span, span))) continue;
      const sentence = text.slice(span.start, span.end);
      if (isOtherLatinSentence(sentence)) continue;
      const words = wordsIn(sentence, span.start, locked, inDictionary);
      if (words.some((w) => w.convertible)) out.push({ paraId, span, text: sentence, words });
    }
  }
  return out;
}

function wordsIn(sentence: string, offset: number, locked: Span[], inDictionary: (word: string) => boolean): ConversionWord[] {
  return [...sentence.matchAll(WORD_TOKEN)].map((m) => {
    const span = { start: m.index!, end: m.index! + m[0].length };
    const inParagraph = { start: span.start + offset, end: span.end + offset };
    const convertible =
      LOWERCASE_LATIN_WORD.test(m[0]) &&
      !isJoinedToLetter(sentence, span) &&
      !locked.some((l) => overlaps(l, inParagraph)) &&
      !inDictionary(m[0]) &&
      (isRomanisedIndic(m[0], true) || !isWellKnownEnglish(m[0]));
    return { span, text: m[0], convertible };
  });
}

/** True when a joiner touches the word and a letter or digit sits on its other side ("it's", not "kal,"). */
function isJoinedToLetter(sentence: string, span: Span): boolean {
  const before = sentence[span.start - 2] ?? '';
  const after = sentence[span.end + 1] ?? '';
  return (JOINER.test(sentence[span.start - 1] ?? '') && WORD_CHAR.test(before)) || (JOINER.test(sentence[span.end] ?? '') && WORD_CHAR.test(after));
}

function uniqueSpans(spans: Span[]): Span[] {
  const seen = new Set<string>();
  return spans.filter((s) => !seen.has(`${s.start}:${s.end}`) && seen.add(`${s.start}:${s.end}`)).sort((a, b) => a.start - b.start);
}
