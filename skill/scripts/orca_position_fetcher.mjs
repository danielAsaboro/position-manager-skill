#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { SkillCliError, exitWithError, userInputError, writeJson } from "./error_utils.mjs";

export const WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const TOKEN_PROGRAM_IDS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

const POSITION_ACCOUNT_LEN = 216;
const WHIRLPOOL_ACCOUNT_MIN_LEN = 261;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

class RpcError extends SkillCliError {
  constructor(message, details) {
    super(message, {
      code: "RPC_REQUEST_FAILED",
      remediation:
        "Check the RPC URL, network access, local simulator health, and commitment. Report this read-only blocker to the user instead of fabricating position data.",
      details,
      exitCode: 1,
    });
  }
}

class RpcClient {
  constructor(endpoint) {
    this.endpoint = endpoint;
    this.nextId = 1;
  }

  async call(method, params = []) {
    const payload = {
      jsonrpc: "2.0",
      id: this.nextId,
      method,
      params,
    };
    this.nextId += 1;
    const body = JSON.stringify(payload);
    const data =
      process.env.ORCA_FETCHER_FORCE_CURL === "1"
        ? this.callWithCurl(body)
        : await this.callWithFetchThenCurl(body);
    if (data.error) {
      throw new RpcError(`RPC ${method} failed: ${data.error.message || JSON.stringify(data.error)}`, {
        method,
        rpc_error: data.error,
      });
    }
    return data.result;
  }

  async callWithFetchThenCurl(body) {
    try {
      return await this.callWithFetch(body);
    } catch (error) {
      if (error instanceof RpcError) {
        return this.callWithCurl(body);
      }
      throw error;
    }
  }

  async callWithFetch(body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new RpcError(`RPC request failed: HTTP ${response.status}`, {
          endpoint: this.endpoint,
          http_status: response.status,
        });
      }
      return await response.json();
    } catch (error) {
      if (error instanceof RpcError) {
        throw error;
      }
      throw new RpcError(`RPC request failed: ${error.message}`, {
        endpoint: this.endpoint,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  callWithCurl(body) {
    const result = spawnSync(
      "curl",
      ["-sS", "--max-time", "20", "-H", "Content-Type: application/json", "--data-binary", "@-", this.endpoint],
      {
        input: body,
        encoding: "utf8",
      },
    );
    if (result.status !== 0) {
      throw new RpcError(`RPC curl request failed: ${String(result.stderr).trim()}`, {
        endpoint: this.endpoint,
        exit_status: result.status,
      });
    }
    try {
      return JSON.parse(result.stdout);
    } catch (error) {
      throw new RpcError(`RPC curl response was not valid JSON: ${error.message}`, {
        endpoint: this.endpoint,
        stdout_prefix: result.stdout.slice(0, 200),
      });
    }
  }

  async health() {
    try {
      return await this.call("getHealth");
    } catch {
      return null;
    }
  }

  async getAccount(pubkey) {
    const result = await this.call("getAccountInfo", [pubkey, { encoding: "base64" }]);
    const value = result && typeof result === "object" ? result.value : null;
    if (value === null || value === undefined) {
      return null;
    }
    return decodeRpcAccount(pubkey, value, result.context?.slot ?? null);
  }

  async getTokenAccountsByOwner(owner, tokenProgram) {
    const result = await this.call("getTokenAccountsByOwner", [
      owner,
      { programId: tokenProgram },
      { encoding: "base64" },
    ]);
    const slot = result?.context?.slot ?? null;
    return (result?.value ?? []).map((item) => decodeRpcAccount(item.pubkey, item.account, slot));
  }

  async getPositionsByMint(positionMint) {
    const result = await this.call("getProgramAccounts", [
      WHIRLPOOL_PROGRAM_ID,
      {
        encoding: "base64",
        filters: [{ dataSize: POSITION_ACCOUNT_LEN }, { memcmp: { offset: 40, bytes: positionMint } }],
      },
    ]);
    return (result ?? [])
      .filter((item) => item.account)
      .map((item) => decodeRpcAccount(item.pubkey, item.account, null));
  }
}

export function b58encode(raw) {
  let value = BigInt(`0x${Buffer.from(raw).toString("hex") || "0"}`);
  let encoded = "";
  while (value > 0n) {
    const rem = Number(value % 58n);
    value /= 58n;
    encoded = BASE58_ALPHABET[rem] + encoded;
  }
  let leadingZeros = 0;
  for (const byte of raw) {
    if (byte !== 0) {
      break;
    }
    leadingZeros += 1;
  }
  return "1".repeat(leadingZeros) + (encoded || "");
}

export function b58decode(value) {
  let decoded = 0n;
  for (const char of value) {
    const index = BASE58_ALPHABET.indexOf(char);
    if (index < 0) {
      throw new Error(`invalid base58 character: ${char}`);
    }
    decoded = decoded * 58n + BigInt(index);
  }
  let hex = decoded.toString(16);
  if (hex.length % 2) {
    hex = `0${hex}`;
  }
  const raw = decoded === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  const leadingZeros = value.length - value.replace(/^1+/, "").length;
  return Buffer.concat([Buffer.alloc(leadingZeros), raw]);
}

function decodeRpcAccount(pubkey, account, slot) {
  const dataField = account.data;
  if (!Array.isArray(dataField) || dataField.length < 2 || dataField[1] !== "base64") {
    throw new Error(`account ${pubkey} is not base64 encoded`);
  }
  return {
    pubkey,
    owner: account.owner ?? "",
    data: Buffer.from(dataField[0], "base64"),
    slot,
  };
}

function readPubkey(data, offset) {
  return b58encode(data.subarray(offset, offset + 32));
}

function readU16(data, offset) {
  return data.readUInt16LE(offset);
}

function readU64(data, offset) {
  return data.readBigUInt64LE(offset);
}

function readU128(data, offset) {
  const low = data.readBigUInt64LE(offset);
  const high = data.readBigUInt64LE(offset + 8);
  return (high << 64n) + low;
}

function readI32(data, offset) {
  return data.readInt32LE(offset);
}

function parseTokenAccount(account) {
  if (account.data.length < 109) {
    return null;
  }
  return {
    account: account.pubkey,
    mint: readPubkey(account.data, 0),
    owner: readPubkey(account.data, 32),
    amount: readU64(account.data, 64),
    state: account.data[108],
  };
}

function parsePositionAccount(account) {
  if (account.data.length < POSITION_ACCOUNT_LEN) {
    throw new Error(`position account ${account.pubkey} is too small`);
  }
  return {
    position_account: account.pubkey,
    pool_id: readPubkey(account.data, 8),
    position_id: readPubkey(account.data, 40),
    liquidity: readU128(account.data, 72),
    tick_lower_index: readI32(account.data, 88),
    tick_upper_index: readI32(account.data, 92),
    fee_growth_checkpoint_a: readU128(account.data, 96),
    fees_token_a_raw: readU64(account.data, 112),
    fee_growth_checkpoint_b: readU128(account.data, 120),
    fees_token_b_raw: readU64(account.data, 136),
  };
}

function parseWhirlpoolAccount(account) {
  if (account.data.length < WHIRLPOOL_ACCOUNT_MIN_LEN) {
    throw new Error(`whirlpool account ${account.pubkey} is too small`);
  }
  return {
    pool_id: account.pubkey,
    tick_spacing: readU16(account.data, 41),
    pool_liquidity: readU128(account.data, 49),
    sqrt_price_x64: readU128(account.data, 65),
    current_tick_index: readI32(account.data, 81),
    token_a_mint: readPubkey(account.data, 101),
    token_b_mint: readPubkey(account.data, 181),
  };
}

function parseMintDecimals(account) {
  if (!account || account.data.length < 45) {
    return 0;
  }
  return account.data[44];
}

function tickToPrice(tickIndex, decimalsA, decimalsB) {
  return 1.0001 ** tickIndex * 10 ** (decimalsA - decimalsB);
}

function sqrtPriceX64ToPrice(sqrtPriceX64, decimalsA, decimalsB) {
  const sqrtPrice = Number(sqrtPriceX64) / 2 ** 64;
  return sqrtPrice * sqrtPrice * 10 ** (decimalsA - decimalsB);
}

function tokenAmount(raw, decimals) {
  return decimals >= 0 ? Number(raw) / 10 ** decimals : 0;
}

async function discoverPositionAccounts(client, owner) {
  const seenMints = new Set();
  const seenPositions = new Set();
  const positions = [];
  const failures = [];
  let successes = 0;

  for (const tokenProgram of TOKEN_PROGRAM_IDS) {
    let tokenAccounts;
    try {
      tokenAccounts = await client.getTokenAccountsByOwner(owner, tokenProgram);
    } catch (error) {
      failures.push(`${tokenProgram}: ${error.message}`);
      continue;
    }
    successes += 1;
    for (const account of tokenAccounts) {
      const parsed = parseTokenAccount(account);
      if (!parsed || parsed.amount !== 1n || parsed.state === 0) {
        continue;
      }
      if (seenMints.has(parsed.mint)) {
        continue;
      }
      seenMints.add(parsed.mint);
      for (const position of await client.getPositionsByMint(parsed.mint)) {
        if (!seenPositions.has(position.pubkey)) {
          seenPositions.add(position.pubkey);
          positions.push(position);
        }
      }
    }
  }

  if (successes === 0 && failures.length) {
    throw new RpcError(`all token-account owner queries failed: ${failures.join(" | ")}`, {
      owner,
      failures,
    });
  }
  return positions;
}

async function buildSnapshot({ client, account, cluster, wallet, rpcHealth, fetchedAt }) {
  if (account.owner && account.owner !== WHIRLPOOL_PROGRAM_ID) {
    throw new Error(`position account ${account.pubkey} is not owned by Orca Whirlpool`);
  }
  const position = parsePositionAccount(account);
  const poolAccount = await client.getAccount(position.pool_id);
  if (!poolAccount) {
    throw new Error(`missing whirlpool account ${position.pool_id}`);
  }
  if (poolAccount.owner && poolAccount.owner !== WHIRLPOOL_PROGRAM_ID) {
    throw new Error(`pool account ${position.pool_id} is not owned by Orca Whirlpool`);
  }
  const pool = parseWhirlpoolAccount(poolAccount);

  const decimalsA = parseMintDecimals(await client.getAccount(pool.token_a_mint));
  const decimalsB = parseMintDecimals(await client.getAccount(pool.token_b_mint));
  const currentPrice = sqrtPriceX64ToPrice(pool.sqrt_price_x64, decimalsA, decimalsB);

  return {
    protocol: "orca",
    cluster,
    wallet,
    position_id: position.position_id,
    position_account: position.position_account,
    pool_id: position.pool_id,
    token_a: {
      mint: pool.token_a_mint,
      symbol: pool.token_a_mint,
      decimals: decimalsA,
      usd_price: 0,
    },
    token_b: {
      mint: pool.token_b_mint,
      symbol: pool.token_b_mint,
      decimals: decimalsB,
      usd_price: 0,
    },
    current_price: currentPrice,
    lower_price: tickToPrice(position.tick_lower_index, decimalsA, decimalsB),
    upper_price: tickToPrice(position.tick_upper_index, decimalsA, decimalsB),
    current_tick_index: pool.current_tick_index,
    tick_lower_index: position.tick_lower_index,
    tick_upper_index: position.tick_upper_index,
    tick_spacing: pool.tick_spacing,
    liquidity: position.liquidity.toString(),
    pool_liquidity: pool.pool_liquidity.toString(),
    pooled_token_a: 0,
    pooled_token_b: 0,
    fees_token_a: tokenAmount(position.fees_token_a_raw, decimalsA),
    fees_token_b: tokenAmount(position.fees_token_b_raw, decimalsB),
    fees_token_a_raw: position.fees_token_a_raw.toString(),
    fees_token_b_raw: position.fees_token_b_raw.toString(),
    snapshot_age_seconds: Math.max(0, Math.floor(Date.now() / 1000 - fetchedAt)),
    source: {
      rpc: client.endpoint,
      rpc_health: rpcHealth,
      read_only: true,
      amounts_incomplete: true,
      notes: [
        "pooled token amounts require full tick-array liquidity math",
        "usd_price fields are left at 0 until an external price source is provided",
      ],
    },
  };
}

export async function fetchPositions(args) {
  const client = new RpcClient(args.rpc);
  const fetchedAt = Math.floor(Date.now() / 1000);
  const rpcHealth = args.checkHealth ? await client.health() : null;

  let positionAccounts;
  if (args.positionAccount) {
    const account = await client.getAccount(args.positionAccount);
    if (!account) {
      throw new Error(`missing position account ${args.positionAccount}`);
    }
    positionAccounts = [account];
  } else if (args.positionMint) {
    positionAccounts = await client.getPositionsByMint(args.positionMint);
  } else {
    positionAccounts = await discoverPositionAccounts(client, args.owner);
  }

  const snapshots = [];
  for (const account of positionAccounts.slice(0, args.maxPositions)) {
    snapshots.push(
      await buildSnapshot({
        client,
        account,
        cluster: args.cluster,
        wallet: args.owner,
        rpcHealth,
        fetchedAt,
      }),
    );
  }

  if (args.first) {
    if (!snapshots.length) {
      throw new SkillCliError("no Orca Whirlpool positions found", {
        code: "NO_POSITION_FOUND",
        remediation:
          "Report that the wallet or mint returned no Orca Whirlpool position accounts. Ask for another public wallet, position mint, or a seeded local fixture.",
        details: {
          wallet: args.owner,
          position_mint: args.positionMint,
          position_account: args.positionAccount,
        },
        exitCode: 1,
      });
    }
    return snapshots[0];
  }

  return {
    protocol: "orca",
    cluster: args.cluster,
    wallet: args.owner,
    position_count: snapshots.length,
    positions: snapshots,
    source: {
      rpc: args.rpc,
      rpc_health: rpcHealth,
      read_only: true,
      discovery: "owner_token_accounts_to_position_mints_to_whirlpool_positions",
    },
  };
}

function usage() {
  console.log(`Fetch Orca Whirlpool positions through read-only Solana JSON-RPC

Usage:
  node orca_position_fetcher.mjs --owner <wallet> [--rpc <url>] [--cluster <label>] [--pretty]
  node orca_position_fetcher.mjs --position-mint <mint> [--rpc <url>] [--pretty]
  node orca_position_fetcher.mjs --position-account <account> [--rpc <url>] [--pretty]

Options:
  --max-positions <n>  Maximum positions to include
  --first              Emit only the first normalized snapshot
  --check-health       Include getHealth result when available
`);
}

function validatePublicKeyArg(value, label) {
  if (!value) {
    return;
  }
  const raw = b58decode(value);
  if (raw.length !== 32) {
    throw new Error(`${label} must be a 32-byte Solana public key`);
  }
}

function parseArgs(argv) {
  const args = {
    rpc: process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899",
    cluster: "localnet",
    owner: null,
    positionMint: null,
    positionAccount: null,
    maxPositions: 20,
    first: false,
    checkHealth: false,
    pretty: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--help":
        args.help = true;
        break;
      case "--rpc":
        args.rpc = argv[++index];
        break;
      case "--cluster":
        args.cluster = argv[++index];
        break;
      case "--owner":
        args.owner = argv[++index];
        break;
      case "--position-mint":
        args.positionMint = argv[++index];
        break;
      case "--position-account":
        args.positionAccount = argv[++index];
        break;
      case "--max-positions":
        args.maxPositions = Number(argv[++index]);
        break;
      case "--first":
        args.first = true;
        break;
      case "--check-health":
        args.checkHealth = true;
        break;
      case "--pretty":
        args.pretty = true;
        break;
      default:
        throw userInputError(`unknown argument: ${arg}`);
    }
  }

  const targets = [args.owner, args.positionMint, args.positionAccount].filter(Boolean);
  if (!args.help && targets.length !== 1) {
    throw userInputError("provide exactly one of --owner, --position-mint, or --position-account", {
      provided_targets: targets.length,
    });
  }
  if (!Number.isInteger(args.maxPositions) || args.maxPositions < 1) {
    throw userInputError("--max-positions must be a positive integer", {
      max_positions: args.maxPositions,
    });
  }
  validatePublicKeyArg(args.owner, "--owner");
  validatePublicKeyArg(args.positionMint, "--position-mint");
  validatePublicKeyArg(args.positionAccount, "--position-account");
  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    usage();
    return exitWithError(error, {
      script: "orca_position_fetcher.mjs",
      operation: "parse_args",
      pretty: process.argv.includes("--pretty"),
    });
  }
  if (args.help) {
    usage();
    return;
  }
  try {
    const data = await fetchPositions(args);
    writeJson(data, args.pretty);
  } catch (error) {
    exitWithError(error, {
      script: "orca_position_fetcher.mjs",
      operation: "fetch_orca_positions",
      pretty: args.pretty,
      details: {
        rpc: args.rpc,
        cluster: args.cluster,
        owner: args.owner,
        position_mint: args.positionMint,
        position_account: args.positionAccount,
      },
    });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
