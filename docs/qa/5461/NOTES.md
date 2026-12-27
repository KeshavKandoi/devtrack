# Engineering Notes, Maintainability & Limitations — #5461

## 1. Implementation Approach (`5aa153b9..7bd4fe74`)

Final PR diff (`upstream/main..7bd4fe74`): **3 files changed, 750 insertions(+), 98 deletions(-)** — exclusively `src/lib/cv/cv-grounding.ts`, `test/cv-grounding.test.ts`, and `test/cv-ai-grounding.test.ts`. No dependencies, prompt changes, schema changes, API changes, Redis calls, DB queries, or caching were added.

Key commits:

- `46126c6b` / `abf0c8b8` / `1aa8df73`: added spelled-out percentages, separated `"per cent"`, decimal percentage parsing with equal-length masking, temporal prose guards, Unicode compound-dash normalization, broken-grouping rejection, and `percent-encoded`/`percent-encoding` exclusion.
- `522cde96`: replaced `spelledNumbers()` token-array allocations with an ASCII char-code scanner, added bounded backward `spelledNumberBefore()` / `integerBefore()`, converted `percentageAfter()` to sticky `/iy`, switched `NUMBER.matchAll()` to `NUMBER.exec()`, added `hasDigitHyphen()` and `hasPossibleSpelledPercent()`, removed 6 redundant module-level RegExps, and replaced unbounded `.split(/\s+/)` in `matchUnit()` / `rawWordBefore()` with bounded loops.
- `7bd4fe74`: removed two generated `.js.map` files from the implementation branch.

## 2. Maintainability & Scope Assessment

Honest code-review concerns on the `750 insertions / 98 deletions`:

1. **File growth & readability:** `src/lib/cv/cv-grounding.ts` grew from ~671 to `1,078` lines. The inlined char-code loops in `spelledNumbers()` and `spelledNumberBefore()` are substantially faster (`-50.4%` CPU, `-62.8%` allocations) and eliminate `O(n²)` scaling, but are denser to read than the original `[...matchAll()].map()` version.
2. **Scope note on `matchUnit()` / `rawWordBefore()`:** Converting these two helpers to bounded loops stays inside `cv-grounding.ts` with identical semantics (`0` diffs on `4,146` real excerpts and `5,000` fuzz inputs), though it fixes a pre-existing `O(n²)` bottleneck outside the original #5461 symptom description. Maintainers should confirm they are happy keeping it in this PR vs splitting it out.
3. **Offset-preservation invariant:** `findUngroundedClaims()` slices the original `text` using offsets from `normalized`. This remains safe only while every transform in `scanDecimalPercentages()` stays strictly 1:1 character length (`(\d)-` → `$1 `, Unicode dash → `-`, span → `".".repeat(phrase.length)`).
4. **Heuristic temporal guards:** Temporal disambiguation relies on `\bat\s+one\s+$/i`, `!/\bby\s+$/i`, and `whole === 1 && /^(?:by|and|of|in)\s+/i` rather than syntactic parsing.
5. **Regex concurrency safety:** Verified `0` `async`/`await`/`yield` in `src/lib/cv/cv-grounding.ts`. All module-level `/g` and `/y` regexes reset `lastIndex` synchronously before non-reentrant loops.
6. **Commit hygiene note:** Commit `522cde96` has a typo in its subject (`improving perfromance`), and `qa/5461-validation-evidence` commit `0d6d7267` briefly included two `.js.map` files (removed in the unstaged working tree). No history was rewritten.

## 3. Remaining Limitations & Unfavorable Results

All unfavorable or incomplete findings are explicitly disclosed here:

- **Median 200-VU stress P95 increased:** `8.63 → 9.00 ms` across 10 alternating rounds (`mean 8.62 ± 1.13 → 9.84 ± 3.11 ms`, including one `R0 opt` outlier at `18.53 ms` whose cause was not independently isolated).
- **300-VU fixed-concurrency workload slower:** `28,514 vs 33,179 req/s`, `P95 17.64 vs 12.61 ms`, `HTTP fail 6.371% vs 4.271%` on `opt` vs `upstream`.
- **HTTP failures & dropped iterations in high-rate k6 runs:** Both `upstream` and `opt` saw HTTP failures starting at `200–500` VUs and `15k–25k/s` arrival rates (up to `11.55%` up / `9.44%` opt at `500` VUs), and `opt` dropped `102` / `268` iterations at `5k` / `15k/s` (vs `0` / `106` up; `752` vs `1,641` at `25k/s`). No OS TCP-backlog telemetry was captured, so loopback socket contention is **not** presented as a proven root cause.
- **Cold-process peak RSS slightly higher:** Pure-runtime peak RSS is **`+1.5%` higher** (`85.05 vs 83.81 MiB`), and unprofiled TS-loader peak RSS is **`+2.0%` higher** (`134.56 vs 131.94 MiB`). Cause was not isolated via V8 space-level diagnostics.
- **`pctWithPoint` micro-group slower:** `1.667 → 1.812 µs` (`+8.7%`, `+0.145 µs` on `38` excerpts) due to full decimal parsing work.
- **13 pre-existing security probe failures remain:** Fullwidth/Arabic digits, zero-width/bidi/lookalike Unicode, floor rounding, metric attribution, prompt injection text, `Number.MAX_SAFE_INTEGER` precision, and `20–30 percent` ranges remain unchanged outside #5461 scope.
- **60-minute soak test NOT completed:** Only shorter `30s` / `45s` local soaks ran.
- **Authenticated browser E2E & live AI evals unverified:** No authenticated CV Playwright spec, credentials, or live AI keys/budget were available (`4` CV live evals skipped inside the `31` total Vitest skips).
- **Local k6 ≠ production capacity:** All k6 figures are local loopback parser+HTTP measurements on Apple M1 Pro, not deployed Netlify capacity.

## 4. Existing Unrelated Bugs (Out of Scope)

- **A1a (`matchUnit` Markdown/parentheses)** and **A1b (`isYear` skipping `other` units and years ≥ 2024)**.
- **320-digit numeric `Infinity` overflow** on the existing `NUMBER` path (`nonfinite: 3` on all 3 versions in bounds tests).
- **Cached description object → HTTP 500** in prompt normalization (before grounding).
- **`POST /api/cv/generate` unbounded request body / client-supplied `body.analysis`**.
- **Untrusted repository prose:** Supporting spelled-out numbers extends an existing trust rule (e.g., `"ninety percent"` in unrelated repo text now supplies `90%` evidence); grounding is not a prompt-injection boundary.
