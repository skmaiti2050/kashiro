import { createHindiEngine } from './hindi/hindiEngine';
import type { LanguageEngine } from './languageEngine';

/** The one place a language engine is registered, by Unicode script name. */
export function createScriptEngines(): Map<string, LanguageEngine> {
  return new Map([['Devanagari', createHindiEngine()]]);
}
