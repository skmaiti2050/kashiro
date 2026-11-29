"""IndicXlit en->hi spike: ONNX export, int8 quantisation, parity check against the CT2 golden file (#42).

Pinned versions (the ones this spike ran with):
  Python       3.11.9 (CPU only)
  torch        2.5.1+cpu   (https://download.pytorch.org/whl/cpu)
  onnx         1.17.0
  onnxruntime  1.20.1
  numpy        2.1.3
  onnxscript   0.1.0 (pulled in by torch.onnx; not imported directly)
  fairseq / ai4bharat-transliteration: NOT used. Neither installs on Windows with a
  current Python, so the checkpoint is loaded with plain torch and the fairseq
  "transformer" architecture is re-implemented below. The golden file comes from an
  independent reference (ct2_golden.py, CTranslate2); see README "Fidelity".

Model: indicxlit-en-indic-v1.0.zip from the AI4Bharat/IndicXlit v1.0 release.

Usage (offline once the zip is unpacked):
  python -I export_xlit.py <unzipped-model-dir> <output-dir> <golden-json-path>
  (run ct2_golden.py first; this script only reads the golden file)
"""

import json
import math
import os
import sys
import time

import numpy as np
import onnxruntime as ort
import torch
import torch.nn.functional as F
from onnxruntime.quantization import QuantType, quantize_dynamic

GOLDEN_WORDS = [
    "bazaar", "bazar", "kal", "hum", "gaye", "the", "ki", "hai", "hain", "nahin",
    "accha", "ghar", "pani", "kitaab", "ladka", "ladki", "samajh", "zaroor", "bahut", "dhanyavaad",
]
RESULTS = 5
# Width 5 loses answers a wider search finds (accha -> अच्छ, ki -> कीआई); 10 is the smallest width that fixes them.
BEAM_WIDTH = 10
SOURCE_HINDI_TAG_ID = 38  # __hi__ in the fairseq source dictionary (32 + its place in LANGUAGES)
MAX_OUTPUT_TOKENS = 64
# Order of IndicXlit's lang_list.txt; fairseq appends one "__xx__" token per entry, in this order.
LANGUAGES = "en as bn brx gom gu hi kn ks mai ml mni mr ne or pa sa sd si ta te ur".split()
SPECIALS = ["<s>", "<pad>", "</s>", "<unk>"]  # fairseq Dictionary ids 0..3
BOS, PAD, EOS, UNK = 0, 1, 2, 3
DIM, HEADS, LAYERS = 256, 4, 6


def load_dictionary(path):
    symbols = list(SPECIALS)
    with open(path, encoding="utf-8") as f:
        for line in f:
            symbols.append(line.rstrip("\n").rsplit(" ", 1)[0])
    symbols += [f"__{lang}__" for lang in LANGUAGES]
    return symbols


def sinusoidal_positions(length):
    # fairseq SinusoidalPositionalEmbedding: positions start at padding_idx + 1 = 2.
    half = DIM // 2
    freq = torch.exp(torch.arange(half, dtype=torch.float32) * -(math.log(10000.0) / (half - 1)))
    positions = torch.arange(length, dtype=torch.float32) + PAD + 1
    angles = positions[:, None] * freq[None, :]
    return torch.cat([torch.sin(angles), torch.cos(angles)], dim=1)


def layer_norm(x, w, prefix):
    return F.layer_norm(x, (DIM,), w[prefix + ".weight"], w[prefix + ".bias"], 1e-5)


def linear(x, w, prefix):
    return F.linear(x, w[prefix + ".weight"], w[prefix + ".bias"])


def attention(query, key_value, w, prefix, causal):
    batch, q_len, _ = query.shape
    kv_len = key_value.shape[1]
    head_dim = DIM // HEADS

    def split(t, length):
        return t.view(batch, length, HEADS, head_dim).transpose(1, 2)

    q = split(linear(query, w, prefix + ".q_proj") * head_dim ** -0.5, q_len)
    k = split(linear(key_value, w, prefix + ".k_proj"), kv_len)
    v = split(linear(key_value, w, prefix + ".v_proj"), kv_len)
    scores = q @ k.transpose(-1, -2)
    if causal:
        mask = torch.triu(torch.ones(q_len, kv_len, dtype=torch.bool), diagonal=1)
        scores = scores.masked_fill(mask, float("-inf"))
    out = (scores.softmax(-1) @ v).transpose(1, 2).reshape(batch, q_len, DIM)
    return linear(out, w, prefix + ".out_proj")


def feed_forward(x, w, prefix):
    return linear(F.gelu(linear(x, w, prefix + ".fc1")), w, prefix + ".fc2")


class WeightsModule(torch.nn.Module):
    """Holds one half of the checkpoint as buffers, so the ONNX export stores them as
    initializers (plain dict entries become Constant nodes, which quantize_dynamic skips)."""

    def __init__(self, weights, half):
        super().__init__()
        self.names = {}
        for key, value in weights.items():
            if key.startswith(half + ".") and value.dim() > 0 and value.numel() > 1:
                buffer_name = key[len(half) + 1:].replace(".", "_")
                self.register_buffer(buffer_name, value.clone())
                self.names[key[len(half) + 1:]] = buffer_name

    @property
    def w(self):
        return {key: getattr(self, buffer_name) for key, buffer_name in self.names.items()}


class Encoder(WeightsModule):
    """src_tokens [1, S] int64 -> encoder_out [1, S, 256]. Pre-norm fairseq transformer."""

    def __init__(self, weights):
        super().__init__(weights, "encoder")

    def forward(self, src_tokens):
        w = self.w
        x = w["embed_tokens.weight"][src_tokens] * math.sqrt(DIM)
        x = x + sinusoidal_positions(src_tokens.shape[1])[None]
        x = layer_norm(x, w, "layernorm_embedding")
        for i in range(LAYERS):
            p = f"layers.{i}"
            h = layer_norm(x, w, p + ".self_attn_layer_norm")
            x = x + attention(h, h, w, p + ".self_attn", False)
            x = x + feed_forward(layer_norm(x, w, p + ".final_layer_norm"), w, p)
        return layer_norm(x, w, "layer_norm")


class DecoderStep(WeightsModule):
    """encoder_out [B, S, 256] + prev_tokens [B, L] -> log_probs [B, 806] for the next token.

    No key/value cache: words are short, so re-running the whole prefix is simpler.
    """

    def __init__(self, weights):
        super().__init__(weights, "decoder")

    def forward(self, encoder_out, prev_tokens):
        w = self.w
        x = w["embed_tokens.weight"][prev_tokens] * math.sqrt(DIM)
        x = x + sinusoidal_positions(prev_tokens.shape[1])[None]
        x = layer_norm(x, w, "layernorm_embedding")
        for i in range(LAYERS):
            p = f"layers.{i}"
            h = layer_norm(x, w, p + ".self_attn_layer_norm")
            x = x + attention(h, h, w, p + ".self_attn", True)
            h = layer_norm(x, w, p + ".encoder_attn_layer_norm")
            x = x + attention(h, encoder_out, w, p + ".encoder_attn", False)
            x = x + feed_forward(layer_norm(x, w, p + ".final_layer_norm"), w, p)
        x = layer_norm(x[:, -1, :], w, "layer_norm")
        return F.log_softmax(F.linear(x, w["output_projection.weight"]), dim=-1)


def source_ids(word, src_symbols):
    # IndicXlit: lower-case, one token per character, target tag first, eos last.
    ids = [src_symbols.index("__hi__")]
    ids += [src_symbols.index(c) if c in src_symbols else UNK for c in word.lower()]
    return ids + [EOS]


def beam_search(encode, decode_step, src, banned, width):
    """fairseq-style beam search: start from [eos], score = sum(log p) / length (incl. eos).

    Returns the best RESULTS hypotheses; `width` may be larger than RESULTS.
    """
    encoder_out = encode(src)
    beams = [([EOS], 0.0)]
    finished = []
    for step in range(MAX_OUTPUT_TOKENS):
        prefixes = np.array([b[0] for b in beams], dtype=np.int64)
        enc = np.repeat(encoder_out, len(beams), axis=0)
        log_probs = decode_step(enc, prefixes)
        log_probs[:, banned] = -np.inf
        if step == MAX_OUTPUT_TOKENS - 1:
            keep = log_probs[:, EOS].copy()
            log_probs[:] = -np.inf
            log_probs[:, EOS] = keep
        candidates = []
        for b, (tokens, score) in enumerate(beams):
            top = np.argsort(-log_probs[b])[: 2 * width]
            candidates += [(score + float(log_probs[b, t]), tokens, int(t)) for t in top]
        candidates.sort(key=lambda c: -c[0])
        beams = []
        for rank, (score, tokens, t) in enumerate(candidates[: 2 * width]):
            if t != EOS:
                if len(beams) < width:
                    beams.append((tokens + [t], score))
            # fairseq only finishes an </s> candidate ranked inside the top `width`.
            elif rank < width and len(finished) < width:
                # tokens = [start </s>, chars...], so len(tokens) counts the chars plus the final </s>.
                finished.append((score / len(tokens), tokens[1:]))
        if len(finished) >= width or not beams:
            break
    finished.sort(key=lambda f: -f[0])
    return finished[:RESULTS]


def to_text(tokens, tgt_symbols):
    return "".join(tgt_symbols[t] for t in tokens)


def banned_target_ids(tgt_symbols):
    return [BOS, PAD, UNK] + [i for i, s in enumerate(tgt_symbols) if s.startswith("__") and s.endswith("__")]


def transliterate_all(encode, decode_step, src_symbols, tgt_symbols):
    banned = banned_target_ids(tgt_symbols)
    results = {}
    for word in GOLDEN_WORDS:
        src = np.array([source_ids(word, src_symbols)], dtype=np.int64)
        results[word] = [to_text(t, tgt_symbols) for _, t in beam_search(encode, decode_step, src, banned, BEAM_WIDTH)]
    return results


def export(encoder, decoder, out_dir):
    src = torch.tensor([[EOS, 4, 5, 6, EOS]], dtype=torch.int64)  # any ids: only shapes matter for tracing
    enc_out = encoder(src)
    prev = torch.tensor([[EOS, 10, 11]] * 2, dtype=torch.int64)
    enc_path = os.path.join(out_dir, "xlit-encoder.fp32.onnx")
    dec_path = os.path.join(out_dir, "xlit-decoder.fp32.onnx")
    torch.onnx.export(encoder, (src,), enc_path, input_names=["src_tokens"], output_names=["encoder_out"],
                      dynamic_axes={"src_tokens": {1: "src_len"}, "encoder_out": {1: "src_len"}}, opset_version=17)
    torch.onnx.export(decoder, (enc_out.repeat(2, 1, 1), prev), dec_path,
                      input_names=["encoder_out", "prev_tokens"], output_names=["log_probs"],
                      dynamic_axes={"encoder_out": {0: "beam", 1: "src_len"}, "prev_tokens": {0: "beam", 1: "tgt_len"},
                                    "log_probs": {0: "beam"}}, opset_version=17)
    for name in ("encoder", "decoder"):
        quantize_dynamic(os.path.join(out_dir, f"xlit-{name}.fp32.onnx"), os.path.join(out_dir, f"xlit-{name}.onnx"),
                         weight_type=QuantType.QInt8)


def onnx_runners(out_dir, suffix):
    enc = ort.InferenceSession(os.path.join(out_dir, f"xlit-encoder{suffix}.onnx"), providers=["CPUExecutionProvider"])
    dec = ort.InferenceSession(os.path.join(out_dir, f"xlit-decoder{suffix}.onnx"), providers=["CPUExecutionProvider"])
    return (lambda s: enc.run(None, {"src_tokens": s})[0],
            lambda e, p: dec.run(None, {"encoder_out": e, "prev_tokens": p})[0])


def main(model_dir, out_dir, golden_path):
    os.makedirs(out_dir, exist_ok=True)
    checkpoint = torch.load(os.path.join(model_dir, "transformer", "indicxlit.pt"), map_location="cpu", weights_only=False)
    weights = checkpoint["model"]
    src_symbols = load_dictionary(os.path.join(model_dir, "corpus-bin", "dict.en.txt"))
    tgt_symbols = load_dictionary(os.path.join(model_dir, "corpus-bin", "dict.hi.txt"))
    assert len(src_symbols) == weights["encoder.embed_tokens.weight"].shape[0], "source vocabulary size mismatch"
    assert len(tgt_symbols) == weights["decoder.embed_tokens.weight"].shape[0], "target vocabulary size mismatch"
    assert src_symbols.index("__hi__") == SOURCE_HINDI_TAG_ID, "Hindi tag id changed: check LANGUAGES order"
    with open(golden_path, encoding="utf-8") as f:
        golden = json.load(f)

    encoder, decoder = Encoder(weights).eval(), DecoderStep(weights).eval()
    with torch.no_grad():
        export(encoder, decoder, out_dir)

    vocab = {"source": src_symbols, "target": tgt_symbols, "bos": BOS, "pad": PAD, "eos": EOS, "unk": UNK,
             "sourceHindiTag": src_symbols.index("__hi__"), "decoderStart": [EOS],
             "bannedTargetIds": banned_target_ids(tgt_symbols)}
    with open(os.path.join(out_dir, "xlit-vocab.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(vocab, f, ensure_ascii=False)

    for label, suffix in (("onnx.fp32", ".fp32"), ("onnx.int8", "")):
        encode, decode_step = onnx_runners(out_dir, suffix)
        started = time.perf_counter()
        got = transliterate_all(encode, decode_step, src_symbols, tgt_symbols)
        ms_per_word = (time.perf_counter() - started) * 1000 / len(GOLDEN_WORDS)
        top1 = sum(got[w][0] == golden[w][0] for w in GOLDEN_WORDS)
        top5 = sum(got[w] == golden[w] for w in GOLDEN_WORDS)
        print(f"{label} (width {BEAM_WIDTH}): top-1 {top1}/20, identical top-5 {top5}/20, {ms_per_word:.1f} ms/word (Python ORT)")
        for w in GOLDEN_WORDS:
            if got[w][0] != golden[w][0]:
                print(f"  mismatch {w}: {got[w][0]} vs golden {golden[w][0]}")
    for name in ("xlit-encoder.onnx", "xlit-decoder.onnx", "xlit-vocab.json"):
        print(name, os.path.getsize(os.path.join(out_dir, name)))


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit("usage: python -I export_xlit.py <unzipped-model-dir> <output-dir> <golden-json-path>")
    sys.stdout.reconfigure(encoding="utf-8")  # Devanagari in the mismatch lines
    main(*sys.argv[1:])
