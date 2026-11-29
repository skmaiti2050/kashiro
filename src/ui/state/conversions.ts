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
import { aiHindiSpellingsOn, modulesFor } from './settings';

export type Transliterate = (word: string) => Promise<SpellingCandidate[]>;

/** What "Convert to Hindi" needs from the controller: the helper's host (see helperActions), and the review's. */
export interface ConversionHost extends HelperHost {
  /** Says `message` once through the screen-reader announcer. */
  announce(message: Message): void;
  /** "Accept all conversions", as a review action (counted, unsaved, announced). */
  applyConversions(candidateIds: string[]): void;
  /** Loads the IndicXlit model on first use; null where the platform has none (no action shows). */
  loadTransliterator: (() => Promise<Transliterate>) | null;
  /** This build's next step when the model cannot load (reinstall on the desktop, reload on the web). */
  loadFailedNext: MessageKey;
}

/** A failure of the conversion model (its Worker stopped), told apart from the helper's. */
class ModelStopped extends Error {}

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
 * conversions" or a card's Accept. The helper picks spellings only when AI rewrites and "Use AI to choose Hindi
 * spellings" are on and the chosen model runs. A run whose session is replaced stops (its offers would land on the old session): quietly for another
 * document, with convert.stopped for a re-check.
 */
export class Conversions {
  private active: { abort: AbortController; quiet: boolean } | null = null;
  private working: Promise<void> = Promise.resolve();
  /** convertibleSentences runs the classifier on every word: counted once per session and revision, not per render. */
  private convertible: { session: CheckSession; revision: number; count: number } | null = null;

  constructor(private readonly host: ConversionHost) {}

  /** The open document has a romanised sentence to convert. Never loads the conversion model. */
  available(): boolean {
    return this.host.loadTransliterator !== null && this.convertibleCount() > 0;
  }

  private convertibleCount(): number {
    const { session, revision } = this.host.state();
    if (!session) return 0;
    if (this.convertible?.session !== session || this.convertible.revision !== revision) {
      this.convertible = { session, revision, count: convertibleSentences(session).length };
    }
    return this.convertible.count;
  }

  /** "Convert to Hindi" over the whole document. */
  convertDocument(): void {
    const session = this.host.state().session;
    if (!session || this.active || !this.available()) return;
    const run = { abort: new AbortController(), quiet: false };
    this.active = run;
    this.host.set({ conversion: { done: 0, total: this.convertibleCount() } });
    this.working = this.work(session, run);
  }

  /** Stops the run; the conversions already offered stay. */
  cancel(): void {
    this.active?.abort.abort();
  }

  /** A re-check replaced the session: a run going stops, and the user is told to run it again. */
  sessionReplaced(): void {
    if (this.reset()) this.host.announce(msg('convert.stopped'));
  }

  /** Another document or a resumed review: the run stops and nothing more is said. True when one was going. */
  reset(): boolean {
    const run = this.active;
    if (!run) return false;
    run.quiet = true;
    run.abort.abort();
    this.active = null;
    this.host.set({ conversion: null });
    return true;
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
    let helper: Pick<LlmClient, 'convert'> | null;
    try {
      let model: Transliterate;
      try {
        model = await this.host.loadTransliterator!();
      } catch (e) {
        if (!run.quiet) this.host.set({ error: this.modelError(e) });
        return;
      }
      const transliterate: Transliterate = (word) =>
        model(word).catch((e: unknown) => {
          throw new ModelStopped(e instanceof Error ? e.message : String(e), { cause: e });
        });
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
      this.host.set({ error: e instanceof ModelStopped ? this.modelError(e) : explain(msg('error.helper'), e, msg('error.helperNext')) });
    } finally {
      if (this.active === run) {
        this.active = null;
        this.host.set({ conversion: null });
      }
    }
  }

  /** "The Hindi conversion model could not load: <the innermost reason>. <this build's next step>" */
  private modelError(e: unknown): Message {
    let cause = e;
    while (cause instanceof Error && cause.cause !== undefined) cause = cause.cause;
    return explain(msg('convert.modelError'), cause, msg(this.host.loadFailedNext));
  }

  /**
   * The started helper when AI rewrites and "Use AI to choose Hindi spellings" are on and the chosen model runs
   * (helperActions), else null: a plain conversion.
   */
  private async helperIfOn(): Promise<Pick<LlmClient, 'convert'> | null> {
    const { settings } = this.host.state();
    if (!aiHindiSpellingsOn(settings) || !modulesFor(settings).aiRewrites) return null;
    const client = await startedHelper(this.host);
    return client?.convert ? (client as Pick<LlmClient, 'convert'>) : null;
  }
}
