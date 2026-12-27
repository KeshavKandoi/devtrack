# DevTrack #5461 — CV Percentage Grounding Validation Package

Consolidated, reproducible engineering and QA evidence for **issue #5461** (`[BUG] AI Resume grounding misses "twenty percent" and "20 per cent"`) and **draft PR #5464** (`fix/5461-cv-percentage-grounding`).

> **Scope notice:** This validation covers recognition and numeric grounding of supported English percentage forms in `src/lib/cv/cv-grounding.ts`. It does **not** certify semantic attribution, live LLM output quality, authenticated browser E2E, or production fleet capacity.

## Contents

| File                           | Purpose                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| [README.md](README.md)         | Problem, root cause, solution overview, revisions, environment, reproduction commands                                    |
| [BENCHMARKS.md](BENCHMARKS.md) | Comparative latency, throughput, CPU, allocation/GC, scaling, k6 load, and cost analysis                                 |
| [RESULTS.md](RESULTS.md)       | Evaluation matrices, extraction accuracy, regression suites, fuzz, security, integration/E2E                             |
| [NOTES.md](NOTES.md)           | Engineering decisions, alternatives, deployment constraints, unrelated bugs, limitations                                 |
| [benchmark.ts](benchmark.ts)   | Standalone offline harness (`--eval`, `--bench`, `--scaling`, `--security`, `--fuzz`, `--all`)                           |
| [load-test.js](load-test.js)   | Loopback-only k6 script used for local concurrency/soak phases                                                           |
| [dataset.json](dataset.json)   | 141 public-source provenance records (no third-party prose), synthetic/real/adverse/regression/security cases, fuzz spec |
| [results.json](results.json)   | Structured summary of all recorded measurements, confusion matrices, load phases, and suite outcomes                     |

## Problem & Reproduction

On upstream `main` (`5aa153b9`), `src/lib/cv/cv-grounding.ts` recognized numeric percentages followed by `%` or `percent`, but missed:

1. **Spelled-out percentages** — e.g., `"twenty percent"` was not extracted as evidence or flagged as an ungrounded claim.
2. **Separated `"per cent"`** — e.g., `"20 per cent"` was missed in both evidence extraction and claim checking.
3. **Partial decimal parsing** — e.g., `"twenty point five percent"` could leak `"five percent"` as standalone evidence or accept a claim against `"5%"`.
4. **Percent-encoding false matches** — e.g., `"percent-encoded"` / `"percent-encoding"` next to digits or words could interact with the percentage pattern.

| Example claim                                     | Repository description             | Upstream (`5aa153b9`)   | Candidate (`1aa8df73`)     |
| ------------------------------------------------- | ---------------------------------- | ----------------------- | -------------------------- |
| `Reduced latency by twenty percent.`              | _(empty)_                          | Accepted (FN)           | Flagged (`twenty percent`) |
| `Saved 20 per cent on compute.`                   | `20 users`                         | Accepted (FN)           | Flagged (`20 per cent`)    |
| `Cut CI time by twenty percent.`                  | `CI builds run 20% faster.`        | Accepted                | Accepted                   |
| `Saved 20% on hosting.`                           | `Saved twenty percent on hosting.` | Flagged (FP)            | Accepted                   |
| `Reduced latency by twenty point five percent.`   | `Reduced latency by 20.5%.`        | Flagged / tail mismatch | Accepted                   |
| `Cut costs by twenty point roughly five percent.` | `5%`                               | Accepted (tail reused)  | Flagged                    |
| `At one point 20% of jobs failed.`                | `20%`                              | Accepted                | Accepted                   |
| `Handled two percent-encoded paths.`              | _(empty)_                          | Accepted                | Accepted                   |

## Root Cause

- `NUMBER` matched only `(?:%|percent\b)`, excluding whitespace-separated `per cent`.
- `quotedUnit()` checked `/%|percent/i` instead of `/%|per\s*cent/i`.
- `spelledNumbers()` results were never checked for a trailing percentage token in `quotedQuantitiesIn()` or `findUngroundedClaims()`.
- There was no decimal-percentage pass to consume and mask `"<whole> point <fraction> percent"` spans before downstream numeric and spelled scanners ran.

## Solution & Implementation Overview

Candidate commit `1aa8df73` touches **3 files (`+377 / -9`)** with no dependency, prompt, schema, API, or deployment changes:

| File                           | Delta             | Blob                                       |
| ------------------------------ | ----------------- | ------------------------------------------ |
| `src/lib/cv/cv-grounding.ts`   | `+133 / -9`       | `5ebea6c33e68ae23bd9fc28665c8e4f759d23bdf` |
| `test/cv-ai-grounding.test.ts` | `+33`             | `baa2014c8ee1514dd546f12aab115b6bff5dea68` |
| `test/cv-grounding.test.ts`    | `+220 / -0` (net) | `169ddd78b4405605a33b7e7bd7455f6273179d6a` |

Key changes in `src/lib/cv/cv-grounding.ts`:

- `percentageAfter(text, end)`: matches `%` or `per\s*cent\b(?!-encod(?:ed|ing)\b)`.
- `decimalPercentageValue(whole, fraction)`: parses unambiguous single-digit fractional words/digits after `"point"`, preserving leading zeros and requiring `Number.isSafeInteger(whole)`.
- `scanDecimalPercentages(text, visit)`: normalizes digit hyphens and Unicode compound dashes in place (preserving offsets), records full integer tokens (rejecting broken grouping like `1, 000` or `1,,000`), distinguishes temporal prose (`"At one point 20%..."`, `"one point and saved 5%"`), and masks valid and invalid decimal spans with `.` of equal length so downstream scanners cannot reuse fractional tails.
- Updated `NUMBER` and `quotedUnit()` to handle `per\s*cent` and exclude `percent-encoded` / `percent-encoding`.
- Wired `scanDecimalPercentages()` and spelled percentage checks into both `quotedQuantitiesIn()` and `findUngroundedClaims()`.

## Revisions & Environment

- **Upstream `main`:** `5aa153b9282d5021546814cc7f5df4cf72d0ca5c`
- **Candidate (`fix/5461-cv-percentage-grounding`):** `1aa8df734b21850ea6fb5873ef7b9523d3e33332`
  - `46126c6b` `fix(cv): ground spelled-out percentages and per cent`
  - `abf0c8b8` `fix(cv): enhance decimal percentage grounding and add comprehensive tests`
  - `1aa8df73` `fix(cv): prevent partial percentage parsing and strengthen regression coverage`
- **Recorded test environment:** Node `v22.22.3` (V8 `12.4.254.21-node.56`), Apple M1 Pro (`arm64`, 8 cores, 16 GiB RAM, 4.05 GiB heap limit), macOS `27.2.1` (`26B131`), `pnpm@11.13.1`.

## Prerequisites & Reproduction Commands

Requires a local Git clone containing commits `5aa153b9` and `1aa8df73`, Node 22+, and installed repo dependencies (`typescript` is used by `benchmark.ts` to transpile both revisions from Git objects).

```bash
# Offline evaluation (synthetic, real, adverse, sensitivity, regression + 23 white-box assertions)
node docs/qa/5461/benchmark.ts --eval

# Security/edge-case probes (36 probes) and seeded fuzzing (5,000 cases, seed=5461)
node docs/qa/5461/benchmark.ts --security --fuzz

# Synthetic comparative benchmark and scaling check (no third-party corpus prose required)
node docs/qa/5461/benchmark.ts --bench --scaling

# Run everything in one pass
node docs/qa/5461/benchmark.ts --all

# Compare two custom revisions
node docs/qa/5461/benchmark.ts --upstream <sha> --candidate <sha> --eval

# Focused unit/integration tests in this repository
./node_modules/.bin/vitest run test/cv-grounding.test.ts test/cv-ai-grounding.test.ts

# Static checks (benchmark.ts is included in tsconfig.json and passes strict tsc)
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/eslint src

# Optional: loopback-only k6 load test against a local QA server on 127.0.0.1
k6 run -e URL=http://127.0.0.1:<PORT> -e PRESET=spike docs/qa/5461/load-test.js
```

> **Note on public-source reproduction:** `dataset.json` omits raw third-party repository descriptions and README prose to avoid redistributing third-party content. Each entry retains its public URL, SHA-256 hash of the observed excerpt, branch tip or package/version/sha256 metadata, expected percentage values, and derived probe claims. See [RESULTS.md](RESULTS.md) for the recorded public-source confusion matrices and [NOTES.md](NOTES.md) for known limitations.
