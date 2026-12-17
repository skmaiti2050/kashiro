import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { userDecisions } from '@/engine/carryDecisions';
import type { ReviewDepth } from '@/engine/depth';
import { createScriptEngines } from '@/engine/scriptEngines';
import type { CheckSession } from '@/engine/session';
import { adapterFor } from '@/formats/registry';
import { checkOptions } from '@/ui/state/checkOptions';
import { DocumentChecker, type CheckerDeps, type CheckResult } from '@/ui/state/documentChecker';
import { readDocument, type LoadedFile } from '@/ui/state/openDocument';
import { defaultSettings } from '@/ui/state/settings';

let linter: RulesLinter;
beforeAll(async () => {
  linter = await createLinter('American');
});

const scriptEngines = createScriptEngines();

async function loadedOf(text: string): Promise<LoadedFile> {
  const read = await readDocument(1, 'notes.txt', null, adapterFor('notes.txt')!, new TextEncoder().encode(text), false);
  return read.loaded;
}

/** A pause that holds every check until `release` is called. */
function gate() {
  let open!: () => void;
  let held = new Promise<void>((resolve) => (open = resolve));
  return {
    yieldToBrowser: () => held,
    release: () => {
      open();
      held = Promise.resolve();
    },
  };
}

function makeChecker(over: Partial<CheckerDeps> = {}, delayMs = 0) {
  const results: CheckResult[] = [];
  const failures: { cause: unknown; loaded: LoadedFile }[] = [];
  let session: CheckSession | null = null;
  const deps: CheckerDeps = {
    createLinter: async () => linter,
    scriptEngines,
    options: (language) => checkOptions(defaultSettings('en-US'), null, [], language),
    depth: () => 'standard',
    linterSettings: () => ({ variant: 'American', words: [] }),
    readTyped: async () => null,
    currentSession: () => session,
    onChecked: (result) => {
      results.push(result);
      session = result.session;
    },
    onFailed: (cause, loaded) => failures.push({ cause, loaded }),
    ...over,
  };
  return { checker: new DocumentChecker(deps, delayMs), results, failures };
}

describe('DocumentChecker', () => {
  it("drops a superseded check's result", async () => {
    const pause = gate();
    const { checker, results } = makeChecker({ yieldToBrowser: pause.yieldToBrowser });
    const first = await loadedOf('Teh first text.');
    const second = await loadedOf('The second text.');
    void checker.recheck(first);
    void checker.recheck(second);
    pause.release();
    await checker.settled();
    expect(results).toHaveLength(1);
    expect(results[0].session.paragraphs()[0].text).toBe('The second text.');
  });

  it('invalidate drops the running check', async () => {
    const pause = gate();
    const { checker, results } = makeChecker({ yieldToBrowser: pause.yieldToBrowser });
    void checker.start(await loadedOf('Some text.'));
    checker.invalidate();
    pause.release();
    await checker.settled();
    expect(results).toHaveLength(0);
  });

  it('runs no check when readTyped returns null', async () => {
    const readTyped = vi.fn(async () => null);
    const { checker, results, failures } = makeChecker({ readTyped });
    checker.typed('x');
    await checker.flush();
    expect(readTyped).toHaveBeenCalledWith('x');
    expect(results).toHaveLength(0);
    expect(failures).toHaveLength(0);
  });

  it('noted ids reach the next result while typing is queued', async () => {
    const changed = await loadedOf('Teh cat sat here.\n\nA new line.');
    const { checker, results } = makeChecker({ readTyped: async () => changed });
    await checker.start(await loadedOf('Teh cat sat.'));
    const session = results[0].session;
    const typo = [...session.decisions().top, ...session.decisions().more].find((d) => d.candidateIds.length === 1)!;
    session.accept(typo.id, 0);
    const applied = userDecisions(session).find((d) => d.status === 'applied')!.candidateId;

    const pause = gate();
    // A long typing pause: the typed text waits until flush(), behind the held check.
    const held = makeChecker({ yieldToBrowser: pause.yieldToBrowser, readTyped: async () => changed, currentSession: () => session }, 60_000);
    void held.checker.recheck(await loadedOf('Teh cat sat.'));
    held.checker.noteApplied([applied]);
    held.checker.typed('typed');
    expect(held.checker.waiting).toBe(true);
    pause.release();
    await held.checker.settled();
    await held.checker.flush();
    expect(held.results.map((r) => r.applyLost)).toEqual([false, true]);
  });

  it('reads the depth when the check finishes', async () => {
    const pause = gate();
    let depth: ReviewDepth = 'light';
    const { checker, results } = makeChecker({ yieldToBrowser: pause.yieldToBrowser, depth: () => depth });
    void checker.start(await loadedOf('Some text.'));
    depth = 'thorough';
    pause.release();
    await checker.settled();
    expect(results[0].session.depth).toBe('thorough');
  });

  it('calls onFailed with the loaded file when the check throws', async () => {
    const cause = new Error('no linter');
    const { checker, results, failures } = makeChecker({ createLinter: () => Promise.reject(cause) });
    const loaded = await loadedOf('Some text.');
    await checker.start(loaded);
    expect(results).toHaveLength(0);
    expect(failures).toEqual([{ cause, loaded }]);
  });

  /** The shared linter, recording the paragraph texts Harper is asked about. */
  function spyLinter() {
    const paragraphTexts: string[] = [];
    const spellingTexts: string[] = [];
    const spy: RulesLinter = {
      lintParagraphs: (paras, language) => {
        paragraphTexts.push(...paras.map((p) => p.text));
        return linter.lintParagraphs(paras, language);
      },
      lintSpelling: (paras, variant) => {
        spellingTexts.push(...paras.map((p) => p.text));
        return linter.lintSpelling(paras, variant);
      },
      addWords: (words) => linter.addWords(words),
      setVariant: (v) => linter.setVariant(v),
      get variant() {
        return linter.variant;
      },
    };
    const clear = () => {
      paragraphTexts.length = 0;
      spellingTexts.length = 0;
    };
    return { spy, paragraphTexts, spellingTexts, clear };
  }

  const THREE = 'Teh first paragraph is here.\n\nThe second paragraph is here.\n\nThe third paragraph is here.';
  const THREE_EDITED = 'Teh first paragraph is here.\n\nThe second paragraph was edited here.\n\nThe third paragraph is here.';

  it('a re-check asks Harper only about the paragraph that changed (#13)', async () => {
    const { spy, paragraphTexts, spellingTexts, clear } = spyLinter();
    const { checker } = makeChecker({ createLinter: async () => spy });
    await checker.start(await loadedOf(THREE));
    clear();
    await checker.recheck(await loadedOf(THREE_EDITED));
    expect(paragraphTexts).toEqual(['The second paragraph was edited here.']);
    expect(new Set(spellingTexts)).toEqual(new Set(['The second paragraph was edited here.']));
  });

  it('after dropLinter the next check asks Harper about every paragraph again', async () => {
    const { spy, paragraphTexts, clear } = spyLinter();
    const { checker } = makeChecker({ createLinter: async () => spy });
    await checker.start(await loadedOf(THREE));
    clear();
    checker.dropLinter();
    await checker.recheck(await loadedOf(THREE));
    expect(paragraphTexts).toEqual(['Teh first paragraph is here.', 'The second paragraph is here.', 'The third paragraph is here.']);
  });
});
