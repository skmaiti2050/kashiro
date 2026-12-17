# European Class in the Romanised Classifier Implementation Plan

> **Stopped after Task 3 (2026-12-17):** no margin passed both gates. Task 2 was reverted (2415056) and Task 4 was not run.
> See the spec's "Outcome" section.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep European words ("vivre", "quoi", "wiedersehen", "festa") off the "Words in Indian languages" card (#40 word level).

**Architecture:** The romanised n-gram model gains a `european` section (five wordfreq-trained models). `judge` vetoes a
word that scores more European than Indian by `EUROPEAN_MARGIN`, but only outside foreign sentences. The measurement
script gains a European gate.

**Tech Stack:** TypeScript, Vitest, tsx scripts, Python wordfreq 3.1.1 (export only, not kept).

**Spec:** `docs/superpowers/specs/2026-12-17-european-class-in-romanised-classifier-design.md`

## Global Constraints

- European languages, in this order: `french`, `spanish`, `german`, `portuguese`, `italian` (wordfreq codes fr, es, de, pt, it).
- Model `order` stays 4; file stays ≤ 4 MB (`resources/romanised/romanised-ngrams.json`). Over → European side at order 3, report it.
- `RomanisedModelData.format` becomes `3`; no migration.
- The veto can only turn "Indian" into "not Indian"; it never runs when `inForeignSentence` is true.
- Gates: gate 1 drop ≤ 2 points per language against the Task 1 baseline; gate 2 no worse than baseline;
  gate 3 ≥ 80% of held-out European words that the old model put on the card are kept off.
- Data outside the repo: `../kashiro-data/` (sibling of the repo). Never commit exports or the Dakshina CSV.
  No machine-specific paths in committed files.
- Licence CC BY-SA 4.0 (wordfreq 3.1.1); new data is explained in the task report (CLAUDE.md "no new dependency without a reason").
- Commits `type(scope): summary (#40)`.

## Review Focus

- A romanised Indian word that is also a European word ("main", "se", "na", "ami") inside a mostly-Indian sentence: stays on the card (Task 3, test 3).
- A word whose accents were folded ("etre") typed without accents in English text: treated like any European word (Task 2, fold test).
- Indian words with European-looking spelling ("pizza wala", "festival"): English knows them, so they are never flagged. No test needed, noted for the reviewer.
- Loading cost: the extra five models must not push the first check over the 300 ms rules budget (Task 3, timing check in step 6).
- A stale format-2 file paired with new code fails with a message saying to run `npm run build:romanised` (Task 3, test 5).

---

### Task 1: Baseline and data export

**Files:**
- Modify: `docs/superpowers/plans/2026-12-17-european-class-in-romanised-classifier.md` (append a `## Baseline` section)

- [ ] **Step 1: Get the Dakshina CSV** into `../kashiro-data/google-dakshina.csv` (URL and sha256 in `deps/assets.json` id `dakshina`). Check its sha256.
- [ ] **Step 2: Record the baseline**

  Run: `npx tsx scripts/measure-other-language.ts ../kashiro-data/google-dakshina.csv test > ../kashiro-data/baseline-test.txt`
  Expected: a table with all ten languages. Copy that table into the plan's `## Baseline` section.
- [ ] **Step 3: Export wordfreq lists** in a throwaway venv under `../kashiro-data/venv` (`pip install wordfreq==3.1.1`). For each of fr, es, de, pt, it, write
  `../kashiro-data/wordfreq-<code>.txt`: `top_n_list(code, 50000, wordlist='large')`, one word per line, UTF-8, LF.
  Record each file's sha256 in the `## Baseline` section. Delete the venv afterwards (watch D: space).
- [ ] **Step 4: Commit** `docs(plan): record #40 European-class baseline (#40)`.

### Task 2: Build the European models (format 3)

**Files:**
- Modify: `src/engine/romanised/modelData.ts`, `scripts/build-romanised.ts`, `scripts/deps/dataSnapshot.ts`, `deps/assets.json`, `resources/romanised/ATTRIBUTION.md`, `resources/romanised/romanised-ngrams.json` (rebuilt)
- Test: `tests/scripts/build-romanised.test.ts` (create)

**Interfaces:**
- Produces in `modelData.ts`: `export const EUROPEAN_LANGUAGES = ['french','spanish','german','portuguese','italian'] as const; export type EuropeanLanguage`; `RomanisedModelData` gets `format: 3` and `european: Record<EuropeanLanguage, string[]>`.
- Produces in `build-romanised.ts`: `export const EUROPEAN_CODES: Record<EuropeanLanguage, string>` (fr, es, de, pt, it); `export function foldAccents(word: string): string | undefined` (NFD, drop combining marks, lowercase; `undefined` when the result is not `/^[a-z]+$/`); `export function wordSplitOf(word: string): Split` (the `splitOf` hash applied to the word: test / tune / train).
- Usage becomes `npm run build:romanised -- <google-dakshina.csv> <dir-with-wordfreq-files>`. Each European file is checked against its sha256 pin.

- [ ] **Step 1: Write failing tests** in `tests/scripts/build-romanised.test.ts`:
  - `foldAccents('être')` → `'etre'`; `foldAccents('não')` → `'nao'`; `foldAccents('straße')` → `undefined`; `foldAccents("aujourd'hui")` → `undefined`; `foldAccents('Vivre')` → `'vivre'`.
  - `wordSplitOf('vivre')` is stable across calls and one of `'test' | 'tune' | 'train'`.
- [ ] **Step 2: Run** `npx vitest run tests/scripts/build-romanised.test.ts`. Expected: FAIL (not exported).
- [ ] **Step 3: Implement** the interfaces. European training words per language: fold, dedupe, keep `wordSplitOf === 'train'`, keep those `flaggedByEnglishChecker` flags (one call over all five languages' words), drop any word that is also in the Indian training sets. Bump `format` to 3. Add `europeanTestWords(dir): Record<EuropeanLanguage, string[]>` (exported, same steps but `'test'` / `'tune'` by argument) for Task 3's gate.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Pin and attribute.** Add an asset entry `wordfreq-european` to `deps/assets.json` shaped like `dakshina` (licence CC-BY-SA-4.0, one sha256 per file in a `files` map if the schema allows, otherwise one entry per language; `tests/deps/assets.test.ts` decides). Add a wordfreq European section to `resources/romanised/ATTRIBUTION.md` (version 3.1.1, `wordlist='large'`, top 50,000, accent folding, export sha256s). Update `dataSnapshot.ts` to summarise `romanised <language> order N` for the European rows too.
- [ ] **Step 6: Rebuild the model.** Run `npm run build:romanised -- ../kashiro-data/google-dakshina.csv ../kashiro-data`. Expected: the file is written, size ≤ 4 MB (print it), and the run takes under about 10 minutes (else lower N, ledger it). Update `outputSha256` in `deps/assets.json`.
- [ ] **Step 7: Run** `npx vitest run tests/deps tests/engine/romanisedModel.test.ts tests/scripts/build-romanised.test.ts`. Expected: PASS. (The classifier ignores `european` until Task 3.)
- [ ] **Step 8: Commit** `build(romanised): add European n-gram models, format 3 (#40)`.

### Task 3: European veto in the classifier

**Files:**
- Modify: `src/engine/romanised/classifier.ts`, `scripts/measure-other-language.ts`
- Test: `tests/engine/romanisedModel.test.ts`, `tests/engine/otherLanguage.test.ts`

**Interfaces:**
- Consumes: `EUROPEAN_LANGUAGES`, `RomanisedModelData.european` (Task 2); `europeanTestWords` (Task 2, in the script only).
- Produces: `const EUROPEAN_MARGIN: number` in `classifier.ts` (natural log, chosen in step 5). `isRomanisedIndic(word, inForeignSentence = false)` keeps its signature.

- [ ] **Step 1: Write failing tests.**
  1. In `otherLanguage.test.ts`, `describe('European words stay off the Indian-language card (#40)')`, using the session setup of the existing "romanised words are never auto-fixed" block: for each of
     `'Her joie de vivre was obvious to everyone.'`, `'She has a certain je ne sais quoi about her.'`, `'We said auf wiedersehen and left the party.'`, `'The festa was loud and the vino was cheap.'`
     → no decision with `kind === 'otherLanguage'`.
  2. In `romanisedModel.test.ts`: `isRomanisedIndic(w)` stays true for `accha, chalo, khub, bhalo, nahi, kya, jaldi, paisa, konjam, tini`.
  3. In `otherLanguage.test.ts`: `'ami kal school te jabo, tumi aschho?'` still yields an `otherLanguage` card (the veto is skipped in a foreign sentence).
  4. In `romanisedModel.test.ts`: `isRomanisedIndic('vivre')` is false and `isRomanisedIndic('vivre', true)` gives the same answer as before the change (record it in step 2 and assert it).
  5. In `romanisedModel.test.ts`: loading a model object whose `format` is 2 throws `/run npm run build:romanised/`. Expose the check as `export function checkModelFormat(data: { format: number }): void`.
- [ ] **Step 2: Run** `npx vitest run tests/engine/romanisedModel.test.ts tests/engine/otherLanguage.test.ts`. Expected: tests 1, 4 and 5 FAIL. Tests 2 and 3 PASS (they guard against regressions).
- [ ] **Step 3: Implement.** Load the European models in `loadRomanisedModel`. In `judge(word, vetoEuropean)`: after the English-ratio check and before the slip odds, when `vetoEuropean`, compute `european` = log-sum of the five likelihoods − log 5, and return false when `european - indic > EUROPEAN_MARGIN`. `isRomanisedIndic` passes `vetoEuropean = !inForeignSentence`. Key the verdict cache by `` `${word}|${vetoEuropean}` ``. Start with `EUROPEAN_MARGIN = 0`.
- [ ] **Step 4: Add a European gate to the measure script.** Add a mode `european <tune|test>`: for each European language, take `europeanTestWords` of that split, count how many the *old* rule puts on the card (`isRomanisedIndic` with the veto off; add a test-only `judgeWithoutVeto` export or a margin override, whichever is smaller), and how many of those the new rule keeps off. Print one row per language plus the total, and the denominator.
- [ ] **Step 5: Tune** `EUROPEAN_MARGIN` on the tune splits: run `tune` (Indian, word level) and `european tune` for margins −1, 0, 1, 2, 3. Pick the smallest margin where the Indian tune rate drops ≤ 2 points per language, and check that the European tune rate is ≥ 80%. Write a one-line comment above the constant with the chosen numbers. If no margin meets both, STOP and report the table (spec: report the trade-off, don't pick).
- [ ] **Step 6: Run tests.** Same command as step 2. Expected: all PASS. Then run `npx vitest run --project timing tests/timing/session.timing.test.ts`. Expected: PASS (the 300 ms rules budget).
- [ ] **Step 7: Commit** `feat(engine): keep European words off the Indian-language card (#40)`.

**Task 3 amendment (owner, 2026-12-17):** see the spec's "Revision: common Indian words skip the veto". Add
`commonIndian` to `RomanisedModelData` and the build (`COMMON_INDIAN_PER_LANGUAGE = 300`), rebuild the model, skip
the veto for listed words, re-sweep margins 0 / 0.5 / 1, keep the "kaise"/"assi" tests unchanged and passing, and
treat je/joie as known misses.

### Task 4: Gates and release checks

**Files:**
- Modify: `docs/superpowers/specs/2026-12-17-european-class-in-romanised-classifier-design.md` (append `## Results`)

- [ ] **Step 1:** Run `npx tsx scripts/measure-other-language.ts ../kashiro-data/google-dakshina.csv test`. Expected: each language's gate 1 within 2 points of the baseline, and gate 2 ≥ the baseline.
- [ ] **Step 2:** Run `... european test`. Expected: total ≥ 80% (report per language and the denominator).
- [ ] **Step 3:** Run `npm run test:engine`, `npm run trust`, `npm run test:release`, `npm run upgrade:check`. Expected: all green.
- [ ] **Step 4:** Append `## Results` to the spec: the baseline and new gate tables, the margin, the file size and the build time.
- [ ] **Step 5: Commit** `docs(spec): record #40 European-class results (#40)`. Delete `../kashiro-data/*.csv` exports only after the owner says so.

## Baseline

Run on the Dakshina held-out set (`npx tsx scripts/measure-other-language.ts ../kashiro-data/google-dakshina.csv test`, 2166 s), before any change. Dakshina CSV sha256 `8886730d2c020f8e7cceb784ede2b22e1472c4cacaa0ae79af514ff7cf7c5cf3`. Full output: `../kashiro-data/baseline-test.txt`.

| Language | Gate 1: on the card (≥ 70%) | Gate 2: typos kept off (≥ 95%) | Short 2-3: on card / AND pre-ticked | Short 3-5: on card / AND pre-ticked | Pass |
|---|---|---|---|---|---|
| hindi | 76.8% (9101/11855) | 98.3% (1008/1025) | 12.3% (100/811) / 1.4% (11/811) | 12.0% (115/956) / 2.5% (24/956) | yes |
| bengali | 82.3% (7073/8598) | 97.3% (911/936) | 13.0% (97/745) / 2.6% (19/745) | 13.6% (119/876) / 4.2% (37/876) | yes |
| tamil | 96.0% (7704/8026) | 98.4% (947/962) | 13.2% (97/737) / 1.5% (11/737) | 13.1% (121/922) / 4.1% (38/922) | yes |
| telugu | 94.3% (6805/7215) | 98.7% (921/933) | 12.0% (89/743) / 1.7% (13/743) | 11.0% (96/872) / 3.1% (27/872) | yes |
| kannada | 93.9% (8536/9091) | 97.6% (928/951) | 13.5% (107/793) / 1.4% (11/793) | 12.9% (118/912) / 3.8% (35/912) | yes |
| malayalam | 93.7% (6014/6421) | 97.6% (901/923) | 12.2% (89/732) / 1.4% (10/732) | 8.9% (77/869) / 2.4% (21/869) | yes |
| marathi | 89.0% (5960/6696) | 98.2% (916/933) | 12.0% (91/758) / 1.1% (8/758) | 13.2% (111/841) / 3.9% (33/841) | yes |
| gujarati | 86.5% (11354/13131) | 97.5% (981/1006) | 13.2% (110/836) / 1.7% (14/836) | 11.9% (114/956) / 4.2% (40/956) | yes |
| punjabi | 74.1% (9189/12397) | 97.7% (1041/1065) | 12.8% (106/826) / 1.6% (13/826) | 12.7% (125/988) / 2.8% (28/988) | yes |
| urdu | 72.2% (8995/12451) | 98.0% (1074/1096) | 13.6% (116/851) / 2.1% (18/851) | 11.8% (123/1041) / 3.8% (40/1041) | yes |

wordfreq 3.1.1 exports (`top_n_list(code, 50000, wordlist="large")`, one word per line, UTF-8, LF), sha256:

- `../kashiro-data/wordfreq-fr.txt`: `5cbc7dc838461a957eb8bdca95f26d8ee56e899df14dc5e88c8b90f1621108b0`
- `../kashiro-data/wordfreq-es.txt`: `e005660633cdf3041f524647b1729bcece8e5417530a0d91419e7c1bac9d1d48`
- `../kashiro-data/wordfreq-de.txt`: `716bdc609789846431f91096bdb8a153afa3d1d95ff226c23dc43cfb6995ccdd`
- `../kashiro-data/wordfreq-pt.txt`: `7bfc6bfd7820fdf7c8290d52f03caa54dcdca44c70aef8b1bd94e71da60d1471`
- `../kashiro-data/wordfreq-it.txt`: `31247be6a3e25ee7623bb724ac43849f9858a613788de8f3d9d8ec965ce723b8`
