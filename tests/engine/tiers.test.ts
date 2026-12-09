import { describe, it, expect, beforeAll } from 'vitest';
import type { Candidate, Tier } from '@/engine/types';
import { loadRomanisedModel } from '@/engine/romanised/classifier';
import { PRESETS } from '@/engine/presets';
import type { Preset } from '@/engine/presets';
import { tierOf, buildDecisions, findContractions, foldsUnderMore } from '@/engine/tiers';
import type { TierContext } from '@/engine/tiers';
import { findLockedSpans } from '@/engine/factLock';
import { findInvisible } from '@/engine/hygiene';
import { createLinter } from '@/engine/linter';
import { findForeignSentences, findOtherLatinSentences } from '@/engine/otherLanguage';

// tierOf and buildDecisions judge lowercase flags as romanised Indian-language words; a session loads the model itself.
beforeAll(() => loadRomanisedModel());

let n = 0;
function cand(p: Partial<Candidate> & { original: string }): Candidate {
  const start = p.span?.start ?? 0;
  const span = p.span ?? { start, end: start + p.original.length };
  const kind = p.kind ?? 'Spelling';
  return {
    id: p.id ?? `${p.paraId ?? 0}:${span.start}:${span.end}:${kind}:${n++}`,
    paraId: p.paraId ?? 0,
    span,
    original: p.original,
    replacements: p.replacements ?? [],
    kind,
    message: p.message ?? 'msg',
    source: p.source ?? 'rules',
  };
}

function ctx(over: Partial<TierContext> = {}): TierContext {
  return { locked: new Map(), variantWords: new Set(), preset: PRESETS.business, ...over };
}

describe('tierOf: safe rules', () => {
  it.each(['Spelling', 'Typo', 'Punctuation', 'Capitalization', 'Formatting'])(
    'rules %s with one replacement is safe',
    (kind) => {
      expect(tierOf(cand({ original: 'teh', replacements: ['the'], kind }), ctx())).toBe('safe');
    },
  );

  /** Repetition flag on `original` (keeping its first word) where it is in `text`, with the paragraph text in ctx. */
  const doubling = (original: string, text = `${original} rest.`, over: Partial<TierContext> = {}) => {
    const start = text.indexOf(original);
    const span = { start, end: start + original.length };
    const c = cand({ original, span, replacements: [original.split(' ')[0]], kind: 'Repetition' });
    return tierOf(c, ctx({ paraText: new Map([[0, text]]), ...over }));
  };

  it('Repetition: only a doubling that is always a slip is safe; grammatical ones are reviewed (review #4, C1)', () => {
    for (const w of ['the', 'a', 'an', 'of', 'to', 'and', 'for', 'with', 'be']) expect(doubling(`${w} ${w}`)).toBe('safe');
    // "He had had enough", "that that was", "What it is is", "log in in the morning", "I do do care", reduplication.
    for (const w of ['had', 'that', 'is', 'was', 'were', 'in', 'on', 'at', 'do', 'hot', 'very']) expect(doubling(`${w} ${w}`)).toBe('review');
    expect(doubling('The the', 'The the cat sat.')).toBe('safe'); // a sentence start
    expect(doubling('A a', 'Take vitamin A a day.')).toBe('review'); // not a sentence start
    expect(doubling('the The')).toBe('review'); // the second copy capitalised
    expect(tierOf(cand({ original: 'the  the', replacements: ['the'], kind: 'Repetition' }), ctx())).toBe('review');
    expect(tierOf(cand({ original: 'the the', replacements: ['The'], kind: 'Repetition' }), ctx())).toBe('review');
  });

  /** A word written twice, starting at a word start: "the the" in "Count the votes for for/against". */
  const WHOLE_DOUBLING = /(?<!\p{L})(\p{L}+) \1/u;

  it('Repetition: a user override cannot make a grammatical doubling auto-applied', () => {
    const everything = { userTierOverrides: { Repetition: 'safe' as Tier } };
    expect(doubling('had had', 'had had enough.', everything)).toBe('review');
    expect(doubling('the the', 'the the end.', everything)).toBe('safe');
  });

  it('Repetition: a doubling is a slip only when both copies are whole words (F3 re-review, D1)', () => {
    const everything = { userTierOverrides: { Repetition: 'safe' as Tier } };
    // The second copy starts a hyphenated or apostrophe word: "for for-profit" is ordinary English.
    for (const text of [
      'He worked for for-profit colleges.',
      'Invest with with-profits funds.',
      'Notes for for-loop code.',
      'He is an an-ti hero.',
      'Pick a a\u{2010}la\u{2010}carte meal.',
      "We went to to's house.",
      'We went to to’s house.',
      'Read the the\u{200D}x file.',
    ]) {
      const original = text.match(/(\p{L}+) \1/u)![0];
      expect(doubling(original, text), text).toBe('review');
      expect(doubling(original, text, everything), text).toBe('review');
    }
    // The first copy ends a hyphenated word: "a lean-to to keep dry".
    expect(doubling('to to', 'He built a lean-to to keep dry.')).toBe('review');
    // Whole words, before punctuation or a space, are still slips.
    expect(doubling('the the', 'He saw the the.')).toBe('safe');
    expect(doubling('for for', 'Thanks for for, the help.')).toBe('safe');
    // Without the paragraph the next character is unknown.
    expect(tierOf(cand({ original: 'the the', replacements: ['the'], kind: 'Repetition' }), ctx())).toBe('review');
  });

  it('a doubling is whole words only before a space, the end, closing punctuation or a full stop ending the word (Task F4, F3 re-review 2 C-1)', () => {
    const everything = { userTierOverrides: { Repetition: 'safe' as Tier } };
    for (const text of [
      'Avoid mixing and and/or in one clause.',
      'Count the votes for for/against motions.',
      'Serve tea with with/without sugar.',
      'Write the the/a choice down.',
      'Pick a a+ grade.',
      'We code for for.NET users.',
      'Tag it with with#hash now.',
      'Note it for for(the record).',
      'Mark the the′ prime.',
      'Tilde the the~ end.',
      'Star the the* note.',
      'Tick the the` mark.',
      'Join the the&co deal.',
    ]) {
      const original = text.match(WHOLE_DOUBLING)![0];
      expect(original.split(' ')[0], text).toMatch(/^(and|for|with|the|a)$/);
      expect(doubling(original, text), text).toBe('review');
      expect(doubling(original, text, everything), text).toBe('review');
    }
    for (const text of ['He saw the the.', 'He saw the the', 'Thanks for for, the help.', 'He said "the the" twice.', 'Use (the the) here.', 'Was it the the?']) {
      expect(doubling(text.match(WHOLE_DOUBLING)![0], text), text).toBe('safe');
    }
  });

  it('a flag that removes a word next to its twin is reviewed, whatever the kind: "be be-bop" (Task F4, F3 re-review 2 I-3)', () => {
    const text = 'Let it be be-bop music.';
    const grammar = cand({ original: ' be', span: { start: 9, end: 12 }, replacements: [''], kind: 'Grammar' });
    expect(tierOf(grammar, ctx({ paraText: new Map([[0, text]]), userTierOverrides: { Grammar: 'safe' } }))).toBe('review');
  });

  it('any flag over a word written twice is reviewed unless it is a slip doubling: "to to\'s" → "toto\'s" (F3 re-review, I-3)', () => {
    const text = "We went to to's house.";
    const join = cand({ original: "to to's", span: { start: 8, end: 15 }, replacements: ["toto's"], kind: 'WordChoice' });
    expect(tierOf(join, ctx({ paraText: new Map([[0, text]]), userTierOverrides: { WordChoice: 'safe' } }))).toBe('review');
  });

  it('a rules flag at or next to an invisible character hygiene deletes is reviewed (review #4, C3)', () => {
    const text = 'We saw a m\u{2060}ean and round value.';
    const article = cand({ original: 'a', span: { start: 7, end: 8 }, replacements: ['an'], kind: 'Miscellaneous' });
    const withText = ctx({ paraText: new Map([[0, text]]) });
    expect(tierOf(article, withText)).toBe('review');
    const at = text.indexOf('round');
    const round = cand({ original: 'round', span: { start: at, end: at + 5 }, replacements: ['Round'], kind: 'Capitalization' });
    expect(tierOf(round, withText)).toBe('safe'); // two words away
  });

  it.each([
    ['U+200E LEFT-TO-RIGHT MARK', '\u{200E}'],
    ['U+200F RIGHT-TO-LEFT MARK', '\u{200F}'],
    ['U+2066 LEFT-TO-RIGHT ISOLATE', '\u{2066}'],
    ['U+2069 POP DIRECTIONAL ISOLATE', '\u{2069}'],
    ['U+061C ARABIC LETTER MARK', '\u{061C}'],
    ['U+FE0F VARIATION SELECTOR-16', '\u{FE0F}'],
    ['U+FE00 VARIATION SELECTOR-1', '\u{FE00}'],
    ['U+180B MONGOLIAN FREE VARIATION SELECTOR ONE', '\u{180B}'],
    ['U+034F COMBINING GRAPHEME JOINER', '\u{034F}'],
    ['U+2061 FUNCTION APPLICATION', '\u{2061}'],
    ['U+E0041 TAG LATIN CAPITAL LETTER A', '\u{E0041}'],
  ])('any invisible or format character in or next to a flag makes it reviewed, even one hygiene keeps: %s (F3 re-review, D2)', (_name, ch) => {
    const text = `We saw a m${ch}ean and round value. I think teh${ch} plan works.`;
    const paraText = new Map([[0, text]]);
    const article = cand({ original: 'a', span: { start: 7, end: 8 }, replacements: ['an'], kind: 'Miscellaneous' });
    expect(tierOf(article, ctx({ paraText }))).toBe('review'); // in the next word
    const tehAt = text.indexOf('teh');
    const teh = cand({ original: 'teh', span: { start: tehAt, end: tehAt + 3 }, replacements: ['the'] });
    expect(tierOf(teh, ctx({ paraText }))).toBe('review'); // right after the flag
    expect(tierOf(teh, ctx({ paraText, userTierOverrides: { Typo: 'safe', Spelling: 'safe' } }))).toBe('review');
    const at = text.indexOf('round');
    const round = cand({ original: 'round', span: { start: at, end: at + 5 }, replacements: ['Round'], kind: 'Capitalization' });
    expect(tierOf(round, ctx({ paraText }))).toBe('safe'); // two words away
  });

  it('a flag after a word holding an invisible character is reviewed too: its neighbour (F3 re-review, D2)', () => {
    const text = 'Use th\u{200E}is teh plan.';
    const tehAt = text.indexOf('teh');
    const teh = cand({ original: 'teh', span: { start: tehAt, end: tehAt + 3 }, replacements: ['the'] });
    expect(tierOf(teh, ctx({ paraText: new Map([[0, text]]) }))).toBe('review');
  });

  it('teh → the is safe', () => {
    expect(tierOf(cand({ original: 'teh', replacements: ['the'] }), ctx())).toBe('safe');
  });

  it('hygiene candidates are safe', () => {
    const [c] = findInvisible({ id: 1, text: 'a​b' });
    expect(tierOf(c, ctx())).toBe('safe');
  });

  /** a/an candidate on the article at the start of `text`, with the paragraph text in ctx. */
  const article = (text: string) => {
    const original = text.match(/^an?(?![a-z])/)![0];
    const c = cand({ original, replacements: [original === 'a' ? 'an' : 'a'], kind: 'Miscellaneous' });
    return tierOf(c, ctx({ paraText: new Map([[0, text]]) }));
  };

  it('a ↔ an (Miscellaneous) is safe both ways before a lowercase content word', () => {
    expect(article('a apple fell')).toBe('safe');
    expect(article('an banana fell')).toBe('safe');
  });

  it.each(['an they', 'an the', 'an we', 'an not', 'an is', 'an and', 'a it', 'an', 'an.', 'an NASA', 'an Rao', 'an 8', 'an "apple"'])(
    'a/an before %s is review',
    (text) => {
      expect(article(text)).toBe('review');
    },
  );

  // "an there was no rice" is a typo of "and": swapping to "a" changes the meaning.
  it.each([
    'who', 'what', 'when', 'where', 'why', 'how', 'which', 'there', 'here', 'then', 'than',
    'now', 'also', 'just', 'only', 'very', 'still', 'even', 'never', 'always', 'often', 'soon', 'too',
    "isn't", 'don’t', "o'clock",
  ])('a/an before the function word or contraction "%s" is review', (word) => {
    expect(article(`an ${word} more`)).toBe('review');
  });

  it('a/an joined to the word before it is not an article: "a/an" is never made "a/a" (Task F4, F3 re-review 2 C-2)', () => {
    /** The article flag at `marked`'s "|" (the marker is not part of the text). */
    const at = (marked: string, original: string, replacement: string) => {
      const start = marked.indexOf('|');
      const text = marked.replace('|', '');
      const c = cand({ original, span: { start, end: start + original.length }, replacements: [replacement], kind: 'Miscellaneous' });
      return tierOf(c, ctx({ paraText: new Map([[0, text]]) }));
    };
    expect(at('Use a/|an correctly in every sentence.', 'an', 'a')).toBe('review');
    expect(at('The pre-|a apple test.', 'a', 'an')).toBe('review');
    expect(at('Pick |a apple/orange now.', 'a', 'an')).toBe('review'); // the next word is slash-joined
    expect(at('He said (|a apple) twice.', 'a', 'an')).toBe('safe'); // after an opening bracket it is a word
    expect(at('He ate |a apple.', 'a', 'an')).toBe('safe');
  });

  // Spelling does not tell the sound: "a usb", "a upsc", "a user", "a one-off", "a European".
  it.each(['usb', 'upsc', 'ui', 'uae', 'ussd', 'ufo', 'user', 'one', 'once', 'european', 'eulogy'])(
    'a → an before "%s" (it may start with a "you" or "w" sound) is review (Task F4, F3 re-review 2 C-3)',
    (word) => {
      expect(article(`a ${word} here`)).toBe('review');
    },
  );

  // "an herb" is American English, "a herb" British: the "h" may be silent.
  it.each(['herb', 'herbal', 'homage', 'honest', 'honour', 'honor', 'hour', 'heir'])('an → a before "%s" is review (Task F4, F3 re-review 2 C-3)', (word) => {
    expect(article(`an ${word} here`)).toBe('review');
  });

  it('otherwise the linter reads the sound right, so the swap stays safe: "an useful" → "a useful", "an huge" → "a huge"', () => {
    expect(article('an useful setting')).toBe('safe');
    expect(article('an huge difference')).toBe('safe');
    expect(article('a hour later')).toBe('safe');
    expect(article('a orange fell')).toBe('safe');
  });

  it('a/an without paragraph text is review', () => {
    expect(tierOf(cand({ original: 'a', replacements: ['an'], kind: 'Miscellaneous' }), ctx())).toBe('review');
  });

  it('other Miscellaneous is review', () => {
    expect(tierOf(cand({ original: 'the', replacements: ['a'], kind: 'Miscellaneous' }), ctx())).toBe('review');
  });

  it('Capitalization may start with uppercase', () => {
    expect(tierOf(cand({ original: 'I', replacements: ['i'], kind: 'Capitalization' }), ctx())).toBe('safe');
  });
});

describe('tierOf: review rules', () => {
  it('Sujit with 3 suggestions → review', () => {
    expect(tierOf(cand({ original: 'Sujit', replacements: ['Suit', 'Sujith', 'Submit'] }), ctx())).toBe('review');
  });

  it('single-suggestion spelling of a capitalised word → review', () => {
    expect(tierOf(cand({ original: 'Ramesh', replacements: ['Rameses'] }), ctx())).toBe('review');
  });

  it('colour when variantWords has it → review', () => {
    const c = cand({ original: 'Colour'.toLowerCase(), replacements: ['color'] });
    expect(tierOf(c, ctx({ variantWords: new Set(['colour']) }))).toBe('review');
    expect(tierOf(c, ctx())).toBe('safe');
  });

  it('Its → [It\'s, It has] → review', () => {
    expect(tierOf(cand({ original: 'Its', replacements: ["It's", 'It has'], kind: 'Miscellaneous' }), ctx())).toBe('review');
  });

  it('has → [have] (Agreement) → review', () => {
    expect(tierOf(cand({ original: 'has', replacements: ['have'], kind: 'Agreement' }), ctx())).toBe('review');
  });

  it('no replacement → review', () => {
    expect(tierOf(cand({ original: 'teh', replacements: [] }), ctx())).toBe('review');
  });

  it('Typo overlapping a URL → review', () => {
    const text = 'See https://exmaple.com/teh for it.';
    const locked = new Map([[0, findLockedSpans(text)]]);
    const start = text.indexOf('teh');
    const c = cand({ original: 'teh', replacements: ['the'], kind: 'Typo', span: { start, end: start + 3 } });
    expect(tierOf(c, ctx({ locked }))).toBe('review');
    // same candidate in another paragraph is not locked
    expect(tierOf({ ...c, paraId: 1 }, ctx({ locked }))).toBe('safe');
  });

  it('half-open overlap: touching a locked span is not overlap', () => {
    const locked = new Map([[0, [{ start: 5, end: 10 }]]]);
    const before = cand({ original: 'teh', replacements: ['the'], span: { start: 2, end: 5 } });
    const after = cand({ original: 'teh', replacements: ['the'], span: { start: 10, end: 13 } });
    const inside = cand({ original: 'teh', replacements: ['the'], span: { start: 9, end: 12 } });
    expect(tierOf(before, ctx({ locked }))).toBe('safe');
    expect(tierOf(after, ctx({ locked }))).toBe('safe');
    expect(tierOf(inside, ctx({ locked }))).toBe('review');
  });

  it('zero-length candidate strictly inside a locked span overlaps; at its edge does not', () => {
    const locked = new Map([[0, [{ start: 5, end: 10 }]]]);
    const ins = (at: number) => cand({ original: '', replacements: [','], kind: 'Punctuation', span: { start: at, end: at } });
    expect(tierOf(ins(7), ctx({ locked }))).toBe('review');
    expect(tierOf(ins(5), ctx({ locked }))).toBe('safe');
    expect(tierOf(ins(10), ctx({ locked }))).toBe('safe');
  });

  it('"Come fast na": a romanised word that is also a common English token is never auto-fixed', () => {
    // "na" clears the English-frequency gate (N/A), but never-auto-fix protection must not depend on it.
    const text = 'Come fast na';
    const start = text.indexOf('na');
    const c = cand({ original: 'na', replacements: ['no'], span: { start, end: start + 2 } });
    expect(tierOf(c, ctx({ paraText: new Map([[0, text]]) }))).toBe('review');
  });

  it('any llm source → review', () => {
    expect(tierOf(cand({ original: 'teh', replacements: ['the'], source: 'llm' }), ctx())).toBe('review');
    expect(tierOf(cand({ original: 'x', replacements: ['y'], kind: 'Rewrite', source: 'llm' }), ctx())).toBe('review');
  });
});

describe('indentation (Task F21 item A: YAML, a Makefile, a loop body)', () => {
  const at = (text: string, original: string, start: number) =>
    tierOf(cand({ original, kind: 'Formatting', replacements: [' '], span: { start, end: start + original.length } }), ctx({ paraText: new Map([[0, text]]) }));

  it('a space rule never collapses a line\'s indentation, whatever the overrides', () => {
    expect(at('metadata:\n  name: web', '  ', 10)).toBe('hidden');
    expect(at('build:\r\n\tgo build', '\t', 8)).toBe('hidden');
    expect(at('  sleep 5', '  ', 0)).toBe('hidden');
  });

  it('two spaces between words are still collapsed', () => {
    expect(at('We went  home.', '  ', 7)).toBe('safe');
    expect(at('a:\n  name:  web', '  ', 10)).toBe('safe');
  });
});

describe('identifiers mixing letters and digits', () => {
  it.each(['q2', 'mp4', 'P0', 'v2', '4K', 'B2B', 'COVID-19', 'A4', 'abc123def', 'a1b2c3d4e5f60718', 'bld9x7k2q'])('a Spelling/Typo flag of %s is hidden, whatever the overrides', (original) => {
    for (const kind of ['Spelling', 'Typo']) {
      const c = cand({ original, kind, replacements: ['qr'] });
      expect(tierOf(c, ctx())).toBe('hidden');
      expect(tierOf(c, ctx({ userTierOverrides: { [kind]: 'review' } }))).toBe('hidden');
    }
  });

  // "abc123def" left this list in Task F21 item E: six hex characters with a digit read as a hash or an ID.
  it.each(['y0u', 'th9s', 'recieve1'])('a digit inside a word (%s) is a typo, not an identifier: reviewed, never hidden or auto-fixed', (original) => {
    expect(tierOf(cand({ original, replacements: ['you'] }), ctx())).toBe('review');
    expect(tierOf(cand({ original, replacements: ['you'], kind: 'Typo' }), ctx())).toBe('review');
  });

  it('other kinds on such a token are still tiered as usual', () => {
    expect(tierOf(cand({ original: 'q2', kind: 'Grammar', replacements: ['Q2'] }), ctx())).toBe('review');
  });

  it('a plain misspelling is not an identifier', () => {
    expect(tierOf(cand({ original: 'teh', replacements: ['the'] }), ctx())).toBe('safe');
  });

  it('with Harper: no decision offers to respell an identifier', async () => {
    const { CheckSession } = await import('@/engine/session');
    const text = 'Plan for q2 and mp4 files, P0 bugs, the v2 API, 4K video, B2B sales, COVID-19 rules, A4 paper.';
    const s = await CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] });
    const { top, more } = s.decisions();
    expect([...top, ...more]).toEqual([]);
  });
});

describe('code tokens and stray letters', () => {
  /** A candidate for `original` at its first place in `text`, with the paragraph text in the context. */
  const inText = (text: string, original: string, kind: string, replacements: string[]) => {
    const start = text.indexOf(original);
    const c = cand({ original, kind, replacements, span: { start, end: start + original.length } });
    return tierOf(c, ctx({ paraText: new Map([[0, text]]) }));
  };

  it.each([
    ['maxLength', 'Typo', ['max Length']],
    ['linkedinUrl', 'Spelling', []],
    ['DevTools', 'Spelling', ['Retools']],
    ['preventDefault', 'Typo', ['prevent Default']],
    ['iPhone', 'Spelling', ['Phone']],
    ['YouTube', 'Spelling', ['Youtube']],
  ])('camelCase %s (%s) is an identifier: hidden', (original, kind, replacements) => {
    expect(inText(`Call ${original} here.`, original, kind, replacements)).toBe('hidden');
  });

  it.each([
    ['Use et.reportAllChanges now.', 'et', 'Spelling', ['eat']],
    ['Use et.reportAllChanges now.', 'reportAllChanges', 'Capitalization', ['ReportAllChanges']],
    ['Open src/ui/app.tsx today.', 'src', 'Spelling', ['sac']],
    ['Open src/ui/app.tsx today.', 'ui', 'Capitalization', ['UI']],
    ['Open src/ui/app.tsx today.', 'tsx', 'Spelling', ['tax']],
    ['Open C:\\work\\notes today.', 'work', 'Spelling', ['word']],
    ['Run ./build now.', 'build', 'Spelling', ['built']],
    ['Save it as report.docx.', 'docx', 'Spelling', ['docs']],
    ['Send it to a@b.co today.', 'co', 'Spelling', ['so']],
    ['Ask @sujit today.', 'sujit', 'Spelling', ['suit']],
    ['See www.example.com for more.', 'www', 'Spelling', ['ww']],
    ['Read my_file.name first.', 'name', 'Capitalization', ['Name']],
    ['Use v2.beta now.', 'beta', 'Capitalization', ['Beta']],
  ])('in "%s", %s is part of a code token: hidden', (text, original, kind, replacements) => {
    expect(inText(text, original, kind, replacements)).toBe('hidden');
  });

  it.each([
    ['I went home.then left.', 'then', 'Capitalization', ['Then']],
    ['I went home.thne left.', 'thne', 'Spelling', ['then']],
    ['Read window.location first.', 'location', 'Capitalization', ['Location']],
    ['In 2020.the company grew.', 'the', 'Capitalization', ['The']],
    ['See 5.thne now.', 'thne', 'Spelling', ['then']],
  ])('a missing space after a full stop is prose: "%s" keeps its %s flag', (text, original, kind, replacements) => {
    expect(inText(text, original, kind, replacements)).not.toBe('hidden');
  });

  it.each([
    ['Please recieve/send it.', 'recieve', 'Spelling', ['receive']],
    ['Please recieve/send/get it.', 'recieve', 'Spelling', ['receive']],
    ['Use teh/this one.', 'teh', 'Typo', ['the']],
    ['Pick adn/or that.', 'adn', 'Spelling', ['and']],
    ['Map input/ouput here.', 'ouput', 'Spelling', ['output']],
    ['Mail me at sujit@home now.', 'sujit', 'Spelling', ['suit']],
  ])('two plain words joined by "/" or "@" keep their flags: "%s"', (text, original, kind, replacements) => {
    expect(inText(text, original, kind, replacements)).not.toBe('hidden');
  });

  it.each([
    ['We recieve1 items.', 'recieve1', 'Spelling', ['receive']],
    ['We recieve-2020 items.', 'recieve', 'Spelling', ['receive']],
    ['We recieve-21 items.', 'recieve', 'Spelling', ['receive']],
  ])('a word with a footnote number or year suffix is still spell-checked: "%s"', (text, original, kind, replacements) => {
    expect(inText(text, original, kind, replacements)).not.toBe('hidden');
  });

  it.each([
    ['I saw tHe dog.', 'tHe', ['the']],
    ['It ran wHen asked.', 'wHen', ['when']],
  ])('an accidental inner capital on a dictionary word is a capitalisation slip, not code: "%s"', (text, original, replacements) => {
    expect(inText(text, original, 'Capitalization', replacements)).not.toBe('hidden');
  });

  it.each([
    ['Item s here.', 's'],
    ['Press z. then go.', 'z.'],
    ['Let x be big.', 'x'],
  ])('a stray single letter ("%s") gets no spelling suggestion', (text, original) => {
    expect(inText(text, original, 'Spelling', ['a', 'AA'])).toBe('hidden');
  });

  it('a lone "i" still becomes "I", and ordinary words are untouched', () => {
    expect(inText('and i think so.', 'i', 'Capitalization', ['I'])).toBe('safe');
    expect(inText('I think teh cat is here.', 'teh', 'Spelling', ['the'])).toBe('safe');
    expect(inText('He went home. the end.', 'the', 'Capitalization', ['The'])).toBe('safe');
  });

  it('with Harper: code tokens, stray letters and identifiers get no spelling decisions; real typos still do', async () => {
    const { CheckSession } = await import('@/engine/session');
    const text =
      'Call preventDefault and maxLength on linkedinUrl with et.reportAllChanges in DevTools on an iPhone or YouTube via src/ui/app.tsx or report.docx, ./build, www.example.com, @sujit and a@b.co. Press z. and x here, and i think y0u are late.';
    const s = await CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] });
    const { top, more } = s.decisions();
    const flagged = [...top, ...more].flatMap((d) => d.candidateIds).map((id) => s.candidates().find((c) => c.id === id)!.original);
    const applied = s.outcomes().filter((o) => o.status === 'applied').map((o) => o.candidate.original);
    expect([...flagged, ...applied].sort()).toEqual(['i', 'y0u']);
  });

  it('with Harper: a missing space after a full stop is still caught', async () => {
    const { CheckSession } = await import('@/engine/session');
    const text = 'We went home.then we slept.';
    const s = await CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] });
    const { top, more } = s.decisions();
    const seen = [...[...top, ...more].flatMap((d) => d.candidateIds), ...s.outcomes().filter((o) => o.status === 'applied').map((o) => o.candidate.id)];
    expect(seen.map((id) => s.candidates().find((c) => c.id === id)!.original)).toContain('then');
  });
});

describe('style choices are never auto-applied', () => {
  it('"--" → "–" (old texts use "--" for an em dash) is reviewed', () => {
    const c = cand({ original: '--', kind: 'Formatting', replacements: ['–'], message: 'Replace these two hyphens with an en dash (–).' });
    expect(tierOf(c, ctx())).toBe('review');
  });

  it('an introductory comma ("Therefore" → "Therefore,") is reviewed', () => {
    const c = cand({ original: 'Therefore', kind: 'Punctuation', replacements: ['Therefore,'], message: 'Discourse markers at the beginning of a sentence should be followed by a comma.' });
    expect(tierOf(c, ctx())).toBe('review');
  });

  it('a double space → single space stays safe', () => {
    expect(tierOf(cand({ original: '  ', kind: 'Formatting', replacements: [' '] }), ctx())).toBe('safe');
  });

  it('with Harper: neither is auto-applied in "Therefore we left -- quickly -- home."', async () => {
    const { CheckSession } = await import('@/engine/session');
    const text = 'Therefore we left -- quickly -- home.';
    const s = await CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] });
    expect(s.outputText(0)).toBe(text);
    expect(s.rankedDecisionCount()).toBeGreaterThan(0);
  });
});

describe('presets', () => {
  const style = cand({ original: 'very unique', replacements: ['unique'], kind: 'Style' });
  const read = cand({ original: 'long', replacements: [], kind: 'Readability' });
  const enh = cand({ original: 'good', replacements: ['excellent'], kind: 'Enhancement' });

  it('script hides Style, Readability, Enhancement', () => {
    const c = ctx({ preset: PRESETS.script });
    expect(tierOf(style, c)).toBe('hidden');
    expect(tierOf(read, c)).toBe('hidden');
    expect(tierOf(enh, c)).toBe('hidden');
    expect(tierOf(cand({ original: 'has', replacements: ['have'], kind: 'Agreement' }), c)).toBe('review');
  });

  it('blog hides Enhancement only', () => {
    const c = ctx({ preset: PRESETS.blog });
    expect(tierOf(enh, c)).toBe('hidden');
    expect(tierOf(style, c)).toBe('review');
  });

  it('business hides nothing', () => {
    expect(PRESETS.business.hiddenKinds).toEqual([]);
    expect(tierOf(enh, ctx())).toBe('review');
  });

  it('academic adds contractions as review', () => {
    expect(PRESETS.academic.extraRules).toContain('contractions');
    const [c] = findContractions({ id: 3, text: "We don't know." });
    expect(c).toMatchObject({
      paraId: 3,
      kind: 'Contraction',
      source: 'preset',
      original: "don't",
      replacements: ['do not'],
      span: { start: 3, end: 8 },
    });
    expect(tierOf(c, ctx({ preset: PRESETS.academic }))).toBe('review');
  });

  it('every preset has id and label', () => {
    for (const [id, p] of Object.entries(PRESETS) as [string, Preset][]) {
      expect(p.id).toBe(id);
      expect(p.label.length).toBeGreaterThan(0);
    }
  });
});

describe('findContractions', () => {
  it('handles curly apostrophes, case and ambiguous forms', () => {
    const cs = findContractions({ id: 0, text: 'Can’t stop. It\'s late. WON\'T go. The dog\'s bowl.' });
    expect(cs.map((c) => [c.original, c.replacements])).toEqual([
      ['Can’t', ['Cannot']],
      ["It's", ['It is', 'It has']],
      ["WON'T", ['WILL NOT']],
    ]);
    expect(cs[0].id).toBe('0:0:5:Contraction');
  });
});

describe('Task 10 budget tuning', () => {
  it('(1) batch key lowercases the replacement: It\'s→Its and it\'s→its batch together', () => {
    const a = cand({ original: "It's", replacements: ['Its'], kind: 'Agreement' });
    const b = cand({ paraId: 1, original: "it's", replacements: ['its'], kind: 'Agreement' });
    const { decisions } = buildDecisions([a, b], new Map([[a.id, 'review'], [b.id, 'review']]));
    expect(decisions).toHaveLength(1);
    expect(decisions[0].kind).toBe('batch');
    expect(decisions[0].candidateIds).toEqual([a.id, b.id]);
  });

  it('every review batch starts with every place unticked: ranked, demoted and blocked alike (Task F10)', () => {
    const that = (paraId: number) => cand({ paraId, original: 'THAT THAT', replacements: ['THAT'], kind: 'Repetition' });
    const colour = (paraId: number) => cand({ paraId, original: 'colour', replacements: ['color'], kind: 'Variant' });
    const locked = (paraId: number) => cand({ paraId, original: 'Its', replacements: ["It's"], kind: 'Agreement' });
    const typo = (paraId: number) => cand({ paraId, original: 'recieve', replacements: ['receive', 'relieve'] });
    const lockedPair = [locked(0), locked(1)];
    const blockedPair = [colour(4), colour(5)];
    const cands = [that(0), that(1), colour(2), colour(3), ...lockedPair, typo(6), typo(7), ...blockedPair];
    const r = buildDecisions(cands, new Map(cands.map((c) => [c.id, 'review' as Tier])), {
      fold: (c) => lockedPair.includes(c),
      blocked: (c) => blockedPair.includes(c),
    });
    const batches = [...r.decisions, ...r.blocked].filter((d) => d.kind === 'batch');
    expect(batches.map((d) => d.label).sort()).toEqual(
      ['THAT THAT → THAT (2 places)', 'colour → color (2 places)', 'recieve → receive / relieve (2 places)', "Its → It's (2 places)", 'colour → color (2 places)'].sort(),
    );
    expect(r.demoted).toHaveLength(1);
    expect(r.blocked).toHaveLength(1);
    for (const d of batches) expect(d.startUnticked, d.label).toEqual(d.candidateIds);
  });

  it('(2) uppercase-start guard applies only to Spelling and Typo', () => {
    const rep = cand({ original: 'The the', replacements: ['The'], kind: 'Repetition' });
    expect(tierOf(rep, ctx({ paraText: new Map([[0, 'The the cat sat.']]) }))).toBe('safe');
    expect(tierOf(cand({ original: 'Teh', replacements: ['The'], kind: 'Typo' }), ctx())).toBe('review');
    expect(tierOf(cand({ original: 'Recieve', replacements: ['Receive'], kind: 'Spelling' }), ctx())).toBe('review');
  });

  it('(3) findContractions skips contractions inside locked spans', () => {
    const text = 'He said "don\'t go" and didn\'t.';
    const cs = findContractions({ id: 0, text }, findLockedSpans(text));
    expect(cs.map((c) => c.original)).toEqual(["didn't"]);
  });

  it('safety: a Spelling/Typo fix is safe only one edit away and without adding a space', () => {
    const t = (original: string, r: string, kind = 'Spelling') => tierOf(cand({ original, replacements: [r], kind }), ctx());
    expect(t('teh', 'the', 'Typo')).toBe('safe'); // transposition
    expect(t('occured', 'occurred')).toBe('safe'); // insertion
    expect(t('wierd', 'weird')).toBe('safe');
    expect(t('panchayat', 'penchant')).toBe('review');
    expect(t('jugaad', 'jugged')).toBe('review');
    expect(t('borewell', 'bore well', 'Typo')).toBe('review');
    expect(t('arived', 'a rived', 'Typo')).toBe('review');
    // other safe kinds are unaffected by the distance rule
    const doubled = cand({ original: 'the the', replacements: ['the'], kind: 'Repetition' });
    expect(tierOf(doubled, ctx({ paraText: new Map([[0, 'the the end.']]) }))).toBe('safe');
    // joining or splitting words (space or hyphen) is a style choice, not a slip
    expect(t('up stairs', 'upstairs')).toBe('review');
    expect(t('mid-day', 'midday')).toBe('review');
    expect(t('re-check', 'recheck')).toBe('review');
    expect(t('dont', "don't")).toBe('safe');
  });

  it('safety: a Capitalization fix right after an abbreviation is not safe', () => {
    const text = 'We thank Mr. and Mrs. Rao. the end.';
    const and = cand({ original: 'and', span: { start: 13, end: 16 }, replacements: ['And'], kind: 'Capitalization' });
    const the = cand({ original: 'the', span: { start: 27, end: 30 }, replacements: ['The'], kind: 'Capitalization' });
    const c = ctx({ paraText: new Map([[0, text]]) });
    expect(tierOf(and, c)).toBe('review');
    expect(tierOf(the, c)).toBe('safe');
    // and it folds under "more": the linter misread the abbreviation as a sentence end
    expect(foldsUnderMore(and, [], text)).toBe(true);
    expect(foldsUnderMore(the, [], text)).toBe(false);
  });

  /** Ids in ranked order, and the ids that were demoted (which must be last, with score 0). */
  const rankedIds = (r: ReturnType<typeof buildDecisions>) => {
    const ids = r.decisions.map((d) => d.id);
    const demotedIds = r.demoted;
    expect(ids.slice(ids.length - demotedIds.length)).toEqual(demotedIds);
    for (const d of r.decisions) if (demotedIds.includes(d.id)) expect(d.score).toBe(0);
    return { ids, demotedIds };
  };

  it('(round 2) Spelling flags of the same word batch into one decision, whatever the suggestions', () => {
    // An English-looking unknown word: "talukas" would go to the words-in-other-languages card.
    const a = cand({ original: 'borewells', replacements: ['borrowers', 'bores'] });
    const b = cand({ paraId: 1, original: 'borewells', replacements: ['bores'] });
    const c = cand({ paraId: 4, original: 'borewells', replacements: [] });
    const other = cand({ paraId: 2, original: 'siltation', replacements: ['salvation', 'situation'] });
    const all = [a, b, other, c];
    const { decisions } = buildDecisions(all, new Map(all.map((x) => [x.id, 'review' as Tier])));
    expect(decisions.map((d) => d.candidateIds)).toEqual([[a.id, b.id, c.id], [other.id]]);
    expect(decisions[0]).toMatchObject({ kind: 'batch', id: 'batch:word:Spelling:borewells', label: 'borewells → borrowers / bores (3 places)' });
  });

  it('(round 2) the identical flag repeated (same kind, original and message) is one decision', () => {
    const msg = { kind: 'Regionalism', replacements: [], message: "`coriander` isn't used in Indian English." };
    const a = cand({ ...msg, original: 'coriander' });
    const b = cand({ ...msg, paraId: 3, original: 'Coriander' });
    const otherMsg = cand({ ...msg, paraId: 5, original: 'coriander', message: 'Something else.' });
    const all = [a, b, otherMsg];
    const { decisions } = buildDecisions(all, new Map(all.map((x) => [x.id, 'review' as Tier])));
    expect(decisions.map((d) => d.candidateIds)).toEqual([[a.id, b.id], [otherMsg.id]]);
  });

  it('(4) capitalised flags go on the names card whether fact-locked or not (spec §5)', () => {
    const text = 'Marathwada is dry. Rain in Marathwada fell.';
    const locked = findLockedSpans(text);
    const first = cand({ original: 'Marathwada', span: { start: 0, end: 10 }, replacements: ['Maratha', "Maratha's"] });
    const second = cand({ original: 'Marathwada', span: { start: 27, end: 37 }, replacements: ['Maratha', "Maratha's"] });
    const teh = cand({ original: 'Teh', span: { start: 0, end: 3 }, paraId: 1, replacements: ['The', 'Tech'] });
    const all = [first, second, teh];
    const r = buildDecisions(all, new Map(all.map((c) => [c.id, 'review' as Tier])), { fold: (c) => c.paraId === 0 && foldsUnderMore(c, locked) });
    expect(r.decisions).toHaveLength(1);
    expect(r.decisions[0]).toMatchObject({ kind: 'names', candidateIds: [first.id, second.id, teh.id], label: '2 names and places' });
  });

  it('(4) a demoted candidate still fills an empty ranking (any candidate on a fact-locked span)', () => {
    const text = 'See pages 41-48 now.';
    const locked = findLockedSpans(text);
    const dash = cand({ original: '-', span: { start: 12, end: 13 }, replacements: ['–'], kind: 'Formatting' });
    const { ids, demotedIds } = rankedIds(buildDecisions([dash], new Map([[dash.id, 'review']]), { fold: (c) => foldsUnderMore(c, locked) }));
    expect(ids).toEqual([dash.id]);
    expect(demotedIds).toEqual([dash.id]);
  });

  it('(4) the names card ranks after a sentence-initial misspelling', () => {
    const text = 'Recieve it. We met Anjali today.';
    const locked = findLockedSpans(text);
    const name = cand({ original: 'Anjali', span: { start: 19, end: 25 }, replacements: ['Alkali', 'Anal'] });
    const typo = cand({ original: 'Recieve', span: { start: 0, end: 7 }, replacements: ['Receive', 'Relieve'] });
    const fold = (c: Candidate) => foldsUnderMore(c, locked);
    const tiers = new Map<string, Tier>([[typo.id, 'review'], [name.id, 'review']]);
    const { decisions } = buildDecisions([name, typo], tiers, { fold, paraText: new Map([[0, text]]) });
    expect(decisions.map((d) => d.id)).toEqual([typo.id, 'names']);
  });
});

describe('ignored rules (Dismiss › this rule)', () => {
  const ignoring = (...kinds: string[]) => ({ ignoredKinds: new Set(kinds) });

  it('an ignored kind is hidden, whether it would be safe or reviewed', () => {
    const readability = cand({ original: 'long sentence', kind: 'Readability' });
    const punctuation = cand({ original: ' ,', replacements: [','], kind: 'Punctuation' });
    expect(tierOf(readability, ctx(ignoring('Readability')))).toBe('hidden');
    expect(tierOf(punctuation, ctx(ignoring('Punctuation')))).toBe('hidden');
    expect(tierOf(readability, ctx(ignoring('Punctuation')))).toBe('review');
  });

  it('never hides word flags (Spelling/Typo): those are answered per word, with the dictionary', () => {
    const teh = cand({ original: 'teh', replacements: ['the'] });
    const typo = cand({ original: 'recieve', replacements: ['receive', 'relieve'], kind: 'Typo' });
    expect(tierOf(teh, ctx(ignoring('Spelling')))).toBe('safe');
    expect(tierOf(typo, ctx(ignoring('Typo')))).toBe('review');
  });

  it('never touches LLM rewrites, hygiene fixes or flags on fact-locked text', () => {
    const llm = cand({ original: 'x', replacements: ['y'], kind: 'Rewrite', source: 'llm' });
    expect(tierOf(llm, ctx(ignoring('Rewrite')))).toBe('review');
    const [hygiene] = findInvisible({ id: 1, text: 'a​b' });
    expect(tierOf(hygiene, ctx(ignoring(hygiene.kind)))).toBe('safe');
    const locked = new Map([[0, [{ start: 0, end: 10 }]]]);
    const agr = cand({ original: 'has', replacements: ['have'], kind: 'Agreement' });
    expect(tierOf(agr, ctx({ locked, ...ignoring('Agreement') }))).toBe('review');
  });
});

describe('userTierOverrides', () => {
  const agr = cand({ original: 'has', replacements: ['have'], kind: 'Agreement' });

  it('Agreement: safe makes has → have safe', () => {
    expect(tierOf(agr, ctx({ userTierOverrides: { Agreement: 'safe' } }))).toBe('safe');
  });

  it('override to safe on llm is ignored', () => {
    const llm = cand({ original: 'x', replacements: ['y'], kind: 'Rewrite', source: 'llm' });
    expect(tierOf(llm, ctx({ userTierOverrides: { Rewrite: 'safe' } }))).toBe('review');
  });

  it('override to safe on a fact-locked span is ignored', () => {
    const locked = new Map([[0, [{ start: 0, end: 10 }]]]);
    expect(tierOf(agr, ctx({ locked, userTierOverrides: { Agreement: 'safe' } }))).toBe('review');
  });

  it('override to safe with several replacements stays review', () => {
    const c = cand({ original: 'Its', replacements: ["It's", 'It has'], kind: 'Miscellaneous' });
    expect(tierOf(c, ctx({ userTierOverrides: { Miscellaneous: 'safe' } }))).toBe('review');
  });

  it('Spelling: safe override never makes capitalised words or variant words safe', () => {
    const c = ctx({ variantWords: new Set(['colour']), userTierOverrides: { Spelling: 'safe' } });
    expect(tierOf(cand({ original: 'Ramesh', replacements: ['Rameses'] }), c)).toBe('review');
    expect(tierOf(cand({ original: 'colour', replacements: ['color'] }), c)).toBe('review');
    // control: ordinary lowercase single-suggestion spelling is still safe
    expect(tierOf(cand({ original: 'teh', replacements: ['the'] }), c)).toBe('safe');
  });

  it('override can demote safe kinds to review and unhide preset-hidden kinds', () => {
    const teh = cand({ original: 'teh', replacements: ['the'] });
    expect(tierOf(teh, ctx({ userTierOverrides: { Spelling: 'review' } }))).toBe('review');
    const style = cand({ original: 'a', replacements: ['b'], kind: 'Style' });
    expect(tierOf(style, ctx({ preset: PRESETS.script, userTierOverrides: { Style: 'review' } }))).toBe('review');
  });
});

describe('buildDecisions', () => {
  const tiersOf = (cs: Candidate[], t: Tier | ((c: Candidate) => Tier)) =>
    new Map(cs.map((c) => [c.id, typeof t === 'function' ? t(c) : t]));

  it("nine it's → its in different paragraphs batch into one decision", () => {
    const cs = Array.from({ length: 9 }, (_, i) =>
      cand({ paraId: i, original: "it's", replacements: ['its'], kind: 'Miscellaneous' }),
    );
    const { safe, decisions } = buildDecisions(cs, tiersOf(cs, 'review'));
    expect(safe).toEqual([]);
    expect(decisions).toHaveLength(1);
    const [d] = decisions;
    expect(d.kind).toBe('batch');
    expect(d.candidateIds).toEqual(cs.map((c) => c.id));
    expect(d.label).toBe("it's → its (9 places)");
    expect(d.id).toBe("batch:Miscellaneousit's→its");
  });

  it('two identical review candidates batch; a lone one stays single', () => {
    const a = cand({ original: 'Affect', replacements: ['effect'], kind: 'WordChoice' });
    const b = cand({ paraId: 2, original: 'affect', replacements: ['effect'], kind: 'WordChoice' });
    const c = cand({ original: 'then', replacements: ['than'], kind: 'WordChoice' });
    const { decisions } = buildDecisions([a, b, c], tiersOf([a, b, c], 'review'));
    expect(decisions.map((d) => d.kind).sort()).toEqual(['batch', 'single']);
    const single = decisions.find((d) => d.kind === 'single')!;
    expect(single.id).toBe(c.id);
    expect(single.candidateIds).toEqual([c.id]);
    expect(decisions.find((d) => d.kind === 'batch')!.candidateIds).toEqual([a.id, b.id]);
  });

  it('candidates with a choice batch only as the identical flag (same original and message)', () => {
    const cs = [0, 1].map((p) => cand({ paraId: p, original: 'Its', replacements: ["It's", 'It has'], kind: 'Miscellaneous' }));
    const other = cand({ paraId: 2, original: 'Its', replacements: ["It's", 'It has'], kind: 'Miscellaneous', message: 'other' });
    const { decisions } = buildDecisions([...cs, other], tiersOf([...cs, other], 'review'));
    expect(decisions.map((d) => d.kind)).toEqual(['batch', 'single']);
  });

  it('safe ids are returned, never batched; hidden are dropped', () => {
    const s1 = cand({ original: 'teh', replacements: ['the'] });
    const s2 = cand({ paraId: 1, original: 'teh', replacements: ['the'] });
    const h = cand({ original: 'x', replacements: ['y'], kind: 'Style' });
    const r = cand({ original: 'has', replacements: ['have'], kind: 'Agreement' });
    const tiers = new Map<string, Tier>([[s1.id, 'safe'], [s2.id, 'safe'], [h.id, 'hidden'], [r.id, 'review']]);
    const { safe, decisions } = buildDecisions([s1, s2, h, r], tiers);
    expect(safe).toEqual([s1.id, s2.id]);
    expect(decisions.map((d) => d.id)).toEqual([r.id]);
  });

  it('ranks by kind weight; batch +1; names score 0 and sort last', () => {
    const name = cand({ original: 'Sujit', replacements: ['Suit', 'Sujith'] });
    const style = cand({ original: 'x', replacements: ['y'], kind: 'Style' });
    const agr = cand({ original: 'has', replacements: ['have'], kind: 'Agreement' });
    const usage = cand({ original: 'u', replacements: ['v'], kind: 'Usage' });
    const punct = [0, 1].map((p) => cand({ paraId: p, original: ';', replacements: [','], kind: 'Punctuation' }));
    const contr = cand({ original: "don't", replacements: ['do not'], kind: 'Contraction', source: 'preset' });
    const variant = cand({ original: 'colour', replacements: ['color'], kind: 'Variant' });
    const rewrite = cand({ original: 'a b', replacements: ['b a'], kind: 'Rewrite', source: 'llm' });
    const all = [name, style, contr, usage, agr, variant, rewrite, ...punct];
    const { decisions } = buildDecisions(all, tiersOf(all, 'review'));
    const score = (id: string) => decisions.find((d) => d.candidateIds.includes(id))!.score;
    expect(score(agr.id)).toBe(5);
    expect(score(usage.id)).toBe(4);
    expect(score(rewrite.id)).toBe(4);
    expect(score(punct[0].id)).toBe(4); // Punctuation 3 + batch 1
    expect(score(variant.id)).toBe(3);
    expect(score(contr.id)).toBe(2);
    expect(score(style.id)).toBe(1);
    expect(score(name.id)).toBe(0);
    const scores = decisions.map((d) => d.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(decisions[decisions.length - 1].candidateIds).toEqual([name.id]);
    // ties keep input order: usage before rewrite before the punctuation batch
    expect(decisions.slice(1, 4).map((d) => d.candidateIds[0])).toEqual([usage.id, rewrite.id, punct[0].id]);
  });

  it('single labels show the fix, or the message when there is none', () => {
    const a = cand({ original: 'Its', replacements: ["It's", 'It has'], kind: 'Miscellaneous' });
    const b = cand({ original: 'long one', replacements: [], kind: 'Readability', message: 'Sentence is long' });
    const { decisions } = buildDecisions([a, b], tiersOf([a, b], 'review'));
    expect(decisions.map((d) => d.label)).toEqual(["Its → It's / It has", 'long one: Sentence is long']);
  });
});

describe('with Harper', () => {
  it('teh is safe, Sujit is review, a/an is safe', async () => {
    const l = await createLinter('American');
    const text = 'Sujit saw teh dog and a apple.';
    const cs = await l.lintParagraphs([{ id: 0, text }], 'plaintext');
    const c = ctx({ locked: new Map([[0, findLockedSpans(text)]]), paraText: new Map([[0, text]]) });
    const by = (o: string) => cs.find((x) => x.original === o)!;
    expect(tierOf(by('teh'), c)).toBe('safe');
    expect(tierOf(by('Sujit'), c)).toBe('review');
    expect(tierOf(by('a'), c)).toBe('safe');
  });
});

describe('Oxford comma', () => {
  const oxford = cand({ original: 'sugar', replacements: ['sugar,'], kind: 'Style', message: 'An Oxford comma is necessary here.' });
  it.each([
    ['British', 'hidden'],
    ['Indian', 'hidden'],
    ['American', 'review'],
  ] as const)('under %s is %s', (variant, tier) => {
    expect(tierOf(oxford, ctx({ variant }))).toBe(tier);
  });

  it('other Style candidates are unaffected', () => {
    const other = cand({ original: 'very', replacements: [''], kind: 'Style', message: 'Avoid intensifiers.' });
    expect(tierOf(other, ctx({ variant: 'British' }))).toBe('review');
  });
});

describe('names card (spec §5)', () => {
  const review = (cs: Candidate[]) => new Map(cs.map((c) => [c.id, 'review' as Tier]));
  const rao1 = cand({ original: 'Rao', replacements: ['Rad', 'Rag'] });
  const rao2 = cand({ paraId: 1, original: 'Rao', replacements: ['Rad', 'Rag'] });
  const kulkarni = cand({ paraId: 2, original: 'Kulkarni', replacements: ['Bulgari'] });
  const word = cand({ paraId: 3, original: 'talukas', replacements: ['talks', 'talus'] });
  const agr = cand({ paraId: 4, original: 'has', replacements: ['have'], kind: 'Agreement' });

  it('all capitalised Spelling/Typo flags form one names decision, ranked last', () => {
    const all = [rao1, word, kulkarni, agr, rao2];
    const { decisions } = buildDecisions(all, review(all));
    const last = decisions.at(-1)!;
    expect(last).toEqual({
      id: 'names',
      kind: 'names',
      candidateIds: [rao1.id, kulkarni.id, rao2.id],
      label: '2 names and places',
      score: 0,
      nearDuplicates: [],
    });
    expect(decisions.filter((d) => d.kind === 'names')).toHaveLength(1);
    expect(decisions).toHaveLength(3);
  });

  it('words marked as typos leave the card and get their own ranked decision', () => {
    const all = [rao1, kulkarni, rao2, agr];
    const { decisions } = buildDecisions(all, review(all), { typoWords: new Set(['kulkarni']) });
    const names = decisions.find((d) => d.kind === 'names')!;
    expect(names.candidateIds).toEqual([rao1.id, rao2.id]);
    expect(names.label).toBe('1 name or place');
    const typo = decisions.find((d) => d.candidateIds.includes(kulkarni.id))!;
    expect(typo.kind).toBe('single');
    expect(typo.score).toBeGreaterThan(0);
  });

  it('typoWords only affects Spelling/Typo flags: another kind on a fact-locked span stays demoted', () => {
    const agrRao = cand({ paraId: 5, original: 'Rao', replacements: ['Raos'], kind: 'Agreement' });
    const r = buildDecisions([agrRao], review([agrRao]), { fold: () => true, typoWords: new Set(['rao']) });
    expect(r.demoted).toEqual([agrRao.id]);
    expect(r.decisions[0].score).toBe(0);
  });

  /** "Teh dog ran. Goverment staff met Pirya and Priya." as Harper flags it. */
  const text = 'Teh dog ran. Goverment staff met Pirya and Priya.';
  const teh = cand({ original: 'Teh', span: { start: 0, end: 3 }, replacements: ['The', 'Tech'] });
  const goverment = cand({ original: 'Goverment', span: { start: 13, end: 22 }, replacements: ['Government'] });
  const pirya = cand({ original: 'Pirya', span: { start: 33, end: 38 }, replacements: ['Pirate'] });
  const priya = cand({ original: 'Priya', span: { start: 43, end: 48 }, replacements: ['Pria'] });
  const paraText = new Map([[0, text]]);

  it('a sentence-initial capitalised word with a one-letter fix, never capitalised mid-sentence, is a likely typo', () => {
    const all = [teh, goverment, pirya, priya];
    const { decisions } = buildDecisions(all, review(all), { paraText });
    expect(decisions.map((d) => d.id)).toEqual([teh.id, goverment.id, 'names']);
    expect(decisions[0]).toMatchObject({ kind: 'single', label: 'Teh → The / Tech' });
    expect(decisions[0].score).toBeGreaterThan(0);
    expect(decisions[2]).toMatchObject({ candidateIds: [pirya.id, priya.id], nearDuplicates: [['Pirya', 'Priya']] });
  });

  it('likely typos of the same word batch into one decision', () => {
    const t = 'Teh dog ran. Teh cat sat.';
    const a = cand({ original: 'Teh', span: { start: 0, end: 3 }, replacements: ['The'] });
    const b = cand({ original: 'Teh', span: { start: 13, end: 16 }, replacements: ['The'] });
    const { decisions } = buildDecisions([a, b], review([a, b]), { paraText: new Map([[0, t]]) });
    expect(decisions).toEqual([expect.objectContaining({ kind: 'batch', candidateIds: [a.id, b.id] })]);
  });

  it.each([
    ['used capitalised mid-sentence elsewhere', 'Rao left. We met Rao.', 'Rao', ['Rad']],
    ['no one-letter fix', 'Kalsubai is high.', 'Kalsubai', ['Kalahari']],
    ['not at a sentence start', 'We met Raoo today.', 'Raoo', ['Rao']],
    // all capitals is not a sentence-start capital: an acronym or a script's speaker label
    ['written in capitals', 'NPCI runs UPI.', 'NPCI', ['NPC']],
    ['a speaker label in capitals', 'MEGHNA: Welcome back.', 'MEGHNA', ['Meghan']],
    // a reference-list entry whose surname is cited mid-sentence in brackets
    ['cited in brackets mid-sentence', '- Joshi, A. (2020). Check dams.\nThe money spent (Joshi and Pawar, 2020).', 'Joshi', ['Josh']],
  ])('stays on the names card when %s', (_why, t, word, replacements) => {
    const c = cand({ original: word, span: { start: t.indexOf(word), end: t.indexOf(word) + word.length }, replacements });
    const { decisions } = buildDecisions([c], review([c]), { paraText: new Map([[0, t]]) });
    expect(decisions.map((d) => d.kind)).toEqual(['names']);
  });

  it('nearDuplicates skips initials, acronyms and plurals (A./R., CGST/SGST, WUA/WUAs)', () => {
    const words = ['A.', 'R.', 'CGST', 'SGST', 'WUA', 'WUAs', 'Pirya', 'Priya'];
    const cs = words.map((original, i) => cand({ paraId: 10 + i, original, replacements: [] }));
    const { decisions } = buildDecisions(cs, review(cs));
    expect(decisions[0].nearDuplicates).toEqual([['Pirya', 'Priya']]);
  });

  it.each(['## Goverment plans', '- Goverment plans', '* Goverment plans', '1. Goverment plans', '> Goverment plans', 'Intro\n### Goverment plans'])(
    'a Markdown line start counts as a sentence start: %j',
    (t) => {
      const start = t.indexOf('Goverment');
      const c = cand({ original: 'Goverment', span: { start, end: start + 9 }, replacements: ['Government'] });
      const { decisions } = buildDecisions([c], review([c]), { paraText: new Map([[0, t]]) });
      expect(decisions.map((d) => d.kind)).toEqual(['single']);
    },
  );

  it('after a sentence end and an opening quote, a word is still at a sentence start', () => {
    const t = 'He spoke. "Goverment plans';
    const c = cand({ original: 'Goverment', span: { start: 11, end: 20 }, replacements: ['Government'] });
    const { decisions } = buildDecisions([c], review([c]), { paraText: new Map([[0, t]]) });
    expect(decisions.map((d) => d.kind)).toEqual(['single']);
  });

  it('blocked name flags join the one names card; other blocked candidates are returned apart', () => {
    const blockedName = cand({ paraId: 6, original: 'Nashik', replacements: ['Nasik'] });
    const blockedAgr = cand({ paraId: 6, original: 'have', replacements: ['has'], kind: 'Agreement' });
    const all = [rao1, blockedName, blockedAgr, agr];
    const isBlocked = (c: Candidate) => c.paraId === 6;
    const r = buildDecisions(all, review(all), { blocked: isBlocked });
    expect(r.decisions.map((d) => d.id)).toEqual([agr.id, 'names']);
    expect(r.decisions[1].candidateIds).toEqual([rao1.id, blockedName.id]);
    expect(r.blocked.map((d) => d.id)).toEqual([blockedAgr.id]);
  });
});

describe('heading title case (spec §2: no nagging about house style)', () => {
  const heading = cand({
    original: '## The flat and the numbers',
    replacements: ['## The Flat and the Numbers'],
    kind: 'Capitalization',
    message: 'Try to use title case in headings.',
  });
  it.each(['academic', 'blog', 'script', 'business'] as const)('is hidden by default under %s', (p) => {
    expect(tierOf(heading, ctx({ preset: PRESETS[p] }))).toBe('hidden');
  });
  it('a user tier override for Capitalization brings it back', () => {
    expect(tierOf(heading, ctx({ userTierOverrides: { Capitalization: 'review' } }))).toBe('review');
  });
  it('other Capitalization fixes are unaffected', () => {
    expect(tierOf(cand({ original: 'i', replacements: ['I'], kind: 'Capitalization' }), ctx())).toBe('safe');
  });
});

describe('foreign Latin-script sentences (#40)', () => {
  /** The tier of every flag the real linter (plus hygiene) raises on `text`. */
  async function tiersOfText(text: string) {
    const l = await createLinter('American');
    const paras = [{ id: 0, text }];
    const found = [...(await l.lintParagraphs(paras, 'plaintext')), ...findInvisible(paras[0])];
    const paraText = new Map([[0, text]]);
    const foreignSentences = findForeignSentences(found, paraText);
    const c = ctx({ paraText, foreignSentences, otherLatinSentences: findOtherLatinSentences(foreignSentences, paraText) });
    return found.map((f) => ({ f, tier: tierOf(f, c) }));
  }
  const rulesTiers = (all: { f: Candidate; tier: Tier }[]) => all.filter((x) => x.f.source === 'rules');

  it.each(["C'est la vie, mon ami, je suis très content.", 'Ich bin heute sehr glücklich.'])('hides every rules flag in %s', async (text) => {
    const rules = rulesTiers(await tiersOfText(text));
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.every((x) => x.tier === 'hidden')).toBe(true);
  });

  it.each([
    'Teh kubectl rollout restart deploy/api-gw wasn\'t idempotent.',
    "He said c'est la vie and teh left.",
  ])('keeps "teh" in %s', async (text) => {
    const teh = (await tiersOfText(text)).find((x) => x.f.original.toLowerCase() === 'teh');
    expect(teh).toBeDefined();
    expect(teh!.tier).not.toBe('hidden');
  });

  it('keeps a hygiene flag in a French sentence', async () => {
    const all = await tiersOfText("C'est la vie, mon ami, je suis très con\u200Btent.");
    const hygiene = all.find((x) => x.f.source === 'hygiene');
    expect(hygiene).toBeDefined();
    expect(hygiene!.tier).not.toBe('hidden');
  });

  it('hides only the French sentence of a mixed paragraph', async () => {
    const text = "The report is ready. C'est la vie, mon ami, je suis très content. Teh end.";
    const all = await tiersOfText(text);
    const french = rulesTiers(all).filter((x) => x.f.span.start > text.indexOf("C'est") && x.f.span.end < text.indexOf('Teh'));
    expect(french.length).toBeGreaterThan(0);
    expect(french.every((x) => x.tier === 'hidden')).toBe(true);
    expect(all.find((x) => x.f.original === 'Teh')!.tier).not.toBe('hidden');
  });

  it('findOtherLatinSentences keeps the French span and drops the romanised Bengali one', () => {
    const french = "C'est la vie, mon ami, je suis très content.";
    const bengali = 'ami kal school te jabo.';
    const text = `${french} ${bengali}`;
    const spans = [
      { start: 0, end: french.length },
      { start: french.length + 1, end: text.length },
    ];
    const result = findOtherLatinSentences(new Map([[0, spans]]), new Map([[0, text]]));
    expect(result.get(0)).toEqual([spans[0]]);
  });
});
