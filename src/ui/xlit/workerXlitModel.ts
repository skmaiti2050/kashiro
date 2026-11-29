import type { XlitModel, XlitVocab } from '@/engine/xlit/transliterate';
import type { EncodedWord, XlitReply, XlitRequest } from './serveXlit';

/** The part of a Web Worker this module uses, so tests can run the Worker side in-process. */
export interface XlitWorkerLike {
  postMessage(message: XlitRequest): void;
  terminate(): void;
  onmessage: ((event: { data: XlitReply }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export const XLIT_LOAD_FAILED = 'The Hindi conversion model could not load. Reinstall Kashiro.';

/** The committed files in resources/xlit and their sha256 (deps/assets.json `xlit-hi`, checked by tests/deps/assets.test.ts). */
export const XLIT_FILES = {
  encoder: { name: 'xlit-encoder.onnx', sha256: 'd9ebcdfacf178f59aab497a29ed6a04c5a1e887cf434a2a0a6d8187cb18f3be9' },
  decoder: { name: 'xlit-decoder.onnx', sha256: '33f1e5b5064e726453366bdd9c7db41598fa7db95fd3b42142ac15ec8f3e1200' },
  vocab: { name: 'xlit-vocab.json', sha256: '58e10a94a82b1dd26911add9da869a3e2c07ceef27e7952a95094cdec1c12938' },
} as const;

/** xlit-vocab.json as scripts/xlit/export_xlit.py writes it (only the fields used here). */
interface VocabFile {
  source: string[];
  target: string[];
  eos: number;
  sourceHindiTag: number;
  bannedTargetIds: number[];
}

function toXlitVocab(file: VocabFile): XlitVocab {
  const source: Record<string, number> = {};
  file.source.forEach((symbol, id) => (source[symbol] = id));
  return { source, target: file.target, eos: file.eos, hindiTag: file.sourceHindiTag, banned: file.bannedTargetIds };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Reads one file and checks its hash; a missing or changed file is the same user-facing failure. */
async function readVerified(readFile: (name: string) => Promise<Uint8Array>, file: { name: string; sha256: string }): Promise<Uint8Array> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(file.name);
  } catch (error) {
    throw new Error(XLIT_LOAD_FAILED, { cause: error });
  }
  if ((await sha256Hex(bytes)) !== file.sha256) throw new Error(XLIT_LOAD_FAILED, { cause: `${file.name} has the wrong sha256` });
  return bytes;
}

const WORKER_STOPPED = 'The Hindi conversion model stopped';

/**
 * An XlitModel whose two ONNX graphs run in a Worker from `makeWorker`. `readFile` returns one file of
 * resources/xlit by name. Rejects with XLIT_LOAD_FAILED when a file is missing, changed, or the Worker can't load it.
 * Once the Worker fails, every call rejects at once and `onStopped` is called, so the caller can load a fresh one.
 */
export async function createWorkerXlitModel(
  readFile: (name: string) => Promise<Uint8Array>,
  makeWorker: () => XlitWorkerLike,
  onStopped: () => void = () => {},
): Promise<XlitModel> {
  const [encoder, decoder, vocabBytes] = await Promise.all([
    readVerified(readFile, XLIT_FILES.encoder),
    readVerified(readFile, XLIT_FILES.decoder),
    readVerified(readFile, XLIT_FILES.vocab),
  ]);
  const vocab = toXlitVocab(JSON.parse(new TextDecoder().decode(vocabBytes)) as VocabFile);

  const pending = new Map<number, { resolve: (reply: XlitReply & { ok: true }) => void; reject: (error: Error) => void }>();
  let nextId = 1;
  let stopped = false;
  const worker = makeWorker();
  worker.onmessage = ({ data }) => {
    const call = pending.get(data.id);
    pending.delete(data.id);
    if (data.ok) call?.resolve(data);
    else call?.reject(new Error(data.message));
  };
  worker.onerror = () => {
    // A dead Worker never answers again: without this, later calls would wait forever.
    stopped = true;
    for (const call of pending.values()) call.reject(new Error(WORKER_STOPPED));
    pending.clear();
    worker.terminate();
    onStopped();
  };

  type Operation = XlitRequest extends infer R ? (R extends XlitRequest ? Omit<R, 'id'> : never) : never;
  const post = (operation: Operation) =>
    new Promise<XlitReply & { ok: true }>((resolve, reject) => {
      if (stopped) return reject(new Error(WORKER_STOPPED));
      const id = nextId++;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...operation } as XlitRequest);
    });

  try {
    await post({ op: 'load', encoder, decoder });
  } catch (error) {
    worker.terminate();
    throw new Error(XLIT_LOAD_FAILED, { cause: error });
  }

  return {
    vocab,
    encode: async (sourceIds) => (await post({ op: 'encode', sourceIds })).encoded,
    step: async (encoded, prefixes) => {
      const { logProbs } = await post({ op: 'step', encoded: encoded as EncodedWord, prefixes });
      return logProbs!.map((row) => Array.from(row));
    },
  };
}
