import type { Status } from './sessionTypes';
import type { Candidate, Paragraph, Span } from './types';

/** The id of the conversion of a sentence: one per sentence, whatever made it. */
export const conversionId = (paraId: number, span: Span) => `xlit:${paraId}:${span.start}-${span.end}`;

/** Why a pending conversion left the queue: an edit in its sentence was accepted or undone after it was made. */
export const CONVERSION_OUT_OF_DATE = 'the sentence changed after the conversion was made';

/** What the conversions need from their CheckSession. */
export interface ConversionHost {
  paragraph(paraId: number): Paragraph | undefined;
  candidate(id: string): Candidate | undefined;
  /** The sentence at `span` as it reads now (accepted edits applied), or null when an edit crosses its edge. */
  sentenceNow(paraId: number, span: Span): string | null;
  status(id: string): Status | undefined;
  /** The paragraph's fact-locked spans (names, numbers, quotes…). */
  lockedSpans(paraId: number): readonly Span[];
  /** Adds a pending review candidate. */
  addCandidate(c: Candidate): void;
  /** Puts `c` in place of the candidate with its id, pending again. */
  replace(c: Candidate): void;
  /** Takes a pending candidate out of the review, as superseded with `reason`. */
  withdraw(id: string, reason: string): void;
  /** Applies one candidate through accept's checks (card guard, tracked changes). */
  applyOne(id: string): void;
  newBatch(): string;
  joinBatch(id: string, batchId: string): void;
}

/**
 * "Convert to Hindi" in a CheckSession: one review suggestion per sentence replacing it whole, "Accept all
 * conversions" as one undo step, and withdrawing a pending one once its sentence changes. A re-check carries the
 * pending conversions of unchanged paragraphs (carryFrom); the rest are dropped.
 */
export class SessionConversions {
  /** Conversions made: id → the sentence text they convert. */
  private readonly made = new Map<string, string>();

  constructor(private readonly host: ConversionHost) {}

  isConversion(id: string): boolean {
    return this.made.has(id);
  }

  /**
   * Adds `converted` as a pending review candidate (kind 'Transliteration') replacing the sentence at `span`.
   * 'stale' when the sentence no longer reads `sentText`. A sentence keeps one pending conversion: a second add
   * replaces it. 'unsafe' (nothing added) when `converted` does not keep every locked text of the sentence unchanged
   * and in order.
   */
  add(paraId: number, span: Span, converted: string, source: 'xlit' | 'llm', sentText: string): 'added' | 'stale' | 'unsafe' {
    const p = this.host.paragraph(paraId);
    if (!p) throw new Error(`unknown paragraph ${paraId}`);
    if (span.start < 0 || span.end > p.text.length || span.start >= span.end) {
      throw new Error(`span ${span.start}-${span.end} is not inside paragraph ${paraId}`);
    }
    if (this.host.sentenceNow(paraId, span) !== sentText) return 'stale';
    if (!keepsLockedText(p.text, span, this.host.lockedSpans(paraId), converted)) return 'unsafe';
    const id = conversionId(paraId, span);
    const candidate: Candidate = {
      id,
      paraId,
      span: { ...span },
      original: p.text.slice(span.start, span.end),
      replacements: [converted],
      kind: 'Transliteration',
      message: 'Convert to Hindi',
      source,
    };
    const status = this.host.status(id);
    if (status === 'applied') throw new Error(`the sentence ${paraId}:${span.start}-${span.end} is already converted`);
    if (status === undefined) this.host.addCandidate(candidate);
    else this.host.replace(candidate);
    this.made.set(id, sentText);
    return 'added';
  }

  /** "Accept all conversions": applies each pending conversion in `candidateIds` as one batch. Returns the batch id. */
  applyAll(candidateIds: string[]): string {
    if (candidateIds.length === 0) throw new Error('choose at least one conversion to apply');
    for (const id of candidateIds) {
      if (!this.made.has(id) || this.host.status(id) !== 'pending') throw new Error(`${id} is not a pending conversion`);
    }
    const batchId = this.host.newBatch();
    for (const id of candidateIds) {
      if (this.host.status(id) !== 'pending') continue;
      this.host.applyOne(id);
      if (this.host.status(id) === 'applied') this.host.joinBatch(id, batchId);
    }
    return batchId;
  }

  /**
   * After a re-check (`before` is the previous check of the same document, `unchanged` maps its paragraph ids to
   * this check's): each pending conversion on an unchanged paragraph is added again, through add's checks, so one
   * whose sentence now reads differently or would change locked text is dropped. Decided ones are not carried.
   * Returns old candidate id → new id.
   */
  carryFrom(before: SessionConversions, unchanged: Map<number, number>): Map<string, string> {
    const carried = new Map<string, string>();
    for (const [oldId, sent] of before.made) {
      if (before.host.status(oldId) !== 'pending') continue;
      const [oldPara, span] = parseConversionId(oldId);
      const paraId = unchanged.get(oldPara);
      if (paraId === undefined) continue;
      const old = before.host.candidate(oldId)!;
      if (this.add(paraId, span, old.replacements[0], old.source === 'llm' ? 'llm' : 'xlit', sent) === 'added') carried.set(oldId, conversionId(paraId, span));
    }
    return carried;
  }

  /** paraId → the sentences with a pending conversion. */
  pendingSpans(): Map<number, Span[]> {
    const out = new Map<number, Span[]>();
    for (const id of this.made.keys()) {
      if (this.host.status(id) !== 'pending') continue;
      const [paraId, span] = parseConversionId(id);
      out.set(paraId, [...(out.get(paraId) ?? []), span]);
    }
    return out;
  }

  /**
   * A pending conversion whose sentence changed would drop that edit if applied: it is withdrawn (superseded). It
   * does not come back if the edit is undone: the writer runs "Convert to Hindi" again.
   */
  withdrawStale(): void {
    for (const [id, sent] of this.made) {
      if (this.host.status(id) !== 'pending') continue;
      const [paraId, span] = parseConversionId(id);
      if (this.host.sentenceNow(paraId, span) === sent) continue;
      this.host.withdraw(id, CONVERSION_OUT_OF_DATE);
    }
  }
}

/** A conversionId: "xlit:3:12-40". */
const CONVERSION_ID = /^xlit:(\d+):(\d+)-(\d+)$/;

function parseConversionId(id: string): [number, Span] {
  const [, paraId, start, end] = CONVERSION_ID.exec(id)!.map(Number);
  return [paraId, { start, end }];
}

/**
 * Every locked text touching the sentence appears in `converted`, unchanged and in order (CLAUDE.md rule 1: no
 * caller, model or LLM, may change a name or number). A locked span crossing the sentence's edge is unsafe.
 */
function keepsLockedText(text: string, span: Span, locked: readonly Span[], converted: string): boolean {
  const inside = locked.filter((l) => l.start < span.end && span.start < l.end).sort((a, b) => a.start - b.start);
  let from = 0;
  for (const l of inside) {
    if (l.start < span.start || l.end > span.end) return false;
    const at = indexOfWhole(converted, text.slice(l.start, l.end), from);
    if (at < 0) return false;
    from = at + (l.end - l.start);
  }
  return true;
}

/** A letter, mark or digit: "5" in "1500", "न" in "Ravina". */
const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u;

/** Where `token` first appears in `text` from `from` as a whole token ("500" in "500।", never in "1500"), or -1. */
function indexOfWhole(text: string, token: string, from: number): number {
  for (let at = text.indexOf(token, from); at >= 0; at = text.indexOf(token, at + 1)) {
    const before = text[at - 1] ?? '';
    const after = text[at + token.length] ?? '';
    if (!WORD_CHARACTER.test(before) && !WORD_CHARACTER.test(after)) return at;
  }
  return -1;
}
