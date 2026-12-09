import { describe, it, expect } from 'vitest';
import { SNAPSHOT_VERSION, type SessionSnapshot } from '@/engine/sessionSnapshot';
import { RecoveryStore, type RecoveryCopy } from '@/ui/state/recoveryStore';
import { memorySessionFiles } from '../fixtures/memorySessionFiles';

const SNAP: SessionSnapshot = {
  version: SNAPSHOT_VERSION,
  preset: 'business',
  depth: 'standard',
  variantOverride: null,
  documentIgnoredRules: [],
  paragraphs: ['Teh cat.'],
  decisions: [],
};

const copy = (over: Partial<RecoveryCopy> = {}): RecoveryCopy => ({
  name: 'essay.txt',
  path: '/docs/essay.txt',
  updated: '2026-10-01T10:00:00.000Z',
  format: 'text',
  text: 'The cat.',
  lineSeparator: '\r\n',
  bom: false,
  snapshot: SNAP,
  version: 1,
  ...over,
});

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const KEY_C = 'c'.repeat(64);

describe('RecoveryStore', () => {
  it('round-trips a copy, and a missing key loads as null', async () => {
    const store = new RecoveryStore(memorySessionFiles().files);
    await store.save(KEY_A, copy());
    expect(await store.load(KEY_A)).toEqual(copy());
    expect(await store.load(KEY_B)).toBeNull();
  });

  it('a .docx copy keeps text null', async () => {
    const store = new RecoveryStore(memorySessionFiles().files);
    await store.save(KEY_A, copy({ format: 'docx', text: null }));
    expect((await store.load(KEY_A))?.text).toBeNull();
  });

  it('load of damaged JSON returns null', async () => {
    const { files } = memorySessionFiles();
    await files.save(KEY_A, '{not json');
    expect(await new RecoveryStore(files).load(KEY_A)).toBeNull();
  });

  it('load of another version returns null', async () => {
    const { files } = memorySessionFiles();
    await files.save(KEY_A, JSON.stringify({ ...copy(), version: 2 }));
    expect(await new RecoveryStore(files).load(KEY_A)).toBeNull();
  });

  it('load of a copy with a wrong field type returns null', async () => {
    const { files } = memorySessionFiles();
    await files.save(KEY_A, JSON.stringify({ ...copy(), lineSeparator: '\r' }));
    expect(await new RecoveryStore(files).load(KEY_A)).toBeNull();
  });

  it('lists newest first and skips a damaged entry', async () => {
    const { files } = memorySessionFiles();
    const store = new RecoveryStore(files);
    await store.save(KEY_A, copy({ updated: '2026-10-01T10:00:00.000Z' }));
    await store.save(KEY_B, copy({ updated: '2026-10-02T10:00:00.000Z' }));
    await files.save(KEY_C, '{not json');
    expect((await store.list()).copies.map((k) => k.key)).toEqual([KEY_B, KEY_A]);
  });

  it('list returns the problems the platform reported', async () => {
    const { files } = memorySessionFiles();
    const store = new RecoveryStore({ ...files, list: async () => ({ sessions: [], problems: ['abc.json: access denied'] }) });
    expect(await store.list()).toEqual({ copies: [], problems: ['abc.json: access denied'] });
  });

  it('delete removes one copy; deleteAll empties the store', async () => {
    const store = new RecoveryStore(memorySessionFiles().files);
    await store.save(KEY_A, copy());
    await store.save(KEY_B, copy());
    await store.delete(KEY_A);
    expect((await store.list()).copies.map((k) => k.key)).toEqual([KEY_B]);
    await store.deleteAll();
    expect(await store.list()).toEqual({ copies: [], problems: [] });
  });

  it('prune drops copies older than keepDays', async () => {
    let now = new Date('2026-10-01T00:00:00Z');
    const store = new RecoveryStore(memorySessionFiles(() => now).files);
    await store.save(KEY_A, copy());
    now = new Date('2026-10-20T00:00:00Z');
    await store.save(KEY_B, copy());
    await store.prune(7);
    expect((await store.list()).copies.map((k) => k.key)).toEqual([KEY_B]);
  });
});
