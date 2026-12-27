# Validation Results & Coverage — #5461

Consolidated validation results comparing upstream `main` (`5aa153b9`), previous candidate (`1aa8df73`), and final implementation (`7bd4fe74`). Full structured records live in [results.json](results.json); provenance and synthetic specifications live in [dataset.json](dataset.json).

> **Evidence distinction:** Authentic public repository excerpts (GitHub descriptions, README lines, release notes) are explicitly separated from **templated probe claims**, **synthetic matrices**, **mocked backend workflows**, **anonymous Playwright checks**, and **unrun live-model / authenticated E2E evaluations**. No real applicant resumes or live AI provider responses were scored.

## 1. Large Real-World Corpus (`1,189` Repos, `4,037` Clean Excerpts, `18,475` Pairs)

- **Source material (authentic):** `1,189` unique public GitHub repositories (`1,205` queried), `4,146` unique excerpts (`2,787` README, `1,166` descriptions, `193` release notes); `4,037` clean excerpts scored (`109` ambiguous skipped from exact-oracle scoring). Includes `1,518` percentage-bearing, `330` spelled/`per cent`, `44` decimal-word, `421` encoding-terminology, `267` Unicode punctuation, `94` grouped-number, and `2,519` non-percentage control excerpts.
- **Evaluation claims (generated probes):** Paired with templated positive/negative probe claims labeled by an independent Python oracle (not `cv-grounding.ts`). Broken down in `dataset.json` (`authentic_pos_*`, `authentic_neg_*`, `authentic_ctrl_*`).

| Version                 |         Exact Extraction | Correct Accept | Correct Flag |    FP |    FN |  Precision |     Recall |         F1 |   Accuracy |
| ----------------------- | -----------------------: | -------------: | -----------: | ----: | ----: | ---------: | ---------: | ---------: | ---------: |
| `upstream` (`5aa153b9`) |     3,789/4,037 (93.86%) |          5,996 |        3,624 | 2,005 | 6,850 |     64.38% |     34.60% |     45.01% |     52.07% |
| `1aa8df73`              | **4,024/4,037 (99.68%)** |          7,987 |       10,473 |    14 |     1 | **99.87%** | **99.99%** | **99.93%** | **99.92%** |
| **`7bd4fe74`**          | **4,024/4,037 (99.68%)** |          7,987 |       10,473 |    14 |     1 | **99.87%** | **99.99%** | **99.93%** | **99.92%** |

- **Differential parity (`1aa8df73` vs `7bd4fe74`) across all `4,146` raw excerpts (incl. ambiguous):** **`0` differences**.
- **Oracle disagreement sample (`13/4,037`):** CJK text where JS matched properly (`23.7%`, `50%` adjacent to CJK characters), mixed fraction (`98 and 3 / 4 percent`), Devanagari numerals (`"२५%"`), and slash-choice list (`5 / 10 / 15 / 20 %`).

## 2. Recovered Original `773` Public-Source Evaluations (`141/141` SHA-256 Verified)

Cryptographically recovered all **116/116** GitHub descriptions (`gh api graphql`, `0` drifted, `0` missing) and **25/25** pnpm README lines (`node_modules/.pnpm`, exact SHA-256 match):

| Version                 |           Exact Extraction | Correct Accept | Correct Flag |  FP |  FN |  Precision |     Recall |         F1 |    Accuracy |
| ----------------------- | -------------------------: | -------------: | -----------: | --: | --: | ---------: | ---------: | ---------: | ----------: |
| `upstream` (`5aa153b9`) |    129/141 (12 mismatches) |            402 |          110 |  10 | 251 |      91.7% |      30.5% |      45.7% |      66.24% |
| `1aa8df73`              | **141/141** (0 mismatches) |            412 |          361 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.00%** |
| **`7bd4fe74`**          | **141/141** (0 mismatches) |            412 |          361 |   0 |   0 | **100.0%** | **100.0%** | **100.0%** | **100.00%** |

_Note:_ The 773 probe claims are template-derived (including `999%` negatives), so `100%` validates exact percentage grammar rather than general applicant-resume accuracy.

## 3. Synthetic, Representative, Stress & Control Matrices

| Group (`n`)                   |                         Type |   Upstream | `1aa8df73` |                                   **`7bd4fe74`** |
| ----------------------------- | ---------------------------: | ---------: | ---------: | -----------------------------------------------: |
| `synt` (`2,376`)              |      Synthetic (22 × 9 × 12) |  67.6% acc |     100.0% |                                       **100.0%** |
| `real` (`24`)                 |   Hand-authored resume pairs |  50.0% acc |      91.7% | **91.7%** _(2 pre-existing rounding/metric FNs)_ |
| `adverse` (`24`)              |  Stress (all labeled reject) |   0.0% acc |      91.7% |          **91.7%** _(2 valid Unicode compounds)_ |
| `adverse` (sensitivity, `24`) | 2 Unicode compounds = accept |   8.3% acc |     100.0% |                                       **100.0%** |
| `reg` (`28`)                  |           Unrelated controls | 100.0% acc |     100.0% |                                       **100.0%** |

## 4. Regression Suites, Fuzz, Security & Build (`7bd4fe74`)

> **No double-counting:** The 220 focused tests are a subset of the 713 CV tests, which are a subset of the 7,388 full Vitest tests. The 4 live CV skips are included in the 31 total skips.

| Check                                                              | Result                                                                              | Notes                                                                          |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Full Vitest suite (`vitest run`)                                   | **`7,388 passed \| 31 skipped`** (`530 passed \| 5 skipped` / 535 files, 97.69s)    | Authoritative total                                                            |
| ↳ Focused grounding (`cv-grounding` + `cv-ai-grounding`)           | `220 passed` (2 files, 2.21s)                                                       | Verified directly on `7bd4fe74`                                                |
| Node test runner (`test:node`)                                     | **`59 passed`** (0 failed, 563 ms)                                                  | Distinct from Vitest                                                           |
| White-box assertions                                               | **`23/23` passed**                                                                  | `decimalPercentageValue` (11), `percentageAfter` (7), `quotedQuantitiesIn` (5) |
| Seeded fuzz (`seed=5461`, `n=5,000`)                               | **`0` crashes, `0` dup single-unit %, `0` nondeterminism, `0` diffs vs `1aa8df73`** | `1,188` expected divergences vs upstream                                       |
| Security & edge-case probes (`n=36`)                               | **`23/36` passed** _(13 pre-existing failures)_                                     | Identical to `1aa8df73` (upstream was `13/36`)                                 |
| Prettier / ESLint (`eslint src`) / `tsc --noEmit`                  | **Passed**                                                                          | Clean                                                                          |
| Production build (`next build --webpack` + standalone + PWA check) | **Passed**                                                                          | `67/67` static pages; PWA policy verified                                      |

**Remaining 13 pre-existing security probe failures (out of scope for #5461):** `fullwidth unit`, `fullwidth number`, `Arabic digits`, `zero width`, `zero-width before point`, `bidi`, `decimal lookalike`, `floor`, `attribution`, `injection`, `numeric boundary`, `precision at fraction`, `normal range`.

## 5. Integration, Workflow & Unverified Coverage

- **Verified earlier at `1aa8df73` (identical grounding behavior to `7bd4fe74`):** Mocked public-description route replay (`96/96` clean vs `0/96` upstream), mock CV generation Vitest workflow (`6/6` vs `0/6`), direct async bursts (`191/191`), resource bounds (`44/44` finished per version under 192 MiB heap cap), anonymous Chromium Playwright (`4/4` access/redirect checks).
- **Unrun / unverified:**
  - **60-minute wall-clock soak test** (only shorter 30s/45s local soaks ran).
  - **Authenticated browser E2E** (no authenticated CV Playwright spec or credentials).
  - **Live AI model evaluations** (4 skipped Vitest evals; no API keys/budget).
  - **Production fleet / real user load** (no access to deployed Netlify, Supabase, or Upstash capacity).
