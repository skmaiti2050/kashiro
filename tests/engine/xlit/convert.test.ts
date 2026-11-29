import { describe, it, expect, beforeAll, vi } from 'vitest';
import { CheckSession } from '@/engine/session';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { loadRomanisedModel } from '@/engine/romanised/classifier';
import type { SpellingCandidate } from '@/engine/xlit/transliterate';
import { convertDocument } from '@/engine/xlit/convert';

let linter: RulesLinter;
beforeAll(async () => {
  linter = await createLinter('American');
  await loadRomanisedModel();
});

const start = (text: string) =>
  CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] }, { linter });

/** The model's spellings, best first. */
const SPELLINGS: Record<string, string[]> = {
  kal: ['कल', 'काल'],
  hum: ['हम'],
  bazaar: ['बजार', 'बाज़ार'],
  gaye: ['गए'],
  the: ['थे'],
  aur: ['और'],
  mujhe: ['मुझे'],
  nahi: ['नहीं'],
  milo: ['मिलो'],
};
const transliterate = vi.fn(async (w: string): Promise<SpellingCandidate[]> => (SPELLINGS[w] ?? []).map((text, i) => ({ text, score: -i })));

const live = () => new AbortController().signal;
const noProgress = () => {};
const conversions = (session: CheckSession) =>
  session.candidates().filter((c) => c.kind === 'Transliteration').map((c) => [c.replacements[0], c.source]);

describe('convertDocument', () => {
  it("keeps the helper's valid choice, source 'llm'", async () => {
    const session = await start('kal hum bazaar gaye the.');
    const helper = { convert: vi.fn(async () => 'कल हम बाज़ार गए थे।') };
    const run = await convertDocument(session, transliterate, helper, live(), noProgress);
    expect(run).toEqual({ added: 1, helperChosen: 1, fellBack: 0, stale: 0, unsafe: 0, cancelled: false });
    expect(conversions(session)).toEqual([['कल हम बाज़ार गए थे।', 'llm']]);
  });

  it("a reply that drops a word falls back to the plain conversion, source 'xlit'", async () => {
    const session = await start('kal hum bazaar gaye the.');
    const helper = { convert: vi.fn(async () => 'कल हम बाज़ार गए।') };
    const run = await convertDocument(session, transliterate, helper, live(), noProgress);
    expect(run).toEqual({ added: 1, helperChosen: 0, fellBack: 1, stale: 0, unsafe: 0, cancelled: false });
    expect(conversions(session)).toEqual([['कल हम बजार गए थे।', 'xlit']]);
  });

  it("a reply that converts nothing falls back to the plain conversion, source 'xlit'", async () => {
    const session = await start('kal hum bazaar gaye the.');
    const helper = { convert: vi.fn(async () => 'kal hum bazaar gaye the.') };
    const run = await convertDocument(session, transliterate, helper, live(), noProgress);
    expect(run).toEqual({ added: 1, helperChosen: 0, fellBack: 1, stale: 0, unsafe: 0, cancelled: false });
    expect(conversions(session)).toEqual([['कल हम बजार गए थे।', 'xlit']]);
  });

  it("without a helper every conversion is plain, source 'xlit', and each word is decoded once", async () => {
    transliterate.mockClear();
    const session = await start('kal hum bazaar gaye the. mujhe bazaar nahi milo.');
    const progress: Array<[number, number]> = [];
    const run = await convertDocument(session, transliterate, null, live(), (done, total) => progress.push([done, total]));
    expect(run).toEqual({ added: 2, helperChosen: 0, fellBack: 0, stale: 0, unsafe: 0, cancelled: false });
    expect(conversions(session).map(([, source]) => source)).toEqual(['xlit', 'xlit']);
    expect(transliterate.mock.calls.filter(([w]) => w === 'bazaar')).toHaveLength(1);
    expect(progress).toEqual([[1, 2], [2, 2]]);
  });

  it('a request too long for the helper context never reaches it', async () => {
    const session = await start('kal hum bazaar gaye the.');
    // 5 words x 20 spellings x 15 Devanagari characters: about 1,000 tokens of spellings alone.
    const manySpellings = async (w: string) => Array.from({ length: 20 }, (_, i) => ({ text: `${SPELLINGS[w][0]}${'क'.repeat(13)}${i}`, score: -i }));
    const helper = { convert: vi.fn(async () => 'x') };
    const run = await convertDocument(session, manySpellings, helper, live(), noProgress);
    expect(helper.convert).not.toHaveBeenCalled();
    expect(run.added).toBe(1);
    expect(conversions(session).map(([, source]) => source)).toEqual(['xlit']);
  });

  it("whether the request fits depends on the plain conversion's Devanagari length, with a 20% margin", async () => {
    // Instructions 131 tokens + message 697 tokens (the same in both runs: bazaar lists the same two spellings).
    const LONG = 'ब'.repeat(1000);
    const spellingsWith = (bazaar: string[]) => async (w: string) => (w === 'bazaar' ? bazaar : SPELLINGS[w]).map((text, i) => ({ text, score: -i }));

    // Plain "कल हम बाज़ार गए थे।" ≈ 11 tokens → reply 14: 131 + 697 + 14 = 842 fits.
    const fits = { convert: vi.fn(async (_system: string, _message: string, _maxTokens: number, _signal: AbortSignal) => null) };
    await convertDocument(await start('kal hum bazaar gaye the.'), spellingsWith(['बाज़ार', LONG]), fits, live(), noProgress);
    expect(fits.convert).toHaveBeenCalledTimes(1);
    expect(fits.convert.mock.calls[0][2]).toBe(14);

    // Plain with the 1,000-character spelling ≈ 674 tokens → reply 809: 131 + 697 + 809 = 1,637 does not fit.
    const tooLong = { convert: vi.fn(async () => null) };
    await convertDocument(await start('kal hum bazaar gaye the.'), spellingsWith([LONG, 'बाज़ार']), tooLong, live(), noProgress);
    expect(tooLong.convert).not.toHaveBeenCalled();
  });

  it('a cancel while decoding spellings ends the run quietly', async () => {
    const session = await start('kal hum bazaar gaye the. mujhe bazaar nahi milo.');
    const controller = new AbortController();
    const decode = async (w: string) => {
      if (w === 'mujhe') {
        controller.abort();
        throw new DOMException('aborted', 'AbortError');
      }
      return transliterate(w);
    };
    const run = await convertDocument(session, decode, null, controller.signal, noProgress);
    expect(run).toEqual({ added: 1, helperChosen: 0, fellBack: 0, stale: 0, unsafe: 0, cancelled: true });
  });

  it('a cancel ends the run quietly and keeps what came back', async () => {
    const session = await start('kal hum bazaar gaye the. mujhe bazaar nahi milo.');
    const controller = new AbortController();
    const helper = {
      convert: vi.fn(async (_system: string, message: string, _maxTokens: number, signal: AbortSignal) => {
        if (message.includes('mujhe')) {
          controller.abort();
          signal.throwIfAborted();
        }
        return 'कल हम बाज़ार गए थे।';
      }),
    };
    const run = await convertDocument(session, transliterate, helper, controller.signal, noProgress);
    expect(run).toEqual({ added: 1, helperChosen: 1, fellBack: 0, stale: 0, unsafe: 0, cancelled: true });
    expect(conversions(session)).toEqual([['कल हम बाज़ार गए थे।', 'llm']]);
  });

  it('a helper error other than a cancel is thrown', async () => {
    const session = await start('kal hum bazaar gaye the.');
    const helper = { convert: vi.fn(async () => Promise.reject(new Error('The writing helper answered with HTTP 500.'))) };
    await expect(convertDocument(session, transliterate, helper, live(), noProgress)).rejects.toThrow('HTTP 500');
  });
});
