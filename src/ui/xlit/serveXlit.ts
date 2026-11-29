import * as ort from 'onnxruntime-web/wasm';

/** encoder_out for one word: float32 [1, length, 256] (scripts/xlit/README.md, "Graphs"). */
export interface EncodedWord {
  data: Float32Array;
  length: number;
}

/** One call to the Worker that runs the IndicXlit graphs; the reply carries the same id. */
export type XlitRequest =
  | { id: number; op: 'load'; encoder: Uint8Array; decoder: Uint8Array }
  | { id: number; op: 'encode'; sourceIds: number[] }
  | { id: number; op: 'step'; encoded: EncodedWord; prefixes: number[][] };

export type XlitReply =
  | { id: number; ok: true; encoded?: EncodedWord; logProbs?: Float32Array[] }
  | { id: number; ok: false; message: string };

const HIDDEN_SIZE = 256;

// Threads need SharedArrayBuffer (cross-origin isolation), which neither the webview nor GitHub Pages gives us.
ort.env.wasm.numThreads = 1;

interface Sessions {
  encoder: ort.InferenceSession;
  decoder: ort.InferenceSession;
}

const int64Tensor = (ids: number[], dims: number[]) => new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), dims);

async function encode({ encoder }: Sessions, sourceIds: number[]): Promise<EncodedWord> {
  const { encoder_out } = await encoder.run({ src_tokens: int64Tensor(sourceIds, [1, sourceIds.length]) });
  return { data: encoder_out.data as Float32Array, length: sourceIds.length };
}

/** Log-probs [beams, vocab] for the next token of each prefix; the decoder has no cache, so it sees every prefix whole. */
async function step({ decoder }: Sessions, encoded: EncodedWord, prefixes: number[][]): Promise<Float32Array[]> {
  const beams = prefixes.length;
  // encoder_out once per live beam.
  const repeated = new Float32Array(beams * encoded.data.length);
  for (let beam = 0; beam < beams; beam++) repeated.set(encoded.data, beam * encoded.data.length);
  const { log_probs } = await decoder.run({
    encoder_out: new ort.Tensor('float32', repeated, [beams, encoded.length, HIDDEN_SIZE]),
    prev_tokens: int64Tensor(prefixes.flat(), [beams, prefixes[0].length]),
  });
  const data = log_probs.data as Float32Array;
  const vocabSize = data.length / beams;
  return prefixes.map((_, beam) => data.slice(beam * vocabSize, (beam + 1) * vocabSize));
}

/**
 * The Worker side: `load` makes the two sessions, then `encode` and `step` run them. Never throws: an error
 * becomes `ok: false`, so the page side can reject the one call that failed.
 */
export function serveXlit(): (request: XlitRequest) => Promise<XlitReply> {
  // A promise, so a request that arrives while `load` is still running waits for it.
  let sessions: Promise<Sessions> | undefined;

  const run = async (request: XlitRequest): Promise<Omit<XlitReply & { ok: true }, 'id' | 'ok'>> => {
    if (request.op === 'load') {
      sessions = Promise.all([ort.InferenceSession.create(request.encoder), ort.InferenceSession.create(request.decoder)]).then(
        ([encoder, decoder]) => ({ encoder, decoder }),
      );
      await sessions;
      return {};
    }
    if (!sessions) throw new Error('The Hindi conversion model was not loaded');
    if (request.op === 'encode') return { encoded: await encode(await sessions, request.sourceIds) };
    return { logProbs: await step(await sessions, request.encoded, request.prefixes) };
  };

  return async (request) => {
    try {
      return { id: request.id, ok: true, ...(await run(request)) };
    } catch (error) {
      return { id: request.id, ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  };
}
