import type { Candidate, Span, Tier, Variant } from './types';
import type { Preset } from './presets';
import { followsAbbreviation, isSentenceStart, overlapsLocked } from './factLock';
import {
  doubledWord,
  HAS_DIGIT,
  holdsDoubledWord,
  isCodeNoiseFlag,
  isSlipFix,
  isWholeWords,
  UPPER_START,
  WORD_REWRITE_KINDS,
} from './wordFlags';
import { overlaps } from './sessionTypes';
import { isRomanisedIndic } from './romanised/classifier';
import type { ModuleSwitches } from './modules';
import { isListLabelFlag, lowersAcronym } from './listItems';
import { isConfusableFlag } from './confusables';
import { SPACE_RUN } from './zeroClick';
import type { EngineCapabilities, TrustPolicy } from './languageEngine';

// Public paths stay `engine/tiers`; the implementations live next to their own helpers.
export { buildDecisions, foldsUnderMore, type Decision } from './decisions';
export { findContractions } from './contractions';

export interface TierContext {
  /** paraId → fact-locked spans (findLockedSpans + surely-command text from findCommandText + adapter Paragraph.locked). */
  locked: Map<number, Span[]>;
  /** paraId → surely-command text (findCommandText): only spelling is asked there (isSuggestionOnCommand). */
  commandSpans?: Map<number, Span[]>;
  /** paraId → maybe-command spans (findCommandText): offered, never ticked, never changed without a click. */
  maybeCommandSpans?: Map<number, Span[]>;
  /** Lowercased words in the document's own spelling variant (never auto-converted). */
  variantWords: Set<string>;
  preset: Preset;
  /** Keyed by candidate kind. */
  userTierOverrides?: Partial<Record<string, Tier>>;
  /** Kinds the user dismissed as a rule ("This rule in this document / everywhere"): hidden, see isIgnoredRule. */
  ignoredKinds?: ReadonlySet<string>;
  /** paraId → paragraph text, for context-dependent safety rules. */
  paraText?: Map<number, string>;
  /** The document's spelling variant (some suggestions are wrong for some variants). */
  variant?: Variant;
  /** paraId → sentences mostly in another language (findForeignSentences): no word there is auto-fixed. */
  foreignSentences?: Map<number, Span[]>;
  /** paraId → foreign sentences in another Latin-script language: their rules flags are hidden (#40). */
  otherLatinSentences?: Map<number, Span[]>;
  /** paraId → sentences with a romanised Indian-language word (findRomanisedSentences): no two-letter fix there. */
  romanisedSentences?: Map<number, Span[]>;
  /** The optional modules this check runs with (default DEFAULT_MODULES). */
  modules?: ModuleSwitches;
  /** Ids of list-item paragraphs (Paragraph.listItem): their first word is not a sentence start. */
  listParagraphs?: ReadonlySet<number>;
  /** paraId → the capabilities of the engine that checked it; its trust policy sets the tier. No entry: English. */
  paragraphEngines?: ReadonlyMap<number, EngineCapabilities>;
}

/** No entry means English: the engine a paragraph was checked by (an unrouted paragraph is an English one). */
export function isEnglishParagraph(ctx: TierContext, paraId: number): boolean {
  return (ctx.paragraphEngines?.get(paraId)?.language ?? 'en') === 'en';
}

/** Which zero-click doublings the paragraph's engine trusts; no entry means English's. */
export function ticksOf(ctx: TierContext, paraId: number): TrustPolicy['ticks'] {
  return ctx.paragraphEngines?.get(paraId)?.trust.ticks ?? 'closedLists';
}

// Repetition is not here: only isSlipDoubling's words are safe to undouble.
const SAFE_RULE_KINDS = new Set(['Spelling', 'Typo', 'Punctuation', 'Capitalization', 'Formatting']);

/**
 * Words whose doubling is always a slip ("the the", "of of"). Others double in correct English, so their
 * repetition is reviewed: "He had had enough", "that that was", "What it is is", "What it was was",
 * "log in in the morning", "turn it on on Monday", "look at at least", "I do do care" (review #4, C1).
 */
const ALWAYS_SLIP_DOUBLINGS = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'for', 'with', 'be']);

/**
 * A Repetition flag that is safe to apply unasked: an ALWAYS_SLIP_DOUBLINGS word written twice (doubledWord)
 * as two whole words, fixed by keeping the first. "for for-profit" and "to to's" are not whole words: the
 * second copy starts another word (F3 re-review, D1). A capitalised first copy must start a sentence
 * ("The the cat"), not be a name or a label ("Plan A a day"). Without the paragraph nothing is a slip.
 */
export function isSlipDoubling(c: Candidate, text: string | undefined): boolean {
  const word = doubledWord(c);
  if (word === null || !ALWAYS_SLIP_DOUBLINGS.has(word) || text === undefined) return false;
  if (!isWholeWords(text, c.span)) return false;
  return c.original.startsWith(word) || isSentenceStart(text, c.span.start);
}

/**
 * An invisible or format character: a joiner, a direction mark or isolate, a variation selector, a tag
 * (U+200B, U+200E, U+2066, U+FE0F, U+E0041). Whether or not hygiene deletes it, it splits what the linter reads.
 */
const INVISIBLE_CHARACTER = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
/** Where a word ends: whitespace or punctuation. */
const WORD_BREAK = /[\s\p{P}]/u;
const SPACE = /\s/u;

/**
 * True when an invisible character sits inside the flag, in the word before it or in the word after it. The
 * linter read "a m<U+2060>ean" without a character hygiene deletes, and "a m<U+200E>ean" as "a m" + "ean", so
 * neither the span nor a check of the next word (isArticleSwap) is what the reader sees (review #4, C3;
 * F3 re-review, D2). Any such character counts, not a list: lists miss the next one.
 */
function nearInvisible(c: Candidate, text: string | undefined): boolean {
  if (text === undefined) return false;
  let start = c.span.start;
  let end = c.span.end;
  while (start > 0 && SPACE.test(text[start - 1])) start--;
  while (start > 0 && !WORD_BREAK.test(text[start - 1])) start--;
  while (end < text.length && SPACE.test(text[end])) end++;
  while (end < text.length && !WORD_BREAK.test(text[end])) end++;
  return INVISIBLE_CHARACTER.test(text.slice(start, end));
}

/** Function words (pronouns, articles, auxiliaries, prepositions…). After one, an a/an swap is likely the wrong fix ("an there was" is a typo of "and there was"); the LLM guard ignores them when comparing content words. */
export const FUNCTION_WORDS = new Set(
  (
    'i you he she it we they me him her us them my your his its our their mine yours ours theirs ' +
    'this that these those who whom whose what which when where why how there here ' +
    'and or but nor so yet if because as than then while although though unless whether ' +
    'a an the some any every each no all both either neither much many few more most other another such ' +
    'is are was were be been being am do does did done have has had will would shall should can could may might must ' +
    'not of in on at to for with by from into onto upon about over under ' +
    'now also just only very still even never always often soon too'
  ).split(' '),
);

/** The word right after an article and the character after it, e.g. "apple" and " " in "a apple fell". */
const NEXT_WORD = /^\s+([\p{L}\p{N}'’-]+)(.?)/u;
/** A lowercase word without apostrophes ("apple", "well-known"; not "isn't", "Rao", "8"). */
const LOWERCASE_PLAIN_WORD = /^\p{Ll}[\p{Ll}-]*$/u;
/** What may stand right before an article: the start, whitespace, or an opening bracket or quote ("(a apple"). */
const BEFORE_ARTICLE = /(?:^|[\s(\[{“‘"])$/u;
/**
 * Word starts where "an" may be wrong though the letter is a vowel: a "you" sound ("usb", "upsc", "user",
 * "European") or a "w" sound ("one", "once"). Harper knows the dictionary words, but guesses lowercase
 * initialisms by their letters ("a usb" → "an USB": F3 re-review 2, C-3), so a swap to "an" before them is asked.
 */
const MAY_NOT_TAKE_AN = /^(?:u|eu|one|once)/;
/**
 * Words with a silent "h", or one silent in some variants ("an herb" is American, "a herb" British): a swap to "a"
 * before them is asked. A small list on purpose: "an huge" → "a huge" is a real fix.
 */
const MAY_TAKE_AN = /^(?:herb|homage|honest|hono|hour|heir)/;

/**
 * a ↔ an, only when the article is a word of its own and the next word is a lowercase content word ("a apple").
 * Joined to the word before ("a/an" → "a/a"), before a slash-joined word, a function word, a contraction,
 * punctuation, the end of the text, a capitalised name, an acronym, a number or a word whose sound its spelling
 * does not tell (MAY_NOT_TAKE_AN, MAY_TAKE_AN), the "fix" is often wrong ("an they" means "and they"), so it is
 * not an article swap for safety purposes.
 */
export function isArticleSwap(c: Candidate, text: string | undefined): boolean {
  if (c.kind !== 'Miscellaneous' || c.replacements.length !== 1 || text === undefined) return false;
  const o = c.original.toLowerCase();
  const r = c.replacements[0].toLowerCase();
  const toAn = o === 'a' && r === 'an';
  if (!toAn && !(o === 'an' && r === 'a')) return false;
  if (!BEFORE_ARTICLE.test(text.slice(Math.max(0, c.span.start - 1), c.span.start))) return false;
  const [, next, after] = NEXT_WORD.exec(text.slice(c.span.end)) ?? [];
  if (!next || !LOWERCASE_PLAIN_WORD.test(next) || after === '/') return false;
  if ((toAn ? MAY_NOT_TAKE_AN : MAY_TAKE_AN).test(next)) return false;
  return !FUNCTION_WORDS.has(next);
}

/** Harper asks for the Oxford comma in every variant; British and Indian English usually omit it. */
function isUnwantedOxfordComma(c: Candidate, variant: Variant | undefined): boolean {
  return (
    (variant === 'British' || variant === 'Indian') &&
    c.kind === 'Style' &&
    c.message.startsWith('An Oxford comma is necessary')
  );
}

/**
 * Harper splits closed compounds ("roadmap" → "road map", WordChoice) and joins hyphenated prefixes
 * ("non-public" → "nonpublic", "co-operative" → "cooperative", Spelling). British and Indian English write
 * both forms, so neither is a fix there. Real boundary errors ("atleast" → "at least") are BoundaryError.
 */
function isUnwantedCompoundChange(c: Candidate, variant: Variant | undefined): boolean {
  if ((variant !== 'British' && variant !== 'Indian') || c.replacements.length !== 1) return false;
  const [r] = c.replacements;
  // Only Harper's bare "Did you mean `road map`?": "You probably mean the adverb `every day`" is grammar.
  const split =
    c.kind === 'WordChoice' &&
    c.message === `Did you mean \`${r}\`?` &&
    !c.original.includes(' ') &&
    r.includes(' ') &&
    r.replaceAll(' ', '') === c.original;
  const joined = c.kind === 'Spelling' && c.original.includes('-') && !r.includes('-') && c.original.replaceAll('-', '') === r;
  return split || joined;
}

/** Harper's title-case advice for headings is a house-style choice (spec §2: don't nag bloggers about it). */
const HEADING_TITLE_CASE = 'Try to use title case in headings.';

/** An en or em dash: "–", "—". */
const DASH = /[–—]/;

/**
 * Typographic and comma choices that are style, not errors, so they are never applied unasked:
 * a dash conversion ("--" → "–": old texts write "--" for an em dash, and Harper offers the en dash)
 * and an introductory comma ("Therefore" → "Therefore,").
 */
function isStyleChoice(c: Candidate): boolean {
  if (c.kind === 'Formatting' && c.replacements.some((r) => DASH.test(r) && !DASH.test(c.original))) return true;
  // The word itself is the span ("Therefore" → "Therefore,"); a bare comma insertion is not this rule.
  return c.kind === 'Punctuation' && c.original !== '' && c.replacements.length === 1 && c.replacements[0] === `${c.original},`;
}

/**
 * A flagged word that is likely romanised Indian-language (prakriti → Prakrit, dharshan → darshan) or sits in a
 * sentence mostly in another language (Bengali "te" → the), or is a two-letter word in a sentence with a
 * romanised word (Punjabi "te" in "dhaba te ate makki di roti"): its one-letter "fix" would change the language.
 */
function isOtherLanguageWord(c: Candidate, ctx: TierContext): boolean {
  // Protection skips the English-frequency gate: "na" in "Come fast na" is common as N/A but still Hindi here.
  if (isRomanisedIndic(c.original, true)) return true;
  const inAny = (sentences: Map<number, Span[]> | undefined) => (sentences?.get(c.paraId) ?? []).some((s) => overlaps(c.span, s));
  return inAny(ctx.foreignSentences) || (c.original.length === 2 && inAny(ctx.romanisedSentences));
}

/**
 * A flag of a rule the user dismissed. LLM rewrites, hygiene fixes and flags on fact-locked text are never
 * affected: the dismiss menu only quiets the rules passes, never the protections. Nor are word flags
 * (Spelling/Typo): hiding them all would hide every typo; they are answered per word, with the dictionary.
 */
function isIgnoredRule(c: Candidate, ctx: TierContext): boolean {
  if (!ctx.ignoredKinds?.has(c.kind) || c.source === 'llm' || c.source === 'hygiene') return false;
  if (WORD_REWRITE_KINDS.has(c.kind)) return false;
  return !overlapsLocked(c, ctx.locked.get(c.paraId));
}

/**
 * A suggestion other than spelling on command-like text, an AI rewrite included: "--region" → "–region", the space
 * before a continuation "\", "sudo" → "Sudo", "echo the the" → "echo the" or a grammar "apt-get" → "apt-get-the"
 * each break the command (Task F20 item 1, owner). Spelling stays, asked on its own card: the span is fact-locked
 * too. Hygiene stays as it is: deleting a stray invisible character never breaks a command.
 */
function isSuggestionOnCommand(c: Candidate, ctx: TierContext): boolean {
  if (c.source === 'hygiene' || WORD_REWRITE_KINDS.has(c.kind)) return false;
  return overlapsLocked(c, ctx.commandSpans?.get(c.paraId));
}

/** Only spaces and tabs: "  ", "\t". */
const BLANKS = /^[ \t]+$/;

/**
 * A space rule's flag on a line's indentation ("  name: web" → " name: web"): indentation is layout (YAML, a
 * Makefile, a loop body, a quoted argument), never a slip, so it is not collapsed (Task F21 item A).
 */
function isIndentation(c: Candidate, text: string | undefined): boolean {
  if (c.kind !== 'Formatting' || !BLANKS.test(c.original) || text === undefined) return false;
  const before = text[c.span.start - 1];
  return c.span.start === 0 || before === '\n' || before === '\r';
}

function baseTier(c: Candidate, ctx: TierContext): Tier {
  const { preset } = ctx;
  if (isStyleChoice(c)) return 'review';
  if (c.kind === 'Capitalization' && c.message === HEADING_TITLE_CASE) return 'hidden';
  if (isUnwantedOxfordComma(c, ctx.variant)) return 'hidden';
  if (isUnwantedCompoundChange(c, ctx.variant)) return 'hidden';
  if (preset.hiddenKinds.includes(c.kind)) return 'hidden';
  if (preset.reviewKinds.includes(c.kind)) return 'review';

  const text = ctx.paraText?.get(c.paraId);
  const safeKind =
    c.source === 'hygiene' ||
    (c.source === 'rules' &&
      (SAFE_RULE_KINDS.has(c.kind) || isArticleSwap(c, text) || (c.kind === 'Repetition' && isSlipDoubling(c, text))));
  return safeKind ? 'safe' : 'review';
}

/**
 * The base tier for an engine trusted with layout fixes only: invisible characters and a run of spaces collapsed to
 * one are safe (isZeroClickChange still checks they sit between two words); every other fix is asked.
 */
function layoutTier(c: Candidate): Tier {
  if (c.source === 'hygiene') return 'safe';
  // Any rules fix of a space run to one ' ' passes here; isZeroClickChange makes the final call on where it sits.
  const collapsesSpaces = c.source === 'rules' && c.replacements.length === 1 && c.replacements[0] === ' ' && SPACE_RUN.test(c.original);
  return collapsesSpaces ? 'safe' : 'review';
}

function isConversionCandidate(c: Candidate): boolean {
  return c.source === 'xlit' || (c.source === 'llm' && c.kind === 'Transliteration');
}

/**
 * Risk tier for one candidate (spec §5). The base rules come from the paragraph engine's trust policy (baseTier for
 * English, layoutTier otherwise). User overrides (by kind) win over them, but nothing becomes safe if it is LLM output, touches
 * a fact-locked span, lacks exactly one replacement, is a Spelling/Typo fix of a word starting
 * with a capital (names, acronyms) or more than one letter away (see isSlipFix), or is a word
 * of the document's variant, holds a digit ("y0u") or is a word in another language (isOtherLanguageWord, English
 * paragraphs only).
 * Spelling/Typo/Capitalization flags on code tokens
 * ("q2", "preventDefault", "src/ui") and respellings of stray single letters are always hidden, and so are
 * kinds the user dismissed as a rule (isIgnoredRule).
 */
export function tierOf(c: Candidate, ctx: TierContext): Tier {
  const paraText = ctx.paraText?.get(c.paraId);
  if (isCodeNoiseFlag(c, paraText)) return 'hidden';
  // A conversion to Hindi rewrites a whole sentence: always asked, whatever the overrides (#42). Before the command
  // check: it was asked for by the writer and keeps locked (command) text byte-identical, so it is never hidden.
  if (isConversionCandidate(c)) return 'review';
  if (isSuggestionOnCommand(c, ctx)) return 'hidden';
  if (isIndentation(c, paraText)) return 'hidden';
  if (lowersAcronym(c)) return 'hidden';
  if (paraText !== undefined && isListLabelFlag(c, paraText, ctx.listParagraphs?.has(c.paraId) ?? false)) return 'hidden';
  if (isIgnoredRule(c, ctx)) return 'hidden';
  // A French or German sentence is not English to proofread; before the overrides so none can lift it back (#40).
  if (c.source === 'rules' && (ctx.otherLatinSentences?.get(c.paraId) ?? []).some((s) => overlaps(c.span, s))) return 'hidden';
  const override = ctx.userTierOverrides?.[c.kind];
  // The engine's trust policy picks the base rules (spec G2); every check below can only lower a tier, so it is shared.
  const engine = ctx.paragraphEngines?.get(c.paraId);
  const englishRules = engine === undefined || engine.trust.safeKinds === 'english';
  const tier = override ?? (englishRules ? baseTier(c, ctx) : layoutTier(c));
  if (tier !== 'safe') return tier;
  // Whatever the overrides say: a grammatical doubling, a flag that removes or joins a doubled word ("to to's" →
  // "toto's"), or a flag an invisible character skews, is asked first.
  if ((c.kind === 'Repetition' || holdsDoubledWord(c, paraText)) && !isSlipDoubling(c, paraText)) return 'review';
  if (c.source !== 'hygiene' && nearInvisible(c, paraText)) return 'review';
  // "y0u" → "you" is likely right, but a token with a digit may be a code nobody recognised: ask first.
  if (WORD_REWRITE_KINDS.has(c.kind) && HAS_DIGIT.test(c.original)) return 'review';
  if (c.source === 'llm' || isConfusableFlag(c)) return 'review';
  // Safety rests on the linter's own list: one it offered alone, not one the engine filtered or added to.
  if (c.replacements.length !== 1 || c.linterReplacements) return 'review';
  if (WORD_REWRITE_KINDS.has(c.kind) && (UPPER_START.test(c.original) || !isSlipFix(c))) return 'review';
  // The romanised model is English's alone (only English loads it; it throws when not loaded).
  if (WORD_REWRITE_KINDS.has(c.kind) && isEnglishParagraph(ctx, c.paraId) && isOtherLanguageWord(c, ctx)) return 'review';
  // "Mr. and Mrs. Rao": the linter reads the abbreviation's period as a sentence end.
  const text = ctx.paraText?.get(c.paraId);
  if (c.kind === 'Capitalization' && text !== undefined && followsAbbreviation(text, c.span.start)) return 'review';
  if (ctx.variantWords.has(c.original.toLowerCase())) return 'review';
  if (overlapsLocked(c, ctx.locked.get(c.paraId))) return 'review';
  return 'safe';
}
