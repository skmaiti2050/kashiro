import { describe, it, expect, beforeAll } from 'vitest';
import { CheckSession } from '@/engine/session';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { loadRomanisedModel } from '@/engine/romanised/classifier';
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
  it('lists every word of a romanised sentence as convertible', async () => {
    // The classifier calls "hum", "gaye", "the" and "par" non-Indian even in a romanised sentence, so they are not used here.
    const s = convertibleSentences(await start('mujhe bazaar nahi milo.'));
    expect(s).toHaveLength(1);
    expect(s[0].text).toBe('mujhe bazaar nahi milo.');
    expect(s[0].span).toEqual({ start: 0, end: 23 });
    expect(s[0].words.map((w) => [w.text, w.convertible])).toEqual([['mujhe', true], ['bazaar', true], ['nahi', true], ['milo', true]]);
    expect(s[0].words[1].span).toEqual({ start: 6, end: 12 });
  });

  it('a word the classifier does not call romanised is listed but not convertible', async () => {
    const pairs = await flags('mujhe bazaar hum nahi milo.');
    expect(pairs).toContainEqual(['hum', false]);
    expect(pairs).toContainEqual(['bazaar', true]);
  });

  it('names and English words stay', async () => {
    const pairs = await flags('Ravi ne mujhe nahi meeting cancel kar di.');
    expect(pairs.find(([w]) => w === 'Ravi')![1]).toBe(false);
    expect(convertible(pairs)).toContain('mujhe');
    expect(pairs).toContainEqual(['meeting', false]);
    expect(pairs).toContainEqual(['cancel', false]);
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
});
