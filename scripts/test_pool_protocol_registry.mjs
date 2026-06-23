#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "skill/scripts/pool_protocol_registry.mjs");
const EXPECTED_PROTOCOLS = new Set([
  "orca-whirlpools",
  "raydium-clmm",
  "raydium-cpmm",
  "meteora-dlmm",
  "meteora-damm-v2",
]);
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function b58decode(value) {
  let decoded = 0n;
  for (const char of value) {
    decoded = decoded * 58n + BigInt(ALPHABET.indexOf(char));
  }
  let hex = decoded.toString(16);
  if (hex.length % 2) {
    hex = `0${hex}`;
  }
  const raw = decoded === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  const leadingZeros = value.length - value.replace(/^1+/, "").length;
  return Buffer.concat([Buffer.alloc(leadingZeros), raw]);
}

function runRegistry(...args) {
  const stdout = execFileSync("node", [SCRIPT, ...args], { encoding: "utf8" });
  return JSON.parse(stdout);
}

function sameSet(left, right) {
  assert.deepEqual([...left].sort(), [...right].sort());
}

function testRegistryListsFiveProtocols() {
  const data = runRegistry("--list", "--pretty");
  const ids = new Set(data.protocols.map((item) => item.id));
  sameSet(ids, EXPECTED_PROTOCOLS);
  assert.equal(data.coverage_count, 5);
  for (const item of data.protocols) {
    assert.equal(item.read_only, true);
    if (item.program_id) {
      assert.equal(b58decode(item.program_id).length, 32);
    }
    assert.equal(item.normalized_snapshot, "supported");
    assert.ok(["direct_rpc_supported", "sdk_adapter_supported"].includes(item.discovery_status));
  }
}

function testOrcaEntryDelegatesToExistingFetcher() {
  const data = runRegistry("--protocol", "orca-whirlpools", "--pretty");
  assert.equal(data.id, "orca-whirlpools");
  assert.equal(data.direct_fetcher, "orca_position_fetcher.mjs");
  assert.ok(data.sdk_surfaces.includes("fetchPositionsForOwner"));
}

function testNonOrcaEntriesAreHonestAboutAdapterStatus() {
  for (const protocolId of [...EXPECTED_PROTOCOLS].filter((id) => id !== "orca-whirlpools")) {
    const data = runRegistry("--protocol", protocolId);
    assert.equal(data.id, protocolId);
    assert.equal(data.direct_fetcher, null);
    assert.equal(data.sdk_adapter, "sdk_position_adapters.mjs");
    assert.equal(data.discovery_status, "sdk_adapter_supported");
    assert.ok(data.adapter_limitations.length > 0);
    assert.ok(data.next_adapter_steps.length > 0);
  }
}

testRegistryListsFiveProtocols();
testOrcaEntryDelegatesToExistingFetcher();
testNonOrcaEntriesAreHonestAboutAdapterStatus();
console.log("PASS: pool protocol registry tests passed");
