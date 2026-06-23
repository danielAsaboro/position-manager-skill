# Submission Packet

## Name

Solana Position Manager Skill

## Repository

https://github.com/solanabr/position-manager-skill

## Summary

Production-grade AI skill for operating Solana LP positions across five major pool surfaces: Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2. It helps agents produce read-only LP health reports, monitor out-of-range risk, reconcile fees versus impermanent loss, and propose rebalance plans with safety guardrails before any transaction is built.

## Problem Solved

Protocol skills teach agents how to call Orca, Raydium, or Meteora SDKs. Builders still need the operating layer: when to hold, harvest, compound, widen, shift, split, reduce, or exit. Without this layer, bots chase tight ranges, compound uneconomic fees, ignore stale data, or automate liquidity moves without approval thresholds.

## Differentiators

- Cross-protocol normalized snapshot model for Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2.
- Read-only risk engine before signing or execution.
- Fee-vs-IL and HODL reconciliation guidance, with explicit approximation warnings.
- Protocol-specific discovery notes, including Raydium locked positions and Meteora bin-band semantics.
- Dependency-free health scoring and Orca read-only discovery scripts with examples and validation.
- Five-protocol registry plus SDK-backed read-only adapters for Raydium CLMM/CPMM and Meteora DLMM/DAMM v2.
- Commands, specialist agent, safety rule, eval prompts with assertions, trigger eval queries, installer, and judge-friendly README.

## Bounty Fit

- Solves a real recurring Solana builder problem: LP position operations after opening a position.
- Fills the sponsor-seeded `position-manager-skill` gap.
- Uses progressive loading: `SKILL.md` routes to focused references only when needed.
- MIT licensed.
- Includes install path and validation scripts.
- Complements existing protocol skills instead of duplicating them.
- Includes a Surfpool-backed live eval showing positive skill pickup, negative routing, and token-efficiency improvement after iteration.
- Adds Agent Skills style eval scaffolding with `with_skill` versus `old_skill` runs, `grading.json`, `timing.json`, and generated benchmarks.
- Adds an Orca JSON-RPC fetcher eval that proves the skill can discover position NFTs and Whirlpool position accounts before normalizing snapshots.
- Expands coverage to five pool surfaces with fixtures, registry tests, SDK import tests, and adapter guidance.

## Validation

Run:

```bash
npm install
npm run sdk:self-test
python3 scripts/validate_skill.py
bash -n install.sh
python3 -m py_compile skill/scripts/position_health.py skill/scripts/orca_position_fetcher.py skill/scripts/pool_protocol_registry.py scripts/validate_skill.py scripts/test_pool_protocol_registry.py scripts/test_sdk_adapters.py scripts/test_eval_workflow.py scripts/scaffold_eval_workspace.py scripts/aggregate_eval_results.py
python3 scripts/test_orca_position_fetcher.py
python3 scripts/test_pool_protocol_registry.py
python3 scripts/test_sdk_adapters.py
python3 scripts/test_eval_workflow.py
```

Expected result:

```text
PASS: solana-position-manager skill package is valid
```

Live eval summary:

- LP health and LP monitoring prompts selected `solana-position-manager`.
- A generic Orca swap prompt did not select the skill.
- Surfpool `getHealth` returned `ok` in the temp project.
- After live iteration, the focused Orca eval dropped from 106225 to 57687 input tokens by avoiding an unnecessary helper-script read.
- A fake JSON-RPC Orca account fixture verified owner token-account discovery, position account lookup, pool parsing, mint decimals, and normalized snapshot output.
- The five-protocol registry test verifies coverage for Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2.
- The SDK adapter self-test imports Raydium SDK v2, Meteora DLMM, Meteora CP-AMM, and Solana web3 and verifies the required read-only surfaces are exposed.
- The eval workflow test verifies assertion coverage, a 20-query trigger set, workspace scaffolding, and benchmark aggregation.

## Suggested Superteam Earn Answer

I upgraded the sponsor-seeded position manager idea into a complete Solana AI Kit skill for read-only LP position operations across five pool surfaces: Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2. It gives agents a progressive `SKILL.md` hub, protocol field maps, risk scoring, report templates, bot implementation checklists, safety rules, commands, fixtures, a five-protocol registry, deterministic helper scripts, and SDK-backed adapters for the four non-Orca protocols. The key value is the cross-protocol operating layer: deciding when to hold, harvest, compound, widen, shift, split, reduce, or exit before any signing transaction is constructed.
