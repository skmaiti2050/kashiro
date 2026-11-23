import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL, DHIR_MODEL, MODELS, knownModel, modelLanguages } from '@/engine/llm/models';
import { ASSETS } from '../../../scripts/deps/assets';

const QWEN_SHA = 'ff5c3e9740a5aa53f04fdf3b0b8cc75da556bf8948cdb19d61c512d3a43465d9';
const DHIR_SHA = '6e137eb3d1713419c73c9a4cad1ea6e851f6f9aa9c361c4715492c62cda5e1c9';

describe('models', () => {
  it('the default is Qwen3.5-4B IQ4_NL, Apache-2.0, English, with the hash and size measured locally', () => {
    expect(DEFAULT_MODEL).toEqual({
      id: 'qwen3.5-4b-iq4_nl',
      label: 'Qwen3.5-4B (IQ4_NL)',
      fileName: 'Qwen3.5-4B-IQ4_NL.gguf',
      sha256: QWEN_SHA,
      sizeBytes: 2_579_944_608,
      licence: 'Apache-2.0',
      languages: ['en'],
      runs: true,
    });
    expect('sampling' in DEFAULT_MODEL).toBe(false);
  });

  it('Dhīr is listed for English and Hindi with its model-card sampling, but does not run yet', () => {
    expect(DHIR_MODEL).toEqual({
      id: 'dhir-5b-a1.7b-q4_k_m',
      label: 'Dhīr 5B-A1.7B (Q4_K_M)',
      fileName: 'Dhir-5B-A1.7B-Q4_K_M.gguf',
      sha256: DHIR_SHA,
      sizeBytes: 3_361_673_024,
      licence: 'Apache-2.0',
      languages: ['en', 'hi'],
      runs: false,
      sampling: { temperature: 0.27, top_p: 0.98, min_p: 0.06, repeat_penalty: 1.025, presence_penalty: 0.25 },
    });
    expect(MODELS).toEqual([DEFAULT_MODEL, DHIR_MODEL]);
  });

  it('matches the models pinned in deps/assets.json', () => {
    const pinned = ASSETS.find((a) => a.id === 'local-llm')!;
    expect(pinned.sha256).toBe(DEFAULT_MODEL.sha256);
    expect(pinned.licence).toBe(DEFAULT_MODEL.licence);
    const pinnedDhir = ASSETS.find((a) => a.id === 'local-llm-dhir')!;
    expect(pinnedDhir.sha256).toBe(DHIR_MODEL.sha256);
    expect(pinnedDhir.licence).toBe(DHIR_MODEL.licence);
  });

  it('names a known model by its hash, in either case, and nothing else', () => {
    expect(knownModel(QWEN_SHA)).toBe(DEFAULT_MODEL);
    expect(knownModel(QWEN_SHA.toUpperCase())).toBe(DEFAULT_MODEL);
    expect(knownModel(DHIR_SHA)).toBe(DHIR_MODEL);
    expect(knownModel('0'.repeat(64))).toBeNull();
  });

  it('reports the languages of a known model, and English for an unknown or missing file', () => {
    expect(modelLanguages(QWEN_SHA)).toEqual(['en']);
    expect(modelLanguages(DHIR_SHA)).toEqual(['en', 'hi']);
    expect(modelLanguages('0'.repeat(64))).toEqual(['en']);
    expect(modelLanguages(null)).toEqual(['en']);
  });
});
