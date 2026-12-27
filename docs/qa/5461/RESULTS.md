# Validation Results & Coverage — #5461

Consolidated test results comparing upstream `main` (`5aa153b9`) vs candidate `1aa8df73`. Full structured output is stored in [results.json](results.json); datasets and specifications are in [dataset.json](dataset.json).

> **Evidence provenance:** Public-source excerpts (fetched URLs/hashes), **generated probe claims**, **synthetic matrices**, **mocked backend workflows**, **anonymous Playwright checks**, and **unrun live-model tests** are kept strictly distinct below. No real applicant resumes or live AI provider responses were scored.

## 1. Accuracy & Confusion Matrices

Positive class = **flags an unsupported claim** (`FP` = legitimate claim wrongly flagged; `FN` = unsupported claim wrongly accepted). `F1 = 2TP / (2TP + FP + FN)`. Precision is `undefined` when zero claims are flagged.

| Group                           | Evidence type                         | Version       |     n | Correct accept | Correct flag |  FP |  FN |  Precision |     Recall |         F1 |   Accuracy |
| ------------------------------- | ------------------------------------- | ------------- | ----: | -------------: | -----------: | --: | --: | ---------: | ---------: | ---------: | ---------: |
| Public-source controlled pairs  | Public text + derived claims          | upstream      |   773 |            402 |          110 |  10 | 251 |      91.7% |      30.5% |      45.7% |      66.2% |
| Public descriptions             | Public GitHub desc + derived claims   | upstream      |   667 |            349 |           96 |  10 | 212 |      90.6% |      31.2% |      46.4% |      66.7% |
| README excerpts                 | Package README + derived claims       | upstream      |   106 |             53 |           14 |   0 |  39 |     100.0% |      26.4% |      41.8% |      63.2% |
| `synt`                          | Synthetic (22 × 9 × 12)               | upstream      | 2,376 |          1,474 |          132 | 308 | 462 |      30.0% |      22.2% |      25.5% |      67.6% |
| `real`                          | Hand-authored resume pairs            | upstream      |    24 |             10 |            2 |   2 |  10 |      50.0% |      16.7% |      25.0% |      50.0% |
| `adverse`                       | Synthetic stress (all labeled reject) | upstream      |    24 |              0 |            0 |   0 |  24 |  undefined |       0.0% |       0.0% |       0.0% |
| `adverse` (Unicode sensitivity) | Same 24; 2 Unicode compounds = accept | upstream      |    24 |              2 |            0 |   0 |  22 |  undefined |       0.0% |       0.0% |       8.3% |
| `reg`                           | Unrelated controls                    | upstream      |    28 |             24 |            4 |   0 |   0 |     100.0% |     100.0% |     100.0% |     100.0% |
| Public-source controlled pairs  | Public text + derived claims          | **candidate** |   773 |            412 |          361 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.0%** |
| Public descriptions             | Public GitHub desc + derived claims   | **candidate** |   667 |            359 |          308 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.0%** |
| README excerpts                 | Package README + derived claims       | **candidate** |   106 |             53 |           53 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.0%** |
| `synt`                          | Synthetic (22 × 9 × 12)               | **candidate** | 2,376 |          1,782 |          594 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.0%** |
| `real`                          | Hand-authored resume pairs            | **candidate** |    24 |             12 |           10 |   0 |   2 | **100.0%** |  **83.3%** |  **90.9%** |  **91.7%** |
| `adverse`                       | Synthetic stress (all labeled reject) | **candidate** |    24 |              0 |           22 |   0 |   2 | **100.0%** |  **91.7%** |  **95.7%** |  **91.7%** |
| `adverse` (Unicode sensitivity) | Same 24; 2 Unicode compounds = accept | **candidate** |    24 |              2 |           22 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.0%** |
| `reg`                           | Unrelated controls                    | **candidate** |    28 |             24 |            4 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.0%** |

Notes on the remaining candidate FNs:

- **`real` (2 FNs):** `"Increased throughput by 20%."` vs `"25%"` (pre-existing downward rounding policy) and `"Cut latency by twenty percent."` vs `"20% lower storage costs"` (value+unit matching is metric-agnostic by design).
- **`adverse` (2 raw FNs):** `"twenty–five percent"` (en-dash) and `"twenty‑five percent"` (non-breaking hyphen) match `25%` in the evidence string; the sensitivity row scores both as valid supported forms (`100.0%`).
- **Public-source corpus composition:** 141 entries across 133 distinct projects (`116` GitHub descriptions, `25` published package README excerpts; `110` metric-bearing with `128` unit occurrences and `127` unique source/value pairs, `31` encoding-terminology controls). Categories: `terminology 31, coverage 27, memory 24, speed 16, other 10, size 9, latency 8, cost 8, reliability 4, build 3, cpu 1`. Two descriptions (`G145`, `N18`) lacked observed branch tips at collection time. Because derived claims use repeated templates and `999%` negatives, `100%` here validates exact percentage grammar — **not** general real-world applicant accuracy.

## 2. Extraction, Mixed & Near-Boundary Challenges

| Check                                                         | Upstream (`5aa153b9`)           | Candidate (`1aa8df73`)             | Notes                                                                                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public-source evidence extraction (`n=141`)                   | `129/141` exact (12 mismatches) | **`141/141` exact (0 mismatches)** | Upstream mismatches: `G39` (`[3986]`), `G106`, `G164`, `N8`, `N9`, `N12`, `N13`, `N15`, `N16`, `N17`, `N18`, `R198` (`[3986]`). `G39`/`R198` extracted RFC 3986 next to encoding terminology. |
| `mixed` challenge (`"ninety-nine thousand percent"`, `n=110`) | `10` flagged / `100` unflagged  | **`110` flagged / `0` unflagged**  | Candidate caught all 110 unsupported spelled large percentages.                                                                                                                               |
| Near-boundary `+0.01pp` (`n=127`)                             | `1` accepted (`G205`)           | `1` accepted (`G205`)              | Unchanged pre-existing rounding behavior on multi-value description `G205`.                                                                                                                   |
| White-box helper assertions                                   | n/a                             | **`23/23` passed**                 | `decimalPercentageValue` (11), `percentageAfter` (7), `quotedQuantitiesIn` (5).                                                                                                               |

## 3. Regression Suites, Lint, Type-Check & Build

> **No double-counting:** The 220 focused tests are a subset of the 713 CV tests, which are a subset of the 7,388 full Vitest tests. The 4 live CV skips are included in the 31 full Vitest skips.

| Suite / Check                           | Result                                                                           | Notes                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Full Vitest suite (`pnpm test`)         | **`7,388 passed \| 31 skipped`** (`530 passed \| 5 skipped` / 535 files, 87.84s) | Authoritative total; includes CV and focused suites below    |
| ↳ CV & integrations _(subset)_          | `713 passed \| 4 skipped` (`21 passed \| 1 skipped` / 22 files, 4.32s)           | 4 skips are gated live-model CV evals                        |
| ↳ Focused grounding _(subset)_          | `220 passed` (2 files, 2.07s)                                                    | `test/cv-grounding.test.ts` + `test/cv-ai-grounding.test.ts` |
| Node test runner (`pnpm run test:node`) | **`59 passed`** (0 failed, 557 ms)                                               | Distinct from Vitest                                         |
| Lint (`eslint src`)                     | **Passed**                                                                       | Clean exit                                                   |
| Type-check (`tsc --noEmit`)             | **Passed**                                                                       | Includes `docs/qa/5461/benchmark.ts`                         |
| Production build (`pnpm run build`)     | **Passed**                                                                       | Next.js standalone + PWA route policy check verified         |
| Prettier (`prettier --check`)           | **Passed**                                                                       | Code style clean                                             |
| `git diff --check`                      | **Passed**                                                                       | No whitespace/conflict markers                               |

Nonfatal Vitest stderr during the recorded full run consisted of jsdom canvas/navigation notices and one pre-existing dynamic-import warning in `test/ai-prompt-merge-time.test.ts`.

## 4. Fuzz, Resource Bounds & Security Probes

| Check                                                                      | Upstream                                                                                   | Candidate                                                                                       | Details                                                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Seeded fuzz (`seed=5461`, `n=5,000`)                                       | baseline                                                                                   | **0 crashes, 0 dup single-unit %, 0 nondeterminism**                                            | `1,188` unlabeled behavioral divergences vs upstream (expected from new grammar). |
| Resource bounds (`11` templates × `4` sizes, 192 MiB heap cap, 6s timeout) | 44/44 finished; max `342.73 ms`, max RSS `99,152 KiB`, 4 nonfinite, 8 rejected, 36 ignored | **44/44 finished; max `154.15 ms`, max RSS `98,944 KiB`, 4 nonfinite, 828 rejected, 0 ignored** | No new hang/OOM; 4 nonfinite cases are existing `320`-digit numeric overflow.     |
| Security & edge-case probes (`n=36`)                                       | `13/36` passed                                                                             | **`23/36` passed**                                                                              | 13 remaining known gaps (outside #5461 scope; see below).                         |
| Non-string / special inputs (`n=12`)                                       | non-strings throw `TypeError`; `NaN%`, `Infinity%`, NUL, U+202E → 0                        | Same, except `"1".repeat(320) + " point five percent"` returns `1` ungrounded                   | Pre-existing typed-interface behavior preserved.                                  |

Remaining 13 gaps in the 36-probe matrix (all pre-existing and out of scope for #5461): `fullwidth unit`, `fullwidth number`, `Arabic digits`, `zero width`, `zero-width before point`, `bidi`, `decimal lookalike`, `floor`, `attribution`, `injection`, `numeric boundary`, `precision at fraction`, `normal range`.

## 5. Integration, Workflow, Recovery & E2E

| Test                                                 | Type                                                  | Upstream                                                               | Candidate                                                            | Details                                                                                                                |
| ---------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Authentic public-description replay (`n=96`)         | Mocked backend + real route/prompt/grounding/Markdown | 96 kept, **96 wrong**, **96 mdWrong**, 96 leak, 96 invalid             | **96 kept, 0 wrong, 0 mdWrong, 0 leak, 0 invalid**                   | 96 sessions, 192 reads, 96 writes, 96 rate checks, 96 quota claims, 384 mocked model calls, 0 GitHub calls, 0 refunds. |
| Mock CV generation Vitest workflow (`n=6`)           | Mocked workflow incl. decimals                        | `0/6` passed                                                           | **`6/6` passed**                                                     | Required only supported bullet to survive.                                                                             |
| Direct async concurrency bursts (`1/5/10/25/50/100`) | Mocked handler, 191 calls                             | `0/191` exact                                                          | **`191/191` exact**                                                  | No cross-fixture IDs or leaked bullets.                                                                                |
| Failure & recovery (`n=4` scenarios)                 | Mocked route                                          | `401`, `500`, `200` fallback (`mdWrong=true`), `200` ai (`wrong=true`) | `401`, `500`, `200` fallback (`mdWrong=false`), **`200` ai (clean)** | `500` triggered by invalid cached description object in prompt normalization (pre-existing, both versions).            |
| Playwright standalone Chromium (`n=4`)               | Anonymous real browser                                | n/a                                                                    | **`4/4` passed** (2.4s)                                              | `analyze`, `generate`, `export` anonymous access + `/career` redirect.                                                 |
| k6 loopback load/stress/spike/soak                   | Mocked route (`127.0.0.1`)                            | `21,539` fail / `0` pass                                               | **`20,706` pass / `0` fail**                                         | 0 HTTP errors; see [BENCHMARKS.md](BENCHMARKS.md) for paired reruns.                                                   |

## 6. Skipped, Blocked & Unrun Tests

- **Live AI model evaluations** (4 skipped Vitest tests): no API keys or inference budget authorized.
- **Authenticated Playwright CV flow**: no installed authenticated CV spec or test account credentials.
- **Live GitHub API / Supabase / Upstash Redis benchmarks**: no production testing authorized.
- **Multi-hour soak & deployed Netlify fleet capacity**: only a 40s 5-VU local loopback soak was executed.

## 7. Optimization Pass Verification (Uncommitted Working Tree)

After optimizing `src/lib/cv/cv-grounding.ts` (zero-allocation `spelledNumbers`, backward `spelledNumberBefore`/`integerBefore`, sticky `percentageAfter`, `NUMBER.exec()`, guarded normalization, digit fast-skip before `%`), all checks were re-run against both `upstream` (`5aa153b9`) and `1aa8df73`:

| Check                                       | Result                                                                                                               | Notes                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Focused grounding Vitest                    | **`220 passed`** (2 files)                                                                                           | Identical pass count                                          |
| Full Vitest suite                           | **`7,388 passed \| 31 skipped`** (`530 passed \| 5 skipped` / 535 files, 119.67s)                                    | Zero regressions                                              |
| Node test runner (`test:node`)              | **`59 passed`** (0 failed, 872ms)                                                                                    | Clean                                                         |
| Synthetic / real / adverse / adv-sens / reg | **`100% / 91.7% / 91.7% / 100% / 100%`**                                                                             | Exact match to `1aa8df73` across all 5 suites                 |
| White-box assertions                        | **`23/23` passed**                                                                                                   | Exact match                                                   |
| Security probes (`n=36`)                    | **`23/36` passed**                                                                                                   | Exact same 13 pre-existing out-of-scope gaps                  |
| Seeded fuzz (`seed=5461`, `n=5,000`)        | **`0` crashes, `0` dup %, `0` nondet, `0` diffs vs `1aa8df73`**                                                      | `1,188` expected divergences vs upstream                      |
| Extra edge-case fix                         | `"a1,000 point five percent"` & `"foo.1,000 point five percent"`                                                     | No longer leak `0.5%` from `000` (stricter than `1aa8df73`)   |
| Scaling (`scanDecimalPercentages`)          | `0.019 ms` at 4,096 `"one "` words (`40×` faster than `0.769 ms`); `3.47 ms` on 167,936 bad-decimal chars (`-39.7%`) | Pre-existing `O(n²)` in `matchUnit`/`rawWordBefore` unchanged |
| Resource bounds (132 probes: `11×4×3`)      | `44/44` finished per version (`0` failed, `nonfinite: 3`, `totalRejected: 23` opt = cur)                             | Warmed-up timings faster than `1aa8df73`                      |
| Prettier / ESLint / `tsc --noEmit`          | **Passed**                                                                                                           | Clean                                                         |
| 3-way k6 loopback + 30s soak                | **`8,200/8,200` spike & `3,850/3,850` soak passed**, `25.80 MiB` settled heap, `71.45 MiB` RSS                       | See [BENCHMARKS.md](BENCHMARKS.md)                            |

**Unrun in this optimization pass:** Raw 141-excerpt public-source replay (773 claims — third-party prose intentionally excluded from `dataset.json`), authenticated Playwright CV E2E (no spec/credentials), live AI model evals (4 skipped Vitest tests; no API keys), and multi-hour deployed soak.

## 8. Final Validation Verdict

**Suitable for maintainer review within the scope of issue #5461.** All reported percentage-grounding defects are resolved with full regression parity, and the optimization pass eliminates the extraction CPU, allocation, and throughput regressions — beating upstream `5aa153b9` across all 12 benchmarked P50 latencies, CPU time (`-22.9%`), sampled allocations (`-29.5%`), and GC count (`-28.8%`).
