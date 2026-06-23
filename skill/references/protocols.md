# Protocol Reference

This skill is protocol-neutral at the decision layer. Use protocol SDKs only to fetch or prepare data; keep the report format consistent across protocols.

## Adapter Coverage

Run the bundled registry to choose the discovery path:

```bash
python3 skill/scripts/pool_protocol_registry.py --list --pretty
node skill/scripts/sdk_position_adapters.mjs --list --pretty
```

Coverage:

- Orca Whirlpools: direct JSON-RPC helper plus SDK surfaces.
- Raydium CLMM: SDK-backed owner position fetch through `@raydium-io/raydium-sdk-v2`.
- Raydium CPMM: SDK-backed pool fetch through `@raydium-io/raydium-sdk-v2`; owner-wide LP-token-to-pool lookup still needs a pool index.
- Meteora DLMM: SDK-backed owner/pool position fetch through `@meteora-ag/dlmm`.
- Meteora DAMM v2: SDK-backed owner/pool/position fetch through `@meteora-ag/cp-amm-sdk`.

Do not fabricate account math beyond what the SDK adapter returns. Convert SDK output into the normalized snapshot shape before running health scoring.

Verify SDK imports:

```bash
npm run sdk:self-test
```

## Orca Whirlpools

Use the Orca Whirlpools skill or SDK docs for exact code. Position manager needs these fields:

- `positionMint`
- `liquidity`
- `tickLowerIndex`
- `tickUpperIndex`
- current pool tick and price
- token A/B mints and decimals
- claimable fees and rewards

Useful SDK surfaces from the local Orca skill:

- `fetchPositionsForOwner(rpc, wallet.address)`
- `fetchPositionsInWhirlpool(rpc, poolAddress)`
- `harvestPositionInstructions(...)`
- `increaseLiquidityInstructions(...)`
- `decreaseLiquidityInstructions(...)`
- `closePositionInstructions(...)`

Bundled read-only helper:

```bash
python3 skill/scripts/orca_position_fetcher.py --rpc <RPC_URL> --owner <WALLET_ADDRESS> --cluster <CLUSTER> --check-health --pretty
```

The helper discovers owner token accounts with amount `1`, treats their mints as position NFT candidates, queries Whirlpool position accounts with a `position_mint` memcmp filter, fetches the Whirlpool pool and token mint accounts, then emits normalized snapshots. It intentionally leaves pooled token amounts incomplete until full tick-array liquidity math is available.

Decision notes:

- Tick spacing defines how precise the range can be. Stable/correlated pools usually support tighter spacing; volatile pairs need wider ranges.
- Treat "harvest" and "compound" as separate recommendations. Harvesting may be sensible even when compounding is not.
- If using Orca Splash/full-range positions, classify them separately from concentrated ranges.

## Raydium CLMM

Use the official `raydium-io/raydium-sdk-V2` and `raydium-io/raydium-sdk-V2-demo` repositories for exact code. The current public demo exposes the main position-manager concepts:

- `raydium.clmm.getOwnerPositionInfo({ programId })`
- `raydium.clmm.getOwnerLockedPositionInfo({ programId })`
- personal position PDA derived from position NFT mint
- `TickUtil` / `TickUtils` for tick-to-price and price-to-tick conversion
- `LiquidityMathUtil.getAmountsForLiquidity(...)` for pooled token amounts
- tick array accounts for fee/reward calculation
- `PositionUtils.GetPositionFees(...)`
- `PositionUtils.GetPositionRewards(...)`

Bundled SDK adapter:

```bash
node skill/scripts/sdk_position_adapters.mjs --protocol raydium-clmm --rpc <RPC_URL> --owner <WALLET_ADDRESS> --pretty
```

Decision notes:

- Include locked CLMM positions in discovery. Locked positions may not be immediately executable even if risk says "exit".
- The public market-maker demo uses close/create deviation thresholds. Do not copy that as an execution policy without cooldowns, fee checks, and human approval.
- Validate token account ownership and Token-2022 accounts when discovering position NFTs.

## Raydium CPMM

Raydium CPMM positions are LP-token shares of a constant-product pool, not tick ranges. Use Raydium SDK v2 to resolve LP token balances back to pool ids and vault balances.

Useful SDK surfaces:

- `raydium.cpmm.getRpcPoolInfo(...)`
- `raydium.cpmm.getPoolInfoFromRpc(...)`
- `raydium.cpmm.fetchCpmmLockBalances(...)`

Bundled SDK adapter:

```bash
node skill/scripts/sdk_position_adapters.mjs --protocol raydium-cpmm --rpc <RPC_URL> --pool <POOL_ADDRESS> --pretty
```

Decision notes:

- Mark the position as full-range/inventory-share, not near-edge CLMM.
- Compute pooled token amounts pro-rata from LP balance, LP supply, and vault balances.
- Fee-vs-HODL and inventory drift still matter; tick edge-buffer does not.

## Meteora DLMM

Use the Meteora skill or SDK docs for exact code. Position manager needs:

- LB pair address / pool id
- active bin id and active bin price
- position public key
- min/max bin id
- per-bin liquidity distribution
- claimable swap fees and LM rewards
- strategy type if known

Useful SDK surfaces from the local Meteora skill:

- `DLMM.getAllLbPairPositionsByUser(connection, wallet.publicKey)`
- `DLMM.create(connection, poolAddress)`
- `dlmm.getActiveBin()`
- `dlmm.getPriceOfBinByBinId(binId)`
- `dlmm.getBinIdFromPrice(price, roundDown)`
- `dlmm.getBinsBetweenLowerAndUpperBound(minBinId, maxBinId)`
- `dlmm.getPositionsByUserAndLbPair(wallet.publicKey)`
- `DLMM.getClaimableSwapFee(connection, position.publicKey)`
- `DLMM.getClaimableLMReward(connection, position.publicKey)`

Bundled SDK adapter:

```bash
node skill/scripts/sdk_position_adapters.mjs --protocol meteora-dlmm --rpc <RPC_URL> --owner <WALLET_ADDRESS> --pool <POOL_ADDRESS> --pretty
```

Decision notes:

- DLMM ranges are bin bands, not tick ranges. Report active bin distance to min/max bins.
- Dynamic fees can make wider ranges competitive during volatility; do not assume tight ranges are always best.
- Strategy types such as balanced, one-sided, curve, and bid/ask affect inventory risk.

## Meteora DAMM v2

Meteora DAMM v2 uses a constant-product AMM with position NFTs. Use the local Meteora skill or `@meteora-ag/cp-amm-sdk` for exact pool and position fetching.

Useful SDK surfaces:

- `CpAmm.fetchPoolState(poolAddress)`
- `cpAmm.fetchPositionState(positionAddress)`
- `cpAmm.getPositionsByUser(wallet.publicKey)`
- `cpAmm.getUserPositionByPool(poolAddress, wallet.publicKey)`
- `cpAmm.getDepositQuote(...)`
- `cpAmm.getWithdrawQuote(...)`
- `cpAmm.isLockedPosition(positionState)`
- `cpAmm.claimPositionFee(...)`

Bundled SDK adapter:

```bash
node skill/scripts/sdk_position_adapters.mjs --protocol meteora-damm-v2 --rpc <RPC_URL> --owner <WALLET_ADDRESS> --pretty
```

Decision notes:

- Treat DAMM v2 as full-range constant-product exposure unless the SDK reports a narrower position model.
- Preserve lock/vesting state in the report; locked positions cannot be treated as immediately executable exits.
- Use sqrt price, token vaults, liquidity, and position state to compute pro-rata amounts.

## Cross-Protocol Normalized Snapshot

Use this shape when designing bots or scripts:

```json
{
  "protocol": "orca|raydium-clmm|raydium-cpmm|meteora-dlmm|meteora-damm-v2",
  "cluster": "mainnet-beta",
  "wallet": "optional wallet address",
  "position_id": "position mint or public key",
  "pool_id": "pool address",
  "token_a": {"symbol": "SOL", "decimals": 9, "usd_price": 140.0},
  "token_b": {"symbol": "USDC", "decimals": 6, "usd_price": 1.0},
  "current_price": 140.0,
  "lower_price": 125.0,
  "upper_price": 150.0,
  "pooled_token_a": 1.2,
  "pooled_token_b": 240.0,
  "fees_token_a": 0.02,
  "fees_token_b": 3.5,
  "hodl_value_usd": 415.0,
  "snapshot_age_seconds": 18,
  "position_notes": {"range_model": "tick|bin|full_range_constant_product"}
}
```
