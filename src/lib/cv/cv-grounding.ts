/**
 * cv-grounding.ts
 *
 * The CV prompts tell the model to use only the numbers we give it, but a
 * prompt is a request, not a guarantee. This checks the text that ends up
 * on the resume: every number the AI attaches to a quantity ("12 pull
 * requests", "40%", "3x", "10,000 users", "5+ years") has to trace back to
 * the user's GitHub data, or the caller drops that line.
 *
 * Only quantities are checked. Version numbers ("React 18", "Python 3.11")
 * and labels ("level 2") are left alone, so honest lines aren't dropped.
 *
 * @module cv-grounding
 */

import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

type Kind = "prs" | "lines" | "commits" | "repos" | "reviews" | "other";

interface QuotedQuantity {
  value: number;
  unit: string;
}

export interface GroundingFacts {
  prs: number[];
  lines: number[];
  /** Additions minus deletions, which only a "net" count can claim. */
  netLines: number[];
  commits: number[];
  reviews: number[];
  /** No count of repositories above this is true. */
  maxRepos: number;
  /** Quantities in repo descriptions, with their unit (not reusable as other metrics). */
  quoted: QuotedQuantity[];
  /** Lowercase tech names: a number after one is a version, not a count. */
  versioned: Set<string>;
}

// artifact nouns that can grammatically follow a version or label
// ("Vue 3 components", "Next.js 14 App Router pages", "level 2 issues").
const VERSION_COMPATIBLE_OTHER_RE =
  /^(?:components?|pages?|screens?|features?|test cases?|tests?|bugs?|issues?|tickets?|files?|modules?|apis?|endpoints?|services?|microservices?|queries)\b/;

// Pure quantity/scale/time nouns that never modify a library version.
const QUANTITY_OTHER_RE =
  /^(?:users?|customers?|clients?|people|developers?|engineers?|contributors?|members?|teammates?|stars?|downloads?|installs?|visitors?|requests?|transactions?|records?|ms|milliseconds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/;

// Units we send numbers for. Anything else ("users", "%", "years") never
// appears in the data, so it can only be true if the user's own repo text
// says it.
const UNITS: Array<[Kind, RegExp, boolean]> = [
  ["prs", /^(?:pull|merge) requests?\b|^prs?\b/, false],
  ["lines", /^(?:lines?|loc|sloc|additions?|deletions?)\b/, false],
  ["commits", /^commits?\b/, false],
  ["repos", /^(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b/, false],
  ["reviews", /^(?:code )?reviews?\b/, false],
  ["other", VERSION_COMPATIBLE_OTHER_RE, true],
  ["other", QUANTITY_OTHER_RE, false],
];

// Words that end a run of describing words between a number and its unit.
const FUNCTION_WORDS = new Set(
  "a an the of to in on at for from by with and or but nor as than per via into onto over under across about after before during while that which who whose its it their our my his her your this these those".split(
    " "
  )
);

// Tech names that also appear as everyday lowercase English words ("next 6
// months", "on the go 5 days"); only treated as tech names when capitalized or
// punctuated (e.g. "Next", "Next.js", "Go", "C++", "ES6").
const AMBIGUOUS_TECH = new Set(["c", "es", "go", "next"]);

const COMMON_TECH =
  "angular android bootstrap c c# c++ css django docker ecmascript es express gpt go html http ios java javascript kotlin laravel llama mongodb mysql next next.js node node.js nuxt oauth php postgres postgresql python rails react redis ruby rust spring svelte swift tailwind typescript ubuntu unity vite vue vue.js webpack".split(
    " "
  );

// "version 2", "level 2": the number names something, it doesn't count it.
const LABELS =
  "v version level tier phase step stage sprint week day part round gen generation milestone".split(
    " "
  );

// Spelled-out quantities ("thirty pull requests", "two hundred fifty
// users") are checked like digits. The word list used to stop at "twenty",
// so a larger number written in words was never checked at all, and a
// compound such as "twenty-five" was read as its parts instead of 25.
const SPELLED_ONES = new Map<string, number>(
  Object.entries({
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
  })
);

const SPELLED_TENS = new Map<string, number>(
  Object.entries({
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
  })
);

const SPELLED_SCALES = new Map<string, number>(
  Object.entries({
    thousand: 1_000,
    million: 1_000_000,
    billion: 1_000_000_000,
  })
);

interface SpelledNumber {
  value: number;
  /** The phrase as written, e.g. "twenty-five" or "two hundred fifty". */
  phrase: string;
  index: number;
  /** Offset just past the phrase. */
  end: number;
}

const DIGIT_HYPHEN_RE = /(\d)-(?=[a-z])/gi;
const UNICODE_DASH_RE = /[\u2010-\u2014\u2212]/;
const UNICODE_DASH_JOIN_RE = /(?<=[a-z])[\u2010-\u2014\u2212](?=[a-z])/gi;
const PER_CENT_RE = /per\s*cent\b/i;
const POINT_WORD_RE = /\bpoint\b/i;
const PERCENT_AFTER_STICKY_RE =
  /(?:\s*%|(?:\s+|-)per\s*cent\b(?!-encod(?:ed|ing)\b))/iy;
const PERCENT_SUFFIX_SCAN_RE =
  /%|(?<![a-z])per\s*cent\b(?!-encod(?:ed|ing)\b)/gi;
const DECIMAL_SCAN_TOKEN_RE =
  /\bpoint\b|%|(?<![a-z])per\s*cent\b(?!-encod(?:ed|ing)\b)|[;!?]|\.(?=\s+[a-z])/gi;
const VALID_INT_RE = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;
const AT_ONE_RE = /\bat\s+one\s+$/i;
const BY_RE = /\bby\s+$/i;
const BAD_DECIMAL_START_RE = /^(?:by|and|of|in)\s+/i;
const WS_HYPHEN_RE = /^[\s-]+$/;
const NON_DIGIT_RUN_RE = /^\d+$/;
const FRACTION_SPLIT_RE = /[\s-]+/;
const SENTENCE_STOP_RE = /^[;!?.]$/;
const LETTER_RE = /[a-z]/i;

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isWsOrHyphenChar(code: number): boolean {
  return (
    code === 32 || code === 45 || (code >= 9 && code <= 13) || code === 160
  );
}

function isJoinedSpan(text: string, start: number, end: number): boolean {
  if (start >= end) return false;
  for (let i = start; i < end; i++) {
    const code = text.charCodeAt(i);
    if (!isWsOrHyphenChar(code)) {
      return code > 127 ? WS_HYPHEN_RE.test(text.slice(start, end)) : false;
    }
  }
  return true;
}

function isSpelledStartChar(code: number): boolean {
  const lower = code | 32;
  return (
    lower === 97 || // a
    lower === 101 || // e
    lower === 102 || // f
    lower === 110 || // n
    lower === 111 || // o
    lower === 115 || // s
    lower === 116 || // t
    lower === 122 // z
  );
}

function isAnySpelledWord(word: string): boolean {
  return (
    word === "a" ||
    word === "an" ||
    word === "and" ||
    word === "hundred" ||
    SPELLED_ONES.has(word) ||
    SPELLED_TENS.has(word) ||
    SPELLED_SCALES.has(word)
  );
}

function nextAsciiWord(
  text: string,
  from: number,
  limit: number
): [number, number] | null {
  let i = from;
  while (i < limit && !isAsciiLetter(text.charCodeAt(i))) i++;
  if (i >= limit) return null;
  let end = i + 1;
  while (end < limit && isAsciiLetter(text.charCodeAt(end))) end++;
  return [i, end];
}

function prevAsciiWord(text: string, before: number): [number, number] | null {
  let end = before;
  while (end > 0 && isWsOrHyphenChar(text.charCodeAt(end - 1))) end--;
  if (end === 0 || !isAsciiLetter(text.charCodeAt(end - 1))) return null;
  let start = end - 1;
  while (start > 0 && isAsciiLetter(text.charCodeAt(start - 1))) start--;
  return [start, end];
}

/**
 * Every spelled-out number in `text`, parsed as the quantity it names:
 * "twenty-five" is 25, "one hundred and twenty-three" is 123, "a hundred"
 * is 100. Words that cannot continue a number end the phrase, so "one of
 * the first features" is just "one" and "two-factor" is just "two".
 */
function spelledNumbers(
  text: string,
  from = 0,
  limit = text.length
): SpelledNumber[] {
  const numbers: SpelledNumber[] = [];
  let pos = from;

  while (pos < limit) {
    // Advance directly to the next ASCII letter word without allocating match arrays.
    while (pos < limit && !isAsciiLetter(text.charCodeAt(pos))) pos++;
    if (pos >= limit) break;
    const startIdx = pos;
    pos++;
    while (pos < limit && isAsciiLetter(text.charCodeAt(pos))) pos++;
    const startEnd = pos;

    // Fast reject: spelled numbers and articles start with a,e,f,n,o,s,t,z.
    if (!isSpelledStartChar(text.charCodeAt(startIdx))) continue;

    const first = text.slice(startIdx, startEnd).toLowerCase();
    let last: "start" | "ones" | "tens" | "hundred" | "scale" | "and" = "start";
    let total = 0;
    let current = 0;
    let prevEnd = startEnd;
    let scan = startEnd;
    let lastValidEnd = startEnd;
    let nextLoopPos = startEnd;
    let started = false;

    if (first === "a" || first === "an") {
      // "a hundred users" names 100 the way "one hundred" does.
      const next = nextAsciiWord(text, startEnd, limit);
      if (!next || !isJoinedSpan(text, startEnd, next[0])) continue;
      const nextWord = text.slice(next[0], next[1]).toLowerCase();
      if (nextWord !== "hundred" && !SPELLED_SCALES.has(nextWord)) continue;
      current = 1;
      last = "ones";
      started = true;
      scan = next[0];
    } else {
      const one = SPELLED_ONES.get(first);
      if (one !== undefined) {
        current = one;
        last = "ones";
        started = true;
      } else {
        const ten = SPELLED_TENS.get(first);
        if (ten === undefined) continue;
        current = ten;
        last = "tens";
        started = true;
      }
    }

    if (!started) continue;

    while (scan < limit) {
      const next = nextAsciiWord(text, scan, limit);
      if (!next) break;
      const [nStart, nEnd] = next;
      if (!isJoinedSpan(text, prevEnd, nStart)) break;
      const word = text.slice(nStart, nEnd).toLowerCase();

      const one = SPELLED_ONES.get(word);
      if (one !== undefined) {
        if (last === "ones") break;
        current += one;
        last = "ones";
      } else {
        const ten = SPELLED_TENS.get(word);
        if (ten !== undefined) {
          if (last === "ones" || last === "tens") break;
          current += ten;
          last = "tens";
        } else if (word === "hundred") {
          if (last !== "ones" || current >= 100) break;
          current *= 100;
          last = "hundred";
        } else {
          const scale = SPELLED_SCALES.get(word);
          if (scale !== undefined) {
            if (last !== "ones" && last !== "tens" && last !== "hundred") break;
            total += current * scale;
            current = 0;
            last = "scale";
          } else if (word === "and") {
            if (last !== "hundred" && last !== "scale") break;
            const after = nextAsciiWord(text, nEnd, limit);
            if (!after || !isJoinedSpan(text, nEnd, after[0])) break;
            const afterWord = text.slice(after[0], after[1]).toLowerCase();
            if (!SPELLED_ONES.has(afterWord) && !SPELLED_TENS.has(afterWord)) {
              break;
            }
            last = "and";
            prevEnd = nEnd;
            scan = nEnd;
            continue;
          } else {
            break;
          }
        }
      }
      prevEnd = nEnd;
      lastValidEnd = nEnd;
      nextLoopPos = nEnd;
      scan = nEnd;
    }

    numbers.push({
      value: total + current,
      phrase: text.slice(startIdx, lastValidEnd),
      index: startIdx,
      end: lastValidEnd,
    });
    pos = nextLoopPos;
  }

  return numbers;
}

/**
 * Parse a spelled-out number ending exactly at `end`, walking backward only
 * through contiguous number words instead of scanning the entire string.
 */
function spelledNumberBefore(
  text: string,
  end: number,
  allowHyphen = true
): SpelledNumber | undefined {
  let cursor = end;
  // Match percentageAfter: either whitespace (\s+) or a single hyphen (-) before per cent; only \s* before %.
  if (allowHyphen && cursor > 0 && text.charCodeAt(cursor - 1) === 45) {
    cursor--;
  } else {
    while (cursor > 0) {
      const code = text.charCodeAt(cursor - 1);
      if (code === 32 || (code >= 9 && code <= 13) || code === 160) {
        cursor--;
      } else {
        break;
      }
    }
  }
  const trimmedEnd = cursor;
  if (trimmedEnd === 0 || !isAsciiLetter(text.charCodeAt(trimmedEnd - 1))) {
    return undefined;
  }

  let phraseStart = trimmedEnd;
  let prevKind: "none" | "ones" | "tens" | "other" = "none";
  while (cursor > 0) {
    const token = prevAsciiWord(text, cursor);
    if (!token) break;
    const [tStart, tEnd] = token;
    if (cursor !== trimmedEnd && !isJoinedSpan(text, tEnd, cursor)) break;
    const word = text.slice(tStart, tEnd).toLowerCase();
    if (!isAnySpelledWord(word)) break;
    // Two adjacent ones/tens cannot belong to a single spelled number.
    const kind = SPELLED_ONES.has(word)
      ? "ones"
      : SPELLED_TENS.has(word)
        ? "tens"
        : "other";
    if (
      (prevKind === "ones" && kind === "ones") ||
      (prevKind === "tens" && kind === "tens")
    ) {
      break;
    }
    prevKind = kind;
    phraseStart = tStart;
    cursor = tStart;
    if (word === "a" || word === "an") break;
  }

  if (phraseStart === trimmedEnd) return undefined;
  const parsed = spelledNumbers(text, phraseStart, trimmedEnd);
  const last = parsed[parsed.length - 1];
  return last && last.end === trimmedEnd ? last : undefined;
}

/**
 * Parse an integer (including broken grouping like "1, 000" or "1..2")
 * ending exactly at `end`. Returns undefined if not preceded by a digit.
 */
function integerBefore(
  text: string,
  end: number
): { index: number; value: number } | undefined {
  if (end === 0 || !isAsciiDigit(text.charCodeAt(end - 1))) return undefined;
  let start = end - 1;
  while (start > 0) {
    const code = text.charCodeAt(start - 1);
    if (isAsciiDigit(code)) {
      start--;
      continue;
    }
    if (code === 46 /* . */) {
      // Only consume dot(s) when preceded by another digit.
      let j = start - 1;
      while (j > 0 && text.charCodeAt(j - 1) === 46) j--;
      if (j > 0 && isAsciiDigit(text.charCodeAt(j - 1))) {
        start = j - 1;
        continue;
      }
      break;
    }
    if (code === 44 /* , */ || code === 32 || code === 9) {
      // Only consume ", " / ",,\t" broken grouping when preceded by a digit.
      let j = start;
      while (
        j > 0 &&
        (text.charCodeAt(j - 1) === 32 || text.charCodeAt(j - 1) === 9)
      ) {
        j--;
      }
      if (j > 0 && text.charCodeAt(j - 1) === 44) {
        while (j > 0 && text.charCodeAt(j - 1) === 44) j--;
        if (j > 0 && isAsciiDigit(text.charCodeAt(j - 1))) {
          start = j - 1;
          continue;
        }
      }
      break;
    }
    break;
  }
  // Ensure the token isn't attached to a preceding identifier/path/version prefix.
  if (start > 0) {
    const prev = text.charCodeAt(start - 1);
    if (
      isAsciiLetter(prev) ||
      isAsciiDigit(prev) ||
      prev === 95 || // _
      prev === 46 || // .
      prev === 35 || // #
      prev === 47 // /
    ) {
      return undefined;
    }
  }
  // Reject malformed dot/comma runs like "1,2." by verifying strictly digits + (,+[ \t]*|\.+)\d+.
  const digits = text.slice(start, end);
  const valid = VALID_INT_RE.test(digits);
  return { index: start, value: valid ? toNumber(digits) : NaN };
}

function percentageAfter(text: string, end: number): string | undefined {
  PERCENT_AFTER_STICKY_RE.lastIndex = end;
  return PERCENT_AFTER_STICKY_RE.exec(text)?.[0];
}

// Only individual digits are unambiguous after "point". Keep leading zeros.
function decimalPercentageValue(
  whole: number,
  fraction: string
): number | undefined {
  if (!Number.isSafeInteger(whole) || !fraction) return undefined;
  let digits = "";
  for (const word of fraction.toLowerCase().split(FRACTION_SPLIT_RE)) {
    if (NON_DIGIT_RUN_RE.test(word)) {
      digits += word;
    } else {
      const digit = SPELLED_ONES.get(word);
      if (digit === undefined || digit > 9) return undefined;
      digits += digit;
    }
  }
  return Number(`${whole}.${digits}`);
}

// Scan once between units. Mask the entire decimal, even when invalid, so
// neither the numeric nor the spelled scanner can reuse its fractional tail.
function scanDecimalPercentages(
  text: string,
  visit: (phrase: string, value?: number) => void
): string {
  // Normalize digit hyphens once for both scans, as in "30-day".
  if (text.indexOf("-") !== -1) {
    text = text.replace(DIGIT_HYPHEN_RE, "$1 ");
  }
  if (text.indexOf("%") === -1 && !PER_CENT_RE.test(text)) {
    return text;
  }
  // Keep offsets intact when joining compound number words.
  if (UNICODE_DASH_RE.test(text)) {
    text = text.replace(UNICODE_DASH_JOIN_RE, "-");
  }
  if (!POINT_WORD_RE.test(text)) return text;

  let candidate: { start: number; end: number; whole?: number } | undefined;
  let previous = 0;
  let offset = 0;
  let parts: string[] | undefined;
  DECIMAL_SCAN_TOKEN_RE.lastIndex = 0;
  let token: RegExpExecArray | null;
  while ((token = DECIMAL_SCAN_TOKEN_RE.exec(text)) !== null) {
    const index = token.index;
    const tok = token[0];
    if (tok.length === 5 && (tok.charCodeAt(0) | 32) === 112 /* p */) {
      // Never restart an invalid "five point five point five" at its tail.
      if (candidate) continue;
      let end = index;
      while (end && isWsOrHyphenChar(text.charCodeAt(end - 1))) end--;
      const whole = integerBefore(text, end) ?? spelledNumberBefore(text, end);
      // Distinguish a temporal phrase from the start of a decimal.
      const prefix = text.slice(previous, index);
      previous = index;
      if (AT_ONE_RE.test(prefix)) continue;
      if (
        !whole &&
        end &&
        LETTER_RE.test(text[end - 1]) &&
        !BY_RE.test(prefix)
      ) {
        continue;
      }
      candidate = {
        start: whole?.index ?? index,
        end: index + tok.length,
        whole: whole?.value,
      };
      continue;
    }
    if (!candidate) continue;
    const { start, end, whole } = candidate;
    candidate = undefined;
    if (tok.length === 1 && SENTENCE_STOP_RE.test(tok)) continue;
    const fraction = text.slice(end, index).trim().replace(/-$/, "");
    // "Gained one point and saved 5%" contains two independent quantities.
    // Unknown words in a fraction must not release the last digit as evidence.
    if (whole === 1 && BAD_DECIMAL_START_RE.test(fraction)) continue;
    const stop = index + tok.length;
    const phrase = text.slice(start, stop);
    visit(
      phrase,
      whole === undefined ? undefined : decimalPercentageValue(whole, fraction)
    );
    if (!parts) parts = [];
    parts.push(text.slice(offset, start), ".".repeat(phrase.length));
    offset = stop;
  }
  return parts ? parts.join("") + text.slice(offset) : text;
}

const NUMBER =
  /(?<![\w.#/])([$₹€£])?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([km](?![a-z]))?\+?(?:\s*\/\s*-?(\d{1,3}(?:,\d{3})+|\d+))?(\s*(?:%|per\s*cent\b(?!-encod(?:ed|ing)\b))|[x×](?![\w]))?/gi;
// "net increase of 360 lines", "netting +360 lines". Not ".NET" or "ASP.NET".
const NET_BEFORE = /(?<![.\w])net(?:s|ted|ting)?(?:[\s-]+\w+){0,3}\s+\+?$/i;
// "360 net new lines", "360 lines net", "360 lines of net new code".
const NET_AFTER = /^(?:\s+\w+){0,2}?\s+net\b/i;
function toNumber(digits: string, suffix = ""): number {
  const n = Number(digits.replace(/,/g, ""));
  const s = suffix.toLowerCase();
  return s === "k" ? n * 1_000 : s === "m" ? n * 1_000_000 : n;
}

/** Description numbers with no identifiable quantity unit (e.g. a version
 * or a date) are not evidence of a scale or performance claim. */
function quotedQuantitiesIn(
  text: string,
  versioned: Set<string>
): QuotedQuantity[] {
  const quantities: QuotedQuantity[] = [];
  const normalized = scanDecimalPercentages(text, (_, value) => {
    if (value !== undefined) quantities.push({ value, unit: "percent" });
  });

  NUMBER.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMBER.exec(normalized)) !== null) {
    const [whole, currency, digits, suffix, pairDigits, ratio] = m;
    const index = m.index;
    const unit = matchUnit(normalized.slice(index + whole.length));
    const metric = quotedUnit(unit, ratio);
    if (
      !metric ||
      currency ||
      pairDigits ||
      isVersionOrLabelToken(
        rawWordBefore(normalized, index),
        whole,
        digits,
        suffix,
        pairDigits,
        ratio,
        unit,
        { versioned }
      ) ||
      (!ratio && !suffix && isYear(digits, unit, normalized, index))
    ) {
      continue;
    }
    quantities.push({ value: toNumber(digits, suffix), unit: metric });
  }

  if (normalized.indexOf("%") !== -1 || PER_CENT_RE.test(normalized)) {
    PERCENT_SUFFIX_SCAN_RE.lastIndex = 0;
    let pm: RegExpExecArray | null;
    while ((pm = PERCENT_SUFFIX_SCAN_RE.exec(normalized)) !== null) {
      const idx = pm.index;
      // Fast-skip digits before "%" (the most common case: "20%").
      if (
        idx > 0 &&
        pm[0].length === 1 &&
        isAsciiDigit(normalized.charCodeAt(idx - 1))
      ) {
        continue;
      }
      const spelled = spelledNumberBefore(normalized, idx, pm[0] !== "%");
      if (spelled) {
        quantities.push({ value: spelled.value, unit: "percent" });
      }
    }
  }

  return quantities;
}

/** Collects what the prompts tell the model, so its claims can be checked. */
export function buildGroundingFacts(
  classification: ContributionClassification
): GroundingFacts {
  const repos = classification.repositoryAnalyses;
  const scores = classification.contributionScores;
  const sum = (pick: (r: (typeof repos)[number]) => number) =>
    repos.reduce((total, r) => total + pick(r), 0);

  const tech = [
    ...classification.techStack.languages,
    ...classification.techStack.frameworks,
    ...classification.techStack.tools,
  ].map((t) => t.name.toLowerCase());
  const versioned = new Set([
    ...COMMON_TECH,
    ...tech,
    ...repos.flatMap((r) => r.languages.map((l) => l.toLowerCase())),
  ]);

  return {
    prs: [
      ...repos.map((r) => r.prsMerged),
      sum((r) => r.prsMerged),
      scores.totalPRsMerged,
    ],
    lines: [
      ...repos.flatMap((r) => [
        r.totalAdditions,
        r.totalDeletions,
        r.totalAdditions + r.totalDeletions,
      ]),
      sum((r) => r.totalAdditions),
      sum((r) => r.totalDeletions),
      scores.totalAdditions,
      scores.totalDeletions,
      scores.totalAdditions + scores.totalDeletions,
      ...(scores.avgPRSize > 0 ? [scores.avgPRSize] : []),
    ],
    // Absolute, since a cleanup is a net reduction.
    netLines: [...repos, scores].map((s) =>
      Math.abs(s.totalAdditions - s.totalDeletions)
    ),
    commits: [scores.totalCommits],
    reviews: [scores.totalReviews],
    maxRepos: Math.max(scores.totalReposContributed, repos.length),
    // Quote only prose descriptions (not repo slugs/topics like "top-40" or "port-8080").
    quoted: repos.flatMap((r) =>
      quotedQuantitiesIn(r.description ?? "", versioned)
    ),
    versioned,
  };
}

/** A project can only claim numbers supported by its own repository. */
export function buildProjectGroundingFacts(
  repo: RepositoryAnalysis,
  profile: GroundingFacts
): GroundingFacts {
  const { totalAdditions, totalDeletions } = repo;
  return {
    prs: [repo.prsMerged],
    lines: [totalAdditions, totalDeletions, totalAdditions + totalDeletions],
    netLines: [Math.abs(totalAdditions - totalDeletions)],
    // Commit and review counts are only available for the whole profile.
    commits: [],
    reviews: [],
    maxRepos: 1,
    quoted: quotedQuantitiesIn(repo.description ?? "", profile.versioned),
    versioned: profile.versioned,
  };
}

// Cross-repo summary bullets (such as "Merged 16 pull requests across 2
// repositories") can still carry a primary repository field for display, so
// they keep profile-wide totals instead of being limited to one repository.
const MULTI_REPO_BULLET_RE =
  /\b(?:across|spanning)\s+(?:\d+|[a-z-]+)\s+(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b|\bmultiple\s+(?:repositor(?:y|ies)|repos?|projects?|codebases?)\b/i;

/**
 * Grounding facts for a resume bullet point.
 *
 * When a multi-repository profile attributes a bullet to a single repository
 * (without describing work across multiple repositories), numeric claims are
 * restricted to that repository's own metrics so one repo cannot borrow
 * another repo's PRs, line counts, or description numbers.
 */
export function buildBulletGroundingFacts(
  text: string,
  repo: RepositoryAnalysis | null,
  profile: GroundingFacts,
  repoCount: number
): GroundingFacts {
  if (!repo || repoCount <= 1 || MULTI_REPO_BULLET_RE.test(text)) {
    return profile;
  }
  return buildProjectGroundingFacts(repo, profile);
}

/**
 * True when `claim` is an honest way to write `actual`: exact, or rounded
 * down to its leading digit ("1,000+" or "1.2K" for 1,234). "1.3K" for 1,250
 * also passes, since abbreviations round, but a plain "47" for 45 doesn't.
 */
function covers(claim: number, actual: number, abbreviated: boolean): boolean {
  if (actual === 0) return claim === 0 && !abbreviated;
  if (actual < 0 || claim <= 0) return false;
  if (claim > actual * (abbreviated ? 1.05 : 1)) return false;
  const magnitude = 10 ** Math.floor(Math.log10(actual));
  return claim >= Math.floor(actual / magnitude) * magnitude;
}

interface UnitMatch {
  kind: Kind;
  versionCompatible: boolean;
  /** The unit as written, normalized for singular/plural and common aliases. */
  unit: string;
}

function normalizeUnit(unit: string): string {
  if (unit === "ms" || unit === "milliseconds") return "millisecond";
  if (unit === "queries") return "query";
  return unit.replace(/s$/, "");
}

/** Counts, percentages and multipliers are distinct evidence categories. */
function quotedUnit(unit: UnitMatch | null, ratio?: string): string | null {
  if (ratio) {
    return /%|per\s*cent/i.test(ratio) ? "percent" : "multiplier";
  }
  return unit?.kind === "other" ? unit.unit : null;
}

/** The quantity a number counts, read from the word or two after it. */
function matchUnit(rest: string): UnitMatch | null {
  const words: string[] = [];
  for (const token of rest.trimStart().split(/\s+/).slice(0, 5)) {
    if (/\d/.test(token)) break;
    const word = token.toLowerCase().replace(/[^a-z'’-]+$/, "");
    if (!word) break;
    words.push(word);
    if (word !== token.toLowerCase()) break; // punctuation ends the phrase
  }
  // The unit may follow describing words: "20 new unit tests". Past two of
  // them, only a run of describing words counts ("50 major open source
  // projects"): a function word means the phrase has moved on to something
  // else ("one of the first features"), so the unit isn't what was counted.
  for (let start = 0; start < words.length; start++) {
    if (start > 2 && words.slice(0, start).some((w) => FUNCTION_WORDS.has(w))) {
      break;
    }
    const phrase = words.slice(start).join(" ");
    for (const [kind, re, versionCompatible] of UNITS) {
      const match = phrase.match(re);
      if (match) {
        return { kind, versionCompatible, unit: normalizeUnit(match[0]) };
      }
    }
  }
  return null;
}

const YEAR = /^(?:19[89]\d|20[0-4]\d)$/;

// Units that count the user's work. "2040 lines" is a count, not a year.
const COUNT_KINDS = new Set<Kind>([
  "prs",
  "lines",
  "commits",
  "repos",
  "reviews",
]);

// "in 2024 pull requests", "since 2021 commits": the year names a time.
const TIME_WORDS = new Set(
  "in since during from until till before after through circa".split(" ")
);

/**
 * Whether a year-shaped number ("2024") names a time rather than counting
 * something. Followed by a count unit it is a count ("Added 2040 lines"),
 * unless the word before it names a time or an event: "in 2024",
 * "GSSoC 2024 PRs", "merged Hacktoberfest 2024 pull requests".
 */
function isYear(
  digits: string,
  unit: UnitMatch | null,
  text: string,
  index: number
): boolean {
  if (!YEAR.test(digits)) return false;
  if (!unit || !COUNT_KINDS.has(unit.kind)) return true;

  const head = text.slice(0, index).trimEnd();
  const word = rawWordBefore(text, index);
  if (TIME_WORDS.has(word.toLowerCase())) return true;
  // An acronym or brand ("GSSoC", "WoC") names an event.
  if (/[A-Z]/.test(word.slice(1))) return true;
  // A capitalized word mid-sentence is a name ("Hacktoberfest"); at the start
  // of a sentence it is usually the verb ("Added 2040 lines").
  const prefix = head.slice(0, head.search(/\S+$/)).trimEnd();
  const atSentenceStart = prefix === "" || /[.!?:;]$/.test(prefix);
  return /^[A-Z]/.test(word) && !atSentenceStart;
}

function rawWordBefore(text: string, index: number): string {
  const before = text.slice(0, index).trimEnd().split(/\s+/).pop() ?? "";
  return before.replace(/^[^a-zA-Z0-9.+#]+|[^a-zA-Z0-9.+#]+$/g, "");
}

function isVersionOrLabelToken(
  rawBefore: string,
  whole: string,
  digits: string,
  suffix: string | undefined,
  pairDigits: string | undefined,
  ratio: string | undefined,
  unit: UnitMatch | null,
  facts: Pick<GroundingFacts, "versioned">
): boolean {
  // Suffixes ("10k"), ratios ("40%", "10x"), pluses ("5+"), commas ("10,000"),
  // and slash pairs ("3/5") are quantities, never version numbers or labels.
  if (
    suffix ||
    ratio ||
    pairDigits ||
    whole.trimEnd().endsWith("+") ||
    digits.includes(",")
  ) {
    return false;
  }

  const before = rawBefore.toLowerCase();
  const isTech =
    facts.versioned.has(before) &&
    (!AMBIGUOUS_TECH.has(before) || /[A-Z.#+]/.test(rawBefore));
  if (!isTech && !LABELS.includes(before)) {
    return false;
  }

  if (!unit) return true;
  if (!unit.versionCompatible) return false;
  // Unversioned large integers paired with artifact nouns ("React 500 components")
  // are counts rather than major release numbers.
  return digits.includes(".") || toNumber(digits) < 50;
}

function resolveClaimKind(
  unit: UnitMatch | null,
  text: string,
  index: number,
  length: number
): Kind | null {
  if (!unit || unit.kind !== "prs") {
    return unit?.kind ?? null;
  }

  const before = text.slice(0, index);
  const after = text.slice(index + length);

  if (/\b(?:merged|merging)\s*$/i.test(before)) {
    return "prs";
  }

  const reviewBefore =
    /\b(?:reviewed|reviewing)(?:\s+(?:a total of|at least|over|about|approximately|roughly))?\s*$/i;

  const reviewAfter =
    /^\s+(?:reviewed\s+(?:pull requests?|prs?)|(?:pull requests?|prs?)(?:\s+were)?\s+reviewed(?!\s+(?:by|and\s+merged)\b))\b/i;

  if (reviewBefore.test(before) || reviewAfter.test(after)) {
    return "reviews";
  }

  return "prs";
}

function grounded(
  kind: Kind,
  claim: number,
  abbreviated: boolean,
  facts: GroundingFacts,
  quoteUnit: string | null
): boolean {
  switch (kind) {
    case "repos":
      return Number.isInteger(claim) && claim >= 1 && claim <= facts.maxRepos;
    case "other":
      return (
        quoteUnit !== null &&
        facts.quoted.some(
          (q) => q.unit === quoteUnit && covers(claim, q.value, abbreviated)
        )
      );
    default:
      return facts[kind].some((actual) => covers(claim, actual, abbreviated));
  }
}

/**
 * Returns the quantities in `text` that the data doesn't support, such as
 * "40%" or "10,000 users". An empty array means every number checks out.
 */
export function findUngroundedClaims(
  text: string,
  facts: GroundingFacts
): string[] {
  const ungrounded: string[] = [];
  const normalized = scanDecimalPercentages(text, (phrase, value) => {
    if (
      value === undefined ||
      !grounded("other", value, false, facts, "percent")
    )
      ungrounded.push(phrase);
  });

  NUMBER.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMBER.exec(normalized)) !== null) {
    const [whole, currency, digits, suffix, pairDigits, ratio] = m;
    const index = m.index;
    const unit = matchUnit(normalized.slice(index + whole.length));
    const rawBefore = rawWordBefore(normalized, index);

    if (
      !currency &&
      isVersionOrLabelToken(
        rawBefore,
        whole,
        digits,
        suffix,
        pairDigits,
        ratio,
        unit,
        facts
      )
    ) {
      continue;
    }
    // A year ("GSSoC 2024 contributor") names a time, it doesn't count.
    if (
      !currency &&
      !suffix &&
      !ratio &&
      isYear(digits, unit, normalized, index)
    )
      continue;

    const abbreviated = Boolean(suffix);
    const claims = [toNumber(digits, suffix)];
    if (pairDigits) claims.push(toNumber(pairDigits));

    // %, x and money are never in the data, whatever word follows.
    const kind =
      currency || ratio
        ? "other"
        : resolveClaimKind(unit, normalized, index, whole.length);

    if (!kind) continue;

    const quoteUnit = currency ? null : quotedUnit(unit, ratio);
    const isNetLines =
      kind === "lines" &&
      (NET_BEFORE.test(normalized.slice(0, index)) ||
        NET_AFTER.test(normalized.slice(index + whole.length)));
    const isGrounded = (claim: number) =>
      grounded(kind, claim, abbreviated, facts, quoteUnit) ||
      (isNetLines && facts.netLines.some((n) => covers(claim, n, abbreviated)));
    if (!claims.every(isGrounded)) ungrounded.push(whole.trim());
  }

  for (const spelled of spelledNumbers(normalized)) {
    const ratio = percentageAfter(normalized, spelled.end);
    if (ratio) {
      if (!grounded("other", spelled.value, false, facts, "percent"))
        ungrounded.push(text.slice(spelled.index, spelled.end + ratio.length));
      continue;
    }
    const unit = matchUnit(normalized.slice(spelled.end));
    if (
      isVersionOrLabelToken(
        rawWordBefore(normalized, spelled.index),
        spelled.phrase,
        String(spelled.value),
        undefined,
        undefined,
        undefined,
        unit,
        facts
      )
    )
      continue;
    const kind = resolveClaimKind(
      unit,
      normalized,
      spelled.index,
      spelled.end - spelled.index
    );

    if (kind && !grounded(kind, spelled.value, false, facts, quotedUnit(unit)))
      ungrounded.push(spelled.phrase);
  }

  return ungrounded;
}
