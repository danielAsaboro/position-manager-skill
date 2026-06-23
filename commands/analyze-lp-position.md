# Analyze LP Position

Use `solana-position-manager` to produce a read-only health report for one Orca Whirlpool, Raydium CLMM/CPMM, Meteora DLMM, or Meteora DAMM v2 position.

Ask for or infer:

- protocol and cluster
- wallet or position id
- pool id
- current price and range/tick/bin bounds
- token amounts, token decimals, unclaimed fees, and HODL baseline if available
- data source and snapshot age

Return the report using `skill/references/report-template.md`. Do not produce a ready-to-sign transaction.
