import { describe, it, expect } from 'vitest';
import { DEFAULT_MODULES } from '@/engine/modules';
import { CheckSession } from '@/engine/session';
import { SIMPLE_FIXES_ID } from '@/engine/decisions';
import { createLinter } from '@/engine/linter';
import { createTranslator } from '@/ui/i18n/translator';
import type { UiLocale } from '@/ui/i18n/catalogues';
import { DEFAULT_READING } from '@/ui/state/readingSettings';
import { DEFAULT_MODEL, DHIR_MODEL } from '@/engine/llm/models';
import { aiHindiSpellingsOn, defaultSettings, markDeliberateFallback, modulesFor, variantForLocale, withSavedSettings, type Settings } from '@/ui/state/settings';

describe('variantForLocale', () => {
  it.each([
    ['en-US', 'American'],
    ['en-GB', 'British'],
    ['en-AU', 'Australian'],
    ['en-CA', 'Canadian'],
    ['en-IN', 'Indian'],
    ['hi-IN', 'Indian'],
    ['en', 'American'],
    ['fr-FR', 'American'],
  ])('%s → %s', (locale, variant) => {
    expect(variantForLocale(locale)).toBe(variant);
  });
});

describe('defaultSettings', () => {
  it('saves a tracked new copy by default, with an empty dictionary', () => {
    expect(defaultSettings('en-GB')).toEqual({
      preset: 'business',
      fallbackVariant: 'British',
      fallbackVariantChosen: false,
      saveMode: 'tracked',
      overwrite: false,
      dictionary: [],
      tierOverrides: {},
      modelPath: null,
      modelSha256: null,
      helperSpeed: null,
      depthByPreset: {},
      termMinRepeats: 3,
      ignoredRules: [],
      modules: DEFAULT_MODULES,
      modulesByPreset: {},
      reading: DEFAULT_READING,
      uiLanguage: 'system',
      keepPastedText: false,
      sessionRetentionDays: 30,
      keepRecoveryCopy: true,
      aiHindiSpellings: null,
    });
  });

  it('"Use AI to choose Hindi spellings" follows the model (on for Dhīr only) unless saved as true or false', () => {
    const defaults = defaultSettings('en-IN');
    const dhir = { modelPath: 'C:/m/dhir.gguf', modelSha256: DHIR_MODEL.sha256 };
    const qwen = { modelPath: 'C:/m/qwen.gguf', modelSha256: DEFAULT_MODEL.sha256 };
    expect(aiHindiSpellingsOn(withSavedSettings(defaults, dhir))).toBe(true);
    expect(aiHindiSpellingsOn(withSavedSettings(defaults, qwen))).toBe(false);
    expect(aiHindiSpellingsOn(withSavedSettings(defaults, { modelPath: 'C:/m/other.gguf', modelSha256: 'a'.repeat(64) }))).toBe(false);
    expect(aiHindiSpellingsOn(withSavedSettings(defaults, {}))).toBe(false);
    expect(aiHindiSpellingsOn(withSavedSettings(defaults, { ...dhir, aiHindiSpellings: false }))).toBe(false);
    expect(aiHindiSpellingsOn(withSavedSettings(defaults, { ...qwen, aiHindiSpellings: true }))).toBe(true);
    expect(withSavedSettings(defaults, { aiHindiSpellings: 'no' as never }).aiHindiSpellings).toBeNull();
  });

  it('keepRecoveryCopy defaults to true and reads a saved false', () => {
    const defaults = defaultSettings('en-IN');
    expect(defaults.keepRecoveryCopy).toBe(true);
    expect(withSavedSettings(defaults, {}).keepRecoveryCopy).toBe(true);
    expect(withSavedSettings(defaults, { keepRecoveryCopy: false }).keepRecoveryCopy).toBe(false);
    expect(withSavedSettings(defaults, { keepRecoveryCopy: 'no' as never }).keepRecoveryCopy).toBe(true);
  });

  it('saved reviews: retention is a whole number of days, 0 or more; anything else means the 30-day default', () => {
    const defaults = defaultSettings('en-IN');
    expect(withSavedSettings(defaults, { sessionRetentionDays: 0 }).sessionRetentionDays).toBe(0);
    expect(withSavedSettings(defaults, { sessionRetentionDays: 90 }).sessionRetentionDays).toBe(90);
    expect(withSavedSettings(defaults, { sessionRetentionDays: 3650 }).sessionRetentionDays).toBe(3650);
    expect(withSavedSettings(defaults, { sessionRetentionDays: 1e9 }).sessionRetentionDays).toBe(3650); // ten years at most
    for (const bad of [-1, 2.5, '7', null]) {
      expect(withSavedSettings(defaults, { sessionRetentionDays: bad as never }).sessionRetentionDays).toBe(30);
    }
  });

  it('a saved app language survives; a damaged one means "same as Windows"', () => {
    const defaults = defaultSettings('en-IN');
    expect(withSavedSettings(defaults, { uiLanguage: 'hi' }).uiLanguage).toBe('hi');
    expect(withSavedSettings(defaults, { uiLanguage: 'xx' as never }).uiLanguage).toBe('system');
  });
});

describe('the fallback variant follows Windows until the user picks one (Task U3 item 6)', () => {
  it('a fallback saved only because other settings were saved gives way to the Windows region', () => {
    expect(withSavedSettings(defaultSettings('en-IN'), { fallbackVariant: 'American' }).fallbackVariant).toBe('Indian');
  });

  // Task U3 fix 1: before U3 the app saved the display language's variant unasked, so a different one was picked.
  it('a settings file from before U3 keeps a fallback that differs from the display language’s', () => {
    const load = (saved: Partial<Settings>) => withSavedSettings(defaultSettings('en-IN'), markDeliberateFallback(saved, 'en-US')).fallbackVariant;
    expect(load({ fallbackVariant: 'British' })).toBe('British');
    expect(load({ fallbackVariant: 'American' })).toBe('Indian'); // en-US's own: saved unasked
    // Saved after U3 and not picked: the Windows region still wins.
    expect(load({ fallbackVariant: 'British', fallbackVariantChosen: false })).toBe('Indian');
    expect(markDeliberateFallback(undefined, 'en-US')).toBeUndefined();
  });

  it('a fallback the user picked in Settings is kept', () => {
    const settings = withSavedSettings(defaultSettings('en-IN'), { fallbackVariant: 'British', fallbackVariantChosen: true });
    expect(settings.fallbackVariant).toBe('British');
  });

  it('the app and the CLI map a locale to a variant with the same function', async () => {
    const engine = await import('@/engine/localeVariant');
    for (const locale of ['en-IN', 'hi-IN', 'bn-IN', 'en-GB', 'en-US', 'en']) {
      expect(engine.variantForLocale(locale)).toBe(variantForLocale(locale));
    }
    expect(engine.variantForLocale).toBe(variantForLocale);
  });
});

describe('withSavedSettings', () => {
  const defaults = defaultSettings('en-IN');

  it('nothing saved: the defaults', () => {
    expect(withSavedSettings(defaults, undefined)).toEqual(defaults);
  });

  it('keeps a valid model file and its hash; drops a damaged path or hash, and a network (UNC) path', () => {
    const sha = 'ff5c3e9740a5aa53f04fdf3b0b8cc75da556bf8948cdb19d61c512d3a43465d9';
    const resolved = (saved: unknown) => {
      const s = withSavedSettings(defaults, saved as Partial<Settings>);
      return { modelPath: s.modelPath, modelSha256: s.modelSha256 };
    };
    expect(resolved({ modelPath: 'C:\\models\\q.gguf', modelSha256: sha })).toEqual({ modelPath: 'C:\\models\\q.gguf', modelSha256: sha });
    expect(resolved({ modelPath: 'C:\\models\\q.gguf', modelSha256: sha.toUpperCase() })).toEqual({ modelPath: 'C:\\models\\q.gguf', modelSha256: sha });
    expect(resolved({ modelPath: 42, modelSha256: 'abc' })).toEqual({ modelPath: null, modelSha256: null });
    expect(resolved({ modelPath: '\\\\attacker\\share\\q.gguf', modelSha256: sha })).toEqual({ modelPath: null, modelSha256: null });
    expect(resolved({ modelPath: '//attacker/share/q.gguf', modelSha256: sha })).toEqual({ modelPath: null, modelSha256: null });
    expect(resolved({ modelPath: null, modelSha256: sha })).toEqual({ modelPath: null, modelSha256: null });
  });

  it('keeps a measured helper speed; drops a damaged one', () => {
    const speed = { modelPath: 'C:\\models\\q.gguf', seconds: 6.6, backend: 'cpu', gpuFallback: true };
    expect(withSavedSettings(defaults, { helperSpeed: speed } as Partial<Settings>).helperSpeed).toEqual(speed);
    for (const bad of [{ ...speed, seconds: -1 }, { ...speed, seconds: '7' }, { ...speed, backend: 'cuda' }, { ...speed, gpuFallback: 1 }, { ...speed, modelPath: null }, 'fast', null]) {
      expect(withSavedSettings(defaults, { helperSpeed: bad } as unknown as Partial<Settings>).helperSpeed).toBeNull();
    }
  });

  it('a saved "auto-apply these too" kind now joins the simple fixes; any other override is dropped (Task F4)', () => {
    // Saved before Task F4, or edited by hand: "Grammar" was ticked in Settings; the rest the Settings panel never wrote.
    const saved = { tierOverrides: { Grammar: 'safe', WordChoice: 'review', Spelling: 'hidden', Variant: 'safe', Invisible: 'review', Rewrite: 'safe' } };
    expect(withSavedSettings(defaults, saved as unknown as Partial<Settings>).tierOverrides).toEqual({ Grammar: 'safe' });
    for (const damaged of [null, 'safe', ['Grammar'], 7]) {
      expect(withSavedSettings(defaults, { tierOverrides: damaged } as unknown as Partial<Settings>).tierOverrides).toEqual({});
    }
  });

  it('a saved kind lists its fixes on the simple-fixes card unticked, and Settings says so (owner decision 2026-10-25, Task F5)', async () => {
    // Saved before Task F4 as "auto-apply", or in F4 as "pre-ticked": the stored shape is the same, the meaning is now "listed, unticked".
    const { tierOverrides } = withSavedSettings(defaults, { tierOverrides: { Agreement: 'safe' } });
    const linter = await createLinter('American');
    const s = await CheckSession.start(
      [{ id: 0, text: 'He go there.' }],
      { preset: 'business', variant: 'American', fallbackVariant: 'American', language: 'plaintext', dictionary: [], tierOverrides },
      { linter },
    );
    const card = s.decisions().top.find((d) => d.id === SIMPLE_FIXES_ID)!;
    expect(card.candidateIds).toHaveLength(1);
    expect(card.startUnticked).toEqual(card.candidateIds);
    for (const [language, unticked] of [['en', 'unticked'], ['hi', 'बिना निशान'], ['bn', 'টিক ছাড়া']]) {
      expect(createTranslator(language as UiLocale, []).t('settings.autoApplyHint')).toContain(unticked);
    }
  });

  it('settings saved before modules existed get the default modules', () => {
    const saved: Partial<Settings> = { preset: 'blog', dictionary: ['Sujit'] };
    expect(withSavedSettings(defaults, saved)).toEqual({ ...defaults, preset: 'blog', dictionary: ['Sujit'] });
  });

  it('saved switches are kept; a module added later gets its default; unknown keys are dropped', () => {
    const saved = {
      modules: { termsCard: false, factLock: false },
      modulesByPreset: { academic: { namesCard: false } },
    } as unknown as Partial<Settings>;
    const settings = withSavedSettings(defaults, saved);
    expect(settings.modules).toEqual({ ...DEFAULT_MODULES, termsCard: false });
    expect(settings.modulesByPreset).toEqual({ academic: { ...DEFAULT_MODULES, namesCard: false } });
  });
});

describe('withSavedSettings: a damaged settings file still loads', () => {
  const defaults = defaultSettings('en-IN');

  it.each([
    ['a null goal entry', { modulesByPreset: { academic: null } }],
    ['a goal entry that is not an object', { modulesByPreset: { academic: 'off', blog: 3 } }],
    ['modulesByPreset that is not an object', { modulesByPreset: 'academic' }],
    ['modulesByPreset that is an array', { modulesByPreset: [{ namesCard: false }] }],
    ['null modules', { modules: null }],
  ])('%s: the defaults for it', (_case, saved) => {
    const settings = withSavedSettings(defaults, saved as unknown as Partial<Settings>);
    expect(settings.modules).toEqual(DEFAULT_MODULES);
    expect(Object.values(settings.modulesByPreset).every((m) => JSON.stringify(m) === JSON.stringify(DEFAULT_MODULES))).toBe(true);
    expect(Object.keys(settings.modulesByPreset).every((k) => k === 'academic' || k === 'blog')).toBe(true);
  });
});

describe('modulesFor', () => {
  const base = defaultSettings('en-US');

  it('a goal without its own switches uses the shared ones', () => {
    const settings: Settings = { ...base, preset: 'blog', modules: { ...DEFAULT_MODULES, termsCard: false } };
    expect(modulesFor(settings)).toEqual({ ...DEFAULT_MODULES, termsCard: false });
  });

  it('a goal with its own switches ("Use different modules for this goal") uses them', () => {
    const settings: Settings = {
      ...base,
      preset: 'academic',
      modules: { ...DEFAULT_MODULES, termsCard: false },
      modulesByPreset: { academic: { ...DEFAULT_MODULES, namesCard: false } },
    };
    expect(modulesFor(settings)).toEqual({ ...DEFAULT_MODULES, namesCard: false });
    expect(modulesFor(settings, 'blog')).toEqual({ ...DEFAULT_MODULES, termsCard: false });
  });

  it('AI rewrites stay off until a model is downloaded, whatever the switch says', () => {
    const on: Settings = { ...base, modules: { ...DEFAULT_MODULES, aiRewrites: true } };
    expect(modulesFor(on).aiRewrites).toBe(false);
    expect(modulesFor({ ...on, modelPath: 'models/helper.gguf' }).aiRewrites).toBe(true);
  });
});
