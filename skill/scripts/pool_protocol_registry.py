#!/usr/bin/env python3
"""List supported LP pool protocols and discovery adapter status."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class ProtocolSpec:
    id: str
    label: str
    family: str
    program_id: str | None
    program_id_source: str
    read_only: bool
    normalized_snapshot: str
    discovery_status: str
    direct_fetcher: str | None
    sdk_adapter: str | None
    position_model: str
    sdk_package: str
    sdk_surfaces: list[str]
    required_fields: list[str]
    adapter_limitations: list[str]
    next_adapter_steps: list[str]


PROTOCOLS: dict[str, ProtocolSpec] = {
    "orca-whirlpools": ProtocolSpec(
        id="orca-whirlpools",
        label="Orca Whirlpools",
        family="concentrated_liquidity",
        program_id="whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
        program_id_source="Orca Whirlpools SDK/docs",
        read_only=True,
        normalized_snapshot="supported",
        discovery_status="direct_rpc_supported",
        direct_fetcher="orca_position_fetcher.py",
        sdk_adapter=None,
        position_model="position NFT mint maps to Whirlpool position account",
        sdk_package="@orca-so/whirlpools",
        sdk_surfaces=[
            "fetchPositionsForOwner",
            "fetchPositionsInWhirlpool",
            "fetchConcentratedLiquidityPool",
            "harvestPositionInstructions",
        ],
        required_fields=[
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
        adapter_limitations=[
            "direct fetcher currently emits range, fees, mints, and liquidity but not full tick-array pooled amounts"
        ],
        next_adapter_steps=[
            "add tick-array math for pooled token amounts",
            "map token symbols and USD prices from a price source",
        ],
    ),
    "raydium-clmm": ProtocolSpec(
        id="raydium-clmm",
        label="Raydium CLMM",
        family="concentrated_liquidity",
        program_id="CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
        program_id_source="Kamino external program dependency table / Raydium CLMM SDK",
        read_only=True,
        normalized_snapshot="supported",
        discovery_status="sdk_adapter_supported",
        direct_fetcher=None,
        sdk_adapter="sdk_position_adapters.mjs",
        position_model="personal position PDA derived from position NFT mint",
        sdk_package="@raydium-io/raydium-sdk-v2",
        sdk_surfaces=[
            "raydium.clmm.getOwnerPositionInfo",
            "raydium.clmm.getOwnerLockedPositionInfo",
            "TickUtils / TickUtil",
            "LiquidityMathUtil.getAmountsForLiquidity",
            "PositionUtils.GetPositionFees",
            "PositionUtils.GetPositionRewards",
        ],
        required_fields=[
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
        adapter_limitations=[
            "SDK fetcher returns raw layout fields; health scoring still needs normalized price, amount, and fee fields",
            "locked positions must be identified before recommending exit or rebalance",
        ],
        next_adapter_steps=[
            "map locked and unlocked SDK results into complete position_health.py snapshots",
            "add fee/reward and tick-array amount post-processing for direct health scoring",
        ],
    ),
    "raydium-cpmm": ProtocolSpec(
        id="raydium-cpmm",
        label="Raydium CPMM",
        family="constant_product",
        program_id="CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        program_id_source="Raydium SDK v2 CREATE_CPMM_POOL_PROGRAM export",
        read_only=True,
        normalized_snapshot="supported",
        discovery_status="sdk_adapter_supported",
        direct_fetcher=None,
        sdk_adapter="sdk_position_adapters.mjs",
        position_model="LP token balance maps to share of a constant-product pool",
        sdk_package="@raydium-io/raydium-sdk-v2",
        sdk_surfaces=[
            "raydium.cpmm.getRpcPoolInfo",
            "raydium.cpmm.getPoolInfoFromRpc",
            "raydium.cpmm.fetchCpmmLockBalances",
        ],
        required_fields=[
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
        adapter_limitations=[
            "LP-token share math differs from concentrated ranges; range fields should be marked full-range",
            "owner-wide LP-token-to-pool discovery still needs a pool index or portfolio lookup",
        ],
        next_adapter_steps=[
            "map SDK pool data and owner LP balances into complete position_health.py snapshots",
            "add owner-wide pool-index lookup for CPMM LP token balances",
        ],
    ),
    "meteora-dlmm": ProtocolSpec(
        id="meteora-dlmm",
        label="Meteora DLMM",
        family="bin_liquidity",
        program_id="LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
        program_id_source="Meteora program-addresses.md / SDK docs",
        read_only=True,
        normalized_snapshot="supported",
        discovery_status="sdk_adapter_supported",
        direct_fetcher=None,
        sdk_adapter="sdk_position_adapters.mjs",
        position_model="position account over a min/max bin band in an LB pair",
        sdk_package="@meteora-ag/dlmm",
        sdk_surfaces=[
            "DLMM.getAllLbPairPositionsByUser",
            "dlmm.getPositionsByUserAndLbPair",
            "dlmm.getActiveBin",
            "dlmm.getPriceOfBinByBinId",
            "DLMM.getClaimableSwapFee",
            "DLMM.getClaimableLMReward",
        ],
        required_fields=[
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
        adapter_limitations=[
            "SDK fetcher returns bin-band positions; normalized price range must preserve bin ids",
            "per-bin token distribution is needed for accurate pooled amount reporting",
        ],
        next_adapter_steps=[
            "map active bin, min/max bins, and fee amounts into position_health.py snapshots",
            "add per-bin token distribution summaries for amount reporting",
        ],
    ),
    "meteora-damm-v2": ProtocolSpec(
        id="meteora-damm-v2",
        label="Meteora DAMM v2",
        family="constant_product_position_nft",
        program_id="cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
        program_id_source="Meteora program-addresses.md / cp-amm-sdk docs",
        read_only=True,
        normalized_snapshot="supported",
        discovery_status="sdk_adapter_supported",
        direct_fetcher=None,
        sdk_adapter="sdk_position_adapters.mjs",
        position_model="position NFT owns liquidity in a CP-AMM pool",
        sdk_package="@meteora-ag/cp-amm-sdk",
        sdk_surfaces=[
            "CpAmm.fetchPoolState",
            "CpAmm.getDepositQuote",
            "CpAmm.getWithdrawQuote",
            "CpAmm.isLockedPosition",
            "CpAmm.claimPositionFee",
        ],
        required_fields=[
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
        adapter_limitations=[
            "position NFTs can be locked or vesting; execution recommendations must preserve lock state",
            "constant-product position math differs from CLMM edge-buffer semantics",
        ],
        next_adapter_steps=[
            "map SDK position and pool state into complete position_health.py snapshots",
            "add lock/vesting and pro-rata amount summaries to health reports",
        ],
    ),
}


def spec_to_dict(spec: ProtocolSpec) -> dict[str, Any]:
    return asdict(spec)


def list_protocols() -> dict[str, Any]:
    protocols = [spec_to_dict(PROTOCOLS[key]) for key in sorted(PROTOCOLS)]
    return {
        "coverage_count": len(protocols),
        "protocols": protocols,
        "read_only": True,
        "notes": [
            "Orca has a dependency-free direct RPC adapter.",
            "The other four protocols use the bundled SDK adapter script.",
            "Do not fabricate account math beyond what the SDK adapter returns.",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="List five supported LP pool protocols")
    parser.add_argument("--list", action="store_true", help="List all protocol specs")
    parser.add_argument("--protocol", choices=sorted(PROTOCOLS), help="Show one protocol spec")
    parser.add_argument("--pretty", action="store_true", help="Pretty-print JSON")
    args = parser.parse_args()

    if args.list:
        output: dict[str, Any] = list_protocols()
    elif args.protocol:
        output = spec_to_dict(PROTOCOLS[args.protocol])
    else:
        parser.print_help(sys.stderr)
        sys.exit(2)
    print(json.dumps(output, indent=2 if args.pretty else None, sort_keys=True))


if __name__ == "__main__":
    main()
