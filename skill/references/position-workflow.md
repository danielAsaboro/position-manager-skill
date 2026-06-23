# Position Workflow

## Health Report Flow

1. Identify protocol and position type.
2. Normalize price orientation. State whether price is token B per token A or token A per token B.
3. Convert ticks/bins to human prices when raw ticks/bins are provided.
4. Determine range status:
   - `out_of_range_low`: current price below lower bound
   - `in_range`: current price between lower and upper bound
   - `out_of_range_high`: current price above upper bound
   - `near_edge`: in range but close to a boundary
5. Value the position:
   - token A amount * token A USD price
   - token B amount * token B USD price
   - unclaimed fees/rewards valued separately
6. Compare fees to opportunity cost:
   - If HODL baseline exists, compare current position + fees versus HODL.
   - If no baseline exists, label IL as unknown and do not fake precision.
7. Produce an action recommendation with a confidence level.

## Rebalance Actions

| Action | Use when | Check first |
| --- | --- | --- |
| Hold | Range is healthy, fees are accruing, edge buffer is comfortable | Data freshness and token price source |
| Harvest | Fees are meaningful versus transaction cost | Fee tokens, rewards, compute/priority fees |
| Compound | Position is healthy and added liquidity does not over-concentrate risk | New token ratio, range width, slippage |
| Widen | Position is near edge or volatility is rising | Expected fee dilution versus lower churn |
| Shift | Price regime has moved and old range is stale | Close/reopen cost, tax/accounting, slippage |
| Split | One tight range is too fragile | Capital allocation across narrow and wide bands |
| Reduce | IL, inventory risk, or volatility exceeds fee compensation | Exit liquidity and market depth |
| Exit | Position is inactive, thesis failed, or risk limits are breached | Claimable fees, close cost, withdrawal amounts |

## Monitoring Bot Design

Use this data loop:

1. Discover positions by wallet or configured position ids.
2. Fetch pool state, tick/bin state, token metadata, token prices, and unclaimed fees.
3. Normalize into a protocol-neutral position snapshot.
4. Run health scoring.
5. Store raw snapshot and derived metrics.
6. Alert on state transitions, not just raw thresholds.
7. Require a separate approval flow before execution.

Suggested polling:

- Active volatile pools: 30 to 60 seconds
- Stable/correlated pools: 2 to 5 minutes
- Daily reconciliation: once per UTC day with fixed price source

Suggested alert transitions:

- in range -> near edge
- near edge -> out of range
- fee yield below threshold for 24 hours
- IL drawdown crosses threshold
- data stale for more than 2 polling intervals
- pool liquidity or 24h volume drops sharply

## Output Discipline

Avoid generic advice. Tie every recommendation to evidence:

- "near upper edge because current price is 2.4% below upper bound"
- "compound is not recommended because fees are 0.03% of position value and priority fees/slippage will dominate"
- "shift is plausible, but only after simulating close + reopen with current pool depth"
