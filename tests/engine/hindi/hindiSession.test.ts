/** The Hindi engine inside a session (#1): review tier, nothing applied unasked, locked spans kept, English untouched. */
import { describe, it, expect, beforeAll } from 'vitest';
import { CheckSession } from '@/engine/session';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { createScriptEngines } from '@/engine/scriptEngines';
import { acceptAllRules } from '../../../cli/run';
import type { CheckOptions } from '@/engine/sessionTypes';

let linter: RulesLinter;
beforeAll(async () => {
  linter = await createLinter('Indian');
});

const opts: CheckOptions = { preset: 'business', variant: 'Indian', fallbackVariant: 'Indian', language: 'plaintext', dictionary: [] };
const start = (texts: string[], scriptEngines = createScriptEngines()) =>
  CheckSession.start(texts.map((text, id) => ({ id, text })), opts, { linter, scriptEngines });
const textsOf = (s: CheckSession) => s.paragraphs().map((p) => p.text);

describe('a Hindi document in a session', () => {
  it('offers a stray-space danda for review: review tier, never starts ticked on any card, text unchanged without a click', async () => {
    const texts = ['वह घर गया ।', 'वह स्कूल गया।', 'वह बाज़ार गया।'];
    const s = await start(texts);
    const [c] = s.candidates().filter((x) => x.paraId === 0);
    expect(c.replacements).toEqual(['।']);
    expect(s.tier(c.id)).toBe('review');
    const card = s.decisions().top.concat(s.decisions().more).find((d) => d.candidateIds.includes(c.id))!;
    expect(card).toBeDefined();
    // Only a batch card has ticks (its members minus startUnticked); a single card is applied by its own click.
    const startsTicked = card.kind === 'batch' && !(card.startUnticked ?? []).includes(c.id);
    expect(startsTicked).toBe(false);
    expect(textsOf(s)).toEqual(texts);
  });

  it('a clean, consistent document has no candidates', async () => {
    const s = await start([
      'वह धीरे धीरे घर गया।',
      'हिंदी हमारी भाषा है।',
      'कक्षा १२ में हिंदी पढ़ी।',
      'पृष्ठ ४५ देखिए।',
      'वर्ष २०२४ अच्छा रहा।',
    ]);
    expect(s.candidates()).toEqual([]);
  });

  it('models an explicit accept: acceptAllRules keeps the Western digit and applies the danda space fix', async () => {
    const texts = ['कक्षा १२ में ।', 'पृष्ठ ४५', 'वर्ष २०२४', 'अध्याय 7'];
    const s = await start(texts);
    const digit = s.candidates().find((c) => c.original === '7')!;
    expect(digit).toBeDefined();
    expect(s.touchesLocked(digit.id)).toBe(true);
    acceptAllRules(s);
    expect(textsOf(s)[3]).toBe('अध्याय 7');
    expect(s.acceptedEdits().some((e) => e.paraId === 3)).toBe(false);
    expect(s.acceptedEdits().filter((e) => e.paraId === 0).map((e) => e.replacement)).toEqual(['।']);
  });
});

describe('a pipe typed as a danda in a session', () => {
  it('leaves a Markdown table row alone', async () => {
    const s = await CheckSession.start([{ id: 0, text: '| नाम | शहर |' }], { ...opts, language: 'markdown' }, { linter, scriptEngines: createScriptEngines() });
    expect(s.candidates().filter((c) => c.replacements.includes('।'))).toEqual([]);
  });

  it('puts the fix on a card, unticked, and applying it gives a danda', async () => {
    const s = await start(['वह घर गया |']);
    const [c] = s.candidates();
    expect(c.replacements).toEqual(['।']);
    const card = s.decisions().top.concat(s.decisions().more).find((d) => d.candidateIds.includes(c.id))!;
    expect(card).toBeDefined();
    expect(card.kind === 'batch' && !(card.startUnticked ?? []).includes(c.id)).toBe(false);
    acceptAllRules(s);
    expect(s.outputText(0)).toBe('वह घर गया।');
  });
});

describe('a fenced code block in a Hindi paragraph', () => {
  it('is locked: no double-space or danda fix inside it', async () => {
    const code = '```\nprint("a")  # वह घर गया ।\n```';
    const s = await CheckSession.start([{ id: 0, text: 'कक्षा १२ में हिंदी पढ़ी।' }, { id: 1, text: code }], { ...opts, language: 'markdown' }, { linter, scriptEngines: createScriptEngines() });
    expect(s.candidates().filter((c) => c.paraId === 1)).toEqual([]);
    acceptAllRules(s);
    expect(s.acceptedEdits().filter((e) => e.paraId === 1)).toEqual([]);
  });
});

describe('an English document with one Hindi paragraph', () => {
  const english = ['We met on teh Monday.', 'She recieved the letter.', 'The plan is on track and we agree with it.'];
  it('gets no Hindi candidate, and English candidates match a run with no script engines', async () => {
    const withHindi = await start([...english, 'वह घर गया ।'], createScriptEngines());
    const without = await start([...english, 'वह घर गया ।'], new Map());
    expect(withHindi.candidates().some((c) => c.paraId === 3)).toBe(false);
    const key = (s: CheckSession) => s.candidates().map((c) => `${c.paraId}:${c.span.start}-${c.span.end}:${c.replacements.join('|')}`);
    expect(key(withHindi)).toEqual(key(without));
    expect(key(withHindi).length).toBeGreaterThan(0);
  });
});
