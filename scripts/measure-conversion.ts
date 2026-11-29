/**
 * Measures "Convert to Hindi" (#42 Task 9): runs convertDocument on tests/fixtures/conversion-sample.json twice,
 * with the helper (a running llama-server) and with `helper: null`, and prints for each run the exact-sentence
 * matches and the per-word accuracy over convertible words (NFC compare) against the expected Devanagari.
 * The helper run also prints how many answers the guard refused (fellBack) and how many sentences did not fit.
 *
 * The committed ONNX model runs in-process (Node has no Web Worker); the romanised classifier and a real linter
 * decide which sentences and words convert, as in the app. Each sentence is its own one-paragraph document.
 *
 * Usage: npm run measure:conversion -- <port> <api key>
 * Start llama-server first on 127.0.0.1 with --jinja, --api-key <key> and -c 1024 (the app's context size).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CheckSession } from '../src/engine/session';
import { createLinter, type RulesLinter } from '../src/engine/linter';
import { loadRomanisedModel } from '../src/engine/romanised/classifier';
import { LlmClient } from '../src/engine/llm/client';
import { DHIR_MODEL } from '../src/engine/llm/models';
import { convertDocument, type ConversionRun } from '../src/engine/xlit/convert';
import { convertibleSentences } from '../src/engine/xlit/convertible';
import { transliterateWord, type XlitModel } from '../src/engine/xlit/transliterate';
import { serveXlit } from '../src/ui/xlit/serveXlit';
import { createWorkerXlitModel, type XlitWorkerLike } from '../src/ui/xlit/workerXlitModel';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** A word in converted text, as conversionGuard.ts splits it: letters, marks, digits and ZWJ/ZWNJ ("कल", "हिंदी"). */
const WORD_RUN = /[\p{L}\p{M}\p{N}\u200C\u200D]+/gu;

interface Sample {
  romanised: string;
  devanagari: string;
}

interface Result {
  exact: number;
  wordsRight: number;
  words: number;
  run: ConversionRun;
  /** Sentences convertibleSentences did not list. */
  undetected: string[];
  rows: { romanised: string; expected: string; got: string }[];
}

/** The app's Worker, run in-process: the same request handler, without a thread. */
function inProcessWorker(): XlitWorkerLike {
  const handle = serveXlit();
  const worker: XlitWorkerLike = {
    onmessage: null,
    onerror: null,
    terminate() {},
    postMessage(message) {
      void handle(message).then((reply) => worker.onmessage?.({ data: reply }));
    },
  };
  return worker;
}

const tokens = (text: string) => text.normalize('NFC').match(WORD_RUN) ?? [];

async function measure(samples: Sample[], linter: RulesLinter, model: XlitModel, helper: LlmClient | null): Promise<Result> {
  const total: ConversionRun = { added: 0, helperChosen: 0, fellBack: 0, stale: 0, unsafe: 0, cancelled: false };
  const result: Result = { exact: 0, wordsRight: 0, words: 0, run: total, undetected: [], rows: [] };
  for (const sample of samples) {
    const session = await CheckSession.start(
      [{ id: 0, text: sample.romanised }],
      { preset: 'business', variant: 'Indian', fallbackVariant: 'Indian', language: 'plaintext', dictionary: [] },
      { linter },
    );
    const [detected] = convertibleSentences(session);
    if (!detected) result.undetected.push(sample.romanised);
    const run = await convertDocument(session, (word) => transliterateWord(model, word), helper, new AbortController().signal, () => {});
    for (const key of ['added', 'helperChosen', 'fellBack', 'stale', 'unsafe'] as const) total[key] += run[key];
    const conversion = session.candidates().find((c) => c.kind === 'Transliteration');
    const got = conversion?.replacements[0] ?? sample.romanised;
    if (got.normalize('NFC') === sample.devanagari.normalize('NFC')) result.exact++;
    // Conversion is word for word, so the nth token of the output and of the expected text match the nth source word.
    const gotWords = tokens(got);
    const expectedWords = tokens(sample.devanagari);
    detected?.words.forEach((word, i) => {
      if (!word.convertible) return;
      result.words++;
      if (gotWords[i] !== undefined && gotWords[i] === expectedWords[i]) result.wordsRight++;
    });
    result.rows.push({ romanised: sample.romanised, expected: sample.devanagari, got });
  }
  return result;
}

function report(name: string, result: Result, sentences: number, withHelper: boolean): void {
  const { run } = result;
  console.log(`\n== ${name} ==`);
  console.log(`exact sentences: ${result.exact}/${sentences}`);
  console.log(`per-word accuracy: ${result.wordsRight}/${result.words} = ${((100 * result.wordsRight) / Math.max(1, result.words)).toFixed(1)}%`);
  console.log(`helper chosen: ${run.helperChosen}, refused by the guard (fellBack): ${run.fellBack}, did not fit: ${withHelper ? sentences - result.undetected.length - run.helperChosen - run.fellBack : 0}`);
  console.log(`stale: ${run.stale}, unsafe: ${run.unsafe}`);
  if (result.undetected.length) console.log(`not detected: ${result.undetected.join(' | ')}`);
  for (const row of result.rows) {
    const mark = row.got.normalize('NFC') === row.expected.normalize('NFC') ? '=' : 'x';
    console.log(`${mark} ${row.romanised}\n    got      ${row.got}\n    expected ${row.expected}`);
  }
}

async function main(): Promise<void> {
  const [portArg, apiKey] = process.argv.slice(2);
  if (!portArg || !apiKey) throw new Error('Usage: npm run measure:conversion -- <port> <api key>');
  const { sentences } = JSON.parse(await readFile(path.join(ROOT, 'tests/fixtures/conversion-sample.json'), 'utf8')) as { sentences: Sample[] };
  const linter = await createLinter('Indian');
  await loadRomanisedModel();
  const model = await createWorkerXlitModel((name) => readFile(path.join(ROOT, 'resources/xlit', name)), inProcessWorker);
  const helper = new LlmClient({ port: Number(portArg), apiKey, sampling: DHIR_MODEL.sampling });
  report('plain', await measure(sentences, linter, model, null), sentences.length, false);
  report('helper', await measure(sentences, linter, model, helper), sentences.length, true);
}

await main();
