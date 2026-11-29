import type { CheckSession } from '../session';
import type { Span } from '../types';
import { findRomanisedSentences } from '../otherLanguage';
import { isRomanisedIndic } from '../romanised/classifier';
import { dictionaryMatcher } from '../dictionaryWords';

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

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/**
 * The session's romanised sentences that have a word to convert (spec: convert romanised Hindi), each with every
 * word token listed. A word converts only when it is plain lowercase a-z, not locked, not in the user's
 * dictionary and the classifier calls it romanised. A sentence with an accepted edit is skipped: its text
 * has changed, so the spans no longer match the document.
 */
export function convertibleSentences(session: CheckSession): ConversionSentence[] {
  const paraText = new Map(session.paragraphs().map((p) => [p.id, p.text]));
  const inDictionary = dictionaryMatcher(session.dictionaryWords());
  const edits = session.acceptedEdits();
  const out: ConversionSentence[] = [];
  for (const [paraId, spans] of findRomanisedSentences(session.candidates(), paraText)) {
    const text = paraText.get(paraId) ?? '';
    const locked = session.lockedSpans(paraId);
    for (const span of spans) {
      if (edits.some((e) => e.paraId === paraId && overlaps(e.span, span))) continue;
      const sentence = text.slice(span.start, span.end);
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
      isRomanisedIndic(m[0], true);
    return { span, text: m[0], convertible };
  });
}

/** True when a joiner touches the word and a letter or digit sits on its other side ("it's", not "kal,"). */
function isJoinedToLetter(sentence: string, span: Span): boolean {
  const before = sentence[span.start - 2] ?? '';
  const after = sentence[span.end + 1] ?? '';
  const wordChar = /[\p{L}\p{N}]/u;
  return (JOINER.test(sentence[span.start - 1] ?? '') && wordChar.test(before)) || (JOINER.test(sentence[span.end] ?? '') && wordChar.test(after));
}
