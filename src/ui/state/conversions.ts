import type { CheckSession } from '@/engine/session';
import type { LlmClient } from '@/engine/llm/client';
import type { Candidate } from '@/engine/types';
import { convertDocument } from '@/engine/xlit/convert';
import { convertibleSentences } from '@/engine/xlit/convertible';
import type { SpellingCandidate } from '@/engine/xlit/transliterate';
import type { MessageKey } from '../i18n/catalogues';
import { msg, type Message } from '../i18n/message';
import { explain } from './errors';
import { helper as startedHelper, type HelperHost } from './helperActions';
import { modulesFor } from './settings';

export type Transliterate = (word: string) => Promise<SpellingCandidate[]>;

/** What "Convert to Hindi" needs from the controller: the helper's host (see helperActions), and the review's. */
export interface ConversionHost extends HelperHost {
  /** Says `message` once through the screen-reader announcer. */
  announce(message: Message): void;
  /** "Accept all conversions", as a review action (counted, unsaved, announced). */
  applyConversions(candidateIds: string[]): void;
  /** Loads the IndicXlit model on first use; null where the platform has none (no action shows). */
  loadTransliterator: (() => Promise<Transliterate>) | null;
  /** This build's message for a model that cannot load (reinstall on the desktop, reload on the web). */
  loadFailed: MessageKey;
}

/** The conversions waiting for review, in document order. */
export function pendingConversions(session: CheckSession): Candidate[] {
  return session
    .outcomes()
    .filter((o) => o.candidate.kind === 'Transliteration' && o.status === 'pending' && o.unplaceable === undefined)
    .map((o) => o.candidate);
}

/**
 * "Convert to Hindi" (#42) in the background: one run at a time, progress, Cancel, and its end announced. Each
 * romanised sentence is offered converted as a review suggestion; nothing is applied without "Accept all
 * conversions" or a card's Accept. The helper picks spellings only when AI rewrites are on and the chosen model
 * runs. A run whose session is replaced (another document, a re-check) stops quietly: its offers would land on the old session.
 */
export class Conversions {
  private active: { abort: AbortController; quiet: boolean } | null = null;
  private working: Promise<void> = Promise.resolve();

  constructor(private readonly host: ConversionHost) {}

  /** The open document has a romanised sentence to convert. Never loads the conversion model. */
  available(): boolean {
    const session = this.host.state().session;
    return !!session && this.host.loadTransliterator !== null && convertibleSentences(session).length > 0;
  }

  /** "Convert to Hindi" over the whole document. */
  convertDocument(): void {
    const session = this.host.state().session;
    if (!session || this.active || !this.available()) return;
    const run = { abort: new AbortController(), quiet: false };
    this.active = run;
    this.host.set({ conversion: { done: 0, total: convertibleSentences(session).length } });
    this.working = this.work(session, run);
  }

  /** Stops the run; the conversions already offered stay. */
  cancel(): void {
    this.active?.abort.abort();
  }

  /** Another document, a re-check or a resumed review: the run stops and nothing more is said. */
  reset(): void {
    const run = this.active;
    if (!run) return;
    run.quiet = true;
    run.abort.abort();
    this.active = null;
    this.host.set({ conversion: null });
  }

  /** "Accept all conversions": every pending conversion, in one undo step. */
  acceptAll(): void {
    const session = this.host.state().session;
    const ids = session ? pendingConversions(session).map((c) => c.id) : [];
    if (ids.length > 0) this.host.applyConversions(ids);
  }

  /** Resolves once no run is going. */
  async settled(): Promise<void> {
    let working: Promise<void>;
    do {
      working = this.working;
      await working;
    } while (working !== this.working);
  }

  private async work(session: CheckSession, run: { abort: AbortController; quiet: boolean }): Promise<void> {
    const { signal } = run.abort;
    let helper: Pick<LlmClient, 'convert'> | null = null;
    try {
      let transliterate: Transliterate;
      try {
        transliterate = await this.host.loadTransliterator!();
      } catch {
        if (!run.quiet) this.host.set({ error: msg(this.host.loadFailed) });
        return;
      }
      try {
        helper = await this.helperIfOn();
      } catch (e) {
        if (!run.quiet) this.host.set({ error: explain(msg('error.helper'), e, msg('error.helperNext')) });
        return;
      }
      const result = await convertDocument(session, transliterate, helper, signal, (done, total) => {
        if (!run.quiet) this.host.set({ conversion: { done, total } });
      });
      if (!run.quiet) this.host.announce(msg('convert.done', { count: result.added }));
    } catch (e) {
      if (signal.aborted || run.quiet) return;
      // The helper failed to answer; without one, the model's Worker stopped.
      this.host.set({ error: helper ? explain(msg('error.helper'), e, msg('error.helperNext')) : msg(this.host.loadFailed) });
    } finally {
      if (this.active === run) {
        this.active = null;
        this.host.set({ conversion: null });
      }
    }
  }

  /** The started helper when AI rewrites are on and the chosen model runs (helperActions), else null: a plain conversion. */
  private async helperIfOn(): Promise<Pick<LlmClient, 'convert'> | null> {
    if (!modulesFor(this.host.state().settings).aiRewrites) return null;
    const client = await startedHelper(this.host);
    return client?.convert ? (client as Pick<LlmClient, 'convert'>) : null;
  }
}
