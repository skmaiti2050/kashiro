/** "Convert to Hindi" suggestions in a CheckSession (#42 Task 5): review-tier, unticked, one undo step, withdrawn when stale. */
import { describe, it, expect, beforeAll } from 'vitest';
import { CheckSession } from '@/engine/session';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { loadRomanisedModel } from '@/engine/romanised/classifier';
import { OTHER_LANGUAGE_CARD_ID } from '@/engine/decisions';

let linter: RulesLinter;
beforeAll(async () => {
  linter = await createLinter('American');
  await loadRomanisedModel();
});

const start = (text: string) =>
  CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] }, { linter });

const FIRST = 'kal hum bazaar gaye the.';
const SECOND = 'mujhe bazaar nahi milo.';
const TEXT = `${FIRST} ${SECOND}`;
const FIRST_SPAN = { start: 0, end: FIRST.length };
const SECOND_SPAN = { start: FIRST.length + 1, end: TEXT.length };
const FIRST_HINDI = 'कल हम बाज़ार गए थे।';
const SECOND_HINDI = 'मुझे बाज़ार नहीं मिलो।';

const conversions = (s: CheckSession) => s.candidates().filter((c) => c.kind === 'Transliteration');
const statusOf = (s: CheckSession, id: string) => s.outcomes().find((o) => o.candidate.id === id)!.status;
const allDecisions = (s: CheckSession) => {
  const { top, more } = s.decisions();
  return [...top, ...more];
};
const cardWords = (s: CheckSession) => {
  const card = allDecisions(s).find((d) => d.id === OTHER_LANGUAGE_CARD_ID);
  const byId = new Map(s.candidates().map((c) => [c.id, c]));
  return (card?.candidateIds ?? []).map((id) => byId.get(id)!.original.toLowerCase());
};

describe('addConversion', () => {
  it('makes one review-tier, unticked Transliteration candidate spanning the sentence', async () => {
    const s = await start(TEXT);
    expect(s.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'xlit', FIRST)).toBe('added');
    expect(conversions(s)).toHaveLength(1);
    const c = conversions(s)[0];
    expect(c).toMatchObject({ span: FIRST_SPAN, original: FIRST, replacements: [FIRST_HINDI], source: 'xlit', message: 'Convert to Hindi' });
    expect(s.tier(c.id)).toBe('review');
    expect(statusOf(s, c.id)).toBe('pending');
    const decision = allDecisions(s).find((d) => d.candidateIds.includes(c.id))!;
    // A single decision is never ticked; a batch lists every member in startUnticked.
    expect(decision.kind === 'single' || decision.startUnticked?.includes(c.id)).toBe(true);
  });

  it('an LLM conversion is review-tier too', async () => {
    const s = await start(TEXT);
    s.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'llm', FIRST);
    expect(s.tier(conversions(s)[0].id)).toBe('review');
  });

  it('a second conversion of the same sentence replaces the pending one', async () => {
    const s = await start(TEXT);
    s.addConversion(0, FIRST_SPAN, 'कल', 'xlit', FIRST);
    expect(s.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'llm', FIRST)).toBe('added');
    expect(conversions(s).map((c) => [c.replacements[0], c.source])).toEqual([[FIRST_HINDI, 'llm']]);
  });

  it("returns 'stale' and adds nothing when the sentence no longer reads as sent", async () => {
    const s = await start(TEXT);
    expect(s.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'xlit', 'kal hum bazar gaye the.')).toBe('stale');
    expect(conversions(s)).toHaveLength(0);
  });
});

describe('locked text', () => {
  const NAMED = 'kal Ravi ne 500 rupaye diye.';
  const NAMED_SPAN = { start: 0, end: NAMED.length };

  it("refuses ('unsafe', nothing added) a conversion that changes a locked name or number", async () => {
    const s = await start(NAMED);
    expect(s.lockedSpans(0).map((l) => NAMED.slice(l.start, l.end))).toEqual(expect.arrayContaining(['Ravi', '500']));
    expect(s.addConversion(0, NAMED_SPAN, 'कल रवि ने 500 रुपये दिए।', 'llm', NAMED)).toBe('unsafe');
    expect(s.addConversion(0, NAMED_SPAN, 'कल Ravi ने ५०० रुपये दिए।', 'xlit', NAMED)).toBe('unsafe');
    expect(s.addConversion(0, NAMED_SPAN, 'कल 500 ने Ravi रुपये दिए।', 'llm', NAMED)).toBe('unsafe');
    expect(conversions(s)).toHaveLength(0);
  });

  it.each([
    ['500 → 1500', 'कल Ravi ने 1500 रुपये दिए।'],
    ['500 → 5000', 'कल Ravi ने 5000 रुपये दिए।'],
    ['Ravi → Ravina', 'कल Ravina ने 500 रुपये दिए।'],
  ])("refuses a locked text changed inside a longer word (%s)", async (_, converted) => {
    const s = await start(NAMED);
    expect(s.addConversion(0, NAMED_SPAN, converted, 'llm', NAMED)).toBe('unsafe');
  });

  it('accepts an unchanged locked number next to Devanagari punctuation', async () => {
    const s = await start(NAMED);
    expect(s.addConversion(0, NAMED_SPAN, 'कल Ravi ने रुपये दिए 500।', 'llm', NAMED)).toBe('added');
  });

  it('refuses a sentence span that cuts through a locked text', async () => {
    const s = await start(NAMED);
    const end = NAMED.indexOf('500') + 1;
    expect(s.addConversion(0, { start: 0, end }, 'कल Ravi ने 5', 'xlit', NAMED.slice(0, end))).toBe('unsafe');
  });

  it('adds one that keeps them byte-identical and in order', async () => {
    const s = await start(NAMED);
    expect(s.addConversion(0, NAMED_SPAN, 'कल Ravi ने 500 रुपये दिए।', 'xlit', NAMED)).toBe('added');
  });
});

describe('applyConversions', () => {
  it('applies all pending conversions in one undo step', async () => {
    const s = await start(TEXT);
    s.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'xlit', FIRST);
    s.addConversion(0, SECOND_SPAN, SECOND_HINDI, 'xlit', SECOND);
    const ids = conversions(s).map((c) => c.id);
    // Never pre-ticked: each is a single decision, or a batch with every member unticked.
    const decisions = allDecisions(s).filter((x) => x.candidateIds.some((id) => ids.includes(id)));
    expect(decisions.length).toBeGreaterThan(0);
    for (const d of decisions) {
      expect(d.kind === 'single' || ids.every((id) => !d.candidateIds.includes(id) || d.startUnticked?.includes(id))).toBe(true);
    }
    const batch = s.applyConversions(ids);
    expect(s.outputText(0)).toBe(`${FIRST_HINDI} ${SECOND_HINDI}`);
    s.undoBatch(batch);
    expect(s.outputText(0)).toBe(TEXT);
  });
});

describe('a stale conversion is withdrawn', () => {
  it('when an edit inside its sentence is accepted', async () => {
    const s = await start(TEXT);
    s.addCandidates([
      { id: 'test:bazar', paraId: 0, span: { start: 8, end: 14 }, original: 'bazaar', replacements: ['bazar'], kind: 'WordChoice', message: 'x', source: 'rules' },
    ]);
    s.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'xlit', FIRST);
    const id = conversions(s)[0].id;
    s.accept('test:bazar');
    expect(statusOf(s, id)).toBe('superseded');
    expect(() => s.applyConversions([id])).toThrow(/not a pending conversion/);
  });
});

describe('the words in Indian languages card', () => {
  // Harper knows "bazaar"; "mujhe" is the card's word in this text.
  it('no longer lists a word while its sentence has a pending conversion', async () => {
    const s = await start(TEXT);
    expect(cardWords(s)).toContain('mujhe');
    s.addConversion(0, SECOND_SPAN, SECOND_HINDI, 'xlit', SECOND);
    expect(cardWords(s)).not.toContain('mujhe');
  });
});

describe('carryConversionsFrom', () => {
  const startParas = (texts: string[]) =>
    CheckSession.start(
      texts.map((text, id) => ({ id, text })),
      { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] },
      { linter },
    );

  it('carries pending conversions on unchanged paragraphs, with their source', async () => {
    const before = await startParas([FIRST, 'We was late.']);
    before.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'llm', FIRST);
    const after = await startParas([FIRST, 'We were late.']);
    const carried = after.carryConversionsFrom(before, new Map([[0, 0]]));
    expect(carried).toEqual(new Map([['xlit:0:0-24', 'xlit:0:0-24']]));
    expect(conversions(after).map((c) => [c.replacements[0], c.source])).toEqual([[FIRST_HINDI, 'llm']]);
    expect(statusOf(after, 'xlit:0:0-24')).toBe('pending');
  });

  it('drops conversions on changed paragraphs and decided ones', async () => {
    const before = await startParas([FIRST, SECOND]);
    before.addConversion(0, FIRST_SPAN, FIRST_HINDI, 'xlit', FIRST);
    before.addConversion(1, { start: 0, end: SECOND.length }, SECOND_HINDI, 'xlit', SECOND);
    before.reject('xlit:0:0-24');
    const after = await startParas([FIRST, 'mujhe bazaar nahi mila.']);
    expect(after.carryConversionsFrom(before, new Map([[0, 0]]))).toEqual(new Map());
    expect(conversions(after)).toEqual([]);
  });
});
