import { isRecord } from '@/engine/modules';
import type { SessionSnapshot } from '@/engine/sessionSnapshot';
import { readSnapshot, type SessionFiles } from './sessionStore';

/** The recovery copies live in their own folder/store but follow the saved-review file contract. */
export type RecoveryFiles = SessionFiles;

/** What AutoRecover keeps of an open document: enough to rebuild it after a crash. */
export interface RecoveryCopy {
  name: string;
  /** Null for pasted text. */
  path: string | null;
  /** When it was last saved (ISO 8601). */
  updated: string;
  /** Adapter id: 'text', 'markdown', 'docx', ... */
  format: string;
  /** Paragraph text joined as the editor joins it; null for .docx (rebuilt from the original file). */
  text: string | null;
  lineSeparator: '\n' | '\r\n';
  bom: boolean;
  snapshot: SessionSnapshot;
  version: 1;
}

/** The copies that could be read, and why the folder or a file could not (the platform's words). */
export interface CopyList {
  copies: KeyedCopy[];
  problems: string[];
}

/** A recovery copy and the key it is kept under. */
export interface KeyedCopy {
  key: string;
  copy: RecoveryCopy;
}

/** The recovery copies: JSON in, checked copies out. A damaged or other-version file reads as no copy. */
export class RecoveryStore {
  constructor(private readonly files: RecoveryFiles) {}

  save(key: string, copy: RecoveryCopy): Promise<void> {
    return this.files.save(key, JSON.stringify(copy));
  }

  async load(key: string): Promise<RecoveryCopy | null> {
    const json = await this.files.load(key);
    return json === null ? null : readCopy(json);
  }

  /** Newest first; damaged files are skipped, and files the platform could not read are listed in `problems`. */
  async list(): Promise<CopyList> {
    const { sessions, problems } = await this.files.list();
    const copies: KeyedCopy[] = [];
    for (const { key, json } of sessions) {
      const copy = readCopy(json);
      if (copy) copies.push({ key, copy });
    }
    copies.sort((a, b) => (a.copy.updated < b.copy.updated ? 1 : a.copy.updated > b.copy.updated ? -1 : 0));
    return { copies, problems };
  }

  delete(key: string): Promise<void> {
    return this.files.delete(key);
  }

  deleteAll(): Promise<void> {
    return this.files.prune(0);
  }

  prune(keepDays: number): Promise<void> {
    return this.files.prune(keepDays);
  }
}

function readCopy(json: string): RecoveryCopy | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null; // a damaged file: there is simply nothing to recover
  }
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.snapshot)) return null;
  const { name, path, updated, format, text, lineSeparator, bom } = value;
  const fieldsOk =
    typeof name === 'string' &&
    (typeof path === 'string' || path === null) &&
    typeof updated === 'string' &&
    typeof format === 'string' &&
    (typeof text === 'string' || text === null) &&
    (lineSeparator === '\n' || lineSeparator === '\r\n') &&
    typeof bom === 'boolean';
  const snapshot = readSnapshot(value.snapshot);
  return fieldsOk && snapshot ? ({ ...value, snapshot } as unknown as RecoveryCopy) : null;
}
