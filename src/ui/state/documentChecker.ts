import { userDecisions } from '@/engine/carryDecisions';
import type { ReviewDepth } from '@/engine/depth';
import type { LanguageEngine } from '@/engine/languageEngine';
import type { RulesLinter } from '@/engine/linter';
import { rememberLints } from '@/engine/lintMemory';
import { CheckSession, type CheckOptions } from '@/engine/session';
import type { Variant } from '@/engine/types';
import type { FormatAdapter } from '@/formats/types';
import { matchParagraphs } from './documentText';
import type { LoadedFile } from './openDocument';
import { RecheckQueue } from './recheckQueue';
import { yieldToBrowser } from './yieldToBrowser';

type ParagraphMatch = ReturnType<typeof matchParagraphs>;

/** A finished check that is still the latest: what the controller needs to show it. */
export interface CheckResult {
  session: CheckSession;
  /** The session the check started from (null for a new document's first check). */
  before: CheckSession | null;
  unchanged: ParagraphMatch['unchanged'];
  copies: ParagraphMatch['copies'];
  /** An Apply in the typing pause landed on a paragraph that changed (#34). */
  applyLost: boolean;
}

export interface CheckerDeps {
  createLinter(variant: Variant, words: string[]): Promise<RulesLinter>;
  yieldToBrowser?: () => Promise<void>;
  now?: () => Date;
  scriptEngines: ReadonlyMap<string, LanguageEngine>;
  /** Read at check start: the options for CheckSession.start. */
  options(language: FormatAdapter['language']): CheckOptions;
  /** Read when the check finishes: the current depth. */
  depth(): ReviewDepth;
  /** Linter settings, read when the linter is (re)built. */
  linterSettings(): { variant: Variant; words: string[] };
  /** The pause ended: read the typed text (spec ruling 2). Null: unreadable, no check. */
  readTyped(text: string): Promise<LoadedFile | null>;
  /** The controller's current session, read when a check starts (spec ruling 3). */
  currentSession(): CheckSession | null;
  onChecked(result: CheckResult): void;
  onFailed(cause: unknown, loaded: LoadedFile): void;
}

/** Thrown at a check's pause when a newer check has started: the old one stops there, its result unused. */
class CheckSuperseded extends Error {
  constructor() {
    super('a newer check replaced this one');
  }
}

/**
 * Runs the checks of the open document: the typing pause, the linter, and dropping a result a newer check
 * replaced. The controller keeps the document and applies each result (spec rulings 1–3).
 */
export class DocumentChecker {
  private readonly queue: RecheckQueue;
  private linterBuild: Promise<RulesLinter> | null = null;
  /** Checks started; a check whose number is no longer the latest drops its result. */
  private checks = 0;
  /** Fixes the user applied while a re-check was pending (#34): the next check says so for any it cannot carry. */
  private appliedWhileChecking = new Set<string>();

  constructor(
    private readonly deps: CheckerDeps,
    delayMs = 300,
  ) {
    this.queue = new RecheckQueue(delayMs, (text) => this.checkTypedText(text));
  }

  linter(): Promise<RulesLinter> {
    if (!this.linterBuild) {
      const { variant, words } = this.deps.linterSettings();
      this.linterBuild = this.deps.createLinter(variant, words).then(rememberLints);
    }
    return this.linterBuild;
  }

  /** Settings changed the dictionary or variant: the next check builds a new linter. */
  dropLinter(): void {
    // A worker linter holds a Worker until disposed; a check still on it rejects, and is superseded by the recheck.
    void this.linterBuild?.then(
      (linter) => linter.dispose?.(),
      () => {},
    );
    this.linterBuild = null;
  }

  /** A new document's first check: no decisions carried. */
  start(loaded: LoadedFile): Promise<void> {
    return this.queue.track(this.check(loaded, false));
  }

  /** Re-checks `loaded`, keeping the decisions on paragraphs that did not change. */
  recheck(loaded: LoadedFile): Promise<void> {
    return this.queue.track(this.check(loaded, true));
  }

  /** Typed text: re-checked after the pause. */
  typed(text: string): void {
    this.queue.push(text);
  }

  /** Drops typed text that has not been checked yet. */
  cancelTyping(): void {
    this.queue.cancel();
  }

  /** A check still running drops its result (close, a resumed session). */
  invalidate(): void {
    ++this.checks;
  }

  /** Ids applied while a check was pending (spec ruling 4). */
  noteApplied(ids: Iterable<string>): void {
    for (const id of ids) this.appliedWhileChecking.add(id);
  }

  /** True while typed text waits for its check. */
  get waiting(): boolean {
    return this.queue.waiting;
  }

  /** Resolves once no check is running (a pending typing pause is not waited for). */
  settled(): Promise<void> {
    return this.queue.settled();
  }

  /** Checks typed text now instead of after the pause, then waits for every check. */
  flush(): Promise<void> {
    return this.queue.flush();
  }

  private async checkTypedText(text: string): Promise<void> {
    const loaded = await this.deps.readTyped(text);
    if (loaded) await this.check(loaded, true);
  }

  private async check(loaded: LoadedFile, keepDecisions: boolean): Promise<void> {
    const run = ++this.checks;
    // The session is changed in place, so a decision made while this check runs still reaches carryDecisions.
    const before = keepDecisions ? this.deps.currentSession() : null;
    // Between chunks the browser handles input, so the panel stays usable during a long check (F20 item 6); a check
    // a newer one replaced stops at its next pause.
    const pause = async () => {
      await (this.deps.yieldToBrowser ?? yieldToBrowser)();
      if (run !== this.checks) throw new CheckSuperseded();
    };
    try {
      const linter = await this.linter();
      const options = this.deps.options(loaded.adapter.language);
      const session = await CheckSession.start(loaded.paras, options, {
        linter,
        now: this.deps.now,
        pause,
        scriptEngines: this.deps.scriptEngines,
      });
      if (run !== this.checks) return;
      // The depth may have moved while the check ran.
      session.setDepth(this.deps.depth());
      let applyLost = false;
      let match: ParagraphMatch = { unchanged: new Map(), copies: new Map() };
      if (before) {
        match = matchParagraphs(before.paragraphs(), loaded.paras);
        // An Apply pressed in the typing pause went to the old text; if its paragraph changed, nothing carries it (#34).
        applyLost = userDecisions(before).some(
          (d) => d.status === 'applied' && this.appliedWhileChecking.has(d.candidateId) && !match.unchanged.has(d.paraId),
        );
      }
      // Typing queued behind this check: a fix applied in a paragraph it left alone may be lost by the next one.
      if (!this.queue.waiting) this.appliedWhileChecking.clear();
      this.deps.onChecked({ session, before, unchanged: match.unchanged, copies: match.copies, applyLost });
    } catch (e) {
      if (run !== this.checks) return;
      this.deps.onFailed(e, loaded);
    }
  }
}
