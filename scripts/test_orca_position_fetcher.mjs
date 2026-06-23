#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { TOKEN_PROGRAM_IDS, WHIRLPOOL_PROGRAM_ID, b58decode, b58encode } from "../skill/scripts/orca_position_fetcher.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "skill/scripts/orca_position_fetcher.mjs");
const execFileAsync = promisify(execFile);

const OWNER = b58encode(Buffer.alloc(32, 1));
const TOKEN_ACCOUNT = b58encode(Buffer.alloc(32, 2));
const POSITION_ACCOUNT = b58encode(Buffer.alloc(32, 3));
const POSITION_MINT = b58encode(Buffer.alloc(32, 4));
const POOL = b58encode(Buffer.alloc(32, 5));
const TOKEN_A_MINT = b58encode(Buffer.alloc(32, 6));
const TOKEN_B_MINT = b58encode(Buffer.alloc(32, 7));
const USER_AGENTS = [];

function encodedAccount(data, owner) {
  return {
    data: [Buffer.from(data).toString("base64"), "base64"],
    executable: false,
    lamports: 1,
    owner,
    rentEpoch: 0,
  };
}

function tokenAccountData() {
  const data = Buffer.alloc(165);
  Buffer.alloc(32, 4).copy(data, 0);
  Buffer.alloc(32, 1).copy(data, 32);
  data.writeBigUInt64LE(1n, 64);
  data[108] = 1;
  return data;
}

function positionData() {
  const data = Buffer.alloc(216);
  Buffer.from("position").copy(data, 0);
  Buffer.alloc(32, 5).copy(data, 8);
  Buffer.alloc(32, 4).copy(data, 40);
  data.writeBigUInt64LE(1_000_000n, 72);
  data.writeInt32LE(-100, 88);
  data.writeInt32LE(100, 92);
  data.writeBigUInt64LE(1200n, 112);
  data.writeBigUInt64LE(3400n, 136);
  return data;
}

function poolData() {
  const data = Buffer.alloc(261);
  Buffer.from("whirlpool").copy(data, 0);
  data.writeUInt16LE(64, 41);
  data.writeBigUInt64LE(9_876_543n, 49);
  data.writeBigUInt64LE(0n, 65);
  data.writeBigUInt64LE(1n, 73);
  data.writeInt32LE(0, 81);
  Buffer.alloc(32, 6).copy(data, 101);
  Buffer.alloc(32, 7).copy(data, 181);
  return data;
}

function mintData(decimals) {
  const data = Buffer.alloc(82);
  data[44] = decimals;
  data[45] = 1;
  return data;
}

function rpcResponse(request) {
  const { method, params = [] } = request;
  if (method === "getTokenAccountsByOwner") {
    return {
      context: { slot: 123 },
      value: [
        {
          pubkey: TOKEN_ACCOUNT,
          account: encodedAccount(tokenAccountData(), params[1].programId),
        },
      ],
    };
  }
  if (method === "getProgramAccounts") {
    return [
      {
        pubkey: POSITION_ACCOUNT,
        account: encodedAccount(positionData(), params[0]),
      },
    ];
  }
  if (method === "getAccountInfo") {
    const account = params[0];
    let value = null;
    if (account === POOL) {
      value = encodedAccount(poolData(), WHIRLPOOL_PROGRAM_ID);
    } else if (account === TOKEN_A_MINT || account === TOKEN_B_MINT) {
      value = encodedAccount(mintData(6), TOKEN_PROGRAM_IDS[0]);
    } else if (account === POSITION_ACCOUNT) {
      value = encodedAccount(positionData(), WHIRLPOOL_PROGRAM_ID);
    }
    return { context: { slot: 123 }, value };
  }
  if (method === "getHealth") {
    return "ok";
  }
  throw new Error(`unexpected method ${method}`);
}

async function withServer(fn) {
  const server = http.createServer((request, response) => {
    USER_AGENTS.push(request.headers["user-agent"] || "");
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const body = JSON.stringify({ jsonrpc: "2.0", id: payload.id ?? 1, result: rpcResponse(payload) });
        response.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
        response.end(body);
      } catch (error) {
        response.writeHead(500, { "Content-Type": "text/plain" });
        response.end(error.message);
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runFetcher(url, env = {}) {
  const { stdout } = await execFileAsync(
    "node",
    [SCRIPT, "--rpc", url, "--owner", OWNER, "--cluster", "localnet", "--pretty"],
    { encoding: "utf8", env: { ...process.env, ...env } },
  );
  return JSON.parse(stdout);
}

async function testFetcherDiscoversOwnerPosition() {
  const data = await withServer((url) => runFetcher(url));
  assert.equal(data.protocol, "orca");
  assert.equal(data.wallet, OWNER);
  assert.equal(data.position_count, 1);
  const snapshot = data.positions[0];
  assert.equal(snapshot.protocol, "orca");
  assert.equal(snapshot.cluster, "localnet");
  assert.equal(snapshot.position_id, POSITION_MINT);
  assert.equal(snapshot.position_account, POSITION_ACCOUNT);
  assert.equal(snapshot.pool_id, POOL);
  assert.equal(snapshot.tick_lower_index, -100);
  assert.equal(snapshot.tick_upper_index, 100);
  assert.equal(snapshot.current_tick_index, 0);
  assert.equal(snapshot.token_a.mint, TOKEN_A_MINT);
  assert.equal(snapshot.token_a.decimals, 6);
  assert.equal(snapshot.token_b.mint, TOKEN_B_MINT);
  assert.equal(snapshot.token_b.decimals, 6);
  assert.ok(snapshot.lower_price > 0.99 && snapshot.lower_price < 1);
  assert.equal(snapshot.current_price, 1);
  assert.ok(snapshot.upper_price > 1 && snapshot.upper_price < 1.011);
  assert.equal(snapshot.fees_token_a_raw, "1200");
  assert.equal(snapshot.fees_token_b_raw, "3400");
  assert.equal(snapshot.source.read_only, true);
}

function testProgramIdsAreValidPubkeys() {
  for (const programId of [WHIRLPOOL_PROGRAM_ID, ...TOKEN_PROGRAM_IDS]) {
    assert.equal(b58decode(programId).length, 32, programId);
  }
}

async function testFetcherCanUseCurlTransport() {
  USER_AGENTS.length = 0;
  const data = await withServer((url) => runFetcher(url, { ORCA_FETCHER_FORCE_CURL: "1" }));
  assert.equal(data.position_count, 1);
  assert.equal(USER_AGENTS.some((agent) => agent.startsWith("curl/")), true, JSON.stringify(USER_AGENTS));
}

await testFetcherDiscoversOwnerPosition();
testProgramIdsAreValidPubkeys();
await testFetcherCanUseCurlTransport();
console.log("PASS: orca_position_fetcher tests passed");
