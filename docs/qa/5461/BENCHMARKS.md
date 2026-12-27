# Benchmarks, Profiling & Load Testing — #5461

Comparative measurements of upstream `main` (`5aa153b9`) vs candidate `1aa8df73` in `src/lib/cv/cv-grounding.ts`. Structured data is stored in [results.json](results.json).

> **Honest summary:** Candidate adds **measurable CPU and ephemeral allocation overhead** on fact extraction (`+24%` to `+75%` median latency on `profile1`–`profile50`, `+115%` on `authExtract`, `+42%` sampled ephemeral bytes/pair in V8 profiling) because `scanDecimalPercentages()` and spelled percentage checks perform extra passes over repository text. It does **not** add a new quadratic term (`scanDecimalPercentages` is `O(n)`), does **not** produce a measurable route-level latency regression in paired k6 reruns, and masks malformed long decimal inputs early (faster on `length50`–`length2500`).

## Environment & Methodology

- **Hardware / runtime:** Apple M1 Pro (`arm64`, 8 cores, 16 GiB RAM, 4.05 GiB heap limit), macOS `27.2.1` (`26B131`), Node `v22.22.3`, V8 `12.4.254.21-node.56`, `pnpm@11.13.1`.
- **Execution:** Single-event-loop local Node processes, zero network calls, zero live AI providers. Both revisions loaded directly from Git objects.
- **Workload harness (recorded corpus runs below):** 1 warm-up round per version + 5 measured rounds, alternating execution order (`upstream, candidate` then `candidate, upstream`), explicit `global.gc()` between rounds. Percentiles are per individual timed call; `ops/s` is median round throughput; `rate CV` is population SD / mean of round rates; CPU sums user + system time.
- **Standalone reproduction:** `node docs/qa/5461/benchmark.ts --bench --scaling` reproduces the same workload shapes using synthetic descriptions (no third-party prose redistributed). Absolute numbers differ slightly from the original fetched-corpus runs below, while the relative cost profile matches.

## 1. Grounding Workload Comparison (Original Corpus Harness)

| Workload      | n/round | P50 µs (up → cand) |  P95 µs (up → cand) |  P99 µs (up → cand) |       Δ P50 (µs / %) | ops/s (up → cand) | rate CV (up → cand) | CPU µs/op (up → cand) |
| ------------- | ------: | -----------------: | ------------------: | ------------------: | -------------------: | ----------------: | ------------------: | --------------------: |
| `profile1`    |  20,000 |        5.67 → 7.04 |         7.25 → 9.00 |       33.71 → 35.67 |   +1.37 (**+24.2%**) | 151,168 → 123,049 |        21.0% → 5.3% |           6.49 → 8.02 |
| `resume1`     |  20,000 |      14.79 → 16.83 |       18.08 → 20.13 |       54.67 → 52.00 |   +2.04 (**+13.8%**) |   60,748 → 53,470 |         3.9% → 2.5% |         16.45 → 18.38 |
| `profile10`   |   3,500 |      40.92 → 67.83 |       53.54 → 81.04 |     177.79 → 199.38 |  +26.92 (**+65.8%**) |   22,395 → 13,951 |         5.6% → 2.6% |         44.70 → 72.37 |
| `resume10`    |   3,500 |    154.17 → 233.08 |     206.75 → 337.29 |     342.75 → 453.08 |  +78.92 (**+51.2%**) |     6,042 → 4,037 |         2.6% → 1.4% |       163.57 → 246.39 |
| `profile50`   |     650 |    218.67 → 382.67 |     329.00 → 541.58 |     454.42 → 684.00 | +164.00 (**+75.0%**) |     4,263 → 2,512 |         4.4% → 4.8% |       235.27 → 401.73 |
| `resume50`    |     650 |  830.00 → 1,322.83 | 1,072.17 → 1,631.46 | 1,204.08 → 2,198.33 | +492.83 (**+59.4%**) |       1,147 → 714 |         3.4% → 4.8% |     862.99 → 1,369.74 |
| `authClaim`   |  40,000 |        1.96 → 1.58 |         2.25 → 2.04 |         4.87 → 3.87 |       -0.38 (-19.2%) | 499,446 → 578,716 |         0.5% → 2.1% |           2.04 → 1.85 |
| `authExtract` |  35,000 |        2.83 → 6.08 |        9.50 → 16.25 |       14.50 → 22.42 |  +3.25 (**+114.7%**) | 276,550 → 139,510 |         1.2% → 1.1% |           3.69 → 7.25 |
| `bullets`     |   1,800 |      22.29 → 23.92 |       26.04 → 29.29 |       29.75 → 38.67 |        +1.62 (+7.3%) |   42,275 → 40,197 |         1.4% → 1.1% |         24.83 → 26.01 |
| `length50`    |   3,600 |        6.33 → 3.17 |         6.71 → 3.42 |         8.58 → 3.71 |       -3.17 (-50.0%) | 149,585 → 299,056 |         0.3% → 1.4% |           6.92 → 3.91 |
| `length500`   |     360 |     125.08 → 23.46 |      135.00 → 26.71 |      251.96 → 45.00 |     -101.62 (-81.2%) |    7,748 → 39,871 |         1.3% → 1.9% |        131.44 → 30.57 |
| `length2500`  |      72 |  2,279.00 → 114.46 |   2,558.25 → 165.96 |   2,669.62 → 391.75 |   -2,164.54 (-95.0%) |       440 → 8,205 |         3.4% → 5.3% |     2,273.03 → 150.40 |

**Interpretation:**

- `profile1`/`profile10`/`profile50` build facts across 1, 10, and 50 repo descriptions; `resumeN` also checks N bullets, N project statements, and a summary.
- `authExtract` shows the sharpest relative regression (+114.7% median, +96.5% CPU/op) because every description runs `scanDecimalPercentages` plus spelled-number checks when `%`/`per cent` appears.
- `length50`/`length500`/`length2500` are faster on candidate only because masking decimal phrases skips downstream quadratic scans — compare correctness outcomes in [RESULTS.md](RESULTS.md), not raw speed alone.

### Separate 8-Line Microbenchmark (100-call batches, 100k ops/round × 5 rounds)

| Task     | Version   | P50 µs/op | P95 µs/op | CPU ms/100k | Post-GC Δ KiB |
| -------- | --------- | --------: | --------: | ----------: | ------------: |
| `claims` | upstream  |     2.315 |     3.584 |      246.17 |          22.6 |
| `claims` | candidate |     1.969 |     3.206 |      211.23 |          30.6 |
| `desc`   | upstream  |     0.755 |     1.413 |       82.98 |          21.2 |
| `desc`   | candidate |     1.601 |     2.635 |      173.06 |          30.5 |
| `plain`  | upstream  |     0.417 |     0.542 |       45.12 |          21.2 |
| `plain`  | candidate |     0.514 |     0.710 |       55.20 |          22.0 |

## 2. CPU Profiling, Memory & GC (100k pairs × 5 rounds, V8 Inspector)

Two separate Node processes (`--expose-gc`), sampled with V8 Inspector CPU and allocation profilers. Medians across 5 rounds after warm-up:

| Version   |      Sampled B/pair |       CPU µs/pair | Post-GC Δ KiB | GC count | Total GC ms | Max GC pause ms | Max RSS MiB |
| --------- | ------------------: | ----------------: | ------------: | -------: | ----------: | --------------: | ----------: |
| upstream  |              14,835 |              6.54 |          19.9 |      331 |       33.19 |            0.71 |        90.9 |
| candidate | 21,066 (**+42.0%**) | 9.76 (**+49.2%**) |          34.1 |      255 |       37.58 |            0.96 |        92.1 |

- **Top CPU sample counts** (`prof-base` vs `prof-final` — counts, not absolute ms):
  - upstream: `matchUnit` (724), `quotedQuantitiesIn` (277), `rawWordBefore` (261), `spelledNumbers` (198), `findUngroundedClaims` (180), `(garbage collector)` (71).
  - candidate: `spelledNumbers` (834), `matchUnit` (602), `quotedQuantitiesIn` (350), `scanDecimalPercentages` (248), `rawWordBefore` (245), `findUngroundedClaims` (153), `(garbage collector)` (117).
- **Top sampled ephemeral allocation frames (bytes across 100k pairs):**
  - upstream: `matchUnit` (626.7 MB), `split` (275.7 MB), `next` (164.2 MB), `spelledNumbers` (108.9 MB).
  - candidate: `next` (549.8 MB), `matchUnit` (499.9 MB), `spelledNumbers` (384.4 MB), `split` (268.9 MB), `scanDecimalPercentages` (46.0 MB).
- **Separate mixed-loop high-water RSS check:** upstream `82,576 KiB` (post-warmup retained `28.8 / 27.8 KiB`) vs candidate `84,272 KiB` (`35.3 / 36.9 KiB`). No isolated-parser unbounded memory leak observed.

## 3. Worst-Case Algorithmic Complexity & Scaling

Input: `"one ".repeat(N) + "point unrelated 5%"` (5 observations per length):

| Repeated words | Upstream median ms | Candidate median ms |      Δ |
| -------------: | -----------------: | ------------------: | -----: |
|            128 |              0.748 |               1.335 | +78.6% |
|            256 |              2.620 |               2.651 |  +1.2% |
|            512 |              8.558 |               8.696 |  +1.6% |
|          1,024 |             31.764 |              31.568 |  -0.6% |
|          2,048 |            133.608 |             121.696 |  -8.9% |
|          4,096 |            470.130 |             483.858 |  +2.9% |

- **New code is linear (`O(n)`):** `scanDecimalPercentages()` alone took `0.77 ms` on `16,402` chars (`4,096` words of `"one "`), `2.85 ms` on `69,632` chars (`"at one point 20% "`), and `5.75 ms` on `167,936` chars (`"Saved twenty point roughly five percent. "`). No catastrophic regex backtracking observed.
- **Pre-existing `O(n²)` bottleneck:** At `2,048` words, temporary instrumentation attributed ~97% of wall time to unchanged `matchUnit` and `rawWordBefore` (`118.12 / 121.15 ms` upstream; `120.28 / 124.09 ms` candidate).

## 4. Local Concurrency, Load, Stress, Spike & Soak (k6 Loopback)

Loopback `127.0.0.1` server running the real `POST` handler, prompt formatter, grounding filter, and Markdown formatter with mocked session, GitHub fixtures, DB, cache, rate/quota checks, and a `1 ms` stubbed AI response (`4` mocked model calls per request). Driven by [load-test.js](load-test.js) with `35 ms` think time and `5 s` timeout.

### Lightweight-double full schedule (`lightbase` upstream vs `light` candidate)

| Phase    | VUs |   s |   rps (up → cand) |    P50 ms |     P95 ms |      P99 ms | CPU % (1 core) | Loop lag P95 ms |  RSS high MiB | Settled heap MiB |
| -------- | --: | --: | ----------------: | --------: | ---------: | ----------: | -------------: | --------------: | ------------: | ---------------: |
| smoke    |   1 |   1 |       24.5 → 23.0 | 4.1 → 6.3 | 6.5 → 10.3 |  6.8 → 14.3 |     7.3 → 10.5 |       6.1 → 7.3 | 107.2 → 109.6 |      16.9 → 17.2 |
| normal   |   5 |   4 |     120.8 → 121.3 | 4.4 → 4.4 |  8.6 → 9.3 | 13.5 → 13.6 |    20.2 → 21.4 |       7.4 → 8.1 | 100.0 → 110.7 |      18.0 → 18.9 |
| load     |  10 |   4 |     259.1 → 255.2 | 2.8 → 3.2 |  6.3 → 6.9 |   9.0 → 8.6 |    23.3 → 28.3 |       6.0 → 6.4 | 109.9 → 111.2 |      18.2 → 20.3 |
| stress   |  25 |   4 |     656.5 → 639.3 | 2.5 → 2.6 |  4.5 → 6.9 | 13.6 → 33.7 |    41.8 → 45.6 |       6.0 → 6.4 | 122.1 → 125.2 |      20.3 → 22.3 |
| peak     |  50 |   3 | 1,326.8 → 1,319.8 | 2.2 → 2.3 |  3.3 → 3.9 |   5.9 → 9.4 |    60.1 → 60.6 |       6.0 → 6.1 | 127.1 → 152.8 |      19.8 → 26.6 |
| spike    | 100 |   3 | 2,642.7 → 2,477.3 | 2.2 → 3.0 | 3.6 → 17.6 | 11.8 → 30.4 |    84.1 → 88.2 |       6.2 → 9.0 | 166.1 → 208.5 |      24.1 → 49.7 |
| recovery |   1 |   2 |       23.9 → 24.5 | 5.3 → 4.1 |  7.0 → 8.4 |  8.0 → 10.2 |     10.1 → 9.1 |       6.6 → 6.4 | 166.2 → 217.3 |      20.3 → 35.0 |
| soak     |   5 |  40 |     128.9 → 123.4 | 2.7 → 3.9 |  6.1 → 7.6 |  8.0 → 12.2 |    10.1 → 16.1 |       6.1 → 6.7 | 166.2 → 217.8 |      22.5 → 42.9 |
| post     |   1 |   3 |       26.1 → 23.5 | 2.3 → 5.7 |  2.7 → 8.6 |  2.9 → 11.1 |     3.6 → 12.3 |       5.8 → 7.0 | 132.3 → 133.3 |      21.5 → 41.8 |

- `lightbase` (upstream): `21,539` requests, `0` HTTP errors, `0` passed / `21,539` failed content checks (`86,156` mocked model calls).
- `light` (candidate): `20,706` requests, `0` HTTP errors, `20,706` passed / `0` failed content checks (`82,824` mocked model calls).
- **Note on settled heap:** Candidate settled heap stayed elevated after the 100-VU spike through the 40s 5-VU soak (`42.9 MiB` vs `22.5 MiB` on upstream); timers returned to zero. A multi-hour soak was not run.
- **Note on earlier heavy harness:** Initial call-recording doubles (`main`: `8,545` reqs, `final`: `8,230` reqs) exceeded `1.5 GiB` heap due to test-double retention; superseded by the lightweight-double runs above. All phase totals are archived in [results.json](results.json).

### Paired reruns (`upstream → candidate → candidate → upstream`)

| Run            | Total requests | Content checks       | 100-VU spike P95 ms | Overall CPU ms/req |
| -------------- | -------------: | -------------------- | ------------------: | -----------------: |
| `paired0main`  |         11,702 | 0 pass / 11,702 fail |                9.86 |              0.503 |
| `paired1final` |         11,712 | 11,712 pass / 0 fail |                6.60 |              0.514 |
| `paired2final` |         11,918 | 11,918 pass / 0 fail |                3.65 |              0.481 |
| `paired3main`  |         11,953 | 0 pass / 11,953 fail |                3.44 |              0.491 |

Paired runs show **no stable route-level latency regression** (`100-VU` P95 overlapped across orders; per-request CPU differed by `±0.01 ms`).

## 5. External API & Infrastructure Cost Analysis

Per 96 controlled public-description route replays (identical on upstream and candidate):

- `96` sessions, `192` DB reads, `96` DB writes, `96` rate checks, `96` quota reservations, `384` mocked model calls, `0` GitHub calls, `0` refunds.
- Candidate adds **zero** new network calls, Redis commands, database queries, LLM calls, or prompt tokens.
- For a 50-repo profile grounding proxy (`resume50`), median CPU overhead is ~`507 µs` per fresh generation (`862.99 → 1,369.74 µs`), negligible relative to LLM API latency and Netlify free-tier/production request timing.
- No dollar estimate is fabricated because actual deployed Netlify plan, concurrency, cache-hit rate, and live token usage were not accessible.
