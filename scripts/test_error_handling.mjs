#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function runNode(args) {
  return spawnSync("node", args, {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function parseLastJson(stdout) {
  const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line.startsWith("{")) continue;
    return JSON.parse(line);
  }
  throw new Error(`no JSON object found in stdout:\n${stdout}`);
}

function assertStructuredFailure(result, expectedCode) {
  assert.notEqual(result.status, 0, "command should fail");
  assert.equal(result.stderr, "", "structured failures should not rely on stderr");
  assert.doesNotMatch(result.stdout, /at .*\.mjs:\d+:\d+/, "failure output should not expose a stack trace");
  const data = parseLastJson(result.stdout);
  assert.equal(data.ok, false);
  assert.equal(data.status, "error");
  assert.equal(data.read_only, true);
  assert.equal(data.error_code, expectedCode);
  assert.equal(typeof data.message, "string");
  assert.ok(data.message.length > 0);
  assert.equal(typeof data.remediation, "string");
  assert.ok(data.remediation.length > 0);
  return data;
}

function main() {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "position-manager-errors-"));
  const malformedJson = path.join(tempDir, "malformed.json");
  const invalidSnapshot = path.join(tempDir, "invalid-snapshot.json");
  writeFileSync(malformedJson, "{not json");
  writeFileSync(
    invalidSnapshot,
    JSON.stringify({
      current_price: 0,
      lower_price: 10,
      upper_price: 9,
    }),
  );

  assertStructuredFailure(
    runNode(["skill/scripts/position_health.mjs", "/private/tmp/does-not-exist-position.json"]),
    "INPUT_FILE_NOT_FOUND",
  );

  assertStructuredFailure(runNode(["skill/scripts/position_health.mjs", malformedJson]), "INVALID_JSON");

  assertStructuredFailure(runNode(["skill/scripts/position_health.mjs", invalidSnapshot]), "INVALID_SNAPSHOT");

  assertStructuredFailure(
    runNode(["skill/scripts/pool_protocol_registry.mjs", "--protocol", "unknown-protocol"]),
    "UNSUPPORTED_PROTOCOL",
  );

  assertStructuredFailure(
    runNode(["skill/scripts/sdk_position_adapters.mjs", "--protocol", "unknown-protocol"]),
    "UNSUPPORTED_PROTOCOL",
  );

  assertStructuredFailure(
    runNode(["skill/scripts/sdk_position_adapters.mjs", "--protocol", "raydium-clmm"]),
    "MISSING_INPUT",
  );

  assertStructuredFailure(
    runNode(["skill/scripts/orca_position_fetcher.mjs", "--max-positions", "0"]),
    "INVALID_ARGUMENTS",
  );

  assertStructuredFailure(
    runNode(["skill/scripts/orca_position_fetcher.mjs", "--owner", "not-a-public-key", "--first"]),
    "INVALID_PUBLIC_KEY",
  );

  console.log("PASS: structured error handling is consistent");
}

main();
