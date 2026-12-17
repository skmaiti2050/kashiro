import { describe, it, expect, beforeAll } from 'vitest';
import { LINT_MEMORY_ENTRIES, rememberLints } from '@/engine/lintMemory';
import { candidateId, createLinter, type RulesLinter } from '@/engine/linter';
import { CheckSession, type CheckOptions } from '@/engine/session';
import type { Candidate, Paragraph, Variant } from '@/engine/types';

/** A fake Harper: flags each "teh", throws on "BOOM", and records every text it is asked about. */
function countingLinter(): RulesLinter & { seen: string[][]; words: string[][] } {
  const seen: string[][] = [];
  const words: string[][] = [];
  const lint = async (paras: Paragraph[]): Promise<Candidate[]> => {
    seen.push(paras.map((p) => p.text));
    if (paras.some((p) => p.text.includes('BOOM'))) throw new Error('panic');
    const out: Candidate[] = [];
    for (const p of paras) {
      const start = p.text.indexOf('teh');
      if (start < 0) continue;
      const span = { start, end: start + 3 };
      out.push({ id: candidateId(p.id, span, 'Spelling'), paraId: p.id, span, original: 'teh', replacements: ['the'], kind: 'Spelling', message: 'typo', source: 'rules' });
    }
    return out;
  };
  let variant: Variant = 'American';
  return {
    seen,
    words,
    lintParagraphs: (paras) => lint(paras),
    lintSpelling: (paras) => lint(paras),
    addWords: async (w) => {
      words.push(w);
    },
    setVariant: async (v) => {
      variant = v;
    },
    get variant() {
      return variant;
    },
  };
}

const paras = (...texts: string[]): Paragraph[] => texts.map((text, id) => ({ id, text }));

describe('rememberLints', () => {
  it('a second call with the same paragraphs never reaches Harper', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    const first = await linter.lintParagraphs(paras('teh cat', 'a dog'), 'plaintext');
    const second = await linter.lintParagraphs(paras('teh cat', 'a dog'), 'plaintext');
    expect(inner.seen).toEqual([['teh cat', 'a dog']]);
    expect(second).toEqual(first);
    expect(first.map((c) => c.id)).toEqual(['0:0:3:Spelling']);
  });

  it('after an edit only the changed paragraph reaches Harper', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    await linter.lintParagraphs(paras('teh cat', 'a dog'), 'plaintext');
    await linter.lintParagraphs(paras('teh cat', 'a dog!'), 'plaintext');
    expect(inner.seen).toEqual([['teh cat', 'a dog'], ['a dog!']]);
  });

  it('the same text under two ids is linted once and stamped with each id, with its own copies', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    const out = await linter.lintParagraphs([{ id: 3, text: 'teh' }, { id: 4, text: 'teh' }], 'plaintext');
    expect(inner.seen).toEqual([['teh']]);
    expect(out.map((c) => [c.id, c.paraId])).toEqual([['3:0:3:Spelling', 3], ['4:0:3:Spelling', 4]]);
    expect(out[0].replacements).not.toBe(out[1].replacements);
    expect(out[0].span).not.toBe(out[1].span);
  });

  it('changing a returned candidate does not change what is remembered', async () => {
    const linter = rememberLints(countingLinter());
    const result = await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    result[0].replacements.push('x');
    result[0].span.start = 9;
    const again = await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    expect(again[0].replacements).toEqual(['the']);
    expect(again[0].span.start).toBe(0);
  });

  it('a paragraph Harper throws on is asked once; the error is thrown again from memory', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    await expect(linter.lintParagraphs(paras('BOOM'), 'plaintext')).rejects.toThrow('panic');
    await expect(linter.lintParagraphs(paras('BOOM'), 'plaintext')).rejects.toThrow('panic');
    expect(inner.seen).toEqual([['BOOM']]);
  });

  it('a chunk holding a remembered failure still lints and remembers its other paragraphs', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    await expect(linter.lintParagraphs(paras('BOOM'), 'plaintext')).rejects.toThrow('panic');
    await expect(linter.lintParagraphs(paras('BOOM', 'teh dog'), 'plaintext')).rejects.toThrow('panic');
    const out = await linter.lintParagraphs([{ id: 1, text: 'teh dog' }], 'plaintext');
    expect(out.map((c) => c.id)).toEqual(['1:0:3:Spelling']);
    expect(inner.seen).toEqual([['BOOM'], ['teh dog']]);
  });

  it('a growing dictionary clears the memory, failures included', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    await expect(linter.lintParagraphs(paras('BOOM'), 'plaintext')).rejects.toThrow('panic');
    await linter.addWords(['x']);
    expect(inner.words).toEqual([['x']]);
    await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    await expect(linter.lintParagraphs(paras('BOOM'), 'plaintext')).rejects.toThrow('panic');
    expect(inner.seen).toEqual([['teh cat'], ['BOOM'], ['teh cat'], ['BOOM']]);
  });

  it('a lint still running when the dictionary grows is not remembered', async () => {
    const inner = countingLinter();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const lintParagraphs = inner.lintParagraphs;
    inner.lintParagraphs = async (p, language) => {
      await held;
      return lintParagraphs(p, language);
    };
    const linter = rememberLints(inner);
    const running = linter.lintParagraphs(paras('teh cat'), 'plaintext');
    await linter.addWords(['teh']);
    release();
    expect((await running).map((c) => c.id)).toEqual(['0:0:3:Spelling']);
    await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    expect(inner.seen).toEqual([['teh cat'], ['teh cat']]);
  });

  it('the variant separates entries, for lintParagraphs and lintSpelling', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    await linter.setVariant('British');
    expect(linter.variant).toBe('British');
    await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    expect(inner.seen).toHaveLength(2);

    await linter.lintSpelling(paras('teh cat'), 'Indian');
    await linter.lintSpelling(paras('teh cat'), 'British');
    expect(inner.seen).toHaveLength(4);
    await linter.lintSpelling(paras('teh cat'), 'Indian');
    await linter.lintSpelling(paras('teh cat'), 'British');
    expect(inner.seen).toHaveLength(4);
  });

  it('plaintext and markdown are separate entries', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    await linter.lintParagraphs(paras('teh cat'), 'plaintext');
    await linter.lintParagraphs(paras('teh cat'), 'markdown');
    await linter.lintParagraphs(paras('teh cat'), 'markdown');
    expect(inner.seen).toEqual([['teh cat'], ['teh cat']]);
  });

  it('drops the oldest entries past LINT_MEMORY_ENTRIES', async () => {
    const inner = countingLinter();
    const linter = rememberLints(inner);
    for (let i = 0; i <= LINT_MEMORY_ENTRIES; i++) await linter.lintParagraphs(paras(`text ${i}`), 'plaintext');
    inner.seen.length = 0;
    await linter.lintParagraphs(paras(`text ${LINT_MEMORY_ENTRIES}`), 'plaintext');
    expect(inner.seen).toEqual([]);
    await linter.lintParagraphs(paras('text 0'), 'plaintext');
    expect(inner.seen).toEqual([['text 0']]);
  });
});

describe('rememberLints with the real linter', () => {
  let linter: RulesLinter;
  beforeAll(async () => {
    linter = await createLinter('American');
  });

  const OPTIONS: CheckOptions = { preset: 'business', fallbackVariant: 'British', language: 'markdown', dictionary: [] };
  const TEXTS = [
    'The committee met on Tuesday to review the proposal for the new community library. Members discussed the budget, the timeline and the location, which has been a point of contention for several months. Some residents argued that the old post office building should be converted, while others preferred a new site closer to the school. After a long debate, the chair asked for a written report from each side before the next meeting.',
    'Our team has spent the last quarter improving the onboarding process for new customers. We interviewed twenty users, mapped every step they take in the first week, and found that most of them get stuck when connecting their bank account. The fix was simple: we moved the step later in the flow and added a short explanation of why it matters. Since the change, completion rates have risen steadily and support tickets have dropped.',
    'When I first moved to the city, I found it hard to make friends. Everyone seemed busy, and the neighbours rarely said more than a quick hello. Things changed when I joined a running club that met every Saturday morning near the river. Within a month I knew most of the regulars by name, and we often had breakfast together after the run. I still think it was the best decision I made that year.',
    'Climate scientists have long warned that rising temperatures will change rainfall patterns across the region. Farmers are already noticing that the monsoon arrives later and leaves earlier than it used to. Many have started planting different crops, investing in drip irrigation and storing water in small ponds. These changes cost money, however, and smaller farms often cannot afford them without help from the government or local cooperatives.',
    'The recipe looks complicated, but it is easier than it seems. Start by soaking the lentils overnight, then cook them slowly with onions, garlic and a little ginger. Add the tomatoes once the lentils are soft, and let everything simmer for another twenty minutes. Season with salt, cumin and fresh coriander just before serving. It tastes even better the next day, so make a large batch and keep the rest in the fridge.',
    'He ate a apple and teh cake.',
    'Run `npm instal` to set up teh project.',
  ];
  const doc = (): Paragraph[] => TEXTS.map((text, id) => ({ id, text }));

  it('a remembered check gives exactly the candidates of a fresh one', async () => {
    const remembered = rememberLints(linter);
    const first = await CheckSession.start(doc(), OPTIONS, { linter: remembered });
    const second = await CheckSession.start(doc(), OPTIONS, { linter: remembered });
    const fresh = await CheckSession.start(doc(), OPTIONS, { linter });
    expect(first.candidates().length).toBeGreaterThan(0);
    expect(second.candidates()).toEqual(first.candidates());
    expect(fresh.candidates()).toEqual(first.candidates());
  });
});
