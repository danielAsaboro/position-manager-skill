---
name: solana-position-manager
description: Use when analyzing, monitoring, auditing, or designing bots for Solana LP positions across Orca Whirlpools, Raydium CLMM/CPMM, Meteora DLMM, or Meteora DAMM v2, including LP health reports, out-of-range alerts, fee-vs-impermanent-loss reconciliation, rebalance plans, and read-only risk guardrails before any liquidity transaction.
---

# Solana Position Manager

## Overview

Use this skill to turn Solana LP position data into a read-only health report, monitoring design, or rebalance plan across five pool surfaces: Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2. It focuses on cross-protocol judgment: range status, fee capture, impermanent loss, price drift, volatility, liquidity depth, and operational guardrails.

Default posture: **analyze first, do not sign**. Produce plans, thresholds, simulations, and transaction classes. Only move into executable transaction construction when the user explicitly asks for execution and the relevant protocol skill is loaded.

## Workflow

1. Classify the request:
   - Single-position health report
   - Multi-wallet monitoring bot
   - Rebalance/compound/exit plan
   - Strategy audit or risk review
   - Protocol integration design
2. Gather or infer the position data contract:
   - protocol, cluster, wallet or position id, pool id
   - token pair, token decimals, token program variants
   - current price and lower/upper range, or current tick/bin and lower/upper ticks/bins
   - current token amounts, liquidity, claimable fees/rewards, entry/HODL baseline if available
   - data freshness, RPC source, and pool liquidity/volume context
3. Load the minimum reference context that matches the work:
   - Unknown or multi-protocol discovery: run `scripts/pool_protocol_registry.mjs --list` first to choose the adapter path.
   - Orca wallet or position-id discovery: run `scripts/orca_position_fetcher.mjs` first, then inspect the output before loading heavier references.
   - Raydium CLMM/CPMM or Meteora DLMM/DAMM v2 discovery: run `scripts/sdk_position_adapters.mjs --list` or the matching `--protocol` command. If dependencies are missing, tell the user to run `npm install` in the skill directory.
   - If the fetcher fails with an RPC transport error such as `Operation not permitted`, connection refused, timeout, or sandbox denial, do not read the whole script. Report the environment blocker, include the command attempted, and keep the recommendation in data-needed mode.
   - Numeric health report with a normalized snapshot: run the script first, then read `references/report-template.md` only if a formal report structure is needed.
   - Health report or rebalance: `references/position-workflow.md`
   - Protocol fields and SDK surfaces: `references/protocols.md`
   - Scoring, IL, and thresholds: `references/risk-model.md`
   - Expected report layout: `references/report-template.md`
   - Bot or production build: `references/implementation-checklist.md`
4. If the user provides numeric snapshot data, execute `scripts/position_health.mjs` directly to normalize the analysis and use its JSON as evidence. Do not read the script first unless execution fails or the user asks to modify it.
5. If any helper exits nonzero or returns `ok: false`, stop the failing branch and report the structured error to the user. Include the command attempted, `error_code`, message, remediation, and what public data or environment fix is needed next. Do not retry more than once unless you changed a concrete input, and do not invent position data to fill the gap.
6. Return a recommendation with assumptions, missing data, and a verification path.

## Decision Rules

| Situation | Default output |
| --- | --- |
| Current price is outside range/bin band | Mark inactive/out-of-range, quantify idle side, recommend shift/exit/reopen only after fee, slippage, and tax/cost checks |
| Current price is near an edge | Recommend alerting and precomputed rebalance plan, not immediate churn |
| Fees exceed costs and range remains healthy | Recommend harvest/compound if compounding does not over-concentrate exposure |
| IL or adverse inventory shift dominates fees | Recommend widen, split ranges, reduce exposure, or exit |
| Volatility rises sharply | Prefer wider or laddered ranges; avoid tight chase loops without cooldowns |
| Data is stale or incomplete | Do not give a confident action; list required data and safe defaults |

## Safety Guardrails

- Never ask for seed phrases, private keys, or keypair files.
- Do not produce a ready-to-sign transaction unless the user explicitly requests execution.
- Treat automated rebalancing as high risk: require simulation, slippage bounds, cooldowns, max daily moves, spend limits, and human approval thresholds.
- Use read-only RPC calls for analysis. If execution is requested later, delegate protocol-specific instruction construction to Orca, Raydium, Meteora, or Solana development skills.
- Be explicit when using approximations. Concentrated liquidity IL cannot be trusted from a generic constant-product formula unless the entry range and token inventory baseline are known.
- Prefer explicit failure reports over hanging or silent fallback. If RPC, SDK dependencies, malformed snapshots, unsupported protocols, or missing public identifiers block the work, say so with the helper's remediation and keep the output in data-needed mode.

## Quick Output Contract

Every health report should include:

- `position_status`: in range, near edge, out of range, stale, unknown
- `financials`: position value, unclaimed fees/rewards, fee yield, IL or HODL comparison when available
- `range_analysis`: current price, bounds, edge buffer, width, tick/bin context
- `risks`: stale data, thin liquidity, volatility, churn, token imbalance, execution/slippage, protocol-specific issues
- `recommendation`: hold, harvest, compound, widen, shift, split, reduce, exit, or wait for data
- `next_checks`: exact data or simulations needed before signing anything

## Useful Commands

From an installed project:

```bash
(cd .agents/skills/solana-position-manager && npm install && npm run sdk:self-test)
node .agents/skills/solana-position-manager/scripts/orca_position_fetcher.mjs --rpc http://127.0.0.1:8910 --owner <WALLET_ADDRESS> --cluster localnet --check-health --pretty
node .agents/skills/solana-position-manager/scripts/pool_protocol_registry.mjs --list --pretty
node .agents/skills/solana-position-manager/scripts/sdk_position_adapters.mjs --protocol meteora-dlmm --rpc http://127.0.0.1:8910 --owner <WALLET_ADDRESS> --pool <POOL_ADDRESS> --pretty
node .agents/skills/solana-position-manager/scripts/position_health.mjs fixtures/orca-position-snapshot.json --pretty
```

From this skill repository:

```bash
npm install && npm run sdk:self-test
node skill/scripts/orca_position_fetcher.mjs --rpc http://127.0.0.1:8910 --owner <WALLET_ADDRESS> --cluster localnet --check-health --pretty
node skill/scripts/pool_protocol_registry.mjs --list --pretty
node skill/scripts/sdk_position_adapters.mjs --protocol raydium-clmm --rpc http://127.0.0.1:8910 --owner <WALLET_ADDRESS> --pretty
node skill/scripts/position_health.mjs examples/orca-position-snapshot.json
node scripts/validate_skill.mjs
```
