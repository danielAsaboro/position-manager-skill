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

## Findings

- Trigger precision passed: LP health and LP monitoring prompts selected the skill.
- Negative routing passed: a generic Orca token swap prompt did not select the position manager skill.
- Surfpool integration passed: the agent checked the local RPC before producing the report.
- Deterministic helper passed: the bundled script returned the expected fixture verdicts:
  - Orca Whirlpool fixture: `near_edge`
  - Meteora DLMM fixture: `out_of_range_high`
  - Raydium CLMM fixture: `in_range`
- Protocol-backed fetcher passed against a fake JSON-RPC server: the Orca helper discovered a position NFT from owner token accounts, found the Whirlpool position account through a `position_mint` memcmp filter, fetched pool and mint accounts, and emitted a normalized snapshot.
- Token program regression passed: the fetcher test verifies hard-coded Whirlpool, SPL Token, and Token-2022 program ids decode to 32-byte base58 pubkeys.
- Token efficiency improved after the live loop. The focused Orca eval dropped from 106225 to 57687 input tokens after the skill instructions were changed to execute `position_health.py` directly instead of reading the script first.

## Improvements Made

- Added installed-project command guidance for `.agents/skills/solana-position-manager/scripts/position_health.py`.
- Added `orca_position_fetcher.py` for dependency-free, read-only Orca Whirlpool account discovery through Solana JSON-RPC.
- Tightened progressive loading guidance so normalized numeric snapshots run the helper before optional report-template loading.
- Added an explicit instruction not to read the helper script unless execution fails or the user asks to modify it.

## Residual Risk

- The positive protocol-backed fetcher eval uses a deterministic fake JSON-RPC server. Surfpool is still used for local RPC health/no-funds checks, but an offline Surfpool instance does not contain real Orca Whirlpool accounts unless seeded.
- The fetcher does not yet compute pooled token amounts from tick arrays; it emits range, fee, pool, mint, and liquidity fields and marks amounts incomplete.
- The skill remains intentionally read-only. Execution paths should continue to delegate transaction construction to protocol-specific skills after explicit user approval.
