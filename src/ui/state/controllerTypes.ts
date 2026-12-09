import type { CheckSession } from '@/engine/session';
import type { LanguageEngine } from '@/engine/languageEngine';
import type { RulesLinter } from '@/engine/linter';
import type { Variant } from '@/engine/types';
import type { XlitModel } from '@/engine/xlit/transliterate';
import type { FormatAdapter } from '@/formats/types';
import type { MessageKey } from '../i18n/catalogues';
import type { Message } from '../i18n/message';
import { NO_AI, type AiState } from './aiState';
import type { OpenDocument } from './openDocument';
import type { HelperBackend, ModuleLoaders } from './optionalModules';
import type { RecoveryOffer } from './recoveryActions';
import type { Files } from './saveFlow';
import type { SavedReviewsState } from './sessionPersistence';
import type { SessionFiles } from './sessionStore';
import type { RecoveryFiles } from './recoveryStore';
import type { Settings } from './settings';
import type { UndoOffer } from './undoOffer';

export interface ControllerDeps {
  files: Files;
  /** The settings loaded at start-up. */
  settings: Settings;
  saveSettings(settings: Settings): Promise<void>;
  /** The UI passes one built with harper.js/binary (the separate .wasm asset). */
  createLinter(variant: Variant, words: string[]): Promise<RulesLinter>;
  /** Defaults to the format registry; tests pass adapters that refuse edits. */
  adapterFor?: (fileName: string) => FormatAdapter | null;
  now?: () => Date;
  /** The proofreading engines by Unicode script name; defaults to the registry (createScriptEngines). */
  scriptEngines?: ReadonlyMap<string, LanguageEngine>;
  /** Loaders of the optional data and helper modules (see OptionalModules). */
  loadDictionary?: ModuleLoaders['loadDictionary'];
  startHelper?: ModuleLoaders['startHelper'];
  stopHelper?: ModuleLoaders['stopHelper'];
  /** The writing helper's model file (Settings › Modules); without it no model can be chosen. */
  models?: ModelFiles;
  /**
   * False when the writing helper's files are not installed (the version without AI): Settings says so and AI
   * rewrites stay off whatever the saved switch says. Default true.
   */
  helperInstalled?: boolean;
  /** The saved-review files in the app's data folder; without them no review is saved. */
  sessions?: SessionFiles;
  /** The AutoRecover copies in the app's data folder; without them no copy is kept. */
  recovery?: RecoveryFiles;
  /** Waits while the browser handles input between chunks of a long check (default yieldToBrowser). */
  yieldToBrowser?: () => Promise<void>;
  /**
   * Subscribes to the platform's storage loss (platform/settings.ts): the listener is called once, at once if the
   * browser already keeps nothing. The controller then shows notice.noStorage.
   */
  onStorageLost?: (listener: () => void) => void;
  /** The IndicXlit model ("Convert to Hindi"), loaded on first use; without it the action never shows. */
  loadXlitModel?: () => Promise<XlitModel>;
  /** This build's next step when the model cannot load (platform xlitModel.ts). Default convert.modelErrorNext. */
  xlitLoadFailedNext?: MessageKey;
}

/** Choosing the writing helper's model: the open dialog, and the chosen file's SHA-256. */
export interface ModelFiles {
  /** The .gguf file the user picked, or null when cancelled. */
  choose(): Promise<string | null>;
  hash(path: string): Promise<string>;
}

export interface ControllerState extends SavedReviewsState {
  phase: 'empty' | 'checking' | 'ready';
  document: OpenDocument | null;
  session: CheckSession | null;
  settings: Settings;
  /** The variant the user picked for this document, or null to use the detected one. */
  variantOverride: Variant | null;
  /** Kept as messages, so they show in whatever language is active (see i18n/message.ts). */
  notice: Message | null;
  error: Message | null;
  /** Typed text waits for its re-check, or a re-check is running (the status bar's "Checking…"). */
  checking: boolean;
  /** The name of the file being read, until it is shown (the document area's "Opening…"). */
  opening: string | null;
  /** Decisions the user made since the document was opened (the progress header's "of M"). */
  decided: number;
  /** Kinds dismissed with "This rule in this document": dropped when another document is opened. */
  documentIgnoredRules: string[];
  /** What the screen reader says after a decision ("Accepted. 4 of 9 left."); `seq` is new each time. */
  announcement: Announcement | null;
  /** The undo toast after a big action, until the next change to the review (undoOffer.ts). */
  undoOffer: UndoOffer | null;
  /** A chosen model file is being hashed (a few seconds for gigabytes). */
  checkingModel: boolean;
  /** The build running the writing helper (Settings shows it), or null while none runs. */
  helperBackend: HelperBackend | null;
  /** The AI suggestions group: progress, its last notice, a suggestion to bring up. */
  ai: AiState;
  /** "Convert to Hindi" sentences done and to do, while a run lasts. */
  conversion: { done: number; total: number } | null;
  /** Bumped on every change: the session is mutable, so views re-read it when this moves. */
  revision: number;
  /**
   * Bumped on every change to the document's text, whatever made it: typing, or an edit applied or taken back in
   * place (a card, an AI suggestion, the change log). An open batch preview closes when it moves (useOpenPreview).
   */
  textChanges: number;
  /** "Recover unsaved work": copies left by an unclean exit, or the reopened file's own copy. */
  recoveryOffer: RecoveryOffer | null;
}

export interface Announcement {
  message: Message;
  seq: number;
}

/** The state of a controller with nothing open. */
export function initialState(settings: Settings): ControllerState {
  return {
    phase: 'empty',
    document: null,
    session: null,
    settings,
    variantOverride: null,
    notice: null,
    error: null,
    checking: false,
    opening: null,
    decided: 0,
    documentIgnoredRules: [],
    announcement: null,
    undoOffer: null,
    resumeOffer: null,
    recentReviews: [],
    checkingModel: false,
    helperBackend: null,
    ai: NO_AI,
    conversion: null,
    revision: 0,
    textChanges: 0,
    recoveryOffer: null,
  };
}
