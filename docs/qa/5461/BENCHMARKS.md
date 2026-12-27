# Benchmarks, Memory Profiling & k6 Load Testing — #5461

Comparative measurements across upstream `main` (`5aa153b9`), previous candidate (`1aa8df73`), and final implementation (`7bd4fe74`). Structured data is stored in [results.json](results.json).

> **Important scope note:** All k6 numbers below come from a **local loopback `node:http` server** on Apple M1 Pro without auth, Supabase, Upstash Redis, GitHub API, or AI providers. They **do not** represent deployed production capacity.

## Environment & Methodology

- **Hardware / runtime:** Apple M1 Pro (`arm64`, 8 cores, 16 GiB RAM), macOS `27.2.1` (`26B131`), Node `v22.22.3`, V8 `12.4.254.21-node.56`, `pnpm@11.13.1`, local `k6`.
- **Revisions:** `5aa153b9` (upstream) vs `1aa8df73` (previous candidate) vs `7bd4fe74` (final; `src/lib/cv/cv-grounding.ts` identical to `522cde96`).
- **Loaders:** Reported separately for native `stripTypeScriptTypes` (no TS compiler loaded) and `typescript.transpileModule` (`ts` loader).
- **Dataset:** Real-world parser and k6 benchmarks use the `4,037` clean public GitHub excerpts (`1,189` unique repositories; raw prose kept outside the repo).

## 1. Parser-Only Latency Across All `4,037` Real-World Excerpts

| Group                          |   `n` | Upstream (`5aa153b9`) | Final (`7bd4fe74`) |                 Δ |
| ------------------------------ | ----: | --------------------: | -----------------: | ----------------: |
| `all`                          | 4,037 |              2.603 µs |       **1.810 µs** |        **-30.4%** |
| `noPct`                        | 2,087 |              2.047 µs |       **1.278 µs** |        **-37.5%** |
| `pctNoPoint`                   | 1,912 |              3.677 µs |       **2.160 µs** |        **-41.3%** |
| `pctWithPoint` _(unfavorable)_ |    38 |          **1.667 µs** |           1.812 µs | +8.7% (+0.145 µs) |
| `noDash`                       | 2,065 |              2.140 µs |       **1.384 µs** |        **-35.3%** |
| `withDash`                     | 1,972 |              2.647 µs |       **1.866 µs** |        **-29.5%** |

_Historical comparison:_ Before `522cde96`/`7bd4fe74`, `pctNoPoint` regressed `+7.6%` (`3.262 → 3.509 µs`) and `all` regressed `+7.6%` (`2.477 → 2.666 µs`). Removing redundant `PERCENT_SUFFIX_SCAN_RE` and `DIGIT_HYPHEN_RE` passes plus bounding `matchUnit`/`rawWordBefore` reversed both.

## 2. 100k-Pair CPU, Allocations & Cold-Process Peak RSS

Isolated Node processes, 1 warm-up + 5 measured rounds per mode:

| Loader                   | Version                 |       Peak RSS MiB | Peak `heapUsed` MiB |     CPU `µs/pair` |     Sampled B/pair |
| ------------------------ | ----------------------- | -----------------: | ------------------: | ----------------: | -----------------: |
| `stripTypeScriptTypes`   | `upstream` (`5aa153b9`) |          **83.81** |               11.39 |              3.99 |             10,267 |
| `stripTypeScriptTypes`   | `1aa8df73`              |              83.98 |               10.12 |              4.91 |             12,606 |
| `stripTypeScriptTypes`   | **`7bd4fe74`**          |  **85.05 (+1.5%)** |   **9.96 (-12.6%)** | **1.98 (-50.4%)** | **3,819 (-62.8%)** |
| `ts` loader (unprofiled) | `upstream` (`5aa153b9`) |         **131.94** |           **32.54** |              3.85 |                n/a |
| `ts` loader (unprofiled) | `1aa8df73`              |             133.48 |               32.25 |              4.95 |                n/a |
| `ts` loader (unprofiled) | **`7bd4fe74`**          | **134.56 (+2.0%)** |       33.61 (+3.3%) | **1.99 (-48.3%)** |                n/a |

**What is measured vs. unverified:**

- **Measured:** Pure-runtime peak RSS is `+1.24 MiB` (`+1.5%`) higher and TS-loader unprofiled peak RSS is `+2.62 MiB` (`+2.0%`) higher on `7bd4fe74` in these single-process runs, while JS `heapUsed` (`strip` mode) is **lower** (`9.96` vs `11.39 MiB`), sampled allocations are **-62.8% lower** (`3,819` vs `10,267 B/pair`), and CPU is **-50.4% lower** (`1.98` vs `3.99 µs/pair`).
- **Measured earlier (`HeapProfiler` artifact):** Loading `require("typescript")` added ~45–48 MiB before running any code, and identical `upstream` code varied from `111.64` to `134.50 MiB` after `global.gc()` across repeated runs. The earlier single-run `101.2 vs 135.3 MiB` comparison was not reproducible under identical repeated runs (prior `ts` + `HeapProfiler` 3-run medians: `177.8` up / `190.1` `1aa8df73` / `160.3` pre-`matchUnit` opt).
- **Not independently verified:** Whether the remaining `+1.5%` / `+2.0%` cold-process peak RSS is caused purely by V8 code-space page commitment has **not** been isolated with V8 `--trace-gc-verbose` or space-level heap statistics.

## 3. Scaling Benchmark (`"one ".repeat(N) + "point unrelated 5%"`)

Median of 5 measured runs after 1 warm-up:

| Repeated words | Upstream (`5aa153b9`) |    `1aa8df73` | Final (`7bd4fe74`) | Speedup vs upstream |
| -------------: | --------------------: | ------------: | -----------------: | ------------------: |
|            128 |               0.72 ms |       0.73 ms |        **0.21 ms** |                3.4× |
|            256 |               2.26 ms |       2.56 ms |        **0.41 ms** |                5.5× |
|            512 |               8.14 ms |       8.19 ms |        **0.81 ms** |               10.0× |
|          1,024 |              31.88 ms |      31.16 ms |        **1.63 ms** |               19.6× |
|          2,048 |             122.10 ms |     122.42 ms |        **3.35 ms** |               36.4× |
|      **4,096** |         **476.68 ms** | **504.76 ms** |        **6.52 ms** |           **73.1×** |

Bounding `matchUnit()` and `rawWordBefore()` to avoid full-line substring copies and `.split(/\s+/)` removed the quadratic growth across this input shape.

## 4. 10-Round Alternating 200-VU k6 Stress Test (3s/round, `4,037` Real Excerpts)

Alternating order (`up, opt` then `opt, up`) with isolated Node servers (`stripTypeScriptTypes`) and `monitorEventLoopDelay({ resolution: 1 })`:

| Metric                               | Upstream median (mean ± SD, min–max)   | Final median (mean ± SD, min–max)          |                Δ median |
| ------------------------------------ | -------------------------------------- | ------------------------------------------ | ----------------------: |
| **Throughput (req/s)**               | 29,824 (29,315 ± 2,381, 23,064–32,022) | **30,356** (29,008 ± 4,403, 16,775–32,939) |               **+1.8%** |
| **P50 latency (ms)**                 | 5.06 (5.05 ± 0.16, 4.74–5.33)          | **4.98** (4.93 ± 0.23, 4.63–5.36)          |               **-1.6%** |
| **P95 latency (ms)** _(unfavorable)_ | **8.63** (8.62 ± 1.13, 6.84–10.85)     | 9.00 (9.84 ± 3.11, 7.54–18.53)             |    **+4.3% (+0.37 ms)** |
| **Event-loop delay P95 (ms)**        | 6.69 (6.76 ± 0.88, 5.36–8.95)          | **6.64** (7.24 ± 1.69, 6.17–12.03)         |                   -0.7% |
| **CPU (% of 1 core)**                | 87.7 (85.4 ± 5.1, 70.9–89.5)           | 86.7 (83.6 ± 8.8, 59.1–90.6)               |                 -1.0 pp |
| **GC count**                         | 140 (136.8 ± 11.5, 104–148)            | **114** (109.4 ± 16.6, 63–124)             |              **-18.6%** |
| **GC total time (ms)**               | 59.6 (63.8 ± 13.4, 50.5–101.7)         | **50.3** (53.0 ± 10.6, 40.8–73.2)          |              **-15.6%** |
| **RSS (MiB)**                        | 114.80 (107.27 ± 15.35, 77.38–119.64)  | **101.83** (93.01 ± 12.00, 79.13–107.94)   | **-11.3% (-12.97 MiB)** |
| **Heap used (MiB)**                  | 21.78 (21.13 ± 3.66, 16.30–26.74)      | **18.82** (18.26 ± 1.81, 14.50–20.60)      |  **-13.6% (-2.96 MiB)** |

_Outlier disclosure:_ Round `R0 opt` recorded `cpu=59.1%`, `rps=16,775`, `p95=18.53 ms`, `eldMax=136.31 ms`. The cause of that outlier was not independently isolated; all 10 rounds are included in the statistics above.

## 5. Repeated k6 Matrix — Fixed-Concurrency & Constant Arrival-Rate (`4,037` Real Excerpts)

Each phase ran `4s` per mode (`stripTypeScriptTypes`, loopback `127.0.0.1`, independent exact-extraction check):

| Mode / Level               | Ver     |    Reqs |      req/s | Dropped | HTTP fail % | Check fail |    P50 ms |    P95 ms | CPU % | ELD P95 ms | GC (ms)        |   RSS MiB |  Heap MiB |
| -------------------------- | ------- | ------: | ---------: | ------: | ----------: | ---------: | --------: | --------: | ----: | ---------: | -------------- | --------: | --------: |
| Fixed `100` VUs            | up      | 117,359 |     25,622 |       0 |      0.000% |      7,166 |      2.56 |      6.23 |  75.2 |       4.58 | 178 (66.9)     |     81.84 |     14.24 |
| Fixed `100` VUs            | **opt** | 139,163 | **31,449** |       0 |      0.000% |        454 |  **2.35** |  **5.19** |  84.9 |   **3.68** | **167** (70.1) |    101.39 |     17.40 |
| Fixed `200` VUs            | up      | 142,714 |     32,183 |       0 |      1.324% |     10,473 |      4.87 |      8.90 |  89.4 |       6.22 | 172 (65.7)     |    113.28 |     22.32 |
| Fixed `200` VUs            | **opt** | 150,201 | **33,976** |       0 |  **0.669%** |      1,483 |  **4.64** |  **8.81** |  90.6 |   **5.84** | **147 (57.2)** | **96.94** | **17.95** |
| Fixed `300` VUs _(slower)_ | **up**  | 148,147 | **33,179** |       0 |  **4.271%** |     15,035 |  **7.39** | **12.61** |  89.4 |   **8.89** | 142 (75.6)     |    114.64 |     19.41 |
| Fixed `300` VUs _(slower)_ | opt     | 126,878 |     28,514 |       0 |      6.371% |      8,472 |      8.30 |     17.64 |  80.8 |      11.10 | **115 (54.0)** | **92.38** | **13.55** |
| Fixed `500` VUs            | up      | 126,391 |     27,855 |       0 |     11.550% |     21,505 |     13.01 |     27.08 |  74.0 |      16.89 | 111 (120.0)    |     95.72 |     18.95 |
| Fixed `500` VUs            | **opt** | 142,999 | **31,944** |       0 |  **9.441%** |     13,921 | **12.25** | **25.54** |  81.2 |  **15.56** | **100 (88.0)** |    100.80 | **16.62** |
| Arrival `5,000/s`          | up      |  20,000 |      4,510 |   **0** |      0.000% |      1,238 |  **0.08** |  **0.21** |  24.3 |   **1.15** | 41 (11.9)      |     93.41 |     15.47 |
| Arrival `5,000/s`          | opt     |  19,899 |  **4,516** |     102 |      0.000% |         67 |      0.09 |      4.79 |  28.6 |       1.21 | **34 (11.7)**  | **75.98** | **11.69** |
| Arrival `15,000/s`         | up      |  59,896 |     13,356 | **106** |      0.404% |      3,893 |      0.10 |      2.69 |  58.8 |       1.25 | 111 (33.7)     |     99.52 |     17.74 |
| Arrival `15,000/s`         | **opt** |  59,733 | **13,459** |     268 |  **0.266%** |        352 |  **0.09** |  **1.11** |  58.1 |   **1.18** | **90 (23.5)**  |    100.13 | **12.44** |
| Arrival `25,000/s`         | up      |  98,361 |     22,140 |   1,641 |      0.799% |      6,745 |      0.13 |      7.76 |  76.8 |       2.12 | 138 (49.4)     |    112.02 |     12.69 |
| Arrival `25,000/s`         | **opt** |  99,249 | **22,452** | **752** |  **0.708%** |      1,029 |  **0.12** |  **6.48** |  76.9 |   **1.81** | **120 (42.4)** |    118.58 |     15.75 |

**Unfavorable findings reported plainly:**

- At **Fixed `300` VUs**, `opt` was slower (`28,514 vs 33,179 req/s`; `P95 17.64 vs 12.61 ms`; `HTTP fail 6.371% vs 4.271%`).
- HTTP failures occurred on **both** `upstream` and `opt` starting at `200–500` VUs and `15k–25k/s` arrival rates (up to `11.55%` on `upstream` and `9.44%` on `opt` at `500` VUs). No OS socket-level instrumentation (`netstat`/TCP backlog metrics) was captured, so loopback socket contention is a **hypothesis, not a proven root cause**.
- In arrival-rate runs, `opt` recorded `102` dropped iterations at `5,000/s` (vs `0` on `up`) and `268` at `15,000/s` (vs `106` on `up`), while dropping fewer at `25,000/s` (`752` vs `1,641`).
- Non-zero `checkFail` values in `opt` combine HTTP failures (at higher VUs/rates) with the `13/4,037` (`0.32%`) excerpts where the independent Python oracle differed from JS (see [RESULTS.md](RESULTS.md)).

## 6. Prior 45s Soak & Infrastructure Impact

- **60-minute soak status:** **Not completed.** Only shorter local soaks ran (`30s` and `45s` per mode). Earlier `45s` `20`-VU loopback soak (pre-`matchUnit` optimization): `1,401,065` reqs at `30,822 req/s`, `P95 1.05 ms`, `GC 1,836`, post-soak RSS `77.90 MiB` (`heapStart/Mid/End: 34.0 / 30.9 / 43.2 MiB`).
- **External API & infrastructure overhead:** **Zero** additional GitHub API calls, Redis commands, database queries, AI calls, prompt tokens, or dependencies.
