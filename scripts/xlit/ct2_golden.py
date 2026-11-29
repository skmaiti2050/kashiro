"""Writes tests/fixtures/xlit-golden.json from an independent reference: the CTranslate2
conversion of the official IndicXlit v1.0 weights, decoded by CTranslate2's own beam search (#42).

Pinned versions: Python 3.11.9, ctranslate2 4.5.0.
Reference: huggingface.co/Singla0009/all-indic-transliteration (MIT), folder indicxlit_ct2_fp32
  (model.bin sha256 22b088a2dc8c1566204eb72f49db2d7e4db8d4444af290945b96927d023525aa).

Usage: python -I ct2_golden.py <indicxlit_ct2_fp32-dir> <patched-copy-dir> <golden-json-path>
"""

import json
import os
import shutil
import sys

import ctranslate2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves the script folder off sys.path
from export_xlit import BEAM_WIDTH, GOLDEN_WORDS, MAX_OUTPUT_TOKENS, RESULTS

# The published source_vocabulary.json labels both id 31 and id 38 "__hi__", and CTranslate2 resolves the
# name to id 31 (fairseq's madeupword0001), which gives junk (ladka -> आलदका). The fairseq dictionary
# has madeupword0001 at 31 and __hi__ at 38, so the copy restores that label.
MISLABELLED_ID = 31


def patched_copy(source_dir, copy_dir):
    os.makedirs(copy_dir, exist_ok=True)
    for name in ("config.json", "model.bin", "target_vocabulary.json"):
        shutil.copyfile(os.path.join(source_dir, name), os.path.join(copy_dir, name))
    with open(os.path.join(source_dir, "source_vocabulary.json"), encoding="utf-8") as f:
        vocabulary = json.load(f)
    assert vocabulary[MISLABELLED_ID] == "__hi__" and vocabulary[38] == "__hi__", "reference vocabulary changed"
    vocabulary[MISLABELLED_ID] = "madeupword0001"
    with open(os.path.join(copy_dir, "source_vocabulary.json"), "w", encoding="utf-8") as f:
        json.dump(vocabulary, f, ensure_ascii=False, indent=2)


def main(source_dir, copy_dir, golden_path):
    patched_copy(source_dir, copy_dir)
    translator = ctranslate2.Translator(copy_dir, device="cpu")
    batch = [["__hi__"] + list(word.lower()) for word in GOLDEN_WORDS]
    results = translator.translate_batch(batch, beam_size=BEAM_WIDTH, num_hypotheses=RESULTS,
                                         max_decoding_length=MAX_OUTPUT_TOKENS)
    golden = {word: ["".join(h) for h in r.hypotheses] for word, r in zip(GOLDEN_WORDS, results)}
    with open(golden_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(golden, f, ensure_ascii=False, indent=2)
        f.write("\n")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit("usage: python -I ct2_golden.py <indicxlit_ct2_fp32-dir> <patched-copy-dir> <golden-json-path>")
    main(*sys.argv[1:])
