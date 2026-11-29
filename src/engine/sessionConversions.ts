import type { Status } from './sessionTypes';
import type { Candidate, Paragraph, Span } from './types';

/** The id of the conversion of a sentence: one per sentence, whatever made it. */
export const conversionId = (paraId: number, span: Span) => `xlit:${paraId}:${span.start}-${span.end}`;

/** Why a pending conversion left the queue: an edit in its sentence was accepted or undone after it was made. */
export const CONVERSION_OUT_OF_DATE = 'the sentence changed after the conversion was made';

/** What the conversions need from their CheckSession. */
export interface ConversionHost {
  paragraph(paraId: number): Paragraph | undefined;
  /** The sentence at `span` as it reads now (accepted edits applied), or null when an edit crosses its edge. */
  sentenceNow(paraId: number, span: Span): string | null;
  status(id: string): Status | undefined;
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
 * conversions" as one undo step, and withdrawing a pending one once its sentence changes. A re-check starts a new
 * session and drops pending conversions (no carry): the writer runs "Convert to Hindi" again.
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
   * replaces it.
   */
  add(paraId: number, span: Span, converted: string, source: 'xlit' | 'llm', sentText: string): 'added' | 'stale' {
    const p = this.host.paragraph(paraId);
    if (!p) throw new Error(`unknown paragraph ${paraId}`);
    if (span.start < 0 || span.end > p.text.length || span.start >= span.end) {
      throw new Error(`span ${span.start}-${span.end} is not inside paragraph ${paraId}`);
    }
    if (this.host.sentenceNow(paraId, span) !== sentText) return 'stale';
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

  /** A pending conversion whose sentence changed would drop that edit if applied: it is withdrawn (superseded). */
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
