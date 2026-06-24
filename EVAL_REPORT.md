# Live Evaluation Report

Date: 2026-06-23

## Environment

- Source repo: `/Volumes/Development/stbr-skills/position-manager-skill`
- Temp project: `/private/tmp/solana-position-manager-live`
- Baseline project without the skill: `/private/tmp/solana-position-manager-baseline`
- Installed skill path: `/private/tmp/solana-position-manager-live/.agents/skills/solana-position-manager`
- Local Solana simulator: Surfpool offline RPC at `http://127.0.0.1:8910`
- RPC probe: `getHealth` returned `ok`
- Orca fetcher Surfpool probe: returned an empty read-only discovery envelope with `position_count: 0` and `rpc_health: ok`

Surfpool was used as the local RPC target so the eval loop could verify read-only cluster access without real funds or mainnet signing.

## Runs

| Run | Skill behavior | Input tokens | Cached input | Output tokens | Result |
| --- | --- | ---: | ---: | ---: | --- |
| Baseline Orca health report | Did not have the project skill; used general Orca context and web search | 216019 | 126592 | 5079 | Good but less focused on LP operations and read-only guardrails |
| With skill, Orca health report | Picked `solana-position-manager` | 184874 | 154752 | 3530 | Correct near-edge recommendation; verified Surfpool health |
| With skill, bot design | Picked `solana-position-manager` | 121998 | 73600 | 4968 | Produced monitoring architecture, guardrails, and alert flow |
| Negative swap request | Did not pick `solana-position-manager` | 229149 | 210432 | 2347 | Correctly stayed scoped to token swaps |
| Reduced config, before optimization | Picked `solana-position-manager` | 106225 | 89984 | 1975 | Correct answer, but read helper script before executing it |
| Reduced config, after optimization | Picked `solana-position-manager` | 57687 | 36992 | 1662 | Correct answer and no longer read helper script before execution |
| Orca fetcher agent eval, before failure-path guidance | Picked `solana-position-manager` | 147511 | 104064 | 2235 | Ran the fetcher first, but nested Codex sandbox could not connect to local Surfpool RPC |
| Orca fetcher agent eval, after failure-path guidance | Picked `solana-position-manager` | 114252 | 93952 | 1564 | Ran the fetcher first, reported RPC transport failure, and avoided reading helper scripts |

## Findings

- Trigger precision passed: LP health and LP monitoring prompts selected the skill.
- Negative routing passed: a generic Orca token swap prompt did not select the position manager skill.
- Surfpool integration passed: the agent checked the local RPC before producing the report.
- Deterministic helper passed: the bundled script returned the expected fixture verdicts:
  - Orca Whirlpool fixture: `near_edge`
  - Meteora DLMM fixture: `out_of_range_high`
  - Raydium CLMM fixture: `in_range`
  - Raydium CPMM fixture: `in_range`
  - Meteora DAMM v2 fixture: `in_range`
- Five-protocol registry passed: the skill now reports Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2 with explicit `direct_rpc_supported` versus `sdk_adapter_supported` status.
- SDK adapter self-test passed: Raydium SDK v2, Meteora DLMM, Meteora CP-AMM, and Solana web3 import successfully and expose the required read-only surfaces.
- Protocol-backed fetcher passed against a fake JSON-RPC server: the Orca helper discovered a position NFT from owner token accounts, found the Whirlpool position account through a `position_mint` memcmp filter, fetched pool and mint accounts, and emitted a normalized snapshot.
- Token program regression passed: the fetcher test verifies hard-coded Whirlpool, SPL Token, and Token-2022 program ids decode to 32-byte base58 pubkeys.
- Agent fetcher routing passed: the agent selected the skill and attempted `orca_position_fetcher.mjs` before any fixture analysis. The nested Codex sandbox blocked localhost RPC with `Operation not permitted`/connection failures, while the outer live probe still reached Surfpool and returned `ok`.
- Failure-path efficiency improved: after adding transport-failure guidance, the fetcher eval dropped from 147511 to 114252 input tokens and stopped reading helper scripts after the RPC blocker.
- Token efficiency improved after the live loop. The focused Orca eval dropped from 106225 to 57687 input tokens after the skill instructions were changed to execute `position_health.mjs` directly instead of reading the script first.

## External Model Eval Summary

The final external model eval pass is recorded in `evals/external-summary.json`.

Output-quality evals covered six realistic prompts: Orca health/rebalance planning, five-protocol monitoring, Meteora DLMM strategy audit, Surfpool Orca read-only discovery, multi-protocol adapter coverage, and structured RPC failure reporting.

| Configuration | Assertions | Pass rate | Mean time | Mean tokens |
| --- | ---: | ---: | ---: | ---: |
| With skill | 30/30 | 100% | 103.24s | 189733.5 |
| Without skill baseline | 28/30 | 93.33% | 82.41s | 96373 |

The two baseline-only failures were source-grounding gaps:

- The baseline did not use or instruct running `skill/scripts/orca_position_fetcher.mjs` for the Surfpool Orca discovery case.
- The baseline did not name `skill/scripts/pool_protocol_registry.mjs` or `skill/scripts/sdk_position_adapters.mjs` as the source of five-protocol adapter coverage.

Trigger evals passed 20/20:

- Positive trigger rate: 100%
- Negative false-trigger rate: 0%

The negative set included near-misses for Jupiter swaps, SPL token launches, Anchor audits, generic Surfpool setup, Metaplex NFTs, token portfolio tracking, Raydium swap quotes, wallet indexing, and bridging.

## Improvements Made

- Added installed-project command guidance for `.agents/skills/solana-position-manager/scripts/position_health.mjs`.
- Added `orca_position_fetcher.mjs` for dependency-free, read-only Orca Whirlpool account discovery through Solana JSON-RPC.
- Added `pool_protocol_registry.mjs` to route five LP surfaces without pretending unsupported direct parsers exist.
- Added `sdk_position_adapters.mjs` plus npm dependencies for SDK-backed Raydium CLMM/CPMM and Meteora DLMM/DAMM v2 read-only fetches.
- Added Raydium CPMM and Meteora DAMM v2 normalized snapshot fixtures.
- Added a curl transport fallback and clearer RPC error details for environments where Python `urllib` cannot connect to local RPC.
- Tightened progressive loading guidance so normalized numeric snapshots run the helper before optional report-template loading.
- Added an explicit instruction not to read the helper script unless execution fails or the user asks to modify it.
- Added explicit guidance to avoid full helper-script reads after pure sandbox/RPC transport failures.

## Residual Risk

- The positive protocol-backed fetcher eval uses a deterministic fake JSON-RPC server. Surfpool is still used for local RPC health/no-funds checks, but an offline Surfpool instance does not contain real Orca Whirlpool accounts unless seeded.
- The fetcher does not yet compute pooled token amounts from tick arrays; it emits range, fee, pool, mint, and liquidity fields and marks amounts incomplete.
- Four non-Orca surfaces now have SDK-backed read-only fetch paths. Their raw SDK output still needs more post-processing before every field can be fed directly into `position_health.mjs`.
- The skill remains intentionally read-only. Execution paths should continue to delegate transaction construction to protocol-specific skills after explicit user approval.
