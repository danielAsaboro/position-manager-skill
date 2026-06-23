#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ADAPTER = path.join(ROOT, "skill/scripts/sdk_position_adapters.mjs");
const REQUIRED_DEPS = new Set([
  "@raydium-io/raydium-sdk-v2",
  "@meteora-ag/dlmm",
  "@meteora-ag/cp-amm-sdk",
  "@solana/web3.js",
]);
const EXPECTED_PROTOCOLS = new Set(["raydium-clmm", "raydium-cpmm", "meteora-dlmm", "meteora-damm-v2"]);

function readJson(relativePath) {
  return JSON.parse(readFileSync(path.join(ROOT, relativePath), "utf8"));
}

function runAdapter(...args) {
  const stdout = execFileSync("node", [ADAPTER, ...args], { encoding: "utf8" });
  return JSON.parse(stdout);
}

function sameSet(left, right) {
  assert.deepEqual([...left].sort(), [...right].sort());
}

function testPackageDeclaresSdkDependencies() {
  for (const relativePath of ["package.json", "skill/package.json"]) {
    const deps = readJson(relativePath).dependencies ?? {};
    const missing = [...REQUIRED_DEPS].filter((dep) => !(dep in deps));
    assert.deepEqual(missing, [], `${relativePath} missing dependencies: ${missing.join(", ")}`);
  }
}

function testAdapterMetadataCommandsDoNotStaticImportSdks() {
  const firstLines = readFileSync(ADAPTER, "utf8").split("\n").slice(0, 20).join("\n");
  assert.equal(firstLines.includes('from "@solana/web3.js"'), false);
  assert.equal(firstLines.includes("from '@solana/web3.js'"), false);
}

function testSdkAdapterListsFourSdkProtocols() {
  const data = runAdapter("--list", "--pretty");
  sameSet(new Set(data.protocols.map((item) => item.id)), EXPECTED_PROTOCOLS);
  assert.equal(data.read_only, true);
  for (const item of data.protocols) {
    assert.equal(item.sdk_backed, true);
    assert.ok(item.package);
    assert.ok(item.entrypoint);
    assert.ok(item.required_inputs.length > 0);
  }
}

function testSdkPackagesAreImportable() {
  const data = runAdapter("--self-test", "--pretty");
  assert.equal(data.ok, true);
  const loaded = Object.fromEntries(data.packages.map((item) => [item.package, item]));
  for (const dep of REQUIRED_DEPS) {
    assert.equal(loaded[dep].loaded, true);
    assert.ok(loaded[dep].export_count > 0);
  }
}

testPackageDeclaresSdkDependencies();
testAdapterMetadataCommandsDoNotStaticImportSdks();
testSdkAdapterListsFourSdkProtocols();
testSdkPackagesAreImportable();
console.log("PASS: SDK adapter tests passed");
