#!/usr/bin/env node
import { exitWithError, unsupportedProtocolError, writeJson } from "./error_utils.mjs";

export const PROTOCOLS = {
  "orca-whirlpools": {
    id: "orca-whirlpools",
    label: "Orca Whirlpools",
    family: "concentrated_liquidity",
    program_id: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
    program_id_source: "Orca Whirlpools SDK/docs",
    read_only: true,
    normalized_snapshot: "supported",
    discovery_status: "direct_rpc_supported",
    direct_fetcher: "orca_position_fetcher.mjs",
    sdk_adapter: null,
    position_model: "position NFT mint maps to Whirlpool position account",
    sdk_package: "@orca-so/whirlpools",
    sdk_surfaces: [
      "fetchPositionsForOwner",
      "fetchPositionsInWhirlpool",
      "fetchConcentratedLiquidityPool",
      "harvestPositionInstructions",
    ],
    required_fields: [
      "positionMint",
      "whirlpool",
      "tickLowerIndex",
      "tickUpperIndex",
      "liquidity",
      "feeOwedA",
      "feeOwedB",
      "tokenMintA",
      "tokenMintB",
    ],
    adapter_limitations: [
      "direct fetcher currently emits range, fees, mints, and liquidity but not full tick-array pooled amounts",
    ],
    next_adapter_steps: [
      "add tick-array math for pooled token amounts",
      "map token symbols and USD prices from a price source",
    ],
  },
  "raydium-clmm": {
    id: "raydium-clmm",
    label: "Raydium CLMM",
    family: "concentrated_liquidity",
    program_id: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
    program_id_source: "Kamino external program dependency table / Raydium CLMM SDK",
    read_only: true,
    normalized_snapshot: "supported",
    discovery_status: "sdk_adapter_supported",
    direct_fetcher: null,
    sdk_adapter: "sdk_position_adapters.mjs",
    position_model: "personal position PDA derived from position NFT mint",
    sdk_package: "@raydium-io/raydium-sdk-v2",
    sdk_surfaces: [
      "raydium.clmm.getOwnerPositionInfo",
      "raydium.clmm.getOwnerLockedPositionInfo",
      "TickUtils / TickUtil",
      "LiquidityMathUtil.getAmountsForLiquidity",
      "PositionUtils.GetPositionFees",
      "PositionUtils.GetPositionRewards",
    ],
    required_fields: [
      "positionNftMint",
      "poolId",
      "tickLower",
      "tickUpper",
      "liquidity",
      "currentTick",
      "tokenMintA",
      "tokenMintB",
      "fee/reward amounts",
      "locked status",
    ],
    adapter_limitations: [
      "SDK fetcher returns raw layout fields; health scoring still needs normalized price, amount, and fee fields",
      "locked positions must be identified before recommending exit or rebalance",
    ],
    next_adapter_steps: [
      "map locked and unlocked SDK results into complete position_health.mjs snapshots",
      "add fee/reward and tick-array amount post-processing for direct health scoring",
    ],
  },
  "raydium-cpmm": {
    id: "raydium-cpmm",
    label: "Raydium CPMM",
    family: "constant_product",
    program_id: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
    program_id_source: "Raydium SDK v2 CREATE_CPMM_POOL_PROGRAM export",
    read_only: true,
    normalized_snapshot: "supported",
    discovery_status: "sdk_adapter_supported",
    direct_fetcher: null,
    sdk_adapter: "sdk_position_adapters.mjs",
    position_model: "LP token balance maps to share of a constant-product pool",
    sdk_package: "@raydium-io/raydium-sdk-v2",
    sdk_surfaces: [
      "raydium.cpmm.getRpcPoolInfo",
      "raydium.cpmm.getPoolInfoFromRpc",
      "raydium.cpmm.fetchCpmmLockBalances",
    ],
    required_fields: [
      "poolId",
      "lpMint",
      "lpBalance",
      "lpSupply",
      "tokenVaultA",
      "tokenVaultB",
      "tokenMintA",
      "tokenMintB",
      "fee config",
    ],
    adapter_limitations: [
      "LP-token share math differs from concentrated ranges; range fields should be marked full-range",
      "owner-wide LP-token-to-pool discovery still needs a pool index or portfolio lookup",
    ],
    next_adapter_steps: [
      "map SDK pool data and owner LP balances into complete position_health.mjs snapshots",
      "add owner-wide pool-index lookup for CPMM LP token balances",
    ],
  },
  "meteora-dlmm": {
    id: "meteora-dlmm",
    label: "Meteora DLMM",
    family: "bin_liquidity",
    program_id: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
    program_id_source: "Meteora program-addresses.md / SDK docs",
    read_only: true,
    normalized_snapshot: "supported",
    discovery_status: "sdk_adapter_supported",
    direct_fetcher: null,
    sdk_adapter: "sdk_position_adapters.mjs",
    position_model: "position account over a min/max bin band in an LB pair",
    sdk_package: "@meteora-ag/dlmm",
    sdk_surfaces: [
      "DLMM.getAllLbPairPositionsByUser",
      "dlmm.getPositionsByUserAndLbPair",
      "dlmm.getActiveBin",
      "dlmm.getPriceOfBinByBinId",
      "DLMM.getClaimableSwapFee",
      "DLMM.getClaimableLMReward",
    ],
    required_fields: [
      "lbPair",
      "position",
      "activeBinId",
      "minBinId",
      "maxBinId",
      "bin distribution",
      "feeX",
      "feeY",
      "reward amounts",
    ],
    adapter_limitations: [
      "SDK fetcher returns bin-band positions; normalized price range must preserve bin ids",
      "per-bin token distribution is needed for accurate pooled amount reporting",
    ],
    next_adapter_steps: [
      "map active bin, min/max bins, and fee amounts into position_health.mjs snapshots",
      "add per-bin token distribution summaries for amount reporting",
    ],
  },
  "meteora-damm-v2": {
    id: "meteora-damm-v2",
    label: "Meteora DAMM v2",
    family: "constant_product_position_nft",
    program_id: "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
    program_id_source: "Meteora program-addresses.md / cp-amm-sdk docs",
    read_only: true,
    normalized_snapshot: "supported",
    discovery_status: "sdk_adapter_supported",
    direct_fetcher: null,
    sdk_adapter: "sdk_position_adapters.mjs",
    position_model: "position NFT owns liquidity in a CP-AMM pool",
    sdk_package: "@meteora-ag/cp-amm-sdk",
    sdk_surfaces: [
      "CpAmm.fetchPoolState",
      "CpAmm.getDepositQuote",
      "CpAmm.getWithdrawQuote",
      "CpAmm.isLockedPosition",
      "CpAmm.claimPositionFee",
    ],
    required_fields: [
      "pool",
      "position",
      "owner",
      "liquidity",
      "sqrtPrice",
      "tokenAVault",
      "tokenBVault",
      "fee/reward state",
      "lock/vesting state",
    ],
    adapter_limitations: [
      "position NFTs can be locked or vesting; execution recommendations must preserve lock state",
      "constant-product position math differs from CLMM edge-buffer semantics",
    ],
    next_adapter_steps: [
      "map SDK position and pool state into complete position_health.mjs snapshots",
      "add lock/vesting and pro-rata amount summaries to health reports",
    ],
  },
};

export function listProtocols() {
  const protocols = Object.keys(PROTOCOLS)
    .sort()
    .map((key) => PROTOCOLS[key]);
  return {
    coverage_count: protocols.length,
    protocols,
    read_only: true,
    notes: [
      "Orca has a dependency-free direct RPC adapter.",
      "The other four protocols use the bundled SDK adapter script.",
      "Do not fabricate account math beyond what the SDK adapter returns.",
    ],
  };
}

function usage() {
  console.log(`List five supported LP pool protocols

Usage:
  node pool_protocol_registry.mjs --list [--pretty]
  node pool_protocol_registry.mjs --protocol <id> [--pretty]
`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    usage();
    return;
  }
  const pretty = args.includes("--pretty");
  let output;
  if (args.includes("--list")) {
    output = listProtocols();
  } else {
    const protocolIndex = args.indexOf("--protocol");
    const protocolId = protocolIndex >= 0 ? args[protocolIndex + 1] : undefined;
    if (!protocolId || !PROTOCOLS[protocolId]) {
      return exitWithError(unsupportedProtocolError(protocolId, Object.keys(PROTOCOLS).sort()), {
        script: "pool_protocol_registry.mjs",
        operation: "lookup_protocol",
        pretty,
      });
    }
    output = PROTOCOLS[protocolId];
  }
  writeJson(output, pretty);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
