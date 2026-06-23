#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function checkEvalAssertions() {
  const data = readJson(path.join(ROOT, "evals/evals.json"));
  assert.equal(typeof data, "object");
  assert.ok(Array.isArray(data.evals) && data.evals.length > 0);
  for (const item of data.evals) {
    assert.ok(Array.isArray(item.assertions) && item.assertions.length >= 3, `eval ${item.id} needs assertions`);
    for (const assertion of item.assertions) {
      assert.equal(typeof assertion, "string");
      assert.notEqual(assertion.trim(), "");
    }
  }
}

function checkTriggerQueries() {
  const queries = readJson(path.join(ROOT, "evals/trigger-queries.json"));
  assert.equal(queries.length, 20);
  const seen = new Set();
  let trueCount = 0;
  let falseCount = 0;
  for (const [index, item] of queries.entries()) {
    assert.equal(typeof item.query, "string", `query ${index + 1}`);
    assert.ok(item.query.trim().length >= 20, `query ${index + 1} should be realistic`);
    assert.equal(seen.has(item.query), false, `duplicate query ${item.query}`);
    seen.add(item.query);
    if (item.should_trigger === true) {
      trueCount += 1;
    } else if (item.should_trigger === false) {
      falseCount += 1;
    } else {
      fail(`query ${index + 1} should_trigger must be boolean`);
    }
  }
  assert.equal(trueCount, 10);
  assert.equal(falseCount, 10);
}

async function checkWorkspaceScaffold() {
  const script = path.join(ROOT, "scripts/scaffold_eval_workspace.mjs");
  assert.equal(existsSync(script), true);
  const workspace = mkdtempSync(path.join(os.tmpdir(), "position-manager-evals-"));
  execFileSync("node", [
    script,
    "--workspace",
    workspace,
    "--iteration",
    "1",
    "--skill-path",
    path.join(ROOT, "skill"),
    "--copy-skill-snapshot",
  ]);

  const iterationDir = path.join(workspace, "iteration-1");
  assert.equal(existsSync(iterationDir), true);
  assert.equal(existsSync(path.join(workspace, "skill-snapshot/SKILL.md")), true);

  const evalDirs = (await readdir(iterationDir, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  assert.equal(evalDirs.length, readJson(path.join(ROOT, "evals/evals.json")).evals.length);
  for (const entry of evalDirs) {
    const evalDir = path.join(iterationDir, entry.name);
    const metadata = readJson(path.join(evalDir, "eval_metadata.json"));
    assert.ok(metadata.prompt);
    assert.ok(metadata.assertions.length > 0);
    for (const runName of ["with_skill", "old_skill"]) {
      assert.equal(existsSync(path.join(evalDir, runName, "outputs")), true);
    }
  }
}

function checkAggregator() {
  const script = path.join(ROOT, "scripts/aggregate_eval_results.mjs");
  assert.equal(existsSync(script), true);
  const workspace = mkdtempSync(path.join(os.tmpdir(), "position-manager-benchmark-"));
  const iterationDir = path.join(workspace, "iteration-1");
  const evalDir = path.join(iterationDir, "eval-1-sample");
  for (const [runName, passed] of [
    ["with_skill", 2],
    ["old_skill", 1],
  ]) {
    const runDir = path.join(evalDir, runName);
    mkdirSync(runDir, { recursive: true });
    const assertions = [0, 1, 2].map((index) => ({ text: "A", passed: index < passed, evidence: "fixture" }));
    writeJson(path.join(runDir, "grading.json"), { assertion_results: assertions, summary: {} });
    writeJson(path.join(runDir, "timing.json"), { total_tokens: 1000 + passed, duration_ms: 5000 + passed });
  }
  mkdirSync(evalDir, { recursive: true });
  writeJson(path.join(evalDir, "eval_metadata.json"), { eval_id: 1, eval_name: "sample", assertions: ["A", "B", "C"] });
  execFileSync("node", [script, "--iteration-dir", iterationDir, "--skill-name", "solana-position-manager"]);
  const benchmark = readJson(path.join(iterationDir, "benchmark.json"));
  assert.equal(benchmark.run_summary.with_skill.pass_rate.mean, 2 / 3);
  assert.equal(benchmark.run_summary.delta.pass_rate, 1 / 3);
  assert.equal(existsSync(path.join(iterationDir, "benchmark.md")), true);
}

try {
  checkEvalAssertions();
  checkTriggerQueries();
  await checkWorkspaceScaffold();
  checkAggregator();
  console.log("PASS: eval workflow assets are valid");
} catch (error) {
  fail(error.stack || error.message);
}
