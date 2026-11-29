/**
 * "Convert to Hindi" and "Accept all conversions" through the controller (#42 Task 8). The IndicXlit model is a
 * stub (transliterateWord is mocked with fixed spellings) and the helper a mock: no Worker, no llama-server.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createLinter, type RulesLinter } from '@/engine/linter';
import { DEFAULT_MODULES } from '@/engine/modules';
import type { XlitModel } from '@/engine/xlit/transliterate';
import { SessionController, type ControllerDeps } from '@/ui/state/sessionController';
import { defaultSettings, type Settings } from '@/ui/state/settings';

/** The model's spellings, best first. */
const SPELLINGS: Record<string, string[]> = {
  kal: ['कल'],
  hum: ['हम'],
  bazaar: ['बाज़ार'],
  gaye: ['गए'],
  the: ['थे'],
  mujhe: ['मुझे'],
  nahi: ['नहीं'],
  milo: ['मिलो'],
};

/** While set, each spelling waits for it: a run can be caught half-way. */
let gate: Promise<void> | null = null;
/** While set, the model fails the next spelling, like a Worker that stopped. */
let modelFailure: Error | null = null;

vi.mock('@/engine/xlit/transliterate', async (original) => ({
  ...(await original<typeof import('@/engine/xlit/transliterate')>()),
  transliterateWord: async (_model: XlitModel, word: string) => {
    if (gate) await gate;
    if (modelFailure) throw modelFailure;
    return (SPELLINGS[word] ?? []).map((text, i) => ({ text, score: -i }));
  },
}));

const convertibleCalls = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/engine/xlit/convertible', async (original) => {
  const real = await original<typeof import('@/engine/xlit/convertible')>();
  return {
    ...real,
    convertibleSentences: (...args: Parameters<typeof real.convertibleSentences>) => {
      convertibleCalls.count++;
      return real.convertibleSentences(...args);
    },
  };
});

let linter: RulesLinter;
beforeAll(async () => {
  linter = await createLinter('American');
});

const HINGLISH = 'kal hum bazaar gaye the. mujhe bazaar nahi milo.';
const FAKE_MODEL = {} as XlitModel;
const MODEL = 'C:/models/helper.gguf';
const AI_ON: Partial<Settings> = {
  modelPath: MODEL,
  modules: { ...DEFAULT_MODULES, aiRewrites: true },
  helperSpeed: { modelPath: MODEL, seconds: 2.5, backend: 'cpu', gpuFallback: false },
  aiHindiSpellings: true,
};

function makeController(settings: Partial<Settings> = {}, over: Partial<ControllerDeps> = {}) {
  const loadXlitModel = vi.fn(async () => FAKE_MODEL);
  const convert = vi.fn(async () => null);
  const startHelper = vi.fn(async () => ({ rewriter: { rewrite: async () => null, convert }, stop: () => {}, backend: 'cpu' as const }));
  const controller = new SessionController({
    files: { open: async () => null, save: async (path) => ({ path, backup: null }) },
    createLinter: async () => linter,
    saveSettings: async () => {},
    loadXlitModel,
    xlitLoadFailedNext: 'convert.modelErrorNext',
    startHelper,
    ...over,
    settings: { ...defaultSettings('en-US'), preset: 'business', ...settings },
  });
  return { controller, loadXlitModel, convert, startHelper };
}

const conversions = (c: SessionController) => c.getState().session!.candidates().filter((x) => x.kind === 'Transliteration');
const announced = (c: SessionController) => c.getState().announcement?.message;

describe('Convert to Hindi', () => {
  it('English-only documents show no conversion action', async () => {
    const { controller, loadXlitModel } = makeController();
    await controller.openText('We met at the market yesterday. It was busy.');
    expect(controller.conversions.available()).toBe(false);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    expect(loadXlitModel).not.toHaveBeenCalled();
    expect(conversions(controller)).toEqual([]);
  });

  it('shows the action when there is a romanised sentence to convert', async () => {
    const { controller } = makeController();
    await controller.openText(HINGLISH);
    expect(controller.conversions.available()).toBe(true);
  });

  it('a run adds pending suggestions, shows progress and announces convert.done', async () => {
    const { controller } = makeController();
    await controller.openText(HINGLISH);
    const progress: Array<unknown> = [];
    controller.subscribe(() => progress.push(controller.getState().conversion));
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    expect(conversions(controller).map((c) => [c.replacements[0], c.source])).toEqual([
      ['कल हम बाज़ार गए थे।', 'xlit'],
      ['मुझे बाज़ार नहीं मिलो।', 'xlit'],
    ]);
    expect(progress).toContainEqual({ done: 1, total: 2 });
    expect(controller.getState().conversion).toBeNull();
    expect(announced(controller)).toEqual({ key: 'convert.done', values: { count: 2 } });
  });

  it('cancel stops the run; what was offered stays', async () => {
    const { controller } = makeController();
    await controller.openText(HINGLISH);
    const unsubscribe = controller.subscribe(() => {
      if (controller.getState().conversion?.done === 1) controller.conversions.cancel();
    });
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    unsubscribe();
    expect(conversions(controller)).toHaveLength(1);
    expect(controller.getState().conversion).toBeNull();
  });

  it('with AI rewrites off the run uses no helper', async () => {
    const { controller, startHelper } = makeController({ modelPath: MODEL });
    await controller.openText(HINGLISH);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    expect(startHelper).not.toHaveBeenCalled();
    expect(conversions(controller)).toHaveLength(2);
  });

  it('with AI rewrites on and a model that runs, the helper picks the spellings', async () => {
    const { controller, convert } = makeController(AI_ON);
    await controller.openText(HINGLISH);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    expect(convert).toHaveBeenCalledTimes(2);
  });

  it('with AI rewrites on but "Use AI to choose Hindi spellings" off, the run uses no helper (Task 9 measurement)', async () => {
    const { controller, convert, startHelper } = makeController({ ...AI_ON, aiHindiSpellings: false });
    await controller.openText(HINGLISH);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    expect(startHelper).not.toHaveBeenCalled();
    expect(convert).not.toHaveBeenCalled();
    expect(conversions(controller)).toHaveLength(2);
  });

  it('a model that fails to load shows the build’s message and offers nothing', async () => {
    const failed = new Error('The Hindi conversion model could not load. Reinstall Kashiro.', { cause: new Error('xlit-decoder.onnx: HTTP 404') });
    const { controller } = makeController({}, { loadXlitModel: async () => Promise.reject(failed), xlitLoadFailedNext: 'convert.modelErrorNextWeb' });
    await controller.openText(HINGLISH);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    expect(controller.getState().error).toEqual({
      key: 'error.explain',
      values: { what: { key: 'convert.modelError' }, cause: 'xlit-decoder.onnx: HTTP 404.', next: { key: 'convert.modelErrorNextWeb' } },
    });
    expect(conversions(controller)).toEqual([]);
  });

  it('a model that stops mid-run shows the model’s message even while the helper is in use', async () => {
    const { controller } = makeController(AI_ON);
    await controller.openText(HINGLISH);
    modelFailure = new Error('The Hindi conversion model stopped');
    try {
      controller.conversions.convertDocument();
      await controller.conversions.settled();
    } finally {
      modelFailure = null;
    }
    expect(controller.getState().error).toEqual({
      key: 'error.explain',
      values: { what: { key: 'convert.modelError' }, cause: 'The Hindi conversion model stopped.', next: { key: 'convert.modelErrorNext' } },
    });
  });

  it('counts the convertible sentences once while nothing changes', async () => {
    const { controller } = makeController();
    await controller.openText(HINGLISH);
    convertibleCalls.count = 0;
    controller.conversions.available();
    controller.conversions.available();
    expect(convertibleCalls.count).toBe(1);
  });
});

describe('Accept all conversions', () => {
  it('applies only the Transliteration suggestions, in one undo step', async () => {
    const { controller } = makeController();
    await controller.openText(`${HINGLISH}\n\nWe was late.`);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    const session = () => controller.getState().session!;
    // The English paragraph's fixes; the Hinglish sentences' spelling flags give way to the conversion.
    const english = session().paragraphs()[1].id;
    const others = session().outcomes().filter((o) => o.status === 'pending' && o.candidate.paraId === english);
    expect(others.length).toBeGreaterThan(0);
    controller.conversions.acceptAll();
    const statusOf = (id: string) => session().outcomes().find((o) => o.candidate.id === id)?.status;
    expect(conversions(controller).map((c) => statusOf(c.id))).toEqual(['applied', 'applied']);
    expect(others.map((o) => statusOf(o.candidate.id))).toEqual(others.map(() => 'pending'));
    expect(session().outputText(session().paragraphs()[0].id)).toBe('कल हम बाज़ार गए थे। मुझे बाज़ार नहीं मिलो।');
  });
});

describe('a re-check', () => {
  const TWO_PARAGRAPHS = 'kal hum bazaar gaye the.\n\nmujhe bazaar nahi milo.';
  /** Types `text` and waits for the re-check after the typing pause. */
  async function type(controller: SessionController, text: string) {
    controller.editText(text);
    await new Promise((resolve) => setTimeout(resolve, 350));
    await controller.settled();
  }

  it('typing in another paragraph keeps the pending conversions', async () => {
    const { controller } = makeController();
    await controller.openText(`${TWO_PARAGRAPHS}\n\nWe met.`);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    await type(controller, `${TWO_PARAGRAPHS}\n\nWe met today.`);
    expect(conversions(controller).map((c) => c.replacements[0])).toEqual(['कल हम बाज़ार गए थे।', 'मुझे बाज़ार नहीं मिलो।']);
  });

  it('typing in a converted paragraph drops that conversion only', async () => {
    const { controller } = makeController();
    await controller.openText(TWO_PARAGRAPHS);
    controller.conversions.convertDocument();
    await controller.conversions.settled();
    await type(controller, 'kal hum bazaar gaye the.\n\nmujhe bazaar nahi milo yaar.');
    expect(conversions(controller).map((c) => c.replacements[0])).toEqual(['कल हम बाज़ार गए थे।']);
  });

  it('typing during a run stops it and says to run it again', async () => {
    const { controller } = makeController();
    await controller.openText(TWO_PARAGRAPHS);
    let open!: () => void;
    gate = new Promise((resolve) => (open = resolve));
    try {
      controller.conversions.convertDocument();
      await type(controller, `${TWO_PARAGRAPHS} Bas.`);
      expect(announced(controller)).toEqual({ key: 'convert.stopped' });
      expect(controller.getState().conversion).toBeNull();
    } finally {
      gate = null;
      open();
    }
    await controller.conversions.settled();
    expect(conversions(controller)).toEqual([]);
  });
});
