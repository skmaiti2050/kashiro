# Romanised Hindi to Devanagari, with context-aware correction (#42, part of #1)

Date: 2026-11-29. Status: design, approved by the owner (2026-11-29) after the builder check.

## Why

Typing Devanagari is impractical for most Hindi writers: keyboard support is poor, so they type Hindi in Roman letters
("kal hum bazaar gaye the") and need it in proper Hindi afterwards. The owner works this way. What goes wrong is
spelling: Roman letters are ambiguous (ki → कि or की, hai → है or हैं, sab → सब or साब), and the writer's own Roman
spelling varies (bazaar, bazar, baazar). Today Kashiro only recognises romanised Hindi words inside English text
(the "words in Indian languages" card, src/engine/romanised) and protects them; it never converts anything.

Nothing rule-based exists to build on: there is no open Hindi grammar checker (LanguageTool lists no Hindi), and the
one Hindi spelling word list (hindi-hunspell, last release 2017, archived 2024, likely GPL) has no context. A
transliteration model plus the AI helper can do what rules cannot: pick the right Devanagari word from the sentence.

Success: the owner opens a document written in Roman-letter Hindi, asks Kashiro to convert it, and reviews
sentence-by-sentence Devanagari suggestions that read as correct Hindi, with English words, names, numbers and
links untouched. Accepting all of them gives a clean Hindi document. Nothing changes without a click.

## Owner decisions (2026-11-29)

1. The input is the Roman-letter text the writer typed; Kashiro converts it (not correcting Devanagari typed elsewhere).
2. Approach C, hybrid: a transliteration model proposes Devanagari candidates for each word; the AI helper chooses
   among them in context and fixes the sentence. Without the helper, the model's best candidate is offered alone.
3. The helper that runs today (Qwen3.5-4B) may do G3 now: G4 bounds it to the model's candidates, so a bad choice is
   a wrong spelling the user sees in review, never an added or dropped word. Qwen's Hindi choices are measured
   against the plain conversion (G5) on a small Hindi sample before the helper path is on by default; Dhīr takes over
   when it can run (#41). Conversion is gated by `runs`, not by the model's rewrite `languages` (those stay for #41).
4. All romanised Indian-language text is treated as Hindi in this version. The action names its target ("Convert to
   Hindi"). Later, the writer may choose the language they type in, next to the existing automatic detection; that
   picker waits until a second language's transliteration is added.

## Goals

- **G1. Word candidates offline.** A transliteration module returns, for one Roman-letter word, up to 5 Devanagari
  candidates with scores, best first: `transliterateWord(word: string): Promise<Candidate[]>` where a candidate is
  `{ text: string; score: number }`. Model: AI4Bharat IndicXlit v1.0, English→Indic, Hindi target only (MIT,
  github.com/AI4Bharat/IndicXlit release v1.0, `indicxlit-en-indic-v1.0.zip`). Kashiro converts the checkpoint to
  ONNX with a pinned build script (`scripts/build-xlit.ts` calling a pinned Python export once, output committed or
  pinned by sha256 like other assets), quantised to int8, and runs it with ONNX Runtime's WebAssembly build in a
  worker. Desktop and web both get it. Beam search width 5.
- **G2. Which text is converted.** A paragraph or sentence is offered for conversion only when the existing romanised
  classifier (src/engine/romanised/classifier.ts) calls it romanised Indian-language text. Inside it, these stay as
  written and are never sent to the model: fact-locked spans (findLockedSpans: numbers, URLs, emails, quotes, code),
  words the English dictionary knows that the classifier marks as English, and words in the user's dictionary.
  Punctuation is kept; a sentence-final "." becomes "।" only when the whole sentence converted.
- **G3. Choosing in context (helper on).** For each sentence, the helper gets the Roman sentence and, per convertible
  word, its candidate list, and returns the Devanagari sentence. A new prompt (`conversionInstructions`) says: pick
  one candidate per word, or keep a protected word as written; fix only agreement and spelling within the
  candidates; never add, drop or reorder words; return the sentence on one line.
- **G4. The conversion guard (the safety rail).** A converted sentence is offered only if:
  - it has the same number of words as the original, in the same order;
  - every converted word is one of that word's candidates (exact string after NFC), and every protected word is
    byte-identical to the original;
  - locked tokens and punctuation are unchanged (danda for a final "." is the one allowed swap).
  Anything else is refused and that sentence falls back to G5. No free-form paraphrase in this feature.
- **G5. Without the helper, or on refusal.** The sentence is offered with each word's top candidate. This is the
  plain conversion (approach A) and is labelled as such.
- **G6. Review.** Each converted sentence is one review-tier suggestion with a before/after view ("Convert to
  Hindi"). Never auto-applied, never pre-ticked, "Accept all conversions" is an explicit action. A new candidate
  kind `Transliteration`, source `'xlit'` (model only) or `'llm'` (helper-chosen).
- **G7. Entry point.** A "Convert Roman Hindi to Devanagari" action shown when the document has romanised Hindi
  sentences (the classifier already counts them for the card). Runs in the background with progress and cancel,
  like "Check how it reads".
- **G8. After conversion.** Accepted text is Devanagari, so the paragraph is re-routed to the Hindi engine on the
  next check (#1). Until #1 registers a Hindi engine, converted paragraphs show as "Not checked", as today.

## Non-goals

- Correcting Devanagari typed elsewhere (that is #1's Hindi engine).
- Paraphrasing or restyling Hindi (that is #41's Hindi rewrites, which run on Devanagari after conversion).
- Other Indian languages. IndicXlit covers 21; Bengali etc. are a data change later, behind their own classifier
  confidence and review.
- Devanagari → Roman.
- Converting as you type.

## Anti-goals (a failure even if it works)

- An English word, name, number, URL or code changed by a conversion.
- A word added, dropped or reordered by the helper reaching the user (G4).
- A conversion applied without a click.
- Sending anything off the device (the model and the helper both run locally).

## Constraints

- `src/engine` stays pure TypeScript; the ONNX Runtime call sits behind an injected `Transliterator` interface so
  engine code and tests use a fake; the real one lives in `src/ui/platform` (desktop and web share it).
- New dependency `onnxruntime-web` (pinned): the task report states size, licence (MIT) and maintenance (Microsoft).
  The model file is pinned in deps/assets.json with its sha256, licence and the conversion script.
- Offsets are UTF-16, end-exclusive; suggestions only on grapheme boundaries (existing check).
- Rules pass stays under 300 ms for 1,500 words: conversion never runs inside the rules pass.
- Tests: guard and selection through module interfaces with exact strings; the real model gets a small golden test
  (10 words with their expected top candidate) outside the default unit run if it is slow.

## Approaches considered

1. **Transliteration model only (A).** Word by word, no context: guesses कि/की, है/हैं wrong; cannot correct
   typos beyond near matches. Kept as the no-helper fallback (G5).
2. **LLM only (B).** Context-aware but can silently add, drop or reword; the guard can only catch some of that, which
   breaks "never damage".
3. **Hybrid (C, chosen).** The model bounds what the LLM may write (G4), the LLM resolves context. Works without AI,
   improves when Dhīr can run (#41).

Runtime for IndicXlit: ONNX via onnxruntime-web (chosen: one runtime for desktop and web, no native build);
CTranslate2 (rejected: native library, desktop only); a third-party ONNX export (rejected: different training,
five languages, provenance).

## Order of work (for the plan)

1. Spike: convert IndicXlit en→hi to ONNX, quantise, check 20 golden words against the original model's output and
   measure size and speed in Node. If the export fails or quality drops, stop and report before anything else.
2. `Transliterator` interface, the onnxruntime-web implementation in a worker, asset pinning.
3. Sentence selection (G2) and the plain conversion (G5) as review suggestions (G6, G7).
4. Conversion prompt (G3) and guard (G4), using the #41 helper path (per-model sampling, `runs`), then the Qwen vs
   plain-conversion measurement on a small Hindi sample (decision 3).
5. Settings/UI copy (en/hi/bn, hi/bn provisional, #4).

## Calls made after the builder check (mine, for the owner to check)

- **Which sentences.** A sentence is offered when the classifier marks at least one of its words romanised Indian
  and at least one word is convertible. Partial conversion is allowed (English words stay); no minimum share.
- **Protected words** (never sent to the model, kept byte-identical): fact-locked spans, words the English
  dictionary or the user's dictionary knows, words with a capital letter (names, brands, acronyms), and one-letter
  words. Anything else Roman is convertible.
- **Session path.** Conversion has its own selection (not `helperReads`, which reads checked text in the model's
  languages): it reads sentences the classifier marks, in any engine's paragraphs. One suggestion spans the whole
  sentence; a sentence with an accepted edit inside it is skipped. While a conversion is pending on a sentence, the
  "words in Indian languages" card leaves that sentence's words out. Other rule flags on it stay.
- **No budget.** Conversion suggestions bypass the rewrite and decision budgets: one run covers the whole document,
  in the background with progress and cancel. "Accept all conversions" is a new session command (accepts pending
  `Transliteration` suggestions only).
- **Context limit.** The prompt lists up to 5 candidates per convertible word, without scores. A sentence whose
  request would not fit the server's 1,024-token context (llm.rs; count Devanagari at ~1 token per 1.5 characters
  until measured) falls back to G5. The context size is not changed in this work.
- **Where the code lives.** Beam search is TypeScript in `src/engine` over an injected decoder-step function; the
  ONNX Runtime session lives in `src/ui/platform`. Python is used once, in `scripts/`, to export the model; its
  versions are pinned in the script. Model size budget: 40 MB after int8.
- **Web.** The same model file ships with the web build and is cached by the service worker (offline after first
  load). If the CSP must allow WebAssembly compilation (`wasm-unsafe-eval`), the change and its reason go in the task
  report and `deps/snapshots/permissions.json` is accepted with `npm run deps:accept-permissions`.
- **Punctuation.** Only a sentence-final "." becomes "।" (whole sentence converted); "?", "!", commas and quotes
  stay as typed.

## Left to the builder

- Exact romanised-classifier threshold for "this sentence is Hindi" (reuse the card's; #40 tracks reliability).
- Candidate scores' use in the prompt (show or hide them).
- Worker message shape and model loading/caching.
- Whether the ONNX model is committed under resources/ or fetched by a pinned script, following the size rules
  already used for resources/ files.
