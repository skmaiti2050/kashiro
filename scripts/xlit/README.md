# IndicXlit en→hi ONNX export (spike for #42)

**Decision: GO.** int8 top-1 matches the PyTorch golden output on 19/20 words, int8 total 11.9 MB (budget 40 MB).

## Run it

1. Download `indicxlit-en-indic-v1.0.zip` from the AI4Bharat/IndicXlit `v1.0` release
   (https://github.com/AI4Bharat/IndicXlit/releases/download/v1.0/indicxlit-en-indic-v1.0.zip).
   sha256 `31dabc448c14dfac03015763d35cc4c895d8ee2b831fe23c64a5c5aea4f169ca`, 121 MB.
   Unzip it into its own folder (it holds `corpus-bin/dict.*.txt` and `transformer/indicxlit.pt`).
2. Make a CPU-only Python 3.11 venv outside the repo and install the versions pinned in the header of
   `export_xlit.py` (torch from `https://download.pytorch.org/whl/cpu`).
3. `python -I scripts/xlit/export_xlit.py <unzipped-dir> <output-dir> tests/fixtures/xlit-golden.json`

Everything after the download runs offline. The script writes the golden file, exports both graphs
(`*.fp32.onnx`), quantises them to int8 (`quantize_dynamic`, QInt8 weights), writes `xlit-vocab.json`,
then runs a width-5 beam search over the fp32 and the int8 graphs and prints the parity numbers.

The spike's output folder (not committed) is the session scratch folder `xlit-work/out`:

| File | Bytes | sha256 |
|---|---|---|
| `xlit-encoder.onnx` (int8) | 4,909,215 | `d9ebcdfacf178f59aab497a29ed6a04c5a1e887cf434a2a0a6d8187cb18f3be9` |
| `xlit-decoder.onnx` (int8) | 6,995,537 | `33f1e5b5064e726453366bdd9c7db41598fa7db95fd3b42142ac15ec8f3e1200` |
| `xlit-vocab.json` | 6,350 | `58e10a94a82b1dd26911add9da869a3e2c07ceef27e7952a95094cdec1c12938` |

Re-running the script reproduces these files; later tasks should regenerate them rather than rely on the scratch copy.

## Fidelity

fairseq and the `ai4bharat-transliteration` package do not install on Windows with a supported Python, so the
script loads `indicxlit.pt` with plain torch and re-implements fairseq's `transformer` architecture from the
checkpoint config: 6+6 layers, dim 256, 4 heads, FFN 1024, GELU, pre-norm (`normalize_before`),
`layernorm_embedding`, embeddings scaled by √256, sinusoidal positions starting at 2, separate output projection.
The "golden" file is that PyTorch re-implementation's beam output, without the package's word-frequency
re-ranking. Its outputs are plausible Hindi (`kal → कल`, `ghar → घर`, `bazar → बाजार`), but it has not been
diffed against fairseq itself.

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

1. Source: lower-case the word, one id per character (unknown → 3), **prepend the Hindi tag `__hi__` = id 38**,
   append `</s>` = id 2. `kal` → `[38, <k>, <a>, <l>, 2]`. No padding (one word per call).
2. Decoder starts from **`[2]`** (`</s>`, fairseq's convention; no target-language tag on the decoder side).
3. Each step: set `log_probs` of ids 0, 1, 3 and every `__xx__` tag (784–805) to −∞ (`bannedTargetIds`).
4. Beam width 5. A hypothesis ends when it picks id 2; its final score is the summed log-prob divided by
   its token count including `</s>` (fairseq length penalty 1.0). Stop when 5 hypotheses have ended;
   force `</s>` at 64 output tokens.
5. Output text = the target symbols joined with no separator (drop the leading `2` and the final `</s>`).

## Results (this machine, CPU)

| | top-1 vs golden | identical top-5 | speed |
|---|---|---|---|
| fp32 ONNX | 20/20 | 20/20 | ~22–38 ms/word (Python ORT, full beam) |
| int8 ONNX | 19/20 | 17/20 | ~11–16 ms/word (Python ORT, full beam) |
| int8 ONNX, Node (`onnxruntime-node` 1.20.1) | – | – | 19.5 ms/word (encoder + 8 decoder steps at width 5, 6-letter word) |

The one int8 top-1 miss: `hain` → `हैन` (golden `हैं`, which int8 still ranks in its top 5).
