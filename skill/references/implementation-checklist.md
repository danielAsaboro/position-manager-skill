# Implementation Checklist

## Data Contract

Build a protocol adapter that outputs the normalized snapshot from `protocols.md`. Keep protocol-specific SDK objects out of the risk engine.

Required adapter methods:

- `discoverPositions(wallet) -> PositionRef[]`
- `fetchPosition(ref) -> NormalizedPositionSnapshot`
- `fetchFees(ref) -> FeeSnapshot`
- `fetchPoolContext(poolId) -> PoolContext`
- `toExecutionPlan(recommendation) -> unsigned plan only`

## Storage Schema

Minimum tables or collections:

- `positions`: protocol, wallet, position id, pool id, token pair, created/first seen
- `snapshots`: position id, price, bounds, token amounts, fees, pool volume/liquidity, snapshot slot/time
- `health_scores`: position id, status, risk score, recommendation, reasons
- `alerts`: transition, severity, sent_at, acknowledged_at
- `approvals`: proposed action, simulation hash/result, human approver, expiry

## Tests

Add fixtures for:

- in-range healthy position
- near-lower edge
- near-upper edge
- out-of-range low
- out-of-range high
- missing token decimals
- stale snapshot
- negative HODL delta with high fees
- locked Raydium CLMM position
- Meteora DLMM active bin outside position bins

## Execution Guardrails

Automated execution should be opt-in and outside the base skill. If built:

- simulate every close/open/compound transaction
- cap daily rebalances per position
- enforce max slippage and max priority fee
- require cooldown between range shifts
- block execution on stale data
- require human approval above size/risk thresholds
- record pre-state and post-state for reconciliation

## Production Failure Modes

- RPC returns old slot or inconsistent account state
- token price source is inverted or stale
- decimals mismatch creates false value/IL numbers
- position NFT discovery misses Token-2022 accounts
- fee APR looks high because of a short noisy window
- tight range repeatedly closes/reopens in volatile chop
- bot claims fees that are lower than transaction cost
- locked/vested position cannot follow the risk recommendation
