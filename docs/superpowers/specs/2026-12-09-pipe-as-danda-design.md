# Pipe typed as a danda (#1): design

Status: approved by the owner on 2026-12-09 (option A). Small change. Lifts one non-goal of
`2026-12-08-hindi-engine-design.md`.

## Intent

Hindi writers often type `|` for the danda `।` ("वह घर गया |"). The Hindi engine should offer `।` there, as a
review-only Punctuation suggestion like the other danda slips.

## Goals

- A `|` after a Devanagari letter, at a line or paragraph end or before a space and a Devanagari word, is offered
  as `।` with any spaces before it removed: `है |` → `है।`, `है|वह` → `है। वह` (see the rule).

## Non-goals

- `||` as `॥`: a line with two pipes is skipped (below), so a doubled pipe is not offered.
- Any tick or zero-click change: Hindi ticks nothing (`ticks: 'none'`), and this does not change that.
- Other engines, English, or the trust policy.

## Anti-goals

- Touching a pipe in code, a command, a Markdown table, a menu or breadcrumb (`घर | समाचार | खेल`), or a choice
  list with two or more pipes.

## Approaches

- **A, chosen:** offer the fix mid-line too. A single choice such as `हाँ | नहीं` is also offered; it is
  review-only, so a wrong one costs one dismissal, and it catches the common `है | वह गया` in running text.
- B, rejected: only at a line or paragraph end. Quieter, but misses most pipes in running text.

## The rule (in `src/engine/hindi/dandaSpacing.ts`, with the existing danda slips)

A match is: optional spaces or tabs, then one `|`, where

1. the character before the spaces is a Devanagari letter or mark (`DEVANAGARI_LETTER`; not a digit);
2. after the `|` comes the end of the line/paragraph, or spaces/tabs then a Devanagari letter, or directly a
   Devanagari letter;
3. the line (text between newlines in the paragraph) contains exactly one `|`.

The candidate spans the spaces and the pipe. Its one replacement is `।` when followed by a space, the line end or
the paragraph end, and `। ` when the pipe was glued to the next word. Message: `Use । for a sentence end, not |.`
Kind `Punctuation`. Skipped when it touches a lock (code, commands, tables are locked already). One fix per spot:
the existing overlap rule applies, so it never doubles with another danda slip.

The pipe fix offers `।` even in a document whose majority sentence end is `.`, because the writer meant a danda.

A paragraph with a Markdown table delimiter row (`--- | ---`, `|:---|---:|`, `:-: | ---`) gets no pipe fix at
all, so a pipe table without leading pipes is left alone. Known limit: rows split into separate paragraphs are not
caught, as that needs document-level context.

## Tests (`tests/engine/hindi/dandaSpacing.test.ts`, plus one session test)

Offered: `वह घर गया |` → `वह घर गया।`; `वह घर गया|` → `।`; `वह गया | फिर आया।` → `वह गया। फिर आया।`;
`वह गया|फिर आया।` → `। `; `हाँ | नहीं` (offered, by choice A). Not offered: `घर | समाचार | खेल`; `ls | grep`;
`१२ | ३४`; a pipe inside inline code; a Markdown table row; `| शुरू` at line start. A session test: the fix is
on the card, unticked, and applying it gives `है।`.

## Left to the builder

The regex's exact shape (named constant, one-line comment with an example, no bad backtracking), and where the
one-pipe-per-line check sits.
