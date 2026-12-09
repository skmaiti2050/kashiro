import { msg, type Message } from '../i18n/message';
import { explain } from './errors';
import type { CopyList, KeyedCopy, RecoveryCopy, RecoveryStore } from './recoveryStore';

/** What AutoRecover needs from the controller. */
export interface RecoveryHost {
  /** settings.keepRecoveryCopy */
  enabled(): boolean;
  hasUnsavedWork(): boolean;
  /** The copy to write now, or null with nothing open. */
  current(): Promise<Omit<RecoveryCopy, 'updated' | 'version'> | null>;
  /** The clock (default: the system's). */
  now?: () => Date;
  /** A write failure, once per document. */
  notice(message: Message): void;
}

/** A copy is written once the user has paused this long. */
export const RECOVERY_DELAY_MS = 1000;
/** ...and at the latest this long after the first change not yet written, however busy the user is. */
export const RECOVERY_MAX_WAIT_MS = 30_000;
/** Copies older than this are deleted at launch. */
export const RECOVERY_KEEP_DAYS = 30;

/**
 * AutoRecover: keeps a copy of the open document's unsaved work, so a crash loses little. Writes a second after
 * the last change (never more than 30 s apart), deletes the copy once the work is saved or discarded, and
 * finds the copies to offer at launch. The copy's content comes from the host; the file format is RecoveryStore's.
 */
export class Recovery {
  /** The open document's copy key; null with nothing open. */
  private key: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the oldest unwritten change was made (ms); null when everything is written. */
  private firstChangeAt: number | null = null;
  /** Writes run one after another, so an older copy never lands after a newer one or after a delete. */
  private writing: Promise<void> = Promise.resolve();
  private failureShown = false;

  constructor(
    private readonly host: RecoveryHost,
    private readonly store: RecoveryStore | null,
  ) {}

  /** A new document is open; `key` is its file key (sha256 of bytes+path) or a fresh uuid for a paste. */
  opened(key: string): void {
    this.cancelTimer(); // a pending write belongs to the previous document
    this.key = key;
    this.failureShown = false;
  }

  /** Any change to text or review; schedules a write. */
  changed(): void {
    if (!this.key || !this.canWrite()) return;
    const now = Date.now();
    this.firstChangeAt ??= now;
    const untilMaxWait = this.firstChangeAt + RECOVERY_MAX_WAIT_MS - now;
    if (this.timer) clearTimeout(this.timer);
    const key = this.key;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.firstChangeAt = null;
      this.writing = this.writing.then(() => this.save(key));
    }, Math.max(0, Math.min(RECOVERY_DELAY_MS, untilMaxWait)));
  }

  /** Unsaved work is gone (saved, discarded, closed): cancels a pending write and deletes the copy. */
  async cleared(): Promise<void> {
    this.cancelTimer();
    const { key, store } = this;
    if (!store || !key) return;
    await this.writing;
    await store.delete(key);
  }

  /** At launch: prunes, then returns the copies to offer. */
  async pending(): Promise<CopyList> {
    if (!this.store) return { copies: [], problems: [] };
    await this.store.prune(RECOVERY_KEEP_DAYS);
    return this.store.list();
  }

  /** On reopening a file: the copy by key, else the newest with the same path. */
  async matchFile(key: string, path: string): Promise<KeyedCopy | null> {
    if (!this.store) return null;
    const copy = await this.store.load(key);
    if (copy) return { key, copy };
    return (await this.store.list()).copies.find((kept) => kept.copy.path === path) ?? null;
  }

  async discard(key: string): Promise<void> {
    await this.store?.delete(key);
  }

  /** The setting turned off. */
  async disable(): Promise<void> {
    this.cancelTimer();
    if (!this.store) return;
    await this.writing;
    await this.store.deleteAll();
  }

  private canWrite(): boolean {
    return this.store !== null && this.host.enabled() && this.host.hasUnsavedWork();
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.firstChangeAt = null;
  }

  /** Writes the current copy under `key`, unless another document has opened or the work is gone since. */
  private async save(key: string): Promise<void> {
    if (!this.store || this.key !== key || !this.canWrite()) return;
    try {
      const current = await this.host.current();
      if (!current || this.key !== key) return;
      const updated = (this.host.now?.() ?? new Date()).toISOString();
      await this.store.save(key, { ...current, updated, version: 1 });
    } catch (e) {
      if (this.failureShown) return;
      this.failureShown = true;
      this.host.notice(explain(msg('error.recoverySave'), e, msg('error.recoverySaveNext')));
    }
  }
}
