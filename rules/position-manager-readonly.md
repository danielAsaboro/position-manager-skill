# Position Manager Read-Only Rule

When working on Solana LP position management, default to read-only analysis.

Allowed by default:

- fetch pool and position accounts
- compute range status and health scores
- estimate fees, HODL delta, and rebalance options
- produce unsigned plans and simulation requirements

Require explicit user approval before:

- creating close/open/increase/decrease/harvest instructions
- signing or sending any transaction
- storing keypairs or wallet secrets
- enabling automated rebalancing

Block the action if data is stale, token decimals are unknown, price orientation is ambiguous, or slippage/cost limits are missing.
