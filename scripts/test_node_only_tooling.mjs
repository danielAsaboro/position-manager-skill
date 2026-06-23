#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

async function listFiles(dir, files = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await listFiles(fullPath, files);
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function rel(file) {
  return path.relative(ROOT, file);
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(path.join(ROOT, relativePath), "utf8"));
}

async function main() {
  const files = await listFiles(ROOT);
  const pythonExt = "." + "py";
  const pythonFiles = files.filter((file) => file.endsWith(pythonExt)).map(rel).sort();
  if (pythonFiles.length) {
    fail(`Python scripts remain: ${pythonFiles.join(", ")}`);
  }

  const packageJson = readJson("package.json");
  const scripts = packageJson.scripts ?? {};
  for (const [name, command] of Object.entries(scripts)) {
    if (command.includes("python")) {
      fail(`package.json script ${name} still uses Python: ${command}`);
    }
  }

  const expected = [
    "skill/scripts/position_health.mjs",
    "skill/scripts/orca_position_fetcher.mjs",
    "skill/scripts/pool_protocol_registry.mjs",
    "skill/scripts/error_utils.mjs",
    "scripts/validate_skill.mjs",
    "scripts/test_orca_position_fetcher.mjs",
    "scripts/test_pool_protocol_registry.mjs",
    "scripts/test_sdk_adapters.mjs",
    "scripts/test_error_handling.mjs",
    "scripts/test_eval_workflow.mjs",
    "scripts/scaffold_eval_workspace.mjs",
    "scripts/aggregate_eval_results.mjs",
  ];
  const missing = expected.filter((relativePath) => !files.some((file) => rel(file) === relativePath));
  if (missing.length) {
    fail(`missing Node scripts: ${missing.join(", ")}`);
  }

  const searchableFiles = files.filter((file) => /\.(md|json|yaml|yml|mjs|sh)$/.test(file));
  const pythonPattern = new RegExp("python" + "3|\\." + "py\\b");
  const offenders = [];
  for (const file of searchableFiles) {
    const text = readFileSync(file, "utf8");
    if (pythonPattern.test(text)) {
      offenders.push(rel(file));
    }
  }
  if (offenders.length) {
    fail(`Python references remain in docs/config: ${[...new Set(offenders)].sort().join(", ")}`);
  }

  console.log("PASS: Node-only tooling check passed");
}

main().catch((error) => fail(error.stack || error.message));
