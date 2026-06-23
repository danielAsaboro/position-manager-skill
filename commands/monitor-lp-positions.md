# Monitor LP Positions

Use `solana-position-manager` to design a multi-position monitoring bot for Orca, Raydium CLMM, or Meteora DLMM/DAMM positions.

Include:

- position discovery method per protocol
- normalized snapshot schema
- polling cadence
- storage schema
- health scoring
- alert transitions
- daily fee-vs-IL reconciliation
- execution guardrails for any future automated rebalance flow
