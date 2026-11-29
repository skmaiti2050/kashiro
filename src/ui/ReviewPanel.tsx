import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Decision } from '@/engine/decisions';
import type { Candidate } from '@/engine/types';
import { AiGroup } from './AiGroup';
import { ConvertGroup } from './ConvertGroup';
import { DecisionCard } from './DecisionCard';
import { DepthSlider } from './DepthSlider';
import { Kbd } from './Kbd';
import { MoreList } from './MoreList';
import { NamesCard } from './NamesCard';
import { OtherLanguageCard } from './OtherLanguageCard';
import { proofreadingLabels } from './proofreadingLabels';
import { TermsCard } from './TermsCard';
import { canReadAloud, ReadAloudBar, readAloudTarget } from './ReadAloudBar';
import { translatorFor } from './i18n/translatorFor';
import { useT } from './i18n/useT';
import { CategoryFilters } from './CategoryFilters';
import { capabilities } from './platform/capabilities';
import { cardLabel } from './state/announce';
import { categoryCounts, categoryOfDecision, type Category } from './state/categories';
import { isWordCard } from './state/labels';
import { uncheckedPlaces } from './state/unchecked';
import { progressLabel, progressOf } from './state/progress';
import { paragraphAt, sentenceAt, suggestionSpeech, textLanguage, type CaretLanguages, type ReadTarget } from './state/readAloud';
import { cursorAt, currentDecision, decisionWith, moveCursor, START } from './state/reviewCursor';
import type { ReviewKeyAction } from './state/reviewKeys';
import type { ControllerState, SessionController } from './state/sessionController';
import { useReviewKeys } from './useKeys';
import type { ReadAloud } from './useReadAloud';

/** How much of a place's text the "Show next" line quotes before cutting it with "…". */
const SHOWN_TEXT_LIMIT = 40;

/** A request to bring up the card of a clicked underline; `seq` changes on every click. */
export interface CardRequest {
  candidateId: string;
  seq: number;
  /**
   * Move keyboard focus to the card (Ctrl+. in the text); by default only in a read-only document. False when the
   * word's quick fix opened: focus stays where it is, or the popover would close (Task F24).
   */
  focus?: boolean;
}

/** The document text and cursor position while the user is in the text, for "Read sentence". */
export interface CaretText {
  text: string;
  offset: number;
}

interface Props {
  controller: SessionController;
  state: ControllerState;
  /** Shows a candidate in the document view (outlined and scrolled into view). */
  onLocate(candidate: Candidate): void;
  /** Scrolls the document to a place in a paragraph (one without a card: a set-aside paragraph, a passage not checked). */
  onShowParagraph(paraId: number, offset: number, length: number): void;
  request: CardRequest | null;
  /** False while a dialog is open: the review keys must not act behind it. */
  keysEnabled: boolean;
  onShowLog(): void;
  onSave(): void;
  /** Null hides read aloud (no local voice). */
  readAloud: ReadAloud | null;
  /**
   * The web: the browser has no voice that works offline, and the bar's place says so (on the desktop the bar
   * just stays hidden, and Settings › Reading explains).
   */
  noOfflineVoice?: boolean;
  /** The text at the cursor while the document has focus, else null (read the card's text instead). */
  readCaret(): CaretText | null;
  /** The languages at the cursor, pushed as it moves (readCaret is only read on a re-render); null without focus. */
  caretLanguages: CaretLanguages | null;
  /** "Look up" on a card; absent while word lookup is off. */
  onLookUp?: (words: string[]) => void;
  /** Folds the panel to a strip (F23 item 3); absent hides the button. */
  onCollapse?: () => void;
  /** Set to the panel's actions for the command palette (F23 item 6) while it is mounted. */
  commands?: MutableRefObject<PanelCommands | null>;
}

/** What the command palette runs in the panel: the same functions as J / K and the read-aloud buttons. */
export interface PanelCommands {
  move(step: 1 | -1): void;
  canRead(target: ReadTarget): boolean;
  read(target: ReadTarget): void;
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** The review queue: a progress header, one card at a time (Enter / Backspace / J / K), the rest under "More (N)". */
export function ReviewPanel({ controller, state, onLocate, onShowParagraph, request, keysEnabled, onShowLog, onSave, readAloud, noOfflineVoice = false, readCaret, caretLanguages, onLookUp, onCollapse, commands }: Props) {
  const t = useT();
  const [cursor, setCursor] = useState(START);
  /**
   * Set when a card is picked from "More" or its underline clicked: the panel scrolls to the card and,
   * with `focus`, moves keyboard focus to it (not after a click in editable text: the caret stays there).
   */
  const [reveal, setReveal] = useState<{ seq: number; focus: boolean }>({ seq: 0, focus: false });
  const cardSlot = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<Category | null>(null);
  /** Which set-aside paragraph "Show next" shows next (an index; wrapped when used). */
  const [nextOther, setNextOther] = useState(0);
  /** The place "Show next" last outlined, by identity: a re-check that moves or replaces it drops the line. */
  const [shown, setShown] = useState<{ paraId: number; offset: number } | null>(null);
  const session = state.session;
  const all = session ? session.decisions() : { top: [], more: [] };
  const candidates = new Map((session?.candidates() ?? []).map((c) => [c.id, c]));
  const counts = categoryCounts([...all.top, ...all.more], candidates);
  // A filter whose last card was decided clears itself. Under a filter every card of it is in the queue, so J / K reach them all.
  const active = filter && counts.has(filter) ? filter : null;
  const { top, more } = active ? { top: [...all.top, ...all.more].filter((d) => categoryOfDecision(d, candidates) === active), more: [] } : all;
  const current = currentDecision(top, more, cursor);
  const firstOf = (d: Decision) => candidates.get(d.candidateIds[0])!;

  // The current card's text is outlined in the document. When the decided card's button took the focus
  // with it (focus fell back to the page), it returns to the card slot so Enter-Enter-Enter keeps going.
  // Not when a request asked to keep the focus where it is (a quick fix opened on the word): reset by the reveal.
  const keepFocus = useRef(false);
  useEffect(() => {
    if (!current) return;
    onLocate(firstOf(current));
    const active = document.activeElement;
    if (!keepFocus.current && (!active || active === document.body)) cardSlot.current?.focus({ preventScroll: true });
  }, [current?.id]);

  // A card's ring replaces the place's ring, so the line naming that place goes too.
  useEffect(() => setShown(null), [current?.id, request?.seq]);

  useEffect(() => {
    if (!request) return;
    // An underline of a card the filter hides clears the filter: the card it asks for is shown.
    const filtered = decisionWith(top, more, request.candidateId);
    if (!filtered) setFilter(null);
    const d = filtered ?? decisionWith(all.top, all.more, request.candidateId);
    if (!d) return;
    keepFocus.current = request.focus === false;
    setCursor((c) => cursorAt(top, d.id, c));
    setReveal((r) => ({ seq: r.seq + 1, focus: request.focus ?? !state.document?.editable }));
  }, [request?.seq]);

  // "Improve this sentence" came back with a suggestion: bring up its card (focus as for a clicked underline).
  const ready = state.ai.ready;
  useEffect(() => {
    if (!ready) return;
    const d = decisionWith(top, more, ready.candidateId);
    if (!d) return;
    setCursor((c) => cursorAt(top, d.id, c));
    setReveal((r) => ({ seq: r.seq + 1, focus: !state.document?.editable }));
  }, [ready?.seq]);

  useEffect(() => {
    if (reveal.seq === 0) return;
    keepFocus.current = false;
    cardSlot.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
    if (reveal.focus) cardSlot.current?.focus({ preventScroll: true });
  }, [reveal.seq]);

  /** J / K, "Next card" and the palette's Next and Previous card. */
  const move = (step: 1 | -1) => setCursor((c) => moveCursor(top, more, c, step));
  /** The read-aloud text for each target, set once the panel's text is known (see textFor below). */
  const readText = useRef<(target: ReadTarget) => { text: string; language: string }>(() => ({ text: '', language: 'en' }));
  useEffect(() => {
    if (!commands) return;
    commands.current = {
      move,
      canRead: (target) => readAloud !== null && session !== null && canReadAloud(readAloud, t.language, target, readText.current(target).language),
      read: (target) => readAloud && readAloudTarget(readAloud, t.language, readText.current, target),
    };
  });
  useEffect(() => () => void (commands && (commands.current = null)), []);

  useReviewKeys(keysEnabled && session !== null, state.document?.editable ?? false, (action: ReviewKeyAction) => {
    if (action === 'next' || action === 'previous') {
      move(action === 'next' ? 1 : -1);
      return;
    }
    cardSlot.current?.querySelector<HTMLButtonElement>(`[data-key~="${action}"]`)?.click();
  });

  const collapseButton = onCollapse && (
    <button className="quiet panel-collapse" aria-label={t.t('split.hide')} title={t.t('split.hide')} onClick={onCollapse}>
      <span aria-hidden="true">›</span>
    </button>
  );

  if (!session) {
    return (
      <aside className="review">
        <div className="panel-top">{collapseButton}</div>
        <p className="hint">{state.opening ? t.t('panel.opening') : state.phase === 'checking' ? t.t('panel.checking') : t.t('panel.emptyHint')}</p>
      </aside>
    );
  }

  const paraText = new Map(session.paragraphs().map((p) => [p.id, p.text]));
  const progress = progressOf(session, state.decided);
  const aiOn = capabilities.ai && controller.ai.available();
  /** Every fix in the text now, automatic or accepted. */
  const fixesApplied = session.outcomes().filter((o) => o.status === 'applied').length;
  /** Nothing left to decide: the panel says so in one line. */
  const allClear = !current && progress.left === 0;
  const otherScript = session.otherScriptParagraphs();
  const passages = session.uncheckedPassages().length;
  const places = uncheckedPlaces(session);
  const labels = proofreadingLabels(session);
  // Never an all-clear for a document that is mostly text the engine set aside. hasCheckedText() is also false
  // when everything was set aside, which the "mostly" case words first.
  const doneLine = session.mostlyNotChecked()
    ? t.t(labels.only)
    : !session.hasCheckedText() && otherScript.length === 0
      ? t.t(labels.nothingToCheck)
      : places.length > 0
        ? t.t(labels.allClear)
        : t.t('panel.allClear', { count: fixesApplied });
  const skippedLine =
    otherScript.length > 0 && passages > 0
      ? t.t(labels.otherBoth, { paragraphs: otherScript.length, passages })
      : passages > 0
        ? t.t(labels.otherPassages, { count: passages })
        : t.t(labels.otherParagraphs, { count: otherScript.length });
  /** Paragraphs the linter threw on (Task F21d, review I-4): left as written, and said so. */
  const failed = session.uncheckedParagraphs().length;
  const notChecked = failed > 0 ? t.t('panel.notChecked', { count: failed }) : null;
  /** "Show next": the next set-aside paragraph or passage in document order, back to the first after the last. */
  const showNextUnchecked = () => {
    const at = nextOther % places.length;
    onShowParagraph(places[at].paraId, places[at].offset, places[at].length);
    setNextOther(at + 1);
    setShown({ paraId: places[at].paraId, offset: places[at].offset });
  };
  const shownIndex = shown ? places.findIndex((p) => p.paraId === shown.paraId && p.offset === shown.offset) : -1;
  const shownPlace = shownIndex >= 0 ? places[shownIndex] : null;
  const shownText = shownPlace && paraText.get(shownPlace.paraId)?.slice(shownPlace.offset, shownPlace.offset + shownPlace.length);
  const pick = (d: Decision) => {
    setCursor((c) => cursorAt(top, d.id, c));
    setReveal((r) => ({ seq: r.seq + 1, focus: true }));
  };
  const queue = [...top, ...more];
  // The queue holds every open card, so its length is the "left" of the announcements (tracked-change rows aside).
  const slotLabel = current ? cardLabel(t, current, candidates, queue.indexOf(current) + 1, queue.length) : t.t('panel.currentCard');
  // Read aloud: the text at the cursor while the user is in the document, else the current card's.
  // The card is read in the UI language when this PC has a local voice for it, else in English.
  const cardSpeaker = () => (readAloud?.speaks(t.language) ? t : translatorFor('en'));
  /** The document text the sentence or paragraph button reads: at the cursor, else at the current card. */
  const documentTextFor = (target: 'sentence' | 'paragraph'): string => {
    const first = current ? firstOf(current) : null;
    const at = readCaret() ?? (first ? { text: paraText.get(first.paraId) ?? '', offset: first.span.start } : null);
    if (!at) return '';
    return target === 'sentence' ? sentenceAt(at.text, at.offset) : paragraphAt(at.text, at.offset);
  };
  /** Only the language, so the bar need not build a card's whole spoken text to learn it. */
  const languageFor = (target: ReadTarget): string => {
    if (target === 'suggestion') return cardSpeaker().language;
    return caretLanguages?.[target] ?? textLanguage(documentTextFor(target));
  };
  const textFor = (target: ReadTarget): { text: string; language: string } => {
    if (target === 'suggestion') {
      const speaker = cardSpeaker();
      return { text: current ? suggestionSpeech(speaker, current, candidates) : '', language: speaker.language };
    }
    // The document's text is read in its own script's language (card text keeps the rule above).
    const text = documentTextFor(target);
    return { text, language: textLanguage(text) };
  };
  readText.current = textFor;

  return (
    // tabIndex -1: a click on the panel's background keeps focus in the panel, so the review keys work.
    <aside className="review" aria-label={t.t('panel.label')} tabIndex={-1}>
      <header>
        <div className="panel-top">
          <CategoryFilters
            counts={counts}
            active={active}
            onToggle={(category) => {
              setFilter(active === category ? null : category);
              setCursor(START);
            }}
          />
          {collapseButton}
        </div>
        {/* Not a live region: the app's announcer says "Accepted. 4 of 9 left." once per decision. */}
        {allClear ? (
          // Done: one calm line, and no depth controls, since there is nothing left to show more or less of.
          <h2>{doneLine}</h2>
        ) : (
          <>
            <h2>{progressLabel(t, progress)}</h2>
            <div className="progress-bar" aria-hidden="true">
              <span style={{ width: `${progress.total ? ((progress.total - progress.left) / progress.total) * 100 : 100}%` }} />
            </div>
            <DepthSlider value={session.depth} onChange={(d) => controller.setDepth(d)} />
          </>
        )}
        {places.length > 0 && (
          <p className="hint english-only">
            {skippedLine}{' '}
            <button className="quiet" onClick={showNextUnchecked}>
              {t.t('panel.showNextOther')}
            </button>
          </p>
        )}
        {/* Mounted whenever the count line is, and only its text changes: a live region inserted already holding text is often not announced. */}
        {places.length > 0 && (
          <p className="hint" aria-live="polite">
            {shownPlace && shownText
              ? t.t('panel.shownOther', {
                  at: shownIndex + 1,
                  total: places.length,
                  text: shownText.length > SHOWN_TEXT_LIMIT ? `${shownText.slice(0, SHOWN_TEXT_LIMIT)}…` : shownText,
                })
              : ''}
          </p>
        )}
        {notChecked && <p className="hint english-only">{notChecked}</p>}
      </header>

      <div ref={cardSlot} className="card-slot" role="group" tabIndex={-1} aria-label={slotLabel}>
        {current && cardFor(current)}
      </div>
      {readAloud && <ReadAloudBar readAloud={readAloud} textFor={textFor} languageFor={languageFor} keysEnabled={keysEnabled} />}
      {!readAloud && noOfflineVoice && (
        <div className="read-aloud" role="group" aria-label={t.t('read.group')}>
          <span className="hint read-aloud-note">{t.t('speech.noOfflineVoice')}</span>
        </div>
      )}
      {current ? (
        <p className="key-legend hint">
          <Kbd>Enter</Kbd> {isWordCard(current) ? t.t('panel.keyAdd') : t.t('panel.keyAccept')} ·{' '}
          {!isWordCard(current) && (
            <>
              <Kbd>Backspace</Kbd> {t.t('panel.keyReject')} ·{' '}
            </>
          )}
          <Kbd>J</Kbd> / <Kbd>K</Kbd> {t.t('panel.keyNextPrevious')}
        </p>
      ) : (
        <div className="done-state">
          <div className="actions">
            <button onClick={onShowLog}>{t.t('panel.seeLog')}</button>
            <button className="primary" onClick={onSave}>
              {t.t('save.button')}
            </button>
          </div>
        </div>
      )}

      <ConvertGroup controller={controller} state={state} session={session} />
      {aiOn && <AiGroup controller={controller} state={state} session={session} paraText={paraText} />}
      <MoreList more={more} currentId={current?.id} candidates={candidates} onPick={pick} />
    </aside>
  );

  function cardFor(d: Decision) {
    if (d.kind === 'names') return <NamesCard key={d.id} controller={controller} card={d as Decision & { kind: 'names' }} candidates={candidates} />;
    if (d.kind === 'terms') return <TermsCard key={d.id} controller={controller} card={d as Decision & { kind: 'terms' }} candidates={candidates} />;
    if (d.kind === 'otherLanguage')
      return <OtherLanguageCard key={d.id} controller={controller} card={d as Decision & { kind: 'otherLanguage' }} candidates={candidates} />;
    return (
      <DecisionCard
        key={d.id}
        controller={controller}
        session={session!}
        checking={state.checking}
        textChanges={state.textChanges}
        decision={d}
        candidates={candidates}
        paraText={paraText}
        touchesLocked={d.candidateIds.some((id) => session!.touchesLocked(id))}
        onNext={() => move(1)}
        onLocate={onLocate}
        onLookUp={onLookUp}
        onImprove={aiOn ? (c) => controller.ai.improveSentence(c.paraId, c.span.start) : undefined}
      />
    );
  }
}
