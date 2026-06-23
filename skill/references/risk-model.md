# Risk Model

## Core Metrics

| Metric | Meaning | Notes |
| --- | --- | --- |
| Range status | Whether current price is inside bounds | Use bin id for DLMM, tick/price for CLMM |
| Edge buffer | Distance from current price to nearest boundary | Small buffer means rebalance risk is rising |
| Range width | `(upper - lower) / current` | Very tight ranges earn more only if they stay active |
| Position value | Current token amounts valued in USD | Separate principal from unclaimed fees |
| Fee yield | Unclaimed fees divided by current position value | Use a time window if annualizing |
| HODL delta | Current position + fees minus HODL baseline | Best practical IL proxy when entry data exists |
| Churn cost | Close + reopen fees, slippage, priority fees, spread | Must be lower than expected benefit |
| Data freshness | Age of pool/position/price data | Stale data downgrades confidence |

## Impermanent Loss

Prefer a real HODL comparison:

```text
hodl_delta_pct = ((position_value + fees_value) - hodl_value) / hodl_value * 100
```

Only use the constant-product IL approximation as a rough teaching aid:

```text
price_ratio = current_price / entry_price
il_pct = (2 * sqrt(price_ratio) / (1 + price_ratio) - 1) * 100
```

For concentrated liquidity, this approximation is incomplete because range bounds and token inventory matter. Label it as a proxy unless the agent has entry range, deposit amounts, and current pooled amounts.

## Suggested Thresholds

These are defaults, not protocol law. Let users override them.

| Signal | Low | Medium | High |
| --- | --- | --- | --- |
| Edge buffer | > 20% of half-range | 10% to 20% | < 10% or outside |
| Range width | > 40% | 10% to 40% | < 10% on volatile pair |
| HODL delta | > -2% | -2% to -8% | < -8% |
| Fee yield on position | > 0.5% | 0.1% to 0.5% | < 0.1% |
| Snapshot age | < 60s | 60s to 180s | > 180s |

## Recommendation Mapping

- **Hold** when in range, edge buffer is healthy, fees are accruing, and HODL delta is acceptable.
- **Harvest** when fees are meaningful but new liquidity would worsen concentration or require poor token ratio.
- **Compound** when the range is healthy, fee value exceeds transaction/slippage cost, and compounding keeps the target allocation.
- **Widen** when volatility or edge risk is rising but the pool thesis remains valid.
- **Shift** when current price has moved into a new regime and old range is persistently inactive.
- **Split** when the user wants active fee capture but cannot tolerate binary in/out range risk.
- **Reduce/exit** when IL, low volume, pool risk, or execution cost overwhelms expected fees.

## Risk Flags

Always surface these if present:

- stale RPC, stale oracle, or mismatched price source
- inverted price orientation
- missing token decimals
- Token-2022 transfer hooks, permanent delegate, or confidential transfer edge cases
- low pool liquidity or unstable volume
- tight-range churn loop
- locked position or vesting restriction
- one-sided inventory after price leaves range
- fees below cost to claim/compound
- automated execution without cooldown or human approval
