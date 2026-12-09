import type { CheckSession } from '@/engine/session';
import { userDecisions } from '@/engine/carryDecisions';
import type { MessageKey } from '../i18n/catalogues';
import { msg, type Message } from '../i18n/message';
import { afterAction } from './announce';
import type { DecisionTally } from './decisionTally';
import { plainError } from './errors';
import { progressOf } from './progress';
import type { Announcement, ControllerState } from './sessionController';
import { appliedInBatch, appliedOffer, rejectedOffer, type UndoOffer } from './undoOffer';

/** What the review actions see of the controller. */
export interface DecisionHost {
  state(): ControllerState;
  set(patch: Partial<ControllerState>): void;
  tally: DecisionTally;
  /** Counts a change to the open document (unsaved work, recovery copy). */
  markChanged(): void;
  /** The saved review and the recovery copy follow a decision. */
  reviewsChanged(): void;
  /** Tells the running check which candidates were applied meanwhile (see DocumentChecker.noteApplied). */
  noteApplied(ids: Iterable<string>): void;
  /** Undo toasts shown: each new one is a new `seq`, so its timer starts again. */
  nextOfferSeq(): number;
  nextAnnouncementSeq(): number;
}

/** The edits the session writes into the text, as one string: equal strings mean the same text. */
const editsOf = (session: CheckSession) => JSON.stringify(session.acceptedEdits());
const appliedIds = (session: CheckSession) => new Set(userDecisions(session).filter((d) => d.status === 'applied').map((d) => d.candidateId));

/**
 * Makes a change to the review: `change` on the session, then `count` (how it moves the tally of decisions made) and
 * the announcement "<verb>. N of M left.", only once it succeeded. A failure is shown, not thrown. `offer` gives the
 * undo toast a big action shows; any other change takes an earlier toast away.
 */
export function act(
  host: DecisionHost,
  change: (s: CheckSession) => void,
  count: () => void,
  verb: MessageKey,
  offer?: (s: CheckSession) => UndoOffer | null,
): void {
  const session = host.state().session;
  if (!session) return;
  const editsBefore = editsOf(session);
  const appliedBefore = host.state().checking ? appliedIds(session) : null;
  try {
    change(session);
  } catch (e) {
    host.set({ error: plainError(e) });
    return;
  }
  if (appliedBefore) host.noteApplied([...appliedIds(session)].filter((id) => !appliedBefore.has(id)));
  host.markChanged();
  count();
  // A reject or "Review again" changes no text, so an open preview stays.
  const textChanges = host.state().textChanges + (editsOf(session) === editsBefore ? 0 : 1);
  const undoOffer = offer?.(session) ?? null;
  host.set({ error: null, decided: host.tally.decided, announcement: announcement(host, msg(verb)), textChanges, undoOffer });
  host.reviewsChanged();
}

export function announcement(host: DecisionHost, verb: Message): Announcement | null {
  const session = host.state().session;
  if (!session) return null;
  return { message: afterAction(verb, progressOf(session, host.tally.decided)), seq: host.nextAnnouncementSeq() };
}

export function accept(host: DecisionHost, decisionId: string, replacementIndex = 0): void {
  act(host, (s) => s.accept(decisionId, replacementIndex), () => host.tally.made(1), 'verb.accepted');
}

export function reject(host: DecisionHost, decisionId: string): void {
  rejectTogether(host, decisionId, (s) => s.reject(decisionId), 'verb.rejected');
}

export function ignoreAll(host: DecisionHost, decisionId: string): void {
  rejectTogether(host, decisionId, (s) => s.ignoreAll(decisionId), 'verb.ignored');
}

/**
 * Rejects a decision as one: "Review again" on several of its places gives back one decision made, not one
 * each. A flag with nothing to apply is announced as dismissed, as its button says.
 */
function rejectTogether(host: DecisionHost, decisionId: string, change: (s: CheckSession) => void, verb: MessageKey): void {
  const session = host.state().session;
  if (!session) return;
  const { top, more } = session.decisions();
  const places = [...top, ...more].find((d) => d.id === decisionId)?.candidateIds ?? [decisionId];
  const replacements = new Map(session.candidates().map((c) => [c.id, c.replacements.length]));
  const flagOnly = places.every((id) => replacements.get(id) === 0);
  const said = flagOnly ? 'verb.dismissed' : verb;
  act(host, change, () => host.tally.rejected(decisionId, places), said, () => rejectedOffer(places, said, host.nextOfferSeq()));
}

/** "Apply" after the batch preview: the chosen places as one change, undone together by undoBatch. */
export function applyBatch(host: DecisionHost, decisionId: string, candidateIds: string[], replacementIndex = 0): void {
  let batchId = '';
  act(
    host,
    (s) => (batchId = s.applyBatch(decisionId, candidateIds, replacementIndex)),
    () => host.tally.made(1),
    'verb.applied',
    (s) => appliedOffer(s, batchId, host.nextOfferSeq()),
  );
}

/**
 * The undo toast's Undo (Task F21b item 8): takes back exactly what its action did, with the engine's own undo. An
 * applied batch is undone (applied → rejected) and then sent back to review, as it was before the Apply; rejected
 * places go back to review, as "Review again" in the change log does. Returns the first place back in review, for
 * the panel to show, or null when there was nothing to undo.
 */
export function undoBigAction(host: DecisionHost): string | null {
  const offer = host.state().undoOffer;
  const session = host.state().session;
  if (!offer || !session) return null;
  if (offer.kind === 'applied') {
    const ids = appliedInBatch(session, offer.batchId);
    act(
      host,
      (s) => {
        s.undoBatch(offer.batchId);
        for (const id of ids) s.undo(id);
      },
      () => host.tally.made(-1),
      'verb.undone',
    );
    return ids[0] ?? null;
  }
  act(
    host,
    (s) => offer.ids.forEach((id) => s.undo(id)),
    () => offer.ids.forEach((id) => host.tally.reopen(id)),
    'verb.backToReview',
  );
  return offer.ids[0];
}

export function undoBatch(host: DecisionHost, batchId: string): void {
  act(host, (s) => s.undoBatch(batchId), () => {}, 'verb.undone');
}

/**
 * Undo from the change log: applied → rejected, rejected → back to review. Back to review gives back one
 * decision made, once per rejection (a rejected batch's places come back one by one).
 */
export function undo(host: DecisionHost, candidateId: string): void {
  const status = host.state().session?.outcomes().find((o) => o.candidate.id === candidateId)?.status;
  act(
    host,
    (s) => s.undo(candidateId),
    () => {
      if (status === 'rejected') host.tally.reopen(candidateId);
    },
    status === 'rejected' ? 'verb.backToReview' : 'verb.undone',
  );
}
