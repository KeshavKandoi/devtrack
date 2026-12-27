/**
 * Reproducible offline evaluation, benchmark, scaling, security, and fuzz
 * harness for DevTrack issue #5461 / draft PR #5464.
 *
 * Compares upstream (5aa153b9) and candidate (1aa8df73) implementations of
 * src/lib/cv/cv-grounding.ts loaded directly from Git objects. Uses no network,
 * no absolute paths, and no redistributed third-party prose.
 *
 * Usage (Node 22+):
 *   node docs/qa/5461/benchmark.ts --eval
 *   node docs/qa/5461/benchmark.ts --bench
 *   node docs/qa/5461/benchmark.ts --scaling
 *   node docs/qa/5461/benchmark.ts --security
 *   node docs/qa/5461/benchmark.ts --fuzz
 *   node docs/qa/5461/benchmark.ts --all
 *
 * Optional flags:
 *   --upstream <sha>   Override upstream Git commit (default: dataset.json)
 *   --candidate <sha>  Override candidate Git commit (default: dataset.json)
 *   --rounds <n>       Measurement rounds for --bench (default: 5)
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import ts from "typescript";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = join(SCRIPT_DIR, "dataset.json");
const TARGET_FILE = "src/lib/cv/cv-grounding.ts";

interface GroundingFacts {
  quoted: Array<{ value: number; unit: string }>;
  [key: string]: unknown;
}

interface GroundingModule {
  buildGroundingFacts: (classification: unknown) => GroundingFacts;
  buildProjectGroundingFacts: (
    repo: Record<string, unknown>,
    profile: GroundingFacts
  ) => GroundingFacts;
  buildBulletGroundingFacts: (
    bullet: string,
    repo: Record<string, unknown> | null,
    profile: GroundingFacts,
    maxRepos?: number
  ) => GroundingFacts;
  findUngroundedClaims: (text: string, facts: GroundingFacts) => string[];
  decimalPercentageValue?: (
    whole: number,
    fraction: string
  ) => number | undefined;
  percentageAfter?: (text: string, end: number) => string | undefined;
  quotedQuantitiesIn?: (
    text: string,
    versioned: Set<string>
  ) => Array<{ value: number; unit: string }>;
  scanDecimalPercentages?: (
    text: string,
    visit: (phrase: string, value?: number) => void
  ) => string;
}

interface Dataset {
  revisions: { upstream: string; candidate: string };
  syntheticSpec: {
    values: Record<string, string>;
    claimTemplate: string;
    evidenceForms: string[];
    negativeEvidenceTemplates: string[];
  };
  realCases: Array<[string, string, boolean]>;
  adverseCases: {
    evidence: string;
    unicodeCompoundIndices: number[];
    claims: string[];
  };
  regressionCases: {
    claims: string[];
    descriptions: string[];
    requiresEvidence: string[];
  };
  securityProbes: Array<[string, string, string, boolean]>;
  fuzz: {
    seed: number;
    iterations: number;
    lcg: { multiplier: number; increment: number };
    maxTokens: number;
    tokens: string[];
  };
}

interface ScoreRow {
  group: string;
  version: string;
  n: number;
  correctAccept: number;
  correctFlag: number;
  fp: number;
  fn: number;
  precision: string;
  recall: string;
  f1: string;
  accuracy: string;
}

function readDataset(): Dataset {
  return JSON.parse(readFileSync(DATASET_PATH, "utf8")) as Dataset;
}

function readGitFile(rev: string, relPath: string): string {
  return execFileSync("git", ["show", `${rev}:${relPath}`], {
    encoding: "utf8",
  });
}

async function loadGrounding(
  source: string,
  extraExports = ""
): Promise<GroundingModule> {
  const combined = extraExports ? `${source}\n${extraExports}` : source;
  const { outputText } = ts.transpileModule(combined, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(
    outputText,
    "utf8"
  ).toString("base64")}`;
  return (await import(dataUrl)) as GroundingModule;
}

function makeFacts(mod: GroundingModule, description: string): GroundingFacts {
  return mod.buildProjectGroundingFacts(
    {
      description,
      totalAdditions: 100,
      totalDeletions: 40,
      prsMerged: 3,
    },
    {
      quoted: [],
      versioned: new Set(["react", "node"]),
    }
  );
}

function ungrounded(
  mod: GroundingModule,
  claim: string,
  description = ""
): string[] {
  return mod.findUngroundedClaims(claim, makeFacts(mod, description));
}

function fmtPct(num: number, den: number): string {
  return den === 0 ? "undefined" : `${((num * 100) / den).toFixed(1)}%`;
}

function scoreSet(
  group: string,
  version: string,
  mod: GroundingModule,
  cases: Array<[string, string, boolean]>
): ScoreRow {
  let correctAccept = 0;
  let correctFlag = 0;
  let fp = 0;
  let fn = 0;
  for (const [claim, desc, expectedSupported] of cases) {
    const accepted = ungrounded(mod, claim, desc).length === 0;
    if (accepted === expectedSupported) {
      if (expectedSupported) correctAccept++;
      else correctFlag++;
    } else if (accepted) {
      fn++;
    } else {
      fp++;
    }
  }
  const flaggedTotal = correctFlag + fp;
  const unsupportedTotal = correctFlag + fn;
  const p = flaggedTotal > 0 ? correctFlag / flaggedTotal : 0;
  const r = unsupportedTotal > 0 ? correctFlag / unsupportedTotal : 0;
  const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
  return {
    group,
    version,
    n: cases.length,
    correctAccept,
    correctFlag,
    fp,
    fn,
    precision: fmtPct(correctFlag, flaggedTotal),
    recall: fmtPct(correctFlag, unsupportedTotal),
    f1: `${(f1 * 100).toFixed(1)}%`,
    accuracy: fmtPct(correctAccept + correctFlag, cases.length),
  };
}

function buildSyntheticCases(ds: Dataset): Array<[string, string, boolean]> {
  const out: Array<[string, string, boolean]> = [];
  for (const [v, w] of Object.entries(ds.syntheticSpec.values)) {
    const forms = [
      `${v}%`,
      `${v} percent`,
      `${v} per cent`,
      `${w} percent`,
      `${w} per cent`,
      `${w}%`,
      `${w}-percent`,
      `${w.toUpperCase()} PER   CENT`,
      `${v}\tPER CENT`,
    ];
    for (const claimForm of forms) {
      const claim = `Reduced latency by ${claimForm}.`;
      for (const evidenceForm of forms) {
        out.push([claim, `Reduced latency by ${evidenceForm}.`, true]);
      }
      const other = Number(v) === 0 ? 1 : 0;
      for (const neg of ["", `${v} users`, `Saved ${other}%.`]) {
        out.push([claim, neg, false]);
      }
    }
  }
  return out;
}

function buildRegressionCases(ds: Dataset): Array<[string, string, boolean]> {
  const needs = new Set(ds.regressionCases.requiresEvidence);
  const out: Array<[string, string, boolean]> = [];
  for (const claim of ds.regressionCases.claims) {
    for (const desc of ds.regressionCases.descriptions) {
      out.push([claim, desc, !needs.has(claim) || desc.length > 0]);
    }
  }
  return out;
}

function runEval(
  ds: Dataset,
  upstream: GroundingModule,
  candidate: GroundingModule,
  candidateWhiteBox: GroundingModule
): void {
  const synt = buildSyntheticCases(ds);
  const adverse: Array<[string, string, boolean]> = ds.adverseCases.claims.map(
    (c) => [c, ds.adverseCases.evidence, false]
  );
  const unicodeIdx = new Set(ds.adverseCases.unicodeCompoundIndices);
  const adverseSens: Array<[string, string, boolean]> =
    ds.adverseCases.claims.map((c, idx) => [
      c,
      ds.adverseCases.evidence,
      unicodeIdx.has(idx),
    ]);
  const reg = buildRegressionCases(ds);

  const rows: ScoreRow[] = [];
  for (const [label, set] of [
    ["synt", synt],
    ["real", ds.realCases],
    ["adverse", adverse],
    ["adverse-sensitivity", adverseSens],
    ["reg", reg],
  ] as const) {
    rows.push(scoreSet(label, "upstream", upstream, set));
    rows.push(scoreSet(label, "candidate", candidate, set));
  }

  console.log("=== Offline Evaluation (no third-party prose) ===");
  for (const r of rows) {
    console.log(
      `${r.group.padEnd(20)} ${r.version.padEnd(10)} n=${String(r.n).padStart(4)} ` +
        `accept=${String(r.correctAccept).padStart(4)} flag=${String(r.correctFlag).padStart(4)} ` +
        `FP=${String(r.fp).padStart(3)} FN=${String(r.fn).padStart(3)} ` +
        `P=${r.precision} R=${r.recall} F1=${r.f1} Acc=${r.accuracy}`
    );
  }

  // White-box assertions on candidate helpers (23 checks).
  let checks = 0;
  let failures = 0;
  const check = (actual: unknown, expected: unknown, label: string) => {
    checks++;
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      failures++;
      console.error(
        `FAIL [${label}]: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`
      );
    }
  };
  const dpv = candidateWhiteBox.decimalPercentageValue!;
  const pa = candidateWhiteBox.percentageAfter!;
  const qqi = candidateWhiteBox.quotedQuantitiesIn!;
  const wholeMap: Record<string, number> = {
    twenty: 20,
    "one hundred": 100,
    zero: 0,
  };
  for (const [a, b, expected] of [
    ["twenty", "zero five", 20.05],
    ["20", "05", 20.05],
    ["one hundred", "five", 100.5],
    ["", "five", undefined],
    ["20", "", undefined],
    ["20", "twenty five", undefined],
    ["20", "five point five", undefined],
    ["20", "ten", undefined],
    ["20", "and", undefined],
    ["999999999999999999", "5", undefined],
    ["zero", "zero", 0],
  ] as const) {
    const whole = wholeMap[a] ?? (a ? Number(a) : NaN);
    check(dpv(whole, b), expected, `decimal(${a},${b})`);
  }
  for (const [suffix, expected] of [
    [" percent", " percent"],
    ["-percent", "-percent"],
    [" per cent", " per cent"],
    [" percentile", undefined],
    ["%", "%"],
    ["   %", "   %"],
    [" times", undefined],
  ] as const) {
    check(pa(suffix, 0), expected, `percentageAfter(${suffix})`);
  }
  for (const [line, expectedLen] of [
    ["one point five percent", 1],
    ["one point twelve percent", 0],
    ["20 point five percent, 5%", 2],
    ["20 percent and 20 per cent", 2],
    ["three times", 0],
  ] as const) {
    check(
      qqi(line, new Set()).length,
      expectedLen,
      `quotedQuantitiesIn(${line})`
    );
  }
  console.log(`White-box assertions: ${checks - failures}/${checks} passed`);
}

function runSecurity(
  ds: Dataset,
  upstream: GroundingModule,
  candidate: GroundingModule
): void {
  console.log("=== Security & Edge-Case Probes ===");
  for (const [label, mod] of [
    ["upstream", upstream],
    ["candidate", candidate],
  ] as const) {
    const failed: string[] = [];
    for (const [id, claim, desc, wantAccepted] of ds.securityProbes) {
      const accepted = ungrounded(mod, claim, desc).length === 0;
      if (accepted !== wantAccepted) failed.push(id);
    }
    console.log(
      `${label.padEnd(10)} ${ds.securityProbes.length - failed.length}/${ds.securityProbes.length} passed; remaining gaps (${failed.length}): ${failed.join(", ")}`
    );
  }
}

function runFuzz(
  ds: Dataset,
  upstream: GroundingModule,
  candidate: GroundingModule
): void {
  let seed = ds.fuzz.seed;
  const { multiplier, increment } = ds.fuzz.lcg;
  const tokens = ds.fuzz.tokens;
  const rand = (n: number): number => {
    seed = (Math.imul(seed, multiplier) + increment) >>> 0;
    return seed % n;
  };
  let crashes = 0;
  let dupSingleUnit = 0;
  let nondeterministic = 0;
  let divergences = 0;
  for (let i = 0; i < ds.fuzz.iterations; i++) {
    let q = "";
    for (let j = rand(ds.fuzz.maxTokens - 1); j >= 0; j--) {
      q += tokens[rand(tokens.length)];
    }
    try {
      const f = makeFacts(candidate, q);
      const a = ungrounded(candidate, q);
      const b = ungrounded(candidate, q);
      if (JSON.stringify(a) !== JSON.stringify(b)) nondeterministic++;
      if (JSON.stringify(a) !== JSON.stringify(ungrounded(upstream, q))) {
        divergences++;
      }
      if (
        f.quoted.length > 1 &&
        q.split(/%|per\s*cent\b/i).length === 2 &&
        f.quoted.every((x) => x.unit === "percent")
      ) {
        dupSingleUnit++;
      }
    } catch {
      crashes++;
    }
  }
  console.log(
    `=== Fuzz (seed=${ds.fuzz.seed}, n=${ds.fuzz.iterations}) ===\n` +
      JSON.stringify({ crashes, dupSingleUnit, nondeterministic, divergences })
  );
}

function quantile(arr: number[], q: number): number {
  const sorted = arr.slice().sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
}

function makeSyntheticClassification(count: number) {
  const sampleDescriptions = [
    "Reduced build time by 20% and memory footprint by 15 per cent.",
    "Achieved 99.9% uptime with twenty percent lower latency.",
    "Cut bundle size by forty percent across production routes.",
    "Improved cache hit rate to 95 percent under load.",
    "Lowered cold start latency by 30 per cent using lazy imports.",
  ];
  const repositoryAnalyses = Array.from({ length: count }, (_, i) => ({
    description: sampleDescriptions[i % sampleDescriptions.length],
    languages: ["TypeScript"],
    totalAdditions: 100,
    totalDeletions: 40,
    prsMerged: 3,
    name: `app${i}`,
    nameWithOwner: `org/app${i}`,
    detectedDomains: [],
  }));
  const lines = repositoryAnalyses.map((_, i) =>
    i % 2 === 0
      ? "Reduced build time by twenty percent."
      : "Improved cache hit rate to 95 per cent."
  );
  return {
    classification: {
      repositoryAnalyses,
      techStack: { languages: [], frameworks: [], tools: [] },
      contributionScores: {
        totalAdditions: count * 100,
        totalDeletions: count * 40,
        totalPRsMerged: count * 3,
        totalReposContributed: count,
        totalCommits: count * 5,
        totalReviews: 0,
        avgPRSize: 0,
      },
    },
    lines,
  };
}

function runBench(
  upstream: GroundingModule,
  candidate: GroundingModule,
  rounds: number
): void {
  const sets = [1, 10, 50].map(makeSyntheticClassification);
  const workloads: Array<
    [string, number, (mod: GroundingModule) => () => number]
  > = [];
  for (const [idx, size] of [1, 10, 50].entries()) {
    const n = [2000, 500, 120][idx];
    const s = sets[idx];
    workloads.push([
      `profile${size}`,
      n,
      (mod) => () => mod.buildGroundingFacts(s.classification).quoted.length,
    ]);
    workloads.push([
      `resume${size}`,
      n,
      (mod) => () => {
        const f = mod.buildGroundingFacts(s.classification);
        let sum = 0;
        for (let j = 0; j < size; j++) {
          const line = s.lines[j];
          const repo = s.classification.repositoryAnalyses[j];
          const proj = mod.buildProjectGroundingFacts(repo, f);
          sum += mod.findUngroundedClaims(
            line,
            mod.buildBulletGroundingFacts(line, repo, f, size)
          ).length;
          sum += mod.findUngroundedClaims(line, proj).length;
        }
        return (
          sum +
          mod.findUngroundedClaims(
            "Delivered tooling for frontend developers.",
            f
          ).length
        );
      },
    ]);
  }
  for (const len of [50, 500, 2500]) {
    const txt =
      "Saved twenty point zero five percent and saved twenty per cent. "
        .repeat(Math.ceil(len / 60))
        .slice(0, len);
    const n = Math.floor(36000 / len);
    workloads.push([
      `length${len}`,
      n,
      (mod) => {
        const f = makeFacts(mod, "Saved 20.05% and 20%.");
        return () => mod.findUngroundedClaims(txt, f).length;
      },
    ]);
  }

  console.log(
    `=== Synthetic Comparative Benchmark (1 warm-up + ${rounds} rounds; see BENCHMARKS.md for original corpus runs) ===`
  );
  let sink = 0;
  for (const [name, n, build] of workloads) {
    const fns = [build(upstream), build(candidate)];
    const stats: Array<{ ts: number[]; hz: number[]; cpu: number[] }> = [
      { ts: [], hz: [], cpu: [] },
      { ts: [], hz: [], cpu: [] },
    ];
    for (let r = 0; r <= rounds; r++) {
      const order = r % 2 === 0 ? [0, 1] : [1, 0];
      for (const v of order) {
        const fn = fns[v];
        const ts = new Array<number>(n);
        const cpu0 = process.cpuUsage();
        const t0 = performance.now();
        for (let i = 0; i < n; i++) {
          const s = performance.now();
          sink += fn();
          ts[i] = (performance.now() - s) * 1000;
        }
        const elapsed = performance.now() - t0;
        const cpu = process.cpuUsage(cpu0);
        if (r > 0) {
          stats[v].ts.push(...ts);
          stats[v].hz.push((n * 1000) / elapsed);
          stats[v].cpu.push((cpu.user + cpu.system) / n);
        }
      }
    }
    const u = stats[0];
    const c = stats[1];
    console.log(
      `${name.padEnd(11)} P50: ${quantile(u.ts, 0.5).toFixed(2)} -> ${quantile(c.ts, 0.5).toFixed(2)} µs | ` +
        `P95: ${quantile(u.ts, 0.95).toFixed(2)} -> ${quantile(c.ts, 0.95).toFixed(2)} µs | ` +
        `CPU: ${quantile(u.cpu, 0.5).toFixed(2)} -> ${quantile(c.cpu, 0.5).toFixed(2)} µs/op | ` +
        `ops/s: ${Math.round(quantile(u.hz, 0.5))} -> ${Math.round(quantile(c.hz, 0.5))}`
    );
  }
  if (sink < 0) console.log(sink);
}

function runScaling(
  upstream: GroundingModule,
  candidate: GroundingModule,
  candidateWhiteBox: GroundingModule
): void {
  console.log("=== Scaling (full grounding vs scanDecimalPercentages) ===");
  for (const words of [128, 256, 512, 1024, 2048]) {
    const line = `${"one ".repeat(words)}point unrelated 5%`;
    const measure = (fn: () => unknown) => {
      const times: number[] = [];
      for (let i = 0; i < 6; i++) {
        const t0 = performance.now();
        fn();
        if (i > 0) times.push(performance.now() - t0);
      }
      return quantile(times, 0.5);
    };
    const uMs = measure(() => ungrounded(upstream, line));
    const cMs = measure(() => ungrounded(candidate, line));
    const scanMs = measure(() =>
      candidateWhiteBox.scanDecimalPercentages!(line, () => {})
    );
    console.log(
      `words=${String(words).padStart(4)} upstream=${uMs.toFixed(3)}ms candidate=${cMs.toFixed(3)}ms scanOnly=${scanMs.toFixed(3)}ms`
    );
  }
}

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const ds = readDataset();
  const upstreamRev = argValue(args, "--upstream") ?? ds.revisions.upstream;
  const candidateRev = argValue(args, "--candidate") ?? ds.revisions.candidate;
  const rounds = Number(argValue(args, "--rounds") ?? "5");

  const hasMode = [
    "--all",
    "--eval",
    "--security",
    "--fuzz",
    "--bench",
    "--scaling",
  ].some((flag) => args.includes(flag));
  const wantAll = args.includes("--all") || !hasMode;
  const wantEval = wantAll || args.includes("--eval");
  const wantSecurity = wantAll || args.includes("--security");
  const wantFuzz = wantAll || args.includes("--fuzz");
  const wantBench = args.includes("--all") || args.includes("--bench");
  const wantScaling = args.includes("--all") || args.includes("--scaling");

  const upstreamSrc = readGitFile(upstreamRev, TARGET_FILE);
  const candidateSrc = readGitFile(candidateRev, TARGET_FILE);
  const upstream = await loadGrounding(upstreamSrc);
  const candidate = await loadGrounding(candidateSrc);
  const candidateWhiteBox = await loadGrounding(
    candidateSrc,
    "export { decimalPercentageValue, percentageAfter, quotedQuantitiesIn, scanDecimalPercentages };"
  );

  if (wantEval) runEval(ds, upstream, candidate, candidateWhiteBox);
  if (wantSecurity) runSecurity(ds, upstream, candidate);
  if (wantFuzz) runFuzz(ds, upstream, candidate);
  if (wantBench) runBench(upstream, candidate, rounds);
  if (wantScaling) runScaling(upstream, candidate, candidateWhiteBox);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
