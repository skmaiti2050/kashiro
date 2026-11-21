# Hindi AI rewrites with an Indic model (#41, part of #1)

Date: 2026-11-21. Status: design, approved by the owner (2026-11-21) after the builder check.

## Why

The AI helper rewrites English only. `helperReads` (src/engine/llm/select.ts) skips any paragraph whose engine does not
speak English, and the prompt (src/engine/llm/prompt.ts) and the meaning-drift guard (src/engine/llm/guard.ts) are
English-only. The default model, Qwen3.5-4B, was measured on English only (Task 12). Hindi proofreading (#1) is landing
rule by rule; the helper is the missing half for Hindi writers, whose most common errors (gender and number agreement,
postposition choice) are hard to catch with rules alone.

An Indic model now exists that fits Kashiro's constraints (offline, laptop-sized, open licence): Dhīr 5B-A1.7B from
ZenteiQ, released under the IndiaAI foundation-models initiative, Apache-2.0, trained from scratch on 6T+ tokens with
ten Indian languages. In a short local test on the owner's laptop it fixed Hindi agreement errors (गया था → गए थे,
उसका तबियत → उसकी तबियत), kept numbers, and ran at about 25 tokens/s on CPU and about 45 tokens/s on an RTX 3050
(Vulkan). Seven sentences is not a measurement; this design makes the real one possible.

Success: a Hindi writer who picks Dhīr gets rewrite suggestions for awkward Hindi sentences, each one review-only and
checked by Hindi guard rules, and nothing in their text changes without their click. English behaves exactly as today
for every model.

## The blocker, and the owner's decision on it

Dhīr's GGUF uses a new architecture (`dhirmoe`) and pre-tokenizer (`dhir`). No official llama.cpp supports them
(checked b11727, which Kashiro pins, v1.0.0 and b12606). ZenteiQ's fork (zenteiq-research/llama.cpp, branch
`dhir-support`, MIT) is official **b12230 plus five commits**: the `dhir` pre-tokenizer, added-token handling, the
`dhir`/`dhirmoe` models, and a tokenizer test. Its README says to use it until Dhīr support is merged upstream; the
upstream timeline was asked in https://huggingface.co/zenteiq-ai/Dhir-5B-A1.7B-GGUF/discussions/1.

The model graph is close to Qwen3-MoE, but the tokenizer is genuinely new: relabelling the GGUF as `qwen3moe` loads on
stock llama.cpp and tokenizes differently from training, which silently lowers quality. That is ruled out.

**Owner decision (2026-11-21): ship Dhīr when official llama.cpp supports it.** Everything that does not depend on the
loader is built now and tested with fakes and, by hand, with a local build of the fork. A patched llama.cpp build
(official release plus the fork's commits as in-repo patches, built in CI and pinned like b11727) is the fallback,
designed separately, only if the merge has not come by the time Hindi rewrites are otherwise ready, or a second Indic
model needs it.

## Goals

- **G1. Models declare what they can rewrite.** `ModelInfo` (src/engine/llm/models.ts) gains `languages`: the spoken
  languages (BCP-47 base, as `EngineCapabilities.language`) the model is trusted to rewrite. Qwen3.5-4B: `['en']`.
  Dhīr: `['en', 'hi']`. An unknown model (no hash match) is treated as `['en']`.
- **G2. The helper reads Hindi only with a model that rewrites Hindi.** `helperReads` keeps every current rule (checked
  text only, no unchecked passages) and replaces "the engine speaks English" with "the engine's language is in the
  loaded model's `languages`". With Qwen or an unknown model, Hindi paragraphs stay out, exactly as today.
- **G3. Per-model sampling.** `ModelInfo` gains optional `sampling` (temperature, top_p, min_p, repeat_penalty,
  presence_penalty). The client sends a model's values when present and today's values otherwise. Qwen's entry has none,
  so its requests are byte-identical to today's. Dhīr: temperature 0.27, top_p 0.98, min_p 0.06, repeat_penalty 1.025,
  presence_penalty 0.25 (ZenteiQ's model card; the same values are in the GGUF's `general.sampling.*` metadata). The
  fixed seed stays. All five are per-request fields of llama-server's chat endpoint, sent by the TypeScript client;
  no Rust or `server_args` change. Values are always sent explicitly, so GGUF sampling metadata never decides them.
  Verify each field against the llama.cpp build that first loads Dhīr (step 5).
- **G4. Hindi prompt.** `rewriteInstructions` takes the paragraph's language. The Hindi instructions:
  - rewrite one Hindi sentence so it reads naturally, in Devanagari, in the preset's register (a Hindi `REGISTER` per
    preset, worded by a native speaker);
  - never translate, never transliterate; keep English loanwords, romanised words and names exactly as written;
  - keep the writer's spelling variants (हिंदी / हिन्दी, माँ / मां, ज़रूर / जरूर): #1's equivalence pairs are for
    matching, never for rewriting, and the same holds here;
  - keep every number, name, quote and term; add no hedge and no new claim; return the sentence or `UNCHANGED`;
  - the same data-not-instructions delimiter rule as English.
  The system message stays byte-identical across a document's requests of one language (llama-server's prompt cache).
  The language is the paragraph's engine language, the same source `helperReads` uses; there is no per-sentence
  language detection (my call: code-switched sentences in a Hindi paragraph get the Hindi prompt, whose rules keep
  English words as written). In a mixed document, the helper sends all sentences of one language, then the other
  (my call), so each language's system message is reused from the cache instead of alternating.
- **G5. Hindi guard.** `passesGuard` takes the language and uses that language's word lists; the structure is shared:
  - one sentence (danda and double danda already end sentences, #1 prep batch);
  - same fact-locked tokens, numbers in order. `findLockedSpans` already locks amounts, percentages and bare numbers
    in any script (`\p{Nd}`: "₹५,०००", "१५"). The gap is `sameFacts` in guard.ts: its number-order check uses `/\d/`,
    which is ASCII-only, so the order of Devanagari numbers is not checked. Fix it to `\p{Nd}` first, with a test
    ("१० से २०" → "२० से १०" fails). Date, version and citation locks stay English-shaped; "15 मार्च" still locks its
    number;
  - length at most 1.5× the original, in UTF-16 units as today (my call: agreement fixes change length by a few
    characters, far below the cap);
  - negation count unchanged: नहीं, न, मत, बिना, कभी नहीं (counted once, not as कभी + नहीं), plus English negations for
    mixed sentences;
  - no added hedge: शायद, संभवतः, संभवत:, लगभग, करीब / क़रीब before a number, कुछ हद तक, ऐसा लगता है;
  - **no spelling-variant switch** (owner decision, 2026-11-21): a rewrite is rejected when it swaps a word for
    another spelling of the same word (हिन्दी ↔ हिंदी, माँ ↔ मां, ज़रूर ↔ जरूर). Both spellings are valid, so the
    swap is never a fix, only a change to the writer's choice. Compare each original word with the rewrite's words
    through #1's equivalence pairs: a word whose equivalent appears in place of it fails the guard
    (reason `'variant changed'`). Until #1's native-reviewed table lands, a short list of the pairs named in #1
    (anusvara vs halant+na, chandrabindu vs anusvara, optional nukta) is used; never-fold pairs (कि / की) are not
    variants and are not touched by this check;
  - content-word overlap ≥ the language's threshold, with Hindi function words (postpositions का/की/के/को/में/से/ने/पर,
    auxiliaries है/हैं/था/थे/थी/थीं/हो/गया/गई/गए, conjunctions और/कि/या/लेकिन/पर/तो) removed.
  Word lists live with the Hindi engine's data, one named constant each with a one-line comment, per CLAUDE.md.
- **G6. A clear message for a known model this build can't run.** `ModelInfo` gains `runs: boolean`. Dhīr is listed
  with `runs: false` until the llama.cpp upgrade that loads it. Picking it in Settings › Modules shows "Kashiro can't run
  Dhīr 5B yet: it needs a newer llama.cpp. Your file is fine; keep it." and does not start the helper (no load attempt,
  no generic "may not be a model llama.cpp can run"). The upgrade task flips it to `true`.
  The pick is saved like any other (path and hash), so it survives a restart and works without re-picking after the
  upgrade; while `runs` is `false`, launch shows the same message and starts nothing (my call).
- **G7. Measurements before Dhīr is offered** (when `runs` becomes `true`):
  - English: Dhīr against Qwen3.5-4B on the trust reference documents, the Task 12 way (acceptance, guard rejections,
    speed on CPU and Vulkan, memory). Dhīr does not become the default; it is listed beside Qwen.
  - Hindi: the #3 corpus with Hindi rewrite gates (no never-damage failure; guard-rejection and acceptance rates
    recorded). Without #3, Hindi rewrites do not ship, even if Dhīr loads.

## Non-goals

- Bengali or other Indic rewrites. `languages` makes adding them a data change once an engine and corpus exist.
- Romanised Hindi ("kal hum bazaar gaye"): depends on reliable detection (#40).
- The patched llama.cpp build (fallback above; its own design if needed).
- Downloading models. The user still downloads the file and picks it; the app hashes it and never fetches anything.
- Changing the tiers: every AI suggestion stays review-only, never auto-applied, never pre-ticked, in every language.

## Anti-goals (a failure even if it works)

- A Hindi rewrite that changes a number, a name, a negation, or a spelling variant the writer chose.
- Hindi text sent to a model not declared for Hindi (G2), or any text the proofreader did not check.
- English results changing for Qwen users because of this work (G3's byte-identical requests).
- Shipping a llama.cpp build that is not an official, pinned release to get here early.

## Constraints

- `src/engine` stays pure TypeScript (no `fs`, DOM or Tauri).
- Offsets are UTF-16 indices; rewrites are offered only on grapheme boundaries (the existing split-character check
  applies to helper edits too).
- Rules pass under 300 ms for 1,500 words is unaffected (the helper runs separately, cancellable, with progress).
- Every test of behaviour goes through the module interface with exact values; fakes for the helper (`tests` already
  has shared fake engines; a fake llama-server reply covers prompt and guard paths).
- `npm run trust` before review for the `src/engine` changes.

## Approaches considered

1. **Wait for upstream llama.cpp support, build the rest now (chosen).** No change to how Kashiro gets llama.cpp; one
   ordinary pinned upgrade later (b11727 → the first build with Dhīr; that jump passes v1.0.0, whose removed flags
   Kashiro does not use: all seven `server_args` flags still exist). Cost: Dhīr's ship date depends on ZenteiQ.
2. **Patched llama.cpp now.** Official b12230 plus the fork's five commits as in-repo patch files, built in GitHub
   Actions (CPU + Vulkan, `LLAMA_USE_PREBUILT_UI=OFF`), published as Kashiro release assets pinned by sha256. Ships
   sooner; every user runs our build, and the patches need upkeep on each llama.cpp upgrade. Kept as the fallback.
3. **ONNX Runtime as a second engine** (an ONNX export of Dhīr exists). Rejected: a second runtime and our own
   generation loop for one model, and the export's provenance could not be verified (its source repo is private).

## Order of work (for the plan)

What reaches users before step 5: G1, G3 (no visible change for Qwen) and G6 (the Dhīr entry and its "can't run yet"
message). Everything Hindi (G2, G4, G5) is built and tested but unreachable: no listed model with `runs: true` has
`'hi'` in `languages`. #3 is an open issue with no corpus yet, so the Hindi word lists and thresholds in G5 are
provisional until it lands; tests check the guard's structure with exact fixed examples, and tuning waits for #3.

1. G1 + G3 + G6 with Qwen unchanged (English requests byte-identical; tests prove it).
2. G2 behind G1 (still no Hindi model with `runs: true`, so no Hindi text reaches any helper).
3. G4 + G5 with fake replies; the `sameFacts` Devanagari number-order fix first.
4. Manual check with a local build of the fork (CPU and Vulkan) on Hindi sentences; findings in the task report.
5. When official llama.cpp supports Dhīr: the llama.cpp upgrade (deps/assets.json, scripts/fetch-llama.ts messages,
   docs/UPGRADING.md checks, `--jinja` or its default verified), Dhīr `runs: true`, then G7.

## Left to the builder

- The exact Hindi overlap threshold (G5): measured on #3, starting from English's 0.6. Agreement fixes change word
  endings (गया → गए), which an exact-match overlap counts as different words; if that rejects good rewrites, compare
  stems or relax the threshold for Hindi only, and say which in the task report.
- Where `languages`, `sampling` and `runs` sit in `deps/assets.json` (the model entry there stays the pinned record).
- The Settings wording beyond G6's message, reviewed with #4's native review.
