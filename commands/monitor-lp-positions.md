# Monitor LP Positions

Use `solana-position-manager` to design a multi-position monitoring bot for Orca Whirlpools, Raydium CLMM/CPMM, Meteora DLMM, and Meteora DAMM v2 positions.

Include:

- position discovery method per protocol
- normalized snapshot schema
- polling cadence
- storage schema
- health scoring
- alert transitions
- daily fee-vs-IL reconciliation
- execution guardrails for any future automated rebalance flow
