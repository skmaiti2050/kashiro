/** Sampling settings a model's card recommends; sent with each request instead of the server defaults. */
export interface Sampling {
  temperature: number;
  top_p: number;
  min_p: number;
  repeat_penalty: number;
  presence_penalty: number;
}

/** A model the app recognises by its file's SHA-256 (Settings › Modules › AI rewrites). */
export interface ModelInfo {
  id: string;
  label: string;
  /** The file name it is published under, to help the user find it. */
  fileName: string;
  sha256: string;
  sizeBytes: number;
  /** SPDX identifier. */
  licence: string;
  /** Language codes it can rewrite, e.g. 'en', 'hi'. */
  languages: readonly string[];
  /** False while the bundled llama-server cannot load it; the model is listed but never started. */
  runs: boolean;
  /** Absent means the request keeps today's settings. */
  sampling?: Sampling;
}

/**
 * Qwen3.5-4B, IQ4_NL quantisation (unsloth/Qwen3.5-4B-GGUF), measured in Task 12 on the trust reference
 * documents. Pinned in deps/assets.json ("local-llm"). The app never downloads it: the user picks the file.
 */
export const DEFAULT_MODEL: ModelInfo = {
  id: 'qwen3.5-4b-iq4_nl',
  label: 'Qwen3.5-4B (IQ4_NL)',
  fileName: 'Qwen3.5-4B-IQ4_NL.gguf',
  sha256: 'ff5c3e9740a5aa53f04fdf3b0b8cc75da556bf8948cdb19d61c512d3a43465d9',
  sizeBytes: 2_579_944_608,
  licence: 'Apache-2.0',
  languages: ['en'],
  runs: true,
};

/**
 * ZenteiQ's Dhīr 5B-A1.7B, Q4_K_M, for Hindi rewrites. Sampling is from its model card. `runs` stays false
 * until official llama.cpp loads the `dhirmoe` architecture (#41, spec step 5). Pinned in deps/assets.json
 * ("local-llm-dhir").
 */
export const DHIR_MODEL: ModelInfo = {
  id: 'dhir-5b-a1.7b-q4_k_m',
  label: 'Dhīr 5B-A1.7B (Q4_K_M)',
  fileName: 'Dhir-5B-A1.7B-Q4_K_M.gguf',
  sha256: '6e137eb3d1713419c73c9a4cad1ea6e851f6f9aa9c361c4715492c62cda5e1c9',
  sizeBytes: 3_361_673_024,
  licence: 'Apache-2.0',
  languages: ['en', 'hi'],
  runs: false,
  sampling: { temperature: 0.27, top_p: 0.98, min_p: 0.06, repeat_penalty: 1.025, presence_penalty: 0.25 },
};

export const MODELS: readonly ModelInfo[] = [DEFAULT_MODEL, DHIR_MODEL];

/** The known model with this file hash, or null for any other file ("Unknown model; use at your own risk"). */
export function knownModel(sha256: string): ModelInfo | null {
  const hash = sha256.toLowerCase();
  return MODELS.find((m) => m.sha256 === hash) ?? null;
}

/** Languages the model with this file hash can rewrite; English for an unknown or missing file. */
export function modelLanguages(sha256: string | null): readonly string[] {
  return (sha256 === null ? null : knownModel(sha256))?.languages ?? ['en'];
}
