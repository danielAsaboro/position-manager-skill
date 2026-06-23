#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--iteration-dir":
        args.iterationDir = argv[++index];
        break;
      case "--skill-name":
        args.skillName = argv[++index];
        break;
      case "--baseline":
        args.baseline = argv[++index];
        break;
      case "--help":
        args.help = true;
        break;
      default:
        fail(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function usage() {
  console.log(`Aggregate eval iteration results

Usage:
  node scripts/aggregate_eval_results.mjs --iteration-dir <iteration-N> --skill-name <name> [--baseline old_skill]
`);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function assertionResults(grading) {
  for (const key of ["assertion_results", "assertions", "expectations"]) {
    if (Array.isArray(grading[key])) {
      return grading[key].filter((item) => item && typeof item === "object");
    }
  }
  return [];
}

function runStats(runDir) {
  const gradingPath = path.join(runDir, "grading.json");
  if (!existsSync(gradingPath)) {
    return null;
  }
  const assertions = assertionResults(readJson(gradingPath));
  const total = assertions.length;
  const passed = assertions.filter((item) => item.passed === true).length;
  let tokens = null;
  let durationMs = null;
  const timingPath = path.join(runDir, "timing.json");
  if (existsSync(timingPath)) {
    const timing = readJson(timingPath);
    tokens = timing.total_tokens ?? null;
    durationMs = timing.duration_ms ?? null;
  }
  return {
    run_dir: runDir,
    assertions_passed: passed,
    assertions_total: total,
    pass_rate: total ? passed / total : null,
    total_tokens: tokens,
    duration_ms: durationMs,
  };
}

function numericValues(records, key) {
  return records.map((record) => record[key]).filter((value) => typeof value === "number");
}

function mean(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function metric(records, key, divisor = 1) {
  const values = numericValues(records, key).map((value) => value / divisor);
  if (!values.length) {
    return { mean: null, stddev: null };
  }
  const average = mean(values);
  const variance = values.reduce((total, value) => total + (value - average) ** 2, 0) / values.length;
  return { mean: average, stddev: Math.sqrt(variance) };
}

function summarize(records) {
  return {
    completed_runs: records.length,
    pass_rate: metric(records, "pass_rate"),
    time_seconds: metric(records, "duration_ms", 1000),
    tokens: metric(records, "total_tokens"),
  };
}

function meanDelta(left, right, key) {
  const leftMean = left[key]?.mean;
  const rightMean = right[key]?.mean;
  return typeof leftMean === "number" && typeof rightMean === "number" ? leftMean - rightMean : null;
}

function findBaseline(evalDir, preferred) {
  if (preferred && existsSync(path.join(evalDir, preferred))) {
    return preferred;
  }
  for (const name of ["old_skill", "without_skill"]) {
    if (existsSync(path.join(evalDir, name))) {
      return name;
    }
  }
  return null;
}

export function aggregate(iterationDir, skillName, baseline) {
  const evalRecords = [];
  const withSkillRecords = [];
  const baselineRecords = [];
  let baselineName = baseline ?? null;

  const evalDirs = readdirSync(iterationDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(iterationDir, entry.name))
    .sort();

  for (const evalDir of evalDirs) {
    const metadataPath = path.join(evalDir, "eval_metadata.json");
    const metadata = existsSync(metadataPath) ? readJson(metadataPath) : {};
    const currentBaseline = findBaseline(evalDir, baselineName);
    if (!baselineName) {
      baselineName = currentBaseline;
    }
    const withSkill = runStats(path.join(evalDir, "with_skill"));
    const baselineStats = currentBaseline ? runStats(path.join(evalDir, currentBaseline)) : null;
    if (withSkill) {
      withSkillRecords.push(withSkill);
    }
    if (baselineStats) {
      baselineRecords.push(baselineStats);
    }
    evalRecords.push({
      eval_dir: path.basename(evalDir),
      eval_id: metadata.eval_id,
      eval_name: metadata.eval_name,
      with_skill: withSkill,
      [currentBaseline || "baseline_missing"]: baselineStats,
    });
  }

  const withSummary = summarize(withSkillRecords);
  const baselineSummary = summarize(baselineRecords);
  const baselineKey = baselineName || "baseline";
  return {
    skill_name: skillName,
    iteration_dir: iterationDir,
    generated_at: new Date().toISOString(),
    eval_count: evalRecords.length,
    run_summary: {
      with_skill: withSummary,
      [baselineKey]: baselineSummary,
      delta: {
        pass_rate: meanDelta(withSummary, baselineSummary, "pass_rate"),
        time_seconds: meanDelta(withSummary, baselineSummary, "time_seconds"),
        tokens: meanDelta(withSummary, baselineSummary, "tokens"),
      },
    },
    evals: evalRecords,
  };
}

function format(value) {
  if (value === null || value === undefined) {
    return "n/a";
  }
  return typeof value === "number" ? Number(value.toPrecision(4)).toString() : String(value);
}

function writeMarkdown(file, benchmark) {
  const summary = benchmark.run_summary;
  const baselineKey = Object.keys(summary).find((key) => key !== "with_skill" && key !== "delta");
  const lines = [
    `# Eval Benchmark: ${benchmark.skill_name}`,
    "",
    `Iteration: \`${benchmark.iteration_dir}\``,
    `Generated: \`${benchmark.generated_at}\``,
    "",
    "| Run | Completed | Pass Rate | Seconds | Tokens |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const runName of ["with_skill", baselineKey]) {
    const run = summary[runName];
    lines.push(
      `| ${runName} | ${run.completed_runs} | ${format(run.pass_rate.mean)} | ${format(
        run.time_seconds.mean,
      )} | ${format(run.tokens.mean)} |`,
    );
  }
  lines.push(
    "",
    "## Delta",
    "",
    `- Pass rate: ${format(summary.delta.pass_rate)}`,
    `- Seconds: ${format(summary.delta.time_seconds)}`,
    `- Tokens: ${format(summary.delta.tokens)}`,
    "",
  );
  writeFileSync(file, lines.join("\n"));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }
  if (!args.iterationDir || !args.skillName) {
    usage();
    fail("--iteration-dir and --skill-name are required");
  }
  if (args.baseline && !["old_skill", "without_skill"].includes(args.baseline)) {
    fail("--baseline must be old_skill or without_skill");
  }
  const iterationDir = path.resolve(args.iterationDir);
  if (!existsSync(iterationDir)) {
    fail(`iteration directory does not exist: ${iterationDir}`);
  }
  mkdirSync(iterationDir, { recursive: true });
  const benchmark = aggregate(iterationDir, args.skillName, args.baseline);
  writeJson(path.join(iterationDir, "benchmark.json"), benchmark);
  writeMarkdown(path.join(iterationDir, "benchmark.md"), benchmark);
  console.log(JSON.stringify({ benchmark: path.join(iterationDir, "benchmark.json") }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
