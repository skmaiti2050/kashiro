import { overlaps } from '../sessionTypes';
import type { Candidate, Paragraph, Span } from '../types';

/** A rules-sourced Hindi candidate; its id is `${paraId}:${start}:${end}:${kind}` and `original` is the paragraph slice. */
export function hindiCandidate(p: Paragraph, span: Span, replacements: string[], kind: string, message: string): Candidate {
  return {
    id: `${p.id}:${span.start}:${span.end}:${kind}`,
    paraId: p.id,
    span,
    original: p.text.slice(span.start, span.end),
    replacements,
    kind,
    message,
    source: 'rules',
  };
}

/** True when the span shares any character with a lock (end-exclusive); no locks means no overlap. */
export function overlapsAny(span: Span, locks: readonly Span[] | undefined): boolean {
  return locks?.some((lock) => overlaps(span, lock)) ?? false;
}
