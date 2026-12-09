// Screen-reader text (Task A1 item 2): the card's name and the polite announcement after a decision.
import { describe, it, expect, vi } from 'vitest';
import type { Decision } from '@/engine/decisions';
import type { Candidate } from '@/engine/types';
import { msg } from '@/ui/i18n/message';
import { createTranslator } from '@/ui/i18n/translator';
import { CheckSession, type CheckOptions } from '@/engine/session';
import { createLinter } from '@/engine/linter';
import { afterAction, cardLabel, checkedAnnouncement } from '@/ui/state/announce';
import { reviewProgress } from '@/ui/state/progress';
import { en, english } from './english';

const candidate: Candidate = {
  id: 'c1',
  paraId: 0,
  span: { start: 0, end: 7 },
  original: 'recieve',
  replacements: ['receive'],
  kind: 'Spelling',
  message: 'Did you mean “receive”?',
  source: 'rules',
};
const single = { id: 'c1', kind: 'single', label: 'recieve', candidateIds: ['c1'], score: 1 } as Decision;
const only = (c: Candidate) => new Map([[c.id, c]]);

describe('cardLabel', () => {
  it('position among the cards left, category and kind label, before and after, and the message', () => {
    expect(cardLabel(en, single, only(candidate), 2, 9)).toBe('Card 2 of 9 left. Correctness: Spelling. Change “recieve” to “receive”. Did you mean “receive”?');
  });

  it('names a kind by its label, never by its rule name', () => {
    const joined = { ...candidate, kind: 'BoundaryError', original: 'any where', replacements: ['anywhere'] };
    expect(cardLabel(en, single, only(joined), 1, 3)).toMatch(/^Card 1 of 3 left\. Correctness: Words joined or split\. /);
  });

  it('in Hindi', () => {
    const hi = createTranslator('hi', ['hi-IN']);
    expect(cardLabel(hi, single, only(candidate), 2, 9)).toBe('बाक़ी 9 में से कार्ड 2। शुद्धता: स्पेलिंग। “recieve” को “receive” करें। Did you mean “receive”?');
  });
});

describe('afterAction', () => {
  it('"Accepted. 4 of 9 left."', () => {
    expect(english(afterAction(msg('verb.accepted'), reviewProgress(4, 5)))).toBe('Accepted. 4 of 9 left.');
  });

  it('the last decision says all are reviewed', () => {
    expect(english(afterAction(msg('verb.rejected'), reviewProgress(0, 3)))).toBe('Rejected. All reviewed.');
  });
});

describe('checkedAnnouncement', () => {
  const options: CheckOptions = { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [] };
  const check = async (text: string) => CheckSession.start([{ id: 0, text }], options, { linter: await createLinter('American') });

  it('a session with an unchecked passage gets the passages wording', async () => {
    const session = await check('He go there.');
    // A real passage needs a second engine; the wording choice only reads the count.
    vi.spyOn(session, 'uncheckedPassages').mockReturnValue([{ paraId: 0, span: { start: 0, end: 2 }, kind: 'otherLanguage' }]);
    expect(english(checkedAnnouncement(session))).toContain("Some text isn't in English and was not checked.");
  });

  it('a fully checked session says how many suggestions are left to decide', async () => {
    const session = await check('He go there.');
    expect(checkedAnnouncement(session)).toEqual(msg('announce.checked', { count: session.rankedDecisionCount() }));
    expect(english(checkedAnnouncement(session))).toMatch(/^Check finished: \d+ suggestion/);
  });
});
