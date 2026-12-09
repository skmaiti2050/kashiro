import type { LanguageEngine } from '@/engine/languageEngine';
import type { RulesLinter } from '@/engine/linter';
import type { CheckSession } from '@/engine/session';
import { restore, snapshot } from '@/engine/sessionSnapshot';
import type { FormatAdapter } from '@/formats/types';
import { msg, type Message } from '../i18n/message';
import { checkOptions } from './checkOptions';
import type { DecisionTally } from './decisionTally';
import { explain, openError } from './errors';
import { PASTED_NAME, UTF8_BOM, type LoadedFile } from './openDocument';
import type { Recovery } from './recovery';
import type { CopyList, KeyedCopy, RecoveryCopy } from './recoveryStore';
import type { Files } from './saveFlow';
import type { ControllerState } from './sessionController';
import { fileKey, withReviewPreset } from './sessionPersistence';
import type { Settings } from './settings';

/** One row of the "Recover unsaved work" dialog. */
export interface RecoveryRow {
  key: string;
  name: string;
  /** When the copy was last written (ISO 8601). */
  updated: string;
  /** Why Recover did not work (the file is missing or changed); the copy is kept. */
  problem: Message | null;
}

export interface RecoveryOffer {
  copies: RecoveryRow[];
}

/**
 * What a Recover attempt came to: opened; not opened with nothing to add to its row (the user cancelled the Open
 * dialog, or an error is already showing); or a problem to show on its row.
 */
type RecoverResult = 'opened' | 'notOpened' | Message;

/** What recovering a copy needs from the controller. */
export interface RecoverHost {
  state(): ControllerState;
  set(patch: Partial<ControllerState>): void;
  recovery: Recovery;
  /** The open document's paragraphs and adapter; null with nothing open. */
  loaded(): LoadedFile | null;
  /** The open file's fileKey; null for pasted text or nothing open. */
  openFileKey(): string | null;
  adapterFor(fileName: string): FormatAdapter | null;
  files: Files;
  /** Opens `bytes` as the document; with `recovered`, its review replaces the fresh check. False when not opened. */
  load(name: string, path: string | null, adapter: FormatAdapter, bytes: Uint8Array, isFile: boolean, recovered: KeyedCopy): Promise<boolean>;
  linter(): Promise<RulesLinter>;
  scriptEngines: ReadonlyMap<string, LanguageEngine>;
  now?: () => Date;
  storeSettings(settings: Settings): void;
  tally: DecisionTally;
  /** Shows a restored session in place of the fresh check's. */
  showSession(session: CheckSession): void;
  announce(message: Message): void;
  /** Counts a change: unsaved work, and a recovery copy written after a pause. */
  markChanged(): void;
  /** Later copies of the open document go under a fresh key. */
  newRecoveryKey(): void;
  hasUnsavedWork(): boolean;
}

export const deleteError = (cause: unknown) => explain(msg('error.recoveryDelete'), cause, msg('error.recoveryDeleteNext'));
export const readError = (cause: unknown) => explain(msg('error.recoveryRead'), cause, msg('error.reviewsReadNext'));

/** The open document's copy to write now (Recovery's host), or null with nothing open. */
export async function currentCopy(host: RecoverHost): Promise<Omit<RecoveryCopy, 'updated' | 'version'> | null> {
  const { session, document, settings, variantOverride, documentIgnoredRules } = host.state();
  const loaded = host.loaded();
  if (!session || !document || !loaded) return null;
  return {
    name: document.name,
    path: document.path,
    format: document.editable ? (loaded.adapter.language === 'markdown' ? 'markdown' : 'text') : 'docx',
    // The text the paragraphs were read from, without accepted fixes (spec: Text and snapshot must agree). Not the
    // paragraphs re-joined: that would lose blank lines and Markdown table rows. A .docx is re-read from its file.
    text: document.editable ? document.text : null,
    lineSeparator: document.lineSeparator,
    bom: loaded.bom,
    snapshot: await snapshot(session, { preset: settings.preset, variantOverride, documentIgnoredRules }),
  };
}

/** A system's "no such file" error, e.g. "No such file or directory (os error 2)" or "The system cannot find the file specified". */
const NOT_FOUND = /not found|no such file|cannot find/i;
const causeText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Opens a recovery copy's document. Text comes from the copy, never the disk; a .docx is read, never written. */
async function openCopy(host: RecoverHost, kept: KeyedCopy): Promise<RecoverResult> {
  const { copy } = kept;
  const adapter = host.adapterFor(copy.name);
  if (!adapter) return msg('error.unsupported', { name: copy.name });
  if (copy.text !== null) {
    const encoded = new TextEncoder().encode(copy.text);
    const bytes = copy.bom ? new Uint8Array([...UTF8_BOM, ...encoded]) : encoded;
    const name = copy.path === null ? PASTED_NAME : copy.name;
    return (await host.load(name, copy.path, adapter, bytes, false, kept)) ? 'opened' : 'notOpened';
  }
  if (copy.path === null) return msg('recovery.fileMissing');
  // Offered on reopening it: the file is open already, so only its review is restored.
  const loaded = host.loaded();
  if (loaded && host.state().document?.path === copy.path) {
    if (host.openFileKey() !== kept.key) return msg('recovery.fileChanged');
    await restoreCopy(host, kept, loaded);
    return 'opened';
  }
  let file;
  try {
    file = await host.files.open(copy.path);
  } catch (e) {
    if (NOT_FOUND.test(causeText(e))) return msg('recovery.fileMissing');
    host.set({ error: openError(copy.name, e) });
    return 'notOpened';
  }
  if (!file) return 'notOpened';
  if (file.path === null || (await fileKey(file.bytes, file.path)) !== kept.key) return msg('recovery.fileChanged');
  return (await host.load(file.name, file.path, adapter, file.bytes, true, kept)) ? 'opened' : 'notOpened';
}

/**
 * Replaces the fresh check with the copy's review: restore() replays each accepted fix once, on paragraphs whose
 * text is unchanged. The work is unsaved from now on, and the copy gives way to the document's own.
 */
export async function restoreCopy(host: RecoverHost, { key, copy }: KeyedCopy, loaded: LoadedFile): Promise<void> {
  const snap = copy.snapshot;
  const settings = withReviewPreset(host.state().settings, snap.preset, snap.depth);
  host.set({ checking: true });
  try {
    const options = checkOptions(settings, snap.variantOverride, snap.documentIgnoredRules, loaded.adapter.language);
    const deps = { linter: await host.linter(), now: host.now, scriptEngines: host.scriptEngines };
    const { session, restored, rechecked } = await restore(loaded.paras, snap, options, deps);
    // Typed while restoring: the typed text's own check stands, and the copy's decisions on it are lost.
    if (host.loaded() === loaded) {
      if (settings !== host.state().settings) host.storeSettings(settings);
      host.set({ variantOverride: snap.variantOverride, documentIgnoredRules: [...snap.documentIgnoredRules] });
      host.tally.reset();
      host.tally.made(restored);
      host.showSession(session);
      host.announce(msg('resume.done', { restored, rechecked }));
    }
  } catch (e) {
    // The copy is kept: its review may still be recovered at the next launch. Later copies go under a new key,
    // so no decision-less copy replaces this one.
    host.set({ error: explain(msg('error.resume'), e, msg('error.resumeNext')), checking: false });
    host.newRecoveryKey();
    // Recovered text exists nowhere else on disk: it is unsaved work, so closing asks first. A .docx is its file.
    if (copy.text !== null) host.markChanged();
    return;
  }
  try {
    await host.recovery.discard(key);
  } catch (e) {
    host.set({ error: deleteError(e) });
  }
  host.markChanged();
  // The snapshot keeps no applied AI rewrites or Hindi conversions (spec: Known loss).
  host.set({ notice: msg('recovery.redoAiNote') });
}

/**
 * The "Recover unsaved work" offer: at launch every copy left by an unclean exit, or on reopening a file its own
 * copy (which wins over the saved-review offer). Recover, Discard and Later act on its rows.
 */
export class RecoveryOffers {
  private copies: KeyedCopy[] = [];
  private problems = new Map<string, Message>();
  /** For a copy offered on reopening a file: what discarding it falls back to (the saved-review offer). */
  private afterDiscard: (() => Promise<void>) | null = null;

  constructor(private readonly host: RecoverHost) {}

  /** At launch: prunes old copies and offers the rest, newest first. */
  async offerAtLaunch(): Promise<void> {
    if (!this.host.state().settings.keepRecoveryCopy) return;
    let listed: CopyList;
    try {
      listed = await this.host.recovery.pending();
    } catch (e) {
      this.host.set({ error: readError(e) });
      return;
    }
    // Some copies could not be read: said, and the readable ones are still offered.
    if (listed.problems.length > 0) this.host.set({ notice: readError(listed.problems.join('; ')) });
    this.afterDiscard = null;
    this.show(listed.copies);
  }

  /** On reopening a file that has a copy: offers that one; Discard then runs `afterDiscard`. */
  offerForFile(kept: KeyedCopy, afterDiscard: () => Promise<void>): void {
    this.afterDiscard = afterDiscard;
    this.show([kept]);
  }

  async recover(key: string): Promise<void> {
    const kept = this.copies.find((c) => c.key === key);
    if (!kept) return;
    // Opening the copy would replace the open document: its unsaved work is never dropped without asking.
    if (this.host.hasUnsavedWork()) {
      this.host.set({ notice: msg('recovery.unsavedFirst') });
      return;
    }
    const result = await openCopy(this.host, kept);
    if (result === 'notOpened') return;
    if (result !== 'opened') {
      this.problems.set(key, result);
      this.show(this.copies);
      return;
    }
    this.afterDiscard = null; // the document is the recovered one now
    this.show(this.copies.filter((c) => c.key !== key));
  }

  async discard(key: string): Promise<void> {
    try {
      await this.host.recovery.discard(key);
    } catch (e) {
      this.host.set({ error: deleteError(e) });
      return;
    }
    this.show(this.copies.filter((c) => c.key !== key));
    if (this.copies.length > 0) return;
    const next = this.afterDiscard;
    this.afterDiscard = null;
    await next?.();
  }

  /** "Later" (Escape): closes the offer; the copies stay for the next launch. */
  later(): void {
    this.afterDiscard = null;
    this.show([]);
  }

  private show(copies: KeyedCopy[]): void {
    this.copies = copies;
    for (const key of this.problems.keys()) if (!copies.some((c) => c.key === key)) this.problems.delete(key);
    const rows = copies.map(({ key, copy }) => ({ key, name: copy.name, updated: copy.updated, problem: this.problems.get(key) ?? null }));
    this.host.set({ recoveryOffer: rows.length > 0 ? { copies: rows } : null });
  }
}
