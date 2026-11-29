// Beam search over an injected IndicXlit model. Decoding rules were measured in
// scripts/xlit/README.md ("How decoding starts"); this file only searches, the model is injected.

export interface XlitVocab {
  /** Source character -> id (lower-case a-z). */
  source: Record<string, number>;
  /** Target id -> Devanagari symbol. */
  target: string[];
  eos: number;
  hindiTag: number;
  /** Target ids that must never be generated (specials and language tags). */
  banned: number[];
}

export interface XlitModel {
  vocab: XlitVocab;
  encode(sourceIds: number[]): Promise<unknown>;
  /** Log-probs over `vocab.target` for the next token of each prefix. */
  step(encoded: unknown, prefixes: number[][]): Promise<number[][]>;
}

export interface SpellingCandidate {
  text: string;
  score: number;
}

export interface BeamOptions {
  width?: number;
  results?: number;
  maxLength?: number;
}

interface Hypothesis {
  /** Starts with the decoder's start eos. */
  tokens: number[];
  logProb: number;
}

interface Candidate extends Hypothesis {
  isEnd: boolean;
}

function toSourceIds(vocab: XlitVocab, word: string): number[] | null {
  const ids = [vocab.hindiTag];
  for (const char of word.toLowerCase()) {
    const id = vocab.source[char];
    if (id === undefined) return null;
    ids.push(id);
  }
  ids.push(vocab.eos);
  return ids;
}

/** The best `count` tokens of one beam, skipping banned ids and -Infinity; `onlyToken` restricts to one id. */
function topTokens(logProbs: number[], banned: Set<number>, count: number, onlyToken: number | null) {
  const pairs: { token: number; logProb: number }[] = [];
  logProbs.forEach((logProb, token) => {
    if (banned.has(token) || logProb === -Infinity) return;
    if (onlyToken !== null && token !== onlyToken) return;
    pairs.push({ token, logProb });
  });
  return pairs.sort((a, b) => b.logProb - a.logProb).slice(0, count);
}

export async function transliterateWord(
  model: XlitModel,
  word: string,
  { width = 10, results = 5, maxLength = 64 }: BeamOptions = {},
): Promise<SpellingCandidate[]> {
  const { vocab } = model;
  const sourceIds = toSourceIds(vocab, word);
  if (!sourceIds || word.length === 0) return [];

  const encoded = await model.encode(sourceIds);
  const banned = new Set(vocab.banned);
  const finished: { tokens: number[]; score: number }[] = [];
  let beams: Hypothesis[] = [{ tokens: [vocab.eos], logProb: 0 }];

  for (let generated = 0; generated < maxLength && beams.length > 0; generated++) {
    const stepLogProbs = await model.step(encoded, beams.map((beam) => beam.tokens));
    const forceEnd = generated === maxLength - 1 ? vocab.eos : null;

    const candidates: Candidate[] = [];
    beams.forEach((beam, index) => {
      for (const { token, logProb } of topTokens(stepLogProbs[index], banned, 2 * width, forceEnd)) {
        candidates.push({ tokens: [...beam.tokens, token], logProb: beam.logProb + logProb, isEnd: token === vocab.eos });
      }
    });
    candidates.sort((a, b) => b.logProb - a.logProb);

    const nextBeams: Hypothesis[] = [];
    candidates.slice(0, 2 * width).forEach((candidate, rank) => {
      if (candidate.isEnd) {
        // fairseq: an end token ranked outside the first `width` is dropped, not kept
        if (rank < width) {
          const generatedCount = candidate.tokens.length - 1; // excludes the start eos, includes the final one
          finished.push({ tokens: candidate.tokens, score: candidate.logProb / generatedCount });
        }
      } else if (nextBeams.length < width) {
        nextBeams.push(candidate);
      }
    });

    if (finished.length >= width) break;
    beams = nextBeams;
  }

  finished.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const spellings: SpellingCandidate[] = [];
  for (const { tokens, score } of finished) {
    const text = tokens.slice(1, -1).map((id) => vocab.target[id]).join('').normalize('NFC');
    if (seen.has(text)) continue;
    seen.add(text);
    spellings.push({ text, score });
    if (spellings.length === results) break;
  }
  return spellings;
}
