import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SNAPSHOT_VERSION, type SessionSnapshot } from '@/engine/sessionSnapshot';
import { Recovery, RECOVERY_KEEP_DAYS, type RecoveryHost } from '@/ui/state/recovery';
import { RecoveryStore, type RecoveryCopy } from '@/ui/state/recoveryStore';
import { memorySessionFiles } from '../fixtures/memorySessionFiles';

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);

const SNAP: SessionSnapshot = {
  version: SNAPSHOT_VERSION,
  preset: 'business',
  depth: 'standard',
  variantOverride: null,
  documentIgnoredRules: [],
  paragraphs: ['The cat.'],
  decisions: [],
};

const current = (over: Partial<RecoveryCopy> = {}) => ({
  name: 'essay.txt',
  path: '/docs/essay.txt' as string | null,
  format: 'text',
  text: 'The cat.' as string | null,
  lineSeparator: '\n' as const,
  bom: false,
  snapshot: SNAP,
  ...over,
});

function setup(host: Partial<RecoveryHost> = {}) {
  const { files, stored } = memorySessionFiles();
  const store = new RecoveryStore(files);
  const saves = vi.spyOn(store, 'save');
  const notice = vi.fn();
  const recovery = new Recovery(
    { enabled: () => true, hasUnsavedWork: () => true, current: async () => current(), notice, ...host },
    store,
  );
  return { recovery, store, stored, saves, notice };
}

describe('Recovery', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('writes one copy 1 s after the last change', async () => {
    const { recovery, saves } = setup();
    recovery.opened(KEY_A);
    for (let i = 0; i < 3; i++) {
      recovery.changed();
      if (i < 2) await vi.advanceTimersByTimeAsync(300);
    }
    await vi.advanceTimersByTimeAsync(999);
    expect(saves).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(saves).toHaveBeenCalledTimes(1);
  });

  it('writes at least every 30 s while changes keep coming', async () => {
    const { recovery, saves } = setup();
    recovery.opened(KEY_A);
    for (let t = 0; t < 30_000; t += 500) {
      recovery.changed();
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(saves.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('writes nothing without unsaved work', async () => {
    const { recovery, saves } = setup({ hasUnsavedWork: () => false });
    recovery.opened(KEY_A);
    recovery.changed();
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves).not.toHaveBeenCalled();
  });

  it('writes nothing when disabled', async () => {
    const { recovery, saves } = setup({ enabled: () => false });
    recovery.opened(KEY_A);
    recovery.changed();
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves).not.toHaveBeenCalled();
  });

  it('changed() with nothing open does nothing', async () => {
    const { recovery, saves } = setup();
    recovery.changed();
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves).not.toHaveBeenCalled();
  });

  it('cleared() cancels a pending write and deletes the copy', async () => {
    const { recovery, store, saves } = setup();
    const deleted = vi.spyOn(store, 'delete');
    recovery.opened(KEY_A);
    recovery.changed();
    await recovery.cleared();
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves).not.toHaveBeenCalled();
    expect(deleted).toHaveBeenCalledWith(KEY_A);
  });

  it('cleared() during a write in flight: the delete lands after the write', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { recovery, stored } = setup({
      current: async () => {
        await gate;
        return current();
      },
    });
    recovery.opened(KEY_A);
    recovery.changed();
    await vi.advanceTimersByTimeAsync(1000); // the write has started and waits at the gate
    const cleared = recovery.cleared();
    release();
    await cleared;
    expect(stored.size).toBe(0);
  });

  it('typing after recover writes under the same key', async () => {
    const { recovery, saves } = setup();
    recovery.opened(KEY_A);
    recovery.changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves).toHaveBeenCalledWith(KEY_A, expect.objectContaining({ version: 1, name: 'essay.txt' }));
  });

  it('opening another document drops the previous one\'s pending write', async () => {
    const { recovery, saves } = setup();
    recovery.opened(KEY_A);
    recovery.changed();
    recovery.opened(KEY_B);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves).not.toHaveBeenCalled();
  });

  it('a failed write calls notice once per document', async () => {
    const { recovery, store, notice } = setup();
    vi.spyOn(store, 'save').mockRejectedValue(new Error('disk full'));
    recovery.opened(KEY_A);
    for (let i = 0; i < 2; i++) {
      recovery.changed();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(notice).toHaveBeenCalledTimes(1);
    recovery.opened(KEY_B);
    recovery.changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(notice).toHaveBeenCalledTimes(2);
  });

  it('pending() prunes with 30 days first', async () => {
    const { recovery, store } = setup();
    const order: string[] = [];
    vi.spyOn(store, 'prune').mockImplementation(async (days) => void order.push(`prune ${days}`));
    vi.spyOn(store, 'list').mockImplementation(async () => (order.push('list'), { copies: [], problems: [] }));
    await recovery.pending();
    expect(order).toEqual([`prune ${RECOVERY_KEEP_DAYS}`, 'list']);
    expect(RECOVERY_KEEP_DAYS).toBe(30);
  });

  it('matchFile falls back to the newest copy with the same path', async () => {
    const { recovery, store } = setup();
    const copy = (updated: string, path: string): RecoveryCopy => ({ ...current({ path }), updated, version: 1 });
    await store.save(KEY_A, copy('2026-10-01T10:00:00.000Z', '/docs/essay.txt'));
    await store.save(KEY_B, copy('2026-10-02T10:00:00.000Z', '/docs/essay.txt'));
    await store.save('c'.repeat(64), copy('2026-10-03T10:00:00.000Z', '/docs/other.txt'));
    expect((await recovery.matchFile(KEY_A, '/docs/essay.txt'))?.key).toBe(KEY_A);
    expect((await recovery.matchFile('d'.repeat(64), '/docs/essay.txt'))?.key).toBe(KEY_B);
    expect(await recovery.matchFile('d'.repeat(64), '/docs/none.txt')).toBeNull();
  });

  it('disable() deletes every copy', async () => {
    const { recovery, store, stored } = setup();
    await store.save(KEY_A, { ...current(), updated: '2026-10-01T10:00:00.000Z', version: 1 });
    await recovery.disable();
    expect(stored.size).toBe(0);
  });
});
