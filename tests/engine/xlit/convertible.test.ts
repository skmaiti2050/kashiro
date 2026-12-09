import { describe, it, expect, beforeAll } from 'vitest';
import { CheckSession } from '@/engine/session';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { isRomanisedIndic, loadRomanisedModel } from '@/engine/romanised/classifier';
import { zipfOf } from '@/engine/suggestions/frequency';
import { convertibleSentences } from '@/engine/xlit/convertible';

let linter: RulesLinter;
beforeAll(async () => {
  linter = await createLinter('American');
  await loadRomanisedModel();
});

const start = (text: string, dictionary: string[] = []) =>
  CheckSession.start([{ id: 0, text }], { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary }, { linter });

const flags = async (text: string, dictionary?: string[]) => {
  const sentences = convertibleSentences(await start(text, dictionary));
  return sentences.flatMap((s) => s.words.map((w) => [w.text, w.convertible] as const));
};
const convertible = (pairs: ReadonlyArray<readonly [string, boolean]>) => pairs.filter(([, c]) => c).map(([w]) => w);

describe('convertibleSentences', () => {
  it('lists every word of a romanised sentence as convertible, common short English look-alikes included', async () => {
    const s = convertibleSentences(await start('kal hum bazaar gaye the.'));
    expect(s).toHaveLength(1);
    expect(s[0].text).toBe('kal hum bazaar gaye the.');
    expect(s[0].span).toEqual({ start: 0, end: 24 });
    expect(s[0].words.map((w) => [w.text, w.convertible])).toEqual([['kal', true], ['hum', true], ['bazaar', true], ['gaye', true], ['the', true]]);
    expect(s[0].words[1].span).toEqual({ start: 4, end: 7 });
  });

  it('a Hinglish paragraph: its other flagged sentences convert too', async () => {
    const s = convertibleSentences(await start('kal hum bazaar gaye the. mujhe bazaar nahi milo.'));
    expect(s.map((x) => x.text.trim())).toEqual(['kal hum bazaar gaye the.', 'mujhe bazaar nahi milo.']);
    expect(s[0].words.every((w) => w.convertible)).toBe(true);
  });

  it('an English sentence beside a Hinglish one has no flagged word and stays out', async () => {
    const s = convertibleSentences(await start('mujhe bazaar nahi milo. We met at the station.'));
    expect(s.map((x) => x.text.trim())).toEqual(['mujhe bazaar nahi milo.']);
  });

  it('names and English words stay, short Hindi look-alikes convert', async () => {
    const pairs = await flags('Ravi ne mujhe nahi meeting cancel kar di.');
    expect(Object.fromEntries(pairs)).toMatchObject({ Ravi: false, ne: true, mujhe: true, nahi: true, meeting: false, cancel: false, kar: true, di: true });
  });

  it('a long word the classifier marks romanised converts even when common in English ("door")', async () => {
    expect(isRomanisedIndic('door', true)).toBe(true);
    expect(zipfOf('door')).toBeGreaterThanOrEqual(3.9);
    expect(await flags('door mujhe nahi milo.')).toContainEqual(['door', true]);
  });

  it('a word joined to a letter by an apostrophe stays', async () => {
    expect(await flags("mujhe bazaar nahi milo it's.")).toContainEqual(['it', false]);
  });

  it('locked spans are protected', async () => {
    const pairs = await flags('mujhe 3 baje https://example.com par milo.');
    expect(pairs.find(([w]) => w === '3')![1]).toBe(false);
    expect(pairs.filter(([w]) => ['https', 'example', 'com'].includes(w)).every(([, c]) => !c)).toBe(true);
    expect(convertible(pairs)).toEqual(expect.arrayContaining(['mujhe', 'baje', 'milo']));
  });

  it('one-letter and user-dictionary words stay', async () => {
    expect(await flags('mujhe a bazaar nahi milo.')).toContainEqual(['a', false]);
    const pairs = await flags('mujhe bazaar nahi milo.', ['bazaar']);
    expect(pairs.find(([w]) => w === 'bazaar')![1]).toBe(false);
    expect(pairs.find(([w]) => w === 'mujhe')![1]).toBe(true);
  });

  it('a sentence with an accepted edit is skipped', async () => {
    const text = 'mujhe bazaar nahi milo teh. mujhe bazaar nahi milo.';
    const session = await start(text);
    expect(convertibleSentences(session).map((s) => s.span.start)).toEqual([0, 28]);
    const typo = session.candidates().find((c) => c.original === 'teh')!;
    session.accept(session.decisions().top.concat(session.decisions().more).find((d) => d.candidateIds.includes(typo.id))!.id);
    expect(session.acceptedEdits()).toHaveLength(1);
    expect(convertibleSentences(session).map((s) => s.span.start)).toEqual([28]);
  });

  it('English-only text gives nothing', async () => {
    expect(convertibleSentences(await start('We met at the station.'))).toEqual([]);
  });

  describe('other Latin-script sentences stay out (#40)', () => {
    const hindi = 'kal hum bazaar gaye the.';
    it.each([
      ['Spanish', 'Estoy muy contento hoy con mis amigos.'],
      ['French', 'Nous sommes très contents avec nos amis.'],
      ['German', 'Ich bin heute sehr froh mit meinen Freunden.'],
    ])('%s sentence is not offered beside a romanised Hindi one', async (_name, other) => {
      const s = convertibleSentences(await start(`${hindi} ${other}`));
      expect(s.map((x) => x.text.trim())).toEqual([hindi]);
    });

    it('a document with only a Spanish sentence offers nothing', async () => {
      expect(convertibleSentences(await start('Estoy muy contento hoy con mis amigos.'))).toEqual([]);
    });

    it('the guard is unchanged: no candidate in the Spanish sentence is tier safe', async () => {
      const text = 'Estoy muy contento hoy con mis amigos.';
      const session = await start(text);
      const spelling = session.candidates().filter((c) => c.kind === 'Spelling' || c.kind === 'Typo');
      expect(spelling.length).toBeGreaterThan(0);
      expect(spelling.some((c) => session.tier(c.id) === 'safe')).toBe(false);
    });
  });
});
