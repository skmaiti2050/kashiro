import { candidateId, type RulesLinter } from './linter';
import type { Candidate, Paragraph } from './types';

/**
 * About six entries per paragraph per check (one full lint and five spelling passes for variant detection), so a
 * 5,000-paragraph document fits with room for edited versions.
 */
export const LINT_MEMORY_ENTRIES = 30_000;

/** A remembered lint: a candidate without its paragraph. */
type Lint = Omit<Candidate, 'id' | 'paraId'>;
/** What one paragraph text gave: its lints, or the error the linter threw on it alone. */
type Entry = { lints: Lint[] } | { error: unknown };

/**
 * `linter` remembering each paragraph's lints by its text and the settings that shape them (spec Part 2), so an
 * unchanged paragraph never reaches Harper again. A paragraph Harper threw on alone throws again from memory.
 */
export function rememberLints(linter: RulesLinter): RulesLinter {
  const entries = new Map<string, Entry>();
  // Bumped by addWords: a lint that ran across a dictionary change used the old one and must not be remembered.
  let dictionaryVersion = 0;

  const recall = (key: string): Entry | undefined => {
    const entry = entries.get(key);
    if (entry) {
      entries.delete(key); // re-insert as the newest
      entries.set(key, entry);
    }
    return entry;
  };

  const remember = (key: string, entry: Entry): void => {
    entries.delete(key);
    entries.set(key, entry);
    for (const oldest of entries.keys()) {
      if (entries.size <= LINT_MEMORY_ENTRIES) break;
      entries.delete(oldest);
    }
  };

  const lintUnseen = async (
    unseen: Map<string, Paragraph>,
    keyOf: (text: string) => string,
    lint: (paras: Paragraph[]) => Promise<Candidate[]>,
  ): Promise<Map<string, Entry>> => {
    const paras = [...unseen.values()];
    const startedAt = dictionaryVersion;
    let candidates: Candidate[];
    try {
      candidates = await lint(paras);
    } catch (error) {
      // Only a lone paragraph is known to be the cause; a larger chunk gets split by the caller (lintInChunks).
      if (paras.length === 1 && startedAt === dictionaryVersion) remember(keyOf(paras[0].text), { error });
      throw error;
    }
    const lintsByPara = new Map<number, Lint[]>(paras.map((p) => [p.id, []]));
    for (const { id: _id, paraId, ...lint } of candidates) lintsByPara.get(paraId)?.push(lint);
    const found = new Map<string, Entry>();
    for (const p of paras) {
      const entry = { lints: lintsByPara.get(p.id)! };
      if (startedAt === dictionaryVersion) remember(keyOf(p.text), entry);
      found.set(p.text, entry);
    }
    return found;
  };

  const lintRemembering = async (
    paras: Paragraph[],
    keyOf: (text: string) => string,
    lint: (paras: Paragraph[]) => Promise<Candidate[]>,
  ): Promise<Candidate[]> => {
    // Kept per call, so entries this call needs cannot be dropped by the size cap before it returns.
    const found = new Map<string, Entry>();
    const unseen = new Map<string, Paragraph>(); // one paragraph per distinct text
    for (const p of paras) {
      if (found.has(p.text) || unseen.has(p.text)) continue;
      const entry = recall(keyOf(p.text));
      if (entry) found.set(p.text, entry);
      else unseen.set(p.text, p);
    }
    if (unseen.size > 0) for (const [text, entry] of await lintUnseen(unseen, keyOf, lint)) found.set(text, entry);

    const out: Candidate[] = [];
    for (const p of paras) {
      const entry = found.get(p.text)!;
      if ('error' in entry) throw entry.error;
      for (const lint of entry.lints) {
        out.push({
          ...lint,
          id: candidateId(p.id, lint.span, lint.kind),
          paraId: p.id,
          span: { ...lint.span },
          replacements: [...lint.replacements], // each caller owns its copies: the engine may change them
        });
      }
    }
    return out;
  };

  return {
    lintParagraphs(paras, language) {
      const variant = linter.variant;
      return lintRemembering(
        paras,
        (text) => `${variant}|${language}|${text}`,
        (unseen) => linter.lintParagraphs(unseen, language),
      );
    },
    lintSpelling(paras, variant) {
      return lintRemembering(
        paras,
        (text) => `spell|${variant}|${text}`,
        (unseen) => linter.lintSpelling(unseen, variant),
      );
    },
    async addWords(words) {
      dictionaryVersion++;
      entries.clear(); // a new word can clear a flag in any paragraph, and may stop a crash
      await linter.addWords(words);
    },
    setVariant: (v) => linter.setVariant(v),
    get variant() {
      return linter.variant;
    },
    dispose: linter.dispose ? () => linter.dispose!() : undefined,
  };
}
