#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const REQUIRED_PATHS = [
  "README.md",
  "SUBMISSION.md",
  "LICENSE",
  "install.sh",
  "package.json",
  "package-lock.json",
  "skill/SKILL.md",
  "skill/package.json",
  "skill/agents/openai.yaml",
  "skill/references/position-workflow.md",
  "skill/references/protocols.md",
  "skill/references/risk-model.md",
  "skill/references/report-template.md",
  "skill/references/implementation-checklist.md",
  "skill/scripts/position_health.mjs",
  "skill/scripts/orca_position_fetcher.mjs",
  "skill/scripts/pool_protocol_registry.mjs",
  "skill/scripts/sdk_position_adapters.mjs",
  "skill/scripts/error_utils.mjs",
  "scripts/test_orca_position_fetcher.mjs",
  "scripts/test_pool_protocol_registry.mjs",
  "scripts/test_sdk_adapters.mjs",
  "scripts/test_error_handling.mjs",
  "scripts/test_eval_workflow.mjs",
  "scripts/test_node_only_tooling.mjs",
  "scripts/scaffold_eval_workspace.mjs",
  "scripts/aggregate_eval_results.mjs",
  "commands/analyze-lp-position.md",
  "commands/rebalance-lp-plan.md",
  "commands/monitor-lp-positions.md",
  "agents/clmm-position-manager.md",
  "rules/position-manager-readonly.md",
  "evals/evals.json",
  "evals/trigger-queries.json",
  "evals/README.md",
  "examples/orca-position-snapshot.json",
  "examples/meteora-dlmm-snapshot.json",
  "examples/meteora-damm-v2-snapshot.json",
  "examples/raydium-clmm-snapshot.json",
  "examples/raydium-cpmm-snapshot.json",
];

const EXPECTED_STATUSES = {
  "examples/orca-position-snapshot.json": "near_edge",
  "examples/meteora-dlmm-snapshot.json": "out_of_range_high",
  "examples/meteora-damm-v2-snapshot.json": "in_range",
  "examples/raydium-clmm-snapshot.json": "in_range",
  "examples/raydium-cpmm-snapshot.json": "in_range",
};

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

function readText(relativePath) {
  return readFileSync(path.join(ROOT, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function listFiles(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listFiles(fullPath, files);
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function rel(file) {
  return path.relative(ROOT, file);
}

function runJson(command, args) {
  return JSON.parse(execFileSync(command, args, { encoding: "utf8" }));
}

function checkRequiredPaths() {
  const missing = REQUIRED_PATHS.filter((relativePath) => !existsSync(path.join(ROOT, relativePath)));
  if (missing.length) {
    fail(`missing required paths: ${missing.join(", ")}`);
  }
}

function checkNodeOnlyScripts() {
  const pythonExt = "." + "py";
  const offenders = listFiles(ROOT).filter((file) => path.extname(file) === pythonExt).map(rel).sort();
  if (offenders.length) {
    fail(`non-Node scripts remain: ${offenders.join(", ")}`);
  }
}

function checkFrontmatter() {
  const text = readText("skill/SKILL.md");
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) {
    fail("skill/SKILL.md missing YAML frontmatter");
  }
  const frontmatter = match[1];
  if (!frontmatter.includes("name: solana-position-manager")) {
    fail("frontmatter name must be solana-position-manager");
  }
  if (!frontmatter.includes("description: Use when")) {
    fail("frontmatter description must start with Use when");
  }
  const placeholder = "TO" + "DO";
  if (text.includes(placeholder) || text.includes(`[${placeholder}`)) {
    fail("skill/SKILL.md still contains placeholder markers");
  }
}

function checkNoPlaceholders() {
  const checkedExts = new Set([".md", ".json", ".yaml", ".yml", ".sh", ".mjs"]);
  const placeholder = "TO" + "DO";
  const offenders = [];
  for (const file of listFiles(ROOT)) {
    if (!checkedExts.has(path.extname(file))) {
      continue;
    }
    const text = readFileSync(file, "utf8");
    if (text.includes(placeholder) || text.includes(`[${placeholder}`)) {
      offenders.push(rel(file));
    }
  }
  if (offenders.length) {
    fail(`placeholder text remains in: ${offenders.join(", ")}`);
  }
}

function checkInternalReferencePaths() {
  const skillText = readText("skill/SKILL.md");
  const refs = [...skillText.matchAll(/`(references\/[^`]+)`/g)].map((match) => match[1]);
  const missing = [...new Set(refs)].filter((ref) => !existsSync(path.join(ROOT, "skill", ref)));
  if (missing.length) {
    fail(`SKILL.md references missing files: ${missing.join(", ")}`);
  }
}

function checkEvals() {
  const data = readJson("evals/evals.json");
  if (data.skill_name !== "solana-position-manager") {
    fail("evals/evals.json has wrong skill_name");
  }
  if (!Array.isArray(data.evals) || data.evals.length < 3) {
    fail("evals/evals.json must contain at least 3 eval prompts");
  }
  for (const item of data.evals) {
    if (!item.prompt || !item.expected_output) {
      fail("each eval must include prompt and expected_output");
    }
    if (!Array.isArray(item.assertions) || item.assertions.length < 3) {
      fail("each eval must include at least 3 assertions");
    }
    if (item.assertions.some((assertion) => typeof assertion !== "string" || !assertion.trim())) {
      fail("eval assertions must be non-empty strings");
    }
  }
}

function checkTriggerQueries() {
  const queries = readJson("evals/trigger-queries.json");
  if (!Array.isArray(queries) || queries.length !== 20) {
    fail("evals/trigger-queries.json must contain exactly 20 queries");
  }
  const seen = new Set();
  let trueCount = 0;
  let falseCount = 0;
  for (const item of queries) {
    if (!item || typeof item.query !== "string" || item.query.trim().length < 20) {
      fail("each trigger query must contain a realistic query string");
    }
    if (seen.has(item.query)) {
      fail("trigger queries must be unique");
    }
    seen.add(item.query);
    if (item.should_trigger === true) {
      trueCount += 1;
    } else if (item.should_trigger === false) {
      falseCount += 1;
    } else {
      fail("each trigger query should_trigger value must be boolean");
    }
  }
  if (trueCount !== 10 || falseCount !== 10) {
    fail(`trigger queries expected 10 positive and 10 negative, got ${trueCount}/${falseCount}`);
  }
}

function checkHealthScript() {
  const script = path.join(ROOT, "skill/scripts/position_health.mjs");
  for (const [relativePath, expectedStatus] of Object.entries(EXPECTED_STATUSES)) {
    const data = runJson("node", [script, path.join(ROOT, relativePath)]);
    if (data.status !== expectedStatus) {
      fail(`${relativePath} expected status ${expectedStatus}, got ${data.status}`);
    }
    if (!data.recommendation || !data.metrics) {
      fail(`${relativePath} output missing recommendation or metrics`);
    }
  }
}

function checkOrcaFetcherCli() {
  const script = path.join(ROOT, "skill/scripts/orca_position_fetcher.mjs");
  const stdout = execFileSync("node", [script, "--help"], { encoding: "utf8" });
  if (!stdout.includes("Fetch Orca Whirlpool positions")) {
    fail("orca_position_fetcher.mjs help text is missing expected description");
  }
}

function checkProtocolRegistry() {
  const script = path.join(ROOT, "skill/scripts/pool_protocol_registry.mjs");
  const data = runJson("node", [script, "--list"]);
  const ids = new Set(data.protocols.map((item) => item.id));
  const expected = new Set(["orca-whirlpools", "raydium-clmm", "raydium-cpmm", "meteora-dlmm", "meteora-damm-v2"]);
  if (ids.size !== expected.size || [...ids].some((id) => !expected.has(id)) || data.coverage_count !== 5) {
    fail(`protocol registry expected five protocols, got ${[...ids].sort().join(", ")}`);
  }
  for (const protocolId of [...expected].filter((id) => id !== "orca-whirlpools")) {
    const item = data.protocols.find((protocol) => protocol.id === protocolId);
    if (item.discovery_status !== "sdk_adapter_supported") {
      fail(`${protocolId} should be sdk_adapter_supported`);
    }
  }
}

function checkSdkAdapter() {
  const rootPackage = readJson("package.json");
  const skillPackage = readJson("skill/package.json");
  const requiredDeps = new Set(["@raydium-io/raydium-sdk-v2", "@meteora-ag/dlmm", "@meteora-ag/cp-amm-sdk", "@solana/web3.js"]);
  for (const [name, packageJson] of Object.entries({ "package.json": rootPackage, "skill/package.json": skillPackage })) {
    const deps = packageJson.dependencies || {};
    const missing = [...requiredDeps].filter((dep) => !(dep in deps));
    if (missing.length) {
      fail(`${name} missing SDK deps: ${missing.join(", ")}`);
    }
  }

  const script = path.join(ROOT, "skill/scripts/sdk_position_adapters.mjs");
  const data = runJson("node", [script, "--list"]);
  const ids = new Set(data.protocols.map((item) => item.id));
  const expected = new Set(["raydium-clmm", "raydium-cpmm", "meteora-dlmm", "meteora-damm-v2"]);
  if (ids.size !== expected.size || [...ids].some((id) => !expected.has(id))) {
    fail(`sdk adapter expected four protocols, got ${[...ids].sort().join(", ")}`);
  }

  if (existsSync(path.join(ROOT, "node_modules"))) {
    const selfTest = runJson("node", [script, "--self-test"]);
    if (selfTest.ok !== true) {
      fail("sdk adapter self-test did not pass");
    }
  }
}

function main() {
  checkRequiredPaths();
  checkNodeOnlyScripts();
  checkFrontmatter();
  checkNoPlaceholders();
  checkInternalReferencePaths();
  checkEvals();
  checkTriggerQueries();
  checkHealthScript();
  checkOrcaFetcherCli();
  checkProtocolRegistry();
  checkSdkAdapter();
  console.log("PASS: solana-position-manager skill package is valid");
}

main();
