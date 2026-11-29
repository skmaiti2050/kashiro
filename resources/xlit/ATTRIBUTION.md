# Hindi conversion model attribution

`xlit-encoder.onnx`, `xlit-decoder.onnx` and `xlit-vocab.json` are the transliteration model behind
"Convert to Hindi": it turns a romanised Hindi word ("accha") into Devanagari spellings ("अच्छा"). It runs on
the device; no text leaves it.

## IndicXlit

- **IndicXlit**, AI4Bhārat: https://github.com/AI4Bharat/IndicXlit
- Copy used: the English-to-Indic model of release v1.0,
  https://github.com/AI4Bharat/IndicXlit/releases/download/v1.0/indicxlit-en-indic-v1.0.zip
  (sha256 `31dabc448c14dfac03015763d35cc4c895d8ee2b831fe23c64a5c5aea4f169ca`).

## Changes

Kashiro's build script `scripts/xlit/export_xlit.py` loads the v1.0 checkpoint (`transformer/indicxlit.pt`),
exports its encoder and one decoder step as two ONNX graphs, and quantises their weights to 8-bit integers
(ONNX Runtime dynamic quantisation). `xlit-vocab.json` holds the model's source and target symbol lists. The
weights are otherwise unchanged; Kashiro uses only the Hindi output.

## Licence

MIT License

Copyright (c) 2022 AI4Bhārat

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
