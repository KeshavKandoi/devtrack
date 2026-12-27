# Engineering Notes, Trade-Offs & Limitations — #5461

## 1. Why This Implementation Is Necessary

Issue #5461 originally highlighted `"twenty percent"` and `"20 per cent"`. Implementing only a naive suffix/word match exposed three closely linked correctness bugs during review:

1. **Partial decimal tail reuse:** Without consuming `"<whole> point <fraction> percent"` as a unit, `"twenty point five percent"` (or malformed `"twenty point roughly five percent"`) allowed downstream scanners to extract or accept `"five percent"` / `"5%"` as standalone evidence or claims.
2. **Temporal prose collision:** A decimal scan that blindly matched `"point"` misread `"At one point 20% of jobs failed"` or `"Gained one point and saved 5%"`.
3. **Encoding terminology false matches:** `"percent-encoded"` / `"percent-encoding"` next to words or numbers (e.g., RFC 3986 docs) needed a negative lookahead so technical prose is not treated as a percentage unit.

Commits `46126c6b` → `abf0c8b8` → `1aa8df73` address all of these in `src/lib/cv/cv-grounding.ts` without changing prompts, dependencies, schemas, or API contracts.

## 2. Engineering Decisions & Code Review Observations

Observations from auditing `git diff upstream/main..1aa8df73` (no implementation code was modified during this QA consolidation):

1. **Scope vs. complexity trade-off:** `scanDecimalPercentages()` accounts for 73 of the 133 added lines in `src/lib/cv/cv-grounding.ts`. A maintainer may legitimately ask whether spelled decimals belong in #5461 or a follow-up PR; keeping them here prevents shipping a fix where `"twenty point five percent"` silently matches `"5%"`.
2. **Offset-preservation invariant (maintainability risk):** Line 765 computes `text.slice(spelled.index, spelled.end + ratio.length)` against the original `text`, while `spelled.index`/`spelled.end` come from `normalized`. This is currently exact because all three transforms in `scanDecimalPercentages()` are strictly 1:1 character length (`(\d)-` → `$1 `, Unicode dash → `-`, span → `".".repeat(phrase.length)`). Future edits introducing a length-changing replacement would silently mis-slice `ungrounded` labels.
3. **Heuristic temporal guards:** Temporal disambiguation relies on `\bat\s+one\s+$/i`, `!/\bby\s+$/i`, and `whole === 1 && /^(?:by|and|of|in)\s+/i` rather than syntactic parsing. This handles the tested prose cleanly but may miss unusual phrasings.
4. **Equal-length masking:** Masking invalid decimal spans with `.` of identical length is clean, keeps regexes simple, and explains why `length50`–`length2500` actually got faster on candidate.
5. **Stale draft PR #5464 body:** The current GitHub draft description still says _"All 470 CV tests passed"_ and _"Spelled decimals such as 'twenty point five percent' can still be read as five percent"_ — outdated relative to `1aa8df73` (`713` CV tests passed / `4` skipped; spelled decimals fixed). Update PR text after approval.

## 3. Alternatives Considered

| Alternative                                               | Why rejected                                                                                                                                                |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Regex-only patch for `per\s*cent` and single-word numbers | Would miss compound numbers (`twenty-five`), multi-word numbers (`one hundred and one`), and allow `"twenty point five percent"` to reuse `"five percent"`. |
| LLM-based verification pass                               | Violates DevTrack's free-tier/cost constraints (extra tokens, latency, non-determinism, failure modes).                                                     |
| Additional Redis caching of grounding results             | Unnecessary command budget overhead; grounding is pure in-memory CPU taking `<1.4 ms` for a 50-repo profile.                                                |
| Rewriting `matchUnit` / `rawWordBefore` to remove `O(n²)` | Genuine pre-existing issue, but out of scope for #5461; separate PR recommended.                                                                            |

## 4. Deployment Constraints

- DevTrack runs on **Netlify** (Node 22) with **Upstash Redis** rate limiting and **PostgreSQL/Supabase** persistence.
- Candidate adds **zero** Redis calls, DB queries, external API calls, or LLM calls.
- CPU delta on the 50-repo grounding proxy (`resume50`) is ~`507 µs` per fresh generation, and CV generation is normally rate-limited (5 fresh generations/user/hour in production; 24h cache TTL, 10m fallback TTL).
- Netlify's 30-second comment in scheduled routes does not establish a verified deadline for `/api/cv/generate`, and actual deployed instance tier/quota/billing were not inspected.

## 5. Existing Unrelated Bugs (Out of Scope for #5461)

These were observed during audit/QA and intentionally **not** fixed in this branch:

- **A1a (`matchUnit` Markdown/parentheses):** Pre-existing false negatives on Markdown/parenthesized units and false positive on `*pull requests*`.
- **A1b (`isYear`):** Skips `other` units and years `>= 2024`.
- **Pre-existing `O(n²)` in `matchUnit` / `rawWordBefore`:** Accounts for ~97% of runtime on 2,048-word inputs (`470–484 ms` at 4,096 words on both upstream and candidate).
- **320-digit numeric `Infinity` overflow:** Standard `NUMBER` path can emit non-finite numeric evidence on extreme inputs (4 nonfinite cases on both versions in bounds testing).
- **Typed interface non-string `TypeError`:** Direct non-string calls to `findUngroundedClaims` throw `TypeError` on both versions.
- **Cached description object → HTTP 500:** An invalid non-string cached description crashes prompt normalization before grounding runs (reproduced on both versions in recovery tests).
- **`POST /api/cv/generate` request body:** Unbounded `request.json()` and client-supplied `body.analysis` handling remain separate ingestion/security concerns.

## 6. Known Limitations, Scope Exclusions & Remaining Risks

- **Unicode/confusable gap:** Fullwidth digits/signs (`２０%`, `20％`), Arabic-Indic digits (`٢٠٪`), zero-width joiners/spaces (`\u200b`), bidi controls (`\u202e`), and Cyrillic lookalikes (`poіnt`) bypass both upstream and candidate parsers.
- **Numeric policy unchanged:** Downward rounding (`20%` accepted against `25%`), metric-agnostic matching (`20%` latency accepted against `20%` storage), and numeric ranges (`20–30 percent`) retain upstream behavior.
- **Untrusted repository text:** Supporting spelled-out numbers broadens an existing trust rule — e.g., `"ninety percent"` written inside unrelated/injected repository text now supplies `90%` evidence. Grounding is a hallucination guard, not a prompt-injection security boundary.
- **IEEE-754 precision limits:** Values beyond `Number.MAX_SAFE_INTEGER` or long decimal fractions lose precision in JavaScript `Number`.
- **Unrun live validation:** Live Groq/AI provider responses, authenticated browser E2E, and multi-hour soak tests remain unrun. Candidate settled heap stayed higher after the 100-VU loopback spike (`42.9 MiB` vs `22.5 MiB` over a 40s soak); worth monitoring in longer soak testing if future traffic increases sharply.
- **Higher extraction cost (resolved in optimization pass):** Initial `1aa8df73` increased extraction P50 (`+24%` to `+75%` on `profile1`–`profile50`, `+115%` on `authExtract`) and ephemeral allocations (`+42%` B/pair). Rewriting `spelledNumbers()` without intermediate token arrays, adding backward `spelledNumberBefore()` / `integerBefore()`, switching `percentageAfter()` to sticky `/iy`, switching `NUMBER.matchAll` to `NUMBER.exec()`, and guarding normalization regexes reversed the regression — beating upstream on 12/12 P50 latencies, CPU (`-22.9%`), and sampled allocations (`-29.5%`). No caching, Redis, network, or dependency changes were added.
