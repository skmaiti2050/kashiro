import type { CheckSession } from '../session';
import type { LlmClient } from '../llm/client';
import { convertibleSentences, type ConversionSentence } from './convertible';
import type { SpellingCandidate } from './transliterate';
import { plainConversion } from './plainConversion';
import { passesConversionGuard } from './conversionGuard';
import { approxConversionTokens, conversionInstructions, conversionMessage } from './conversionPrompt';

/** The helper's context is 1,024 tokens (llm.rs --ctx-size 1024): instructions, message and reply must all fit. */
const HELPER_CONTEXT_TOKENS = 1024;
/** Room for the reply: the plain conversion's estimate (it is Devanagari, as the reply is) with a 20% margin. */
const REPLY_MARGIN = 1.2;

export interface ConversionRun {
  /** Conversions now pending review. */
  added: number;
  /** Of those, the ones whose spellings the helper chose (source 'llm'). */
  helperChosen: number;
  /** Sentences sent to the helper whose answer was refused (empty, failed the guard, or changed locked text): the plain conversion was offered instead. */
  fellBack: number;
  /** Sentences that changed while the run worked: nothing offered (run "Convert to Hindi" again). */
  stale: number;
  /** Plain conversions refused because they changed locked text: nothing offered. */
  unsafe: number;
  /** True when `signal` aborted: the conversions already offered are kept. */
  cancelled: boolean;
}

type Transliterate = (word: string) => Promise<SpellingCandidate[]>;

/**
 * "Convert to Hindi": offers each romanised sentence, in document order, converted to Devanagari as a review
 * suggestion. With a helper and a sentence that fits its context, the helper picks among the model's spellings in
 * context; its answer is kept only when it passes the conversion guard. Otherwise the plain (top-spelling)
 * conversion is offered. Never applies anything. A cancel ends the run quietly; any other helper error is thrown.
 */
export async function convertDocument(
  session: CheckSession,
  transliterate: Transliterate,
  helper: Pick<LlmClient, 'convert'> | null,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
): Promise<ConversionRun> {
  const run: ConversionRun = { added: 0, helperChosen: 0, fellBack: 0, stale: 0, unsafe: 0, cancelled: false };
  const sentences = convertibleSentences(session);
  const spellingsOf = cachedTransliterate(transliterate);
  for (const [i, sentence] of sentences.entries()) {
    if (signal.aborted) break;
    let attempt: Attempt;
    try {
      attempt = await attemptSentence(sentence, spellingsOf, helper, signal);
    } catch (e) {
      // A cancel while decoding spellings or while the helper works ends the run quietly.
      if (signal.aborted) break;
      throw e;
    }
    offer(session, sentence, attempt, run);
    onProgress(i + 1, sentences.length);
  }
  run.cancelled = signal.aborted;
  return run;
}

interface Attempt {
  candidates: Map<string, SpellingCandidate[]>;
  /** The sentence with each word's top spelling. */
  plain: string;
  /** True when the request fit the helper's context and was sent. */
  asked: boolean;
  reply: string | null;
}

/** The sentence's spellings and plain conversion, and the helper's reply when there is a helper and the request fits. */
async function attemptSentence(
  sentence: ConversionSentence,
  spellingsOf: Transliterate,
  helper: Pick<LlmClient, 'convert'> | null,
  signal: AbortSignal,
): Promise<Attempt> {
  const candidates = await candidatesFor(sentence, spellingsOf);
  const plain = plainConversion(sentence, candidates);
  if (!helper) return { candidates, plain, asked: false, reply: null };
  const system = conversionInstructions();
  const message = conversionMessage(sentence, candidates);
  const replyTokens = Math.ceil(REPLY_MARGIN * approxConversionTokens(plain));
  const asked = approxConversionTokens(system) + approxConversionTokens(message) + replyTokens <= HELPER_CONTEXT_TOKENS;
  const reply = asked ? await helper.convert(system, message, replyTokens, signal) : null;
  return { candidates, plain, asked, reply };
}

/** Offers the helper's reply when it passes the guard, else the plain conversion; counts the outcome in `run`. */
function offer(session: CheckSession, sentence: ConversionSentence, { candidates, plain, asked, reply }: Attempt, run: ConversionRun): void {
  const add = (converted: string, source: 'xlit' | 'llm') => session.addConversion(sentence.paraId, sentence.span, converted, source, sentence.text);
  if (reply !== null && passesConversionGuard(sentence, candidates, reply)) {
    const result = add(reply, 'llm');
    if (result === 'added') {
      run.added++;
      run.helperChosen++;
      return;
    }
    if (result === 'stale') {
      run.stale++;
      return;
    }
  }
  if (asked) run.fellBack++;
  if (plain === sentence.text) return;
  const result = add(plain, 'xlit');
  if (result === 'added') run.added++;
  else if (result === 'stale') run.stale++;
  else run.unsafe++;
}

/** The model's spellings for each distinct convertible word of the sentence. */
async function candidatesFor(sentence: ConversionSentence, spellingsOf: Transliterate): Promise<Map<string, SpellingCandidate[]>> {
  const candidates = new Map<string, SpellingCandidate[]>();
  for (const word of sentence.words) {
    if (!word.convertible || candidates.has(word.text)) continue;
    candidates.set(word.text, await spellingsOf(word.text));
  }
  return candidates;
}

/** `transliterate` decoding each word text once per run: repeated words are common. */
function cachedTransliterate(transliterate: Transliterate): Transliterate {
  const cache = new Map<string, Promise<SpellingCandidate[]>>();
  return (word) => {
    let spellings = cache.get(word);
    if (!spellings) {
      spellings = transliterate(word);
      cache.set(word, spellings);
    }
    return spellings;
  };
}
