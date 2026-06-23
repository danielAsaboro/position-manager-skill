# Rebalance LP Plan

Use `solana-position-manager` to propose a rebalance plan for a Solana concentrated liquidity position.

The plan must include:

- current range status and edge buffer
- hold/harvest/compound/widen/shift/split/reduce/exit recommendation
- expected benefit versus churn cost
- protocol-specific checks before execution
- simulation requirements
- approval thresholds

Keep it read-only. If the user asks for executable instructions, route to the protocol-specific skill after this plan is accepted.
