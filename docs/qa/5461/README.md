# DevTrack #5461 — CV Percentage Grounding Validation Package

Consolidated, reproducible engineering and QA evidence for **issue #5461** (`[BUG] AI Resume grounding misses "twenty percent" and "20 per cent"`) and **draft PR #5464** (`fix/5461-cv-percentage-grounding`).

> **Scope notice:** This validation covers recognition, numeric grounding, and performance of supported English percentage forms in `src/lib/cv/cv-grounding.ts`. It does **not** certify semantic attribution, live AI provider output quality, authenticated browser E2E, or deployed production capacity.

## Contents

| File                           | Purpose                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| [README.md](README.md)         | Problem, root cause, final `7bd4fe74` overview, revisions, environment, reproduction commands                |
| [BENCHMARKS.md](BENCHMARKS.md) | Parser-only, 100k-pair memory/CPU/GC, scaling, 10-round 200-VU stress, fixed & arrival-rate k6 matrix        |
| [RESULTS.md](RESULTS.md)       | Recovered `773` public-source evals, `18,475` real-world pairs, synthetic/adverse/fuzz/security, test suites |
| [NOTES.md](NOTES.md)           | Engineering decisions, maintainability assessment, alternatives, unrelated bugs, remaining limitations       |
| [benchmark.ts](benchmark.ts)   | Standalone offline harness (`--eval`, `--bench`, `--scaling`, `--security`, `--fuzz`, `--all`)               |
| [load-test.js](load-test.js)   | Loopback-only k6 script supporting both fixed-VU and constant-arrival-rate modes                             |
| [dataset.json](dataset.json)   | 141 original provenance records + `1,189`-repo / `4,146`-excerpt corpus summary (no third-party prose)       |
| [results.json](results.json)   | Structured summary of all recorded measurements across `5aa153b9`, `1aa8df73`, and `7bd4fe74`                |

## Problem & Reproduction

On upstream `main` (`5aa153b9`), `src/lib/cv/cv-grounding.ts` recognized numeric percentages followed by `%` or `percent`, but missed spelled-out numbers (`"twenty percent"`), separated `"per cent"` (`"20 per cent"`), leaked fractional tails from decimal phrases (`"twenty point roughly five percent"` reusing `"5%"`), and lacked a guard for `percent-encoded` / `percent-encoding`.

| Example claim                                     | Repository description             | Upstream (`5aa153b9`)  | Final (`7bd4fe74`)         |
| ------------------------------------------------- | ---------------------------------- | ---------------------- | -------------------------- |
| `Reduced latency by twenty percent.`              | _(empty)_                          | Accepted (FN)          | Flagged (`twenty percent`) |
| `Saved 20 per cent on compute.`                   | `20 users`                         | Accepted (FN)          | Flagged (`20 per cent`)    |
| `Cut CI time by twenty percent.`                  | `CI builds run 20% faster.`        | Accepted               | Accepted                   |
| `Saved 20% on hosting.`                           | `Saved twenty percent on hosting.` | Flagged (FP)           | Accepted                   |
| `Reduced latency by twenty point five percent.`   | `Reduced latency by 20.5%.`        | Mismatch               | Accepted                   |
| `Cut costs by twenty point roughly five percent.` | `5%`                               | Accepted (tail reused) | Flagged                    |
| `At one point 20% of jobs failed.`                | `20%`                              | Accepted               | Accepted                   |
| `Handled two percent-encoded paths.`              | _(empty)_                          | Accepted               | Accepted                   |

## Revisions & Final PR Diff

- **Upstream `main`:** `5aa153b9282d5021546814cc7f5df4cf72d0ca5c`
- **Previous candidate:** `1aa8df734b21850ea6fb5873ef7b9523d3e33332`
- **Latest implementation (`fix/5461-cv-percentage-grounding` = `origin/fix/5461-cv-percentage-grounding`):** `7bd4fe74a4bb5e63ef21448eaa9e8e6dce9e43a5`
  - `46126c6b` `fix(cv): ground spelled-out percentages and per cent`
  - `abf0c8b8` `fix(cv): enhance decimal percentage grounding and add comprehensive tests`
  - `1aa8df73` `fix(cv): prevent partial percentage parsing and strengthen regression coverage`
  - `522cde96` `improving perfromance`
  - `7bd4fe74` `chore: remove generated source maps`
- **Final PR diff (`upstream/main..7bd4fe74`):** **3 files changed, 750 insertions(+), 98 deletions(-)**
  - `src/lib/cv/cv-grounding.ts` (`595` changed lines; SHA-256 `41dcb924b83bde7cc0007b4b368eec077a24013e2b4910be0cb2b276435256d4`)
  - `test/cv-ai-grounding.test.ts` (`+33`)
  - `test/cv-grounding.test.ts` (`+220`)
- **Recorded environment:** Node `v22.22.3` (V8 `12.4.254.21-node.56`), Apple M1 Pro (`arm64`, 8 cores, 16 GiB RAM), macOS `27.2.1` (`26B131`), `pnpm@11.13.1`, `k6` installed locally.

## Key Results Headline (`5aa153b9` → `7bd4fe74`)

| Metric                                                                      |    Upstream (`5aa153b9`) |                                                            Final (`7bd4fe74`) |
| --------------------------------------------------------------------------- | -----------------------: | ----------------------------------------------------------------------------: |
| Real-world accuracy (`18,475` pairs, `4,037` clean excerpts, `1,189` repos) |                   52.07% |                                                                    **99.92%** |
| Recovered original `773` public-source claims (`141/141` SHA-256 verified)  | 66.24% (`129/141` exact) |                                                 **100.00% (`141/141` exact)** |
| Parser latency (`4,037` real excerpts)                                      |                 2.603 µs |                                                         **1.810 µs (-30.4%)** |
| CPU time (100k pairs, `stripTypeScriptTypes`)                               |             3.99 µs/pair |                                                     **1.98 µs/pair (-50.4%)** |
| Sampled allocations (100k pairs)                                            |            10,267 B/pair |                                                     **3,819 B/pair (-62.8%)** |
| Median 200-VU stress throughput (10 alternating rounds)                     |             29,824 req/s |                                                      **30,356 req/s (+1.8%)** |
| Median 200-VU stress P95 _(unfavorable delta)_                              |              **8.63 ms** |                                                            9.00 ms (+0.37 ms) |
| Median 200-VU stress RSS                                                    |               114.80 MiB |                                                   **101.83 MiB (-12.97 MiB)** |
| Scaling (`4,096` repeated words)                                            |                476.68 ms |                                                    **6.52 ms (73.1× faster)** |
| Full Vitest / `test:node` / `5,000` fuzz                                    |                        — | **7,388 passed (31 skipped) / 59 passed / 0 crashes & 0 diffs vs `1aa8df73`** |

See [RESULTS.md](RESULTS.md) for complete matrices and [NOTES.md](NOTES.md) for all remaining limitations (including the uncompleted 60-minute soak, slower 300-VU run, +1.5%/+2.0% cold-process peak RSS, and 13 pre-existing security probe failures).

## Reproduction Commands

```bash
# Offline evaluation (synthetic, real, adverse, sensitivity, regression + 23 white-box assertions)
node docs/qa/5461/benchmark.ts --eval

# Security/edge-case probes (36) and seeded fuzzing (5,000 cases, seed=5461)
node docs/qa/5461/benchmark.ts --security --fuzz

# Synthetic comparative benchmark and scaling check (upstream 5aa153b9 vs 7bd4fe74)
node docs/qa/5461/benchmark.ts --bench --scaling

# Run all offline checks in one pass
node docs/qa/5461/benchmark.ts --all

# Repository test & static checks
./node_modules/.bin/vitest run test/cv-grounding.test.ts test/cv-ai-grounding.test.ts
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/eslint src

# Optional loopback-only k6 tests (against an isolated 127.0.0.1 server)
k6 run -e URL=http://127.0.0.1:<PORT> -e VUS=200 -e DURATION=4s -e SLEEP_MS=0 docs/qa/5461/load-test.js
k6 run -e URL=http://127.0.0.1:<PORT> -e RATE=15000 -e DURATION=4s docs/qa/5461/load-test.js
```

> **Redistribution note:** `dataset.json` omits third-party repository descriptions, README lines, and release-note text. All raw real-world excerpts used for scoring and k6 payloads were kept outside the repository.
