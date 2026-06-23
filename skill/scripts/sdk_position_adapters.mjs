#!/usr/bin/env node
import { createRequire } from "node:module";
import {
  dependencyError,
  errorEnvelope,
  exitWithError,
  missingInputError,
  unsupportedProtocolError,
  userInputError,
  writeJson,
} from "./error_utils.mjs";

const require = createRequire(import.meta.url);
let web3Module = null;

const ADAPTERS = {
  "raydium-clmm": {
    id: "raydium-clmm",
    label: "Raydium CLMM",
    package: "@raydium-io/raydium-sdk-v2",
    entrypoint: "Raydium.load(...).clmm.getOwnerPositionInfo",
    required_inputs: ["--rpc", "--owner"],
    optional_inputs: ["--cluster"],
    normalized_fields: [
      "protocol",
      "owner",
      "positionNftMint",
      "poolId",
      "tickLower",
      "tickUpper",
      "liquidity",
      "locked status",
    ],
  },
  "raydium-cpmm": {
    id: "raydium-cpmm",
    label: "Raydium CPMM",
    package: "@raydium-io/raydium-sdk-v2",
    entrypoint: "Raydium.load(...).cpmm.getPoolInfoFromRpc",
    required_inputs: ["--rpc", "--pool"],
    optional_inputs: ["--owner", "--cluster"],
    normalized_fields: [
      "protocol",
      "poolId",
      "lpMint",
      "lpSupply",
      "tokenVaultA",
      "tokenVaultB",
      "tokenMintA",
      "tokenMintB",
    ],
  },
  "meteora-dlmm": {
    id: "meteora-dlmm",
    label: "Meteora DLMM",
    package: "@meteora-ag/dlmm",
    entrypoint: "DLMM.getAllLbPairPositionsByUser or dlmm.getPositionsByUserAndLbPair",
    required_inputs: ["--rpc", "--owner"],
    optional_inputs: ["--pool"],
    normalized_fields: [
      "protocol",
      "owner",
      "lbPair",
      "position",
      "activeBinId",
      "minBinId",
      "maxBinId",
      "bin distribution",
      "feeX",
      "feeY",
    ],
  },
  "meteora-damm-v2": {
    id: "meteora-damm-v2",
    label: "Meteora DAMM v2",
    package: "@meteora-ag/cp-amm-sdk",
    entrypoint: "CpAmm.getPositionsByUser/getUserPositionByPool/fetchPositionState",
    required_inputs: ["--rpc", "--owner or --position or --pool"],
    optional_inputs: ["--pool", "--position"],
    normalized_fields: [
      "protocol",
      "owner",
      "pool",
      "position",
      "positionNftAccount",
      "liquidity",
      "sqrtPrice",
      "lock status",
    ],
  },
};

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith("--")) {
      throw userInputError(`Unexpected argument: ${item}`);
    }
    const key = item.slice(2).replaceAll("-", "_");
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function jsonOut(value, pretty = false) {
  writeJson(value, pretty);
}

function usage() {
  return {
    usage:
      "node skill/scripts/sdk_position_adapters.mjs --list|--self-test|--protocol <id> --rpc <url> [--owner <wallet>] [--pool <pool>] [--position <position>] [--pretty]",
    protocols: Object.keys(ADAPTERS).sort(),
    read_only: true,
  };
}

async function loadWeb3() {
  if (!web3Module) {
    try {
      web3Module = await import("@solana/web3.js");
    } catch (error) {
      throw dependencyError(error instanceof Error ? error.message : String(error), {
        package: "@solana/web3.js",
      });
    }
  }
  return web3Module;
}

async function toPublicKey(value, name) {
  if (!value || value === true) {
    throw missingInputError(`${name} is required`, { argument: name });
  }
  const { PublicKey } = await loadWeb3();
  return new PublicKey(value);
}

async function makeConnection(args) {
  if (!args.rpc || args.rpc === true) {
    throw missingInputError("--rpc is required for SDK fetches", { argument: "--rpc" });
  }
  const { Connection } = await loadWeb3();
  return new Connection(args.rpc, args.commitment || "confirmed");
}

function clusterForRaydium(cluster) {
  return cluster === "devnet" ? "devnet" : "mainnet";
}

function isPublicKeyLike(value) {
  return value && typeof value.toBase58 === "function";
}

function isBnLike(value) {
  return (
    value &&
    typeof value === "object" &&
    typeof value.toString === "function" &&
    (value.constructor?.name === "BN" || value.constructor?.name === "BigNumber")
  );
}

function sanitize(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (isPublicKeyLike(value)) return value.toBase58();
  if (isBnLike(value)) return value.toString();
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitize(item, depth + 1));
  if (depth >= 4) return `[${value.constructor?.name || "Object"}]`;
  if (typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (typeof item !== "function") out[key] = sanitize(item, depth + 1);
    }
    return out;
  }
  return String(value);
}

function listAdapters() {
  return {
    read_only: true,
    protocols: Object.keys(ADAPTERS)
      .sort()
      .map((id) => ({
        ...ADAPTERS[id],
        sdk_backed: true,
      })),
    notes: [
      "These adapters load protocol SDKs and perform read-only RPC/API fetches only.",
      "They do not construct, sign, or send transactions.",
      "Health scoring still runs through position_health.mjs after data is normalized.",
    ],
  };
}

async function inspectPackage(packageName, loader, expectedExports) {
  try {
    const mod = await loader();
    const names = [
      ...new Set([
        ...Object.keys(mod),
        ...Object.getOwnPropertyNames(mod).filter((name) => !["length", "name", "prototype"].includes(name)),
      ]),
    ];
    return {
      package: packageName,
      loaded: true,
      export_count: names.length,
      expected_exports_present: expectedExports.every((name) => typeof mod[name] !== "undefined"),
      expected_exports: expectedExports,
    };
  } catch (error) {
    return {
      package: packageName,
      loaded: false,
      export_count: 0,
      expected_exports_present: false,
      expected_exports: expectedExports,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function selfTest() {
  const packages = await Promise.all([
    inspectPackage(
      "@raydium-io/raydium-sdk-v2",
      () => import("@raydium-io/raydium-sdk-v2"),
      ["Raydium", "CLMM_PROGRAM_ID", "CREATE_CPMM_POOL_PROGRAM"],
    ),
    inspectPackage("@meteora-ag/dlmm", () => require("@meteora-ag/dlmm"), [
      "create",
      "getAllLbPairPositionsByUser",
    ]),
    inspectPackage("@meteora-ag/cp-amm-sdk", () => import("@meteora-ag/cp-amm-sdk"), [
      "CpAmm",
      "CP_AMM_PROGRAM_ID",
    ]),
    inspectPackage("@solana/web3.js", () => import("@solana/web3.js"), ["Connection", "PublicKey"]),
  ]);
  return {
    ok: packages.every((item) => item.loaded && item.expected_exports_present),
    packages,
    read_only: true,
  };
}

async function loadRaydium(connection, owner, cluster) {
  let raydiumSdk;
  try {
    raydiumSdk = await import("@raydium-io/raydium-sdk-v2");
  } catch (error) {
    throw dependencyError(error instanceof Error ? error.message : String(error), {
      package: "@raydium-io/raydium-sdk-v2",
    });
  }
  const raydium = await raydiumSdk.Raydium.load({
    connection,
    owner,
    cluster: clusterForRaydium(cluster),
    disableFeatureCheck: true,
    disableLoadToken: true,
  });
  return { raydiumSdk, raydium };
}

async function fetchRaydiumClmm(args) {
  const connection = await makeConnection(args);
  const owner = await toPublicKey(args.owner, "--owner");
  const { raydiumSdk, raydium } = await loadRaydium(connection, owner, args.cluster);
  const programId = raydiumSdk.CLMM_PROGRAM_ID;
  const positions = await raydium.clmm.getOwnerPositionInfo({ programId });
  const lockedPositions = await raydium.clmm.getOwnerLockedPositionInfo({ programId });
  return {
    protocol: "raydium-clmm",
    sdk_package: "@raydium-io/raydium-sdk-v2",
    sdk_methods: ["clmm.getOwnerPositionInfo", "clmm.getOwnerLockedPositionInfo"],
    owner: owner.toBase58(),
    program_id: programId.toBase58(),
    position_count: positions.length,
    locked_position_count: lockedPositions.length,
    positions: sanitize(positions),
    locked_positions: sanitize(lockedPositions),
    read_only: true,
  };
}

async function fetchRaydiumCpmm(args) {
  const connection = await makeConnection(args);
  const pool = await toPublicKey(args.pool, "--pool");
  const owner = args.owner && args.owner !== true ? await toPublicKey(args.owner, "--owner") : undefined;
  const { raydiumSdk, raydium } = await loadRaydium(connection, owner, args.cluster);
  const poolInfo = await raydium.cpmm.getPoolInfoFromRpc(pool.toBase58());
  return {
    protocol: "raydium-cpmm",
    sdk_package: "@raydium-io/raydium-sdk-v2",
    sdk_methods: ["cpmm.getPoolInfoFromRpc"],
    program_id: raydiumSdk.CREATE_CPMM_POOL_PROGRAM.toBase58(),
    owner: owner?.toBase58() || null,
    pool: pool.toBase58(),
    pool_info: sanitize(poolInfo),
    read_only: true,
  };
}

async function fetchMeteoraDlmm(args) {
  const connection = await makeConnection(args);
  const owner = await toPublicKey(args.owner, "--owner");
  let DLMM;
  try {
    DLMM = require("@meteora-ag/dlmm");
  } catch (error) {
    throw dependencyError(error instanceof Error ? error.message : String(error), {
      package: "@meteora-ag/dlmm",
    });
  }

  if (args.pool && args.pool !== true) {
    const pool = await toPublicKey(args.pool, "--pool");
    const dlmm = await DLMM.create(connection, pool);
    const result = await dlmm.getPositionsByUserAndLbPair(owner);
    return {
      protocol: "meteora-dlmm",
      sdk_package: "@meteora-ag/dlmm",
      sdk_methods: ["DLMM.create", "dlmm.getPositionsByUserAndLbPair"],
      owner: owner.toBase58(),
      pool: pool.toBase58(),
      active_bin: sanitize(result.activeBin),
      position_count: result.userPositions.length,
      positions: sanitize(result.userPositions),
      read_only: true,
    };
  }

  const positionsByPool = await DLMM.getAllLbPairPositionsByUser(connection, owner);
  const pools = Array.from(positionsByPool.entries()).map(([pool, info]) => ({
    pool,
    info: sanitize(info),
  }));
  return {
    protocol: "meteora-dlmm",
    sdk_package: "@meteora-ag/dlmm",
    sdk_methods: ["DLMM.getAllLbPairPositionsByUser"],
    owner: owner.toBase58(),
    pool_count: pools.length,
    pools,
    read_only: true,
  };
}

async function fetchMeteoraDammV2(args) {
  const connection = await makeConnection(args);
  let cpAmmSdk;
  try {
    cpAmmSdk = await import("@meteora-ag/cp-amm-sdk");
  } catch (error) {
    throw dependencyError(error instanceof Error ? error.message : String(error), {
      package: "@meteora-ag/cp-amm-sdk",
    });
  }
  const { CpAmm, CP_AMM_PROGRAM_ID } = cpAmmSdk;
  const cpAmm = new CpAmm(connection);
  const owner = args.owner && args.owner !== true ? await toPublicKey(args.owner, "--owner") : undefined;
  const pool = args.pool && args.pool !== true ? await toPublicKey(args.pool, "--pool") : undefined;
  const position =
    args.position && args.position !== true ? await toPublicKey(args.position, "--position") : undefined;

  if (position) {
    const positionState = await cpAmm.fetchPositionState(position);
    return {
      protocol: "meteora-damm-v2",
      sdk_package: "@meteora-ag/cp-amm-sdk",
      sdk_methods: ["CpAmm.fetchPositionState"],
      program_id: CP_AMM_PROGRAM_ID.toBase58(),
      position: position.toBase58(),
      locked: cpAmm.isLockedPosition(positionState),
      permanently_locked: cpAmm.isPermanentLockedPosition(positionState),
      position_state: sanitize(positionState),
      read_only: true,
    };
  }

  if (owner && pool) {
    const positions = await cpAmm.getUserPositionByPool(pool, owner);
    return {
      protocol: "meteora-damm-v2",
      sdk_package: "@meteora-ag/cp-amm-sdk",
      sdk_methods: ["CpAmm.getUserPositionByPool"],
      program_id: CP_AMM_PROGRAM_ID.toBase58(),
      owner: owner.toBase58(),
      pool: pool.toBase58(),
      position_count: positions.length,
      positions: sanitize(positions),
      read_only: true,
    };
  }

  if (owner) {
    const positions = await cpAmm.getPositionsByUser(owner);
    return {
      protocol: "meteora-damm-v2",
      sdk_package: "@meteora-ag/cp-amm-sdk",
      sdk_methods: ["CpAmm.getPositionsByUser"],
      program_id: CP_AMM_PROGRAM_ID.toBase58(),
      owner: owner.toBase58(),
      position_count: positions.length,
      positions: sanitize(positions),
      read_only: true,
    };
  }

  if (pool) {
    const poolState = await cpAmm.fetchPoolState(pool);
    return {
      protocol: "meteora-damm-v2",
      sdk_package: "@meteora-ag/cp-amm-sdk",
      sdk_methods: ["CpAmm.fetchPoolState"],
      program_id: CP_AMM_PROGRAM_ID.toBase58(),
      pool: pool.toBase58(),
      pool_state: sanitize(poolState),
      read_only: true,
    };
  }

  return {
    protocol: "meteora-damm-v2",
    status: "needs_input",
    required_inputs: ["--owner", "--pool", "or --position"],
    read_only: true,
  };
}

async function fetchProtocol(args) {
  const protocol = args.protocol;
  if (!ADAPTERS[protocol]) {
    throw unsupportedProtocolError(protocol, Object.keys(ADAPTERS).sort());
  }
  if (protocol === "raydium-clmm") return fetchRaydiumClmm(args);
  if (protocol === "raydium-cpmm") return fetchRaydiumCpmm(args);
  if (protocol === "meteora-dlmm") return fetchMeteoraDlmm(args);
  if (protocol === "meteora-damm-v2") return fetchMeteoraDammV2(args);
  throw new Error(`No adapter for protocol: ${protocol}`);
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    return exitWithError(error, {
      script: "sdk_position_adapters.mjs",
      operation: "parse_args",
      pretty: process.argv.includes("--pretty"),
    });
  }
  const pretty = Boolean(args.pretty);
  if (args.help || Object.keys(args).length === 0) return jsonOut(usage(), pretty);
  if (args.list) return jsonOut(listAdapters(), pretty);
  if (args.self_test) return jsonOut(await selfTest(), pretty);
  if (args.protocol) return jsonOut(await fetchProtocol(args), pretty);
  return exitWithError(missingInputError("expected --list, --self-test, or --protocol <id>"), {
    script: "sdk_position_adapters.mjs",
    operation: "parse_args",
    pretty,
  });
}

main().catch((error) => {
  writeJson(
    errorEnvelope(error, {
      script: "sdk_position_adapters.mjs",
      operation: "sdk_fetch",
      pretty: process.argv.includes("--pretty"),
    }),
    process.argv.includes("--pretty"),
  );
  process.exitCode = error.exitCode || 1;
});
