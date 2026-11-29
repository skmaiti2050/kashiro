// #42 Task 3: the int8 IndicXlit graphs, run by onnxruntime-web's WASM backend, against the CTranslate2 golden file.
// The app's Worker is replaced by one that runs xlitWorker's handler in-process (Node has no Web Worker).
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { transliterateWord } from '@/engine/xlit/transliterate';
import type { XlitWorkerLike } from '@/ui/xlit/workerXlitModel';
import golden from '../fixtures/xlit-golden.json';

const ROOT = resolve(__dirname, '../..');

vi.mock('@tauri-apps/api/path', () => ({ resolveResource: async (path: string) => join(ROOT, 'resources', path) }));
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile: (path: string) => readFile(path) }));
/** The Workers the app's loader started, newest last. */
const started = vi.hoisted(() => [] as Array<{ onerror: ((event: unknown) => void) | null }>);
vi.mock('@/ui/xlit/appXlitWorker', async () => {
  const { serveXlit } = await import('@/ui/xlit/serveXlit');
  const handle = serveXlit();
  return {
    appXlitWorker: () => {
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        onerror: null as ((event: unknown) => void) | null,
        terminate() {},
        postMessage(message: never) {
          void handle(message).then((reply) => worker.onmessage?.({ data: reply }));
        },
      };
      started.push(worker);
      return worker;
    },
  };
});

const { loadXlitModel } = await import('@/ui/platform/xlitModel');
const { createWorkerXlitModel, XLIT_LOAD_FAILED } = await import('@/ui/xlit/workerXlitModel');

describe('the ONNX transliteration model', () => {
  it('matches the golden words', async () => {
    const model = await loadXlitModel();
    const misses: string[] = [];
    for (const [word, spellings] of Object.entries(golden as Record<string, string[]>)) {
      const top = (await transliterateWord(model, word))[0]?.text;
      if (top !== spellings[0]) misses.push(`${word} → ${top} (golden ${spellings[0]})`);
    }
    expect(misses.length, misses.join('; ')).toBeLessThanOrEqual(1);
  });

  it('is loaded once', async () => {
    expect(await loadXlitModel()).toBe(await loadXlitModel());
  });
});

describe('a missing or changed model file', () => {
  const noWorker = () => {
    throw new Error('no Worker should start');
  };
  const committed = (name: string) => readFile(join(ROOT, 'resources/xlit', name));

  it('rejects with the reinstall message when a file is missing', async () => {
    const missing = async (name: string) => (name === 'xlit-decoder.onnx' ? Promise.reject(new Error('not found')) : committed(name));
    await expect(createWorkerXlitModel(missing, noWorker)).rejects.toThrow(XLIT_LOAD_FAILED);
  });

  it('rejects with the reinstall message when a file’s hash differs', async () => {
    const changed = async (name: string) => {
      const bytes = new Uint8Array(await committed(name));
      if (name === 'xlit-vocab.json') bytes[0] ^= 1;
      return bytes;
    };
    await expect(createWorkerXlitModel(changed, noWorker)).rejects.toThrow(XLIT_LOAD_FAILED);
  });
});

describe('a Worker that stops', () => {
  const committed = (name: string) => readFile(join(ROOT, 'resources/xlit', name));

  /** A Worker that answers `load` and then never answers again. */
  function silentAfterLoad() {
    const worker: XlitWorkerLike = {
      onmessage: null,
      onerror: null,
      terminate: vi.fn(),
      postMessage(message) {
        if (message.op === 'load') queueMicrotask(() => worker.onmessage?.({ data: { id: message.id, ok: true } }));
      },
    };
    return worker;
  }

  it('rejects the waiting call and every later one at once, and says it stopped', async () => {
    const worker = silentAfterLoad();
    const stopped = vi.fn();
    const model = await createWorkerXlitModel(committed, () => worker, stopped);
    const waiting = model.encode([1, 2]);
    worker.onerror?.(new Event('error'));
    await expect(waiting).rejects.toThrow('The Hindi conversion model stopped');
    await expect(model.encode([1, 2])).rejects.toThrow('The Hindi conversion model stopped');
    expect(stopped).toHaveBeenCalledOnce();
  });
});

describe('the app’s loader after its Worker stops', () => {
  it('starts a fresh Worker on the next load', async () => {
    const first = await loadXlitModel();
    const count = started.length;
    started.at(-1)!.onerror?.(new Event('error'));
    const second = await loadXlitModel();
    expect(second).not.toBe(first);
    expect(started.length).toBe(count + 1);
  });
});
