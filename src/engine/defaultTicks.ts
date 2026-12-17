import type { Candidate, Span } from './types';
import type { TrustPolicy } from './languageEngine';
import { isClearProseSentence, proseSentenceAt, type LineSigns } from './clearProse';
import { isArticleSwap, isSlipDoubling } from './tiers';
import { TAKES_A, TAKES_AN } from './wordlists/articles';
import { doubledWord } from './wordFlags';
import { VETTED_TYPOS } from './wordlists/typos';

/**
 * Which fixes on the simple-fixes card start unticked (Tasks F6 and F8, owner decisions 2026-10-26). "Review and
 * apply all" applies every ticked fix with one click, so a fix starts ticked only when it belongs to a closed,
 * listed set: a doubled word on the slip allowlist (isSlipDoubling), one copy and the space between removed,
 * except a doubled "a" or "an" in any case (isLetterPair), or a misspelling on the vetted typo table (VETTED_TYPOS,
 * #5, owner decision 2026-12-09), or a lowercase "a" → "an" before a vetted word (isVettedArticleSwap, #6, owner
 * decision 2026-12-17), and only in a clear prose sentence (isClearProseSentence).
 * Everything else starts unticked, however safe its shape looks. That includes every other a/an swap: re-reviews 4
 * to 6 each found a new way a ticked one was wrong ("Class A office", "a equal b", "mother an father" for "and").
 * Capitals, "i" → "I", punctuation spacing, dot runs, other formatting, whitespace, other spelling slips and the kinds
 * the user opted into start unticked too. Guessing from a fix's shape missed new cases in every review (F5
 * re-review 4), so nothing here is inferred from one.
 */

export interface TickContext {
  /** paraId → paragraph text. */
  paraText: ReadonlyMap<number, string>;
  /** A fix of a kind the user added in Settings, not a built-in simple fix: never ticked (owner decision 2026-10-25). */
  optedIn(c: Candidate): boolean;
  /** The command text of a paragraph, surely and maybe (commands.ts): a sentence touching it is no clear prose. */
  commandText(paraId: number): readonly Span[];
  /** The words of a paragraph with a spelling flag: a line starting with one isn't joined to the prose above it. */
  unknownWords(paraId: number): readonly Span[];
  /** The tick list of the engine that checked a paragraph (its trust policy): 'none' ticks nothing there. */
  ticks(paraId: number): TrustPolicy['ticks'];
}

/** The ids of `fixes` (the card's members) that start unticked, in card order. */
export function untickedByDefault(fixes: readonly Candidate[], ctx: TickContext): string[] {
  const combined = combinedFixes(fixes, ctx.paraText);
  return fixes.filter((c) => combined.has(c.id) || !startsTicked(c, ctx)).map((c) => c.id);
}

function startsTicked(c: Candidate, ctx: TickContext): boolean {
  const text = ctx.paraText.get(c.paraId);
  if (text === undefined || c.replacements.length !== 1 || ctx.optedIn(c) || isLetterPair(c)) return false;
  if (ctx.ticks(c.paraId) === 'none') return false;
  if (text.slice(c.span.start, c.span.end) !== c.original) return false;
  const signs = { commandText: ctx.commandText(c.paraId), unknownWords: ctx.unknownWords(c.paraId) };
  if (!isSlipDoubling(c, text) && !isVettedTypo(c) && !isVettedArticleSwap(c, text, signs)) return false;
  if (followsMentionWord(text, c.span, isVettedTypo(c)) || isTaggedOrQuoted(text, c.span)) return false;
  // Only in a clear prose sentence (Task F21d, owner decision 2026-10-29): elsewhere it may be command text.
  return isClearProseSentence(text, c.span, signs);
}

/** Words of the vetted a/an table (mostly nouns): one right before "a" looks like "a" typed for "and" ("apple a orange"). */
const TABLE_WORDS: ReadonlySet<string> = new Set([...TAKES_A, ...TAKES_AN]);
const TAKES_AN_WORDS: ReadonlySet<string> = new Set(TAKES_AN);
/** The word right after the article: "apple" in " apple fell". */
const WORD_AFTER = /^\s+(\p{Ll}+)/u;
/** The word right before the article: "ate" in "I ate ". */
const WORD_BEFORE = /(\p{L}+)\s+$/u;

/**
 * A lowercase "a" → "an" before a word the vetted table says takes "an" (#6, owner decision 2026-12-17). "an" → "a"
 * never ticks: "an" is too often "and" ("mother an father"). Not after a table word ("apple a orange": "a" for "and"),
 * and not in a sentence with another unknown word (Spanish "Tenemos a idea muy buena").
 */
function isVettedArticleSwap(c: Candidate, text: string, signs: LineSigns): boolean {
  if (c.original !== 'a' || c.replacements[0] !== 'an' || !isArticleSwap(c, text)) return false;
  const next = WORD_AFTER.exec(text.slice(c.span.end))?.[1];
  if (!next || !TAKES_AN_WORDS.has(next)) return false;
  const before = WORD_BEFORE.exec(text.slice(Math.max(0, c.span.start - MENTION_LOOKBEHIND), c.span.start))?.[1];
  if (before && TABLE_WORDS.has(before.toLowerCase())) return false;
  // The same sentence the clear-prose check reads, wrapped lines joined; none found means no tick.
  const sentence = proseSentenceAt(text, c.span.start, signs);
  return sentence !== null && !signs.unknownWords.some((w) => sentence.start <= w.start && w.end <= sentence.end);
}

/** A Spelling or Typo fix that is exactly an entry of the vetted table: the typo and its one fix (#5). */
function isVettedTypo(c: Candidate): boolean {
  return (c.kind === 'Spelling' || c.kind === 'Typo') && VETTED_TYPOS.get(c.original) === c.replacements[0];
}

/** A mention word and the space after it, at the end of the text before a fix: "use the keyword " (#38). */
const MENTION_WORD_BEFORE = /\b(?:keyword|command|option|flag)s?\s+$/iu;

/**
 * Extra mention words for vetted typos only: a doubled word after "word" is still a slip ("word of of mouth"), but a
 * typo after "write" or "variable" is usually the word being discussed ("people write teh", "the variable teh").
 */
const TYPO_MENTION_WORD_BEFORE =
  /\b(?:word|misspelling|spelling|typo|variable|name|named|called|write|wrote|written|type|typed|spell|spelled|spelt)s?\s+$/iu;

/** How far back to look: the longest mention word ("misspellings") plus a little space, so a paragraph is never rescanned. */
const MENTION_LOOKBEHIND = 40;

/**
 * A fix right after a mention word ("use the keyword with with the path") may be the keyword itself, as in a how-to;
 * nothing marks it, so it is offered but never ticked. A vetted typo also checks the wider list.
 */
function followsMentionWord(text: string, span: Span, wider: boolean): boolean {
  const before = text.slice(Math.max(0, span.start - MENTION_LOOKBEHIND), span.start);
  return MENTION_WORD_BEFORE.test(before) || (wider && TYPO_MENTION_WORD_BEFORE.test(before));
}

/** A quote mark or backtick: 'teh', "teh", curly or guillemet quotes, `teh`. */
const QUOTE_MARK = /['"\u2018\u2019\u201C\u201D\u00AB\u00BB`]/u;

/** A fix in a hashtag (#teh) or right next to a quote mark ('teh') is a tag or an example, not a slip: never ticked. */
function isTaggedOrQuoted(text: string, span: Span): boolean {
  const before = text.charAt(span.start - 1);
  return before === '#' || QUOTE_MARK.test(before) || QUOTE_MARK.test(text.charAt(span.end));
}

/** The doubled words that are also letters or sounds on a worksheet. */
const LETTER_WORDS: ReadonlySet<string> = new Set(['a', 'an']);

/**
 * A doubled "a" or "an" in any case ("A a", "a a", "An an"): on an alphabet or phonics sheet ("A a, B b", "Say the
 * sounds: a a, b b", "An an. Bn bn.") it is the letter or the sound, and nothing in the text tells it from the slip
 * "a a lot" or "an an apple" (F8 re-review 7, M-1; Tasks F10 and F11). It stays on the card, unticked.
 */
function isLetterPair(c: Candidate): boolean {
  return LETTER_WORDS.has(doubledWord(c) ?? '');
}

/** Whitespace-separated tokens: "a SMS" is two. */
const TOKEN = /\S+/gu;

/**
 * The ids of fixes that touch the same or adjacent tokens as another fix in their paragraph: each may be right
 * alone and wrong together ("an sms": "an" → "a" and "sms" → "SMS" make "a SMS"), so neither is ticked.
 */
function combinedFixes(fixes: readonly Candidate[], paraText: ReadonlyMap<number, string>): Set<string> {
  const out = new Set<string>();
  const tokenSpans = new Map<number, Span[]>();
  const tokensOf = (paraId: number) => {
    let spans = tokenSpans.get(paraId);
    if (!spans) {
      spans = [...(paraText.get(paraId) ?? '').matchAll(TOKEN)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
      tokenSpans.set(paraId, spans);
    }
    return spans;
  };
  const ranges = fixes.map((c) => tokenRange(tokensOf(c.paraId), c.span));
  fixes.forEach((a, i) => {
    fixes.forEach((b, j) => {
      if (i === j || a.paraId !== b.paraId) return;
      const [x, y] = [ranges[i], ranges[j]];
      if (x.first <= y.last + 1 && y.first <= x.last + 1) out.add(a.id);
    });
  });
  return out;
}

/** The first and last token `span` touches; spaces between two tokens touch both. */
function tokenRange(tokens: readonly Span[], span: Span): { first: number; last: number } {
  const touched = tokens.flatMap((t, i) => (t.start < Math.max(span.end, span.start + 1) && t.end > span.start ? [i] : []));
  if (touched.length > 0) return { first: touched[0], last: touched.at(-1)! };
  const after = tokens.findIndex((t) => t.start >= span.end);
  const next = after === -1 ? tokens.length : after;
  return { first: next - 1, last: next };
}
