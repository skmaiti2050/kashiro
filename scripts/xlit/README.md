# IndicXlit en→hi ONNX export (spike for #42)

**Decision: GO.** With beam width 10, the int8 graphs match the top-1 of an independent CTranslate2 reference on 19/20 words, and fp32 matches 20/20. The int8 total is 11.9 MB (budget 40 MB).

## Run it

1. Download `indicxlit-en-indic-v1.0.zip` from the AI4Bharat/IndicXlit `v1.0` release
   (https://github.com/AI4Bharat/IndicXlit/releases/download/v1.0/indicxlit-en-indic-v1.0.zip).
   sha256 `31dabc448c14dfac03015763d35cc4c895d8ee2b831fe23c64a5c5aea4f169ca`, 121 MB.
   Unzip it into its own folder (it holds `corpus-bin/dict.*.txt` and `transformer/indicxlit.pt`).
2. Make a CPU-only Python 3.11 venv outside the repo and install the versions pinned in the header of
   `export_xlit.py` (torch from `https://download.pytorch.org/whl/cpu`).
3. Golden file (only when it needs regenerating): download `config.json`, `model.bin`, `source_vocabulary.json` and
   `target_vocabulary.json` from huggingface.co/Singla0009/all-indic-transliteration, folder `indicxlit_ct2_fp32`
   (MIT; `model.bin` sha256 `22b088a2dc8c1566204eb72f49db2d7e4db8d4444af290945b96927d023525aa`), then
   `pip install ctranslate2==4.5.0` and
   `python -I scripts/xlit/ct2_golden.py <ct2-dir> <patched-copy-dir> tests/fixtures/xlit-golden.json`.
4. `python -I scripts/xlit/export_xlit.py <unzipped-dir> <output-dir> tests/fixtures/xlit-golden.json`

Everything after the downloads runs offline. `export_xlit.py` reads the golden file, exports both graphs
(`*.fp32.onnx`), quantises them to int8 (`quantize_dynamic`, QInt8 weights), writes `xlit-vocab.json`,
then runs a width-10 beam search over the fp32 and the int8 graphs and prints the parity numbers.

The spike's output folder (not committed) is the session scratch folder `xlit-work/out`:

| File | Bytes | sha256 |
|---|---|---|
| `xlit-encoder.onnx` (int8) | 4,909,215 | `d9ebcdfacf178f59aab497a29ed6a04c5a1e887cf434a2a0a6d8187cb18f3be9` |
| `xlit-decoder.onnx` (int8) | 6,995,537 | `33f1e5b5064e726453366bdd9c7db41598fa7db95fd3b42142ac15ec8f3e1200` |
| `xlit-vocab.json` | 6,350 | `58e10a94a82b1dd26911add9da869a3e2c07ceef27e7952a95094cdec1c12938` |

Re-running the script reproduces these files; later tasks should regenerate them rather than rely on the scratch copy.

## Fidelity

fairseq and the `ai4bharat-transliteration` package do not install on Windows with a supported Python, so
`export_xlit.py` loads `indicxlit.pt` with plain torch and re-implements fairseq's `transformer` architecture from
the checkpoint config: 6+6 layers, dim 256, 4 heads, FFN 1024, GELU, pre-norm (`normalize_before`),
`layernorm_embedding`, embeddings scaled by √256, sinusoidal positions starting at 2, separate output projection.

**`tests/fixtures/xlit-golden.json` does not come from this code.** It comes from an independent reference: the
CTranslate2 conversion of the same v1.0 weights, decoded with CTranslate2's own `translate_batch` beam search at
width 10, returning 5 hypotheses. The package's word-frequency re-ranking is not applied.
The published CT2 `source_vocabulary.json` labels both id 31 and id 38 `__hi__`, and CTranslate2 picks id 31, which
gives junk (`ladka → आलदका`). `ct2_golden.py` therefore runs on a copy with id 31 relabelled `madeupword0001`, which
is what fairseq's dictionary has there.

## Graphs (opset 17)

| Graph | Inputs | Output |
|---|---|---|
| encoder | `src_tokens` int64 `[1, src_len]` | `encoder_out` float32 `[1, src_len, 256]` |
| decoder (one step) | `encoder_out` float32 `[beam, src_len, 256]`, `prev_tokens` int64 `[beam, tgt_len]` | `log_probs` float32 `[beam, 806]` (next token) |

The decoder has no key/value cache: each step feeds the whole prefix. Repeat `encoder_out` once per live beam.

## How decoding starts (for the TypeScript beam search)

Vocabularies are fairseq `Dictionary` layouts: ids 0–3 are `<s>`, `<pad>`, `</s>`, `<unk>`, then the lines of
`dict.en.txt` (source, 28 letters) or `dict.hi.txt` (target, 780 symbols, shared by all Indic languages), then one
`__xx__` tag per language in `lang_list.txt` order (`en as bn brx gom gu hi …`). `xlit-vocab.json` holds both lists.

1. Source: lower-case the word, one id per character (unknown → 3), **prepend the Hindi tag `__hi__` = id 38**
   (32 + the position of `hi` in `lang_list.txt`, which is not in the zip; the script asserts it),
   append `</s>` = id 2. `kal` → `[38, <k>, <a>, <l>, 2]`. No padding (one word per call).
2. Decoder starts from **`[2]`** (`</s>`, fairseq's convention; no target-language tag on the decoder side).
3. Each step: set `log_probs` of ids 0, 1, 3 and every `__xx__` tag (784–805) to −∞ (`bannedTargetIds`).
4. **Beam width 10**, returning the best 5 (width 5 gives `accha → अच्छ` and `ki → कीआई` in both fairseq-style
   search and CTranslate2). Each step: take each live beam's top 2×10 tokens, sort all candidates by summed
   log-prob, keep the first 2×10. Walk them in rank order: a `</s>` candidate **ends a hypothesis only when its
   rank is below 10** (fairseq's rule; a lower-ranked `</s>` is dropped). The first 10 non-`</s>` candidates
   become the next beams. A finished score is the summed log-prob divided by its token count, including `</s>`
   (fairseq length penalty 1.0). Stop when 10 hypotheses have ended or no beams are left; force `</s>` at 64 output tokens.
5. Output text = the target symbols joined with no separator (drop the leading `2` and the final `</s>`).

## Results (this machine, CPU, against the CT2 golden file)

| Width | CT2 top-1 for accha / ki | ONNX int8 top-1 vs CT2 at the same width | Python ORT ms/word (int8) |
|---|---|---|---|
| 5 | अच्छ / कीआई (junk) | 19/20 | 11.1 |
| **10** | अच्छा / की | **19/20** | 16.3 |
| 12 | अच्छा / की | 19/20 | 18.0 |
| 16 | अच्छा / की | 19/20 | 21.5 |

At width 10: fp32 ONNX top-1 20/20 (identical top-5 lists 17/20); int8 top-1 19/20 (identical top-5 12/20).
The lower-ranked hypotheses differ between fp32 and CT2 only in near-ties.
Node (`onnxruntime-node` 1.20.1, int8): 24.8 ms/word for the encoder plus 8 decoder steps at width 10 on a 6-letter
word. This is an estimate of a full beam search, not a measurement of one.

The one int8 top-1 miss: `hain` → `हैन` (golden `हैं`, which int8 ranks #2).
