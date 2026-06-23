# Solana Position Manager Skill

Read-only LP position management skill for five Solana LP surfaces: Orca Whirlpools, Raydium CLMM, Raydium CPMM, Meteora DLMM, and Meteora DAMM v2.

## Problem

Solana LPs and builders often know how to open a position, but not how to operate it safely afterward. The hard recurring work is deciding whether to hold, harvest, compound, widen, shift, split, reduce, or exit based on range status, fees, IL, volatility, stale data, and execution cost.

Existing protocol skills are useful for protocol-specific SDK calls. This skill sits above them as the cross-protocol position manager: it normalizes position data, produces health reports, designs monitoring bots, and adds guardrails before any rebalance transaction is built.

## What It Includes

- `skill/SKILL.md` - Progressive entry point and routing hub
- `skill/references/position-workflow.md` - Health report and rebalance workflow
- `skill/references/protocols.md` - Five-protocol field map and adapter guidance
- `skill/references/risk-model.md` - Range, fee, IL, and stale-data scoring guidance
- `skill/references/report-template.md` - Standard report format
- `skill/references/implementation-checklist.md` - Bot design, storage, tests, and guardrails
- `skill/scripts/position_health.mjs` - Dependency-free health scoring script for normalized snapshots
- `skill/scripts/orca_position_fetcher.mjs` - Dependency-free read-only Orca Whirlpool position discovery via JSON-RPC
- `skill/scripts/pool_protocol_registry.mjs` - Five-protocol registry for discovery status, SDK surfaces, and normalized fields
- `skill/scripts/sdk_position_adapters.mjs` - SDK-backed read-only adapters for Raydium CLMM/CPMM and Meteora DLMM/DAMM v2
- `package.json` and `package-lock.json` - pinned SDK dependency layer for adapter tests and local execution
- `commands/` - Slash-command prompts for analysis, rebalance planning, and monitoring
- `agents/clmm-position-manager.md` - Specialist agent role
- `rules/position-manager-readonly.md` - Safety rule for analysis-before-execution
- `examples/` - Sample snapshots for all five supported LP surfaces
- `evals/evals.json` - Skill evaluation prompts
- `evals/trigger-queries.json` - Description-trigger eval queries
- `evals/README.md` - Eval workflow, workspace, grading, and benchmark instructions
- `EVAL_REPORT.md` and `evals/live-summary.json` - Live Surfpool-backed eval results

## Install

For Codex-style `.agents` projects:

```bash
./install.sh --agents
```

For Claude Code `.claude` projects:

```bash
./install.sh --claude
```

For a custom target:

```bash
./install.sh --path /path/to/project/.agents
```

The installer copies `skill/` into `skills/solana-position-manager`, copies the lockfile for reproducible SDK installs, and copies optional commands, agents, and rules unless `--no-extras` is passed.

The SDK adapters need Node dependencies. From this repository run:

```bash
npm install
npm run sdk:self-test
```

From an installed skill directory run:

```bash
cd .agents/skills/solana-position-manager
npm install
npm run sdk:self-test
```

## Usage

Ask for tasks like:

- "Analyze this Orca Whirlpool position and tell me whether to hold, compound, or widen."
- "Design a bot that monitors Orca, Raydium CLMM/CPMM, and Meteora DLMM/DAMM v2 positions across wallets."
- "Audit this tight-range DLMM strategy and list the guardrails before I automate it."

Run the bundled health script against a normalized snapshot:

```bash
node skill/scripts/position_health.mjs examples/orca-position-snapshot.json --pretty
```

Discover Orca Whirlpool positions from a wallet or position id through read-only JSON-RPC:

```bash
node skill/scripts/orca_position_fetcher.mjs \
  --rpc http://127.0.0.1:8910 \
  --owner <WALLET_ADDRESS> \
  --cluster localnet \
  --check-health \
  --pretty
```

The fetcher outputs normalized snapshots with range and fee fields. Pooled token amounts are marked incomplete until full tick-array liquidity math is added.

List the five supported protocol surfaces and adapter status:

```bash
node skill/scripts/pool_protocol_registry.mjs --list --pretty
node skill/scripts/sdk_position_adapters.mjs --list --pretty
node skill/scripts/sdk_position_adapters.mjs --self-test --pretty
```

Fetch non-Orca positions through installed SDKs:

```bash
node skill/scripts/sdk_position_adapters.mjs --protocol raydium-clmm --rpc <RPC_URL> --owner <WALLET_ADDRESS> --pretty
node skill/scripts/sdk_position_adapters.mjs --protocol raydium-cpmm --rpc <RPC_URL> --pool <POOL_ADDRESS> --pretty
node skill/scripts/sdk_position_adapters.mjs --protocol meteora-dlmm --rpc <RPC_URL> --owner <WALLET_ADDRESS> --pool <POOL_ADDRESS> --pretty
node skill/scripts/sdk_position_adapters.mjs --protocol meteora-damm-v2 --rpc <RPC_URL> --owner <WALLET_ADDRESS> --pretty
```

## Error Handling

Helper scripts return structured JSON on failure so the agent can tell the user exactly what broke instead of hanging or inventing data:

```json
{
  "ok": false,
  "status": "error",
  "script": "orca_position_fetcher.mjs",
  "operation": "fetch_orca_positions",
  "read_only": true,
  "error_code": "RPC_REQUEST_FAILED",
  "message": "RPC request failed: fetch failed",
  "remediation": "Check the RPC URL, network access, local simulator health, and commitment. Report this read-only blocker to the user instead of fabricating position data.",
  "details": {
    "rpc": "http://127.0.0.1:8910"
  }
}
```

Agents should surface the command attempted, `error_code`, message, remediation, and required public data or environment fix. They should not retry indefinitely, request private keys, or produce a confident rebalance recommendation after a failed data fetch.

## Validation

```bash
npm install
npm run sdk:self-test
npm run validate
bash -n install.sh
node --check skill/scripts/position_health.mjs
node --check skill/scripts/orca_position_fetcher.mjs
node --check skill/scripts/pool_protocol_registry.mjs
node --check scripts/validate_skill.mjs
npm test
npm run test:fetcher
```

The validator checks required files, frontmatter, placeholder text, eval assertions, trigger queries, internal references, and expected health verdicts for all examples.

Live evaluation notes are in `EVAL_REPORT.md`. The focused Orca health-report eval selected the skill, verified Surfpool RPC health, and dropped from 106225 to 57687 input tokens after the progressive-loading guidance was tightened.

To scaffold a formal eval iteration:

```bash
node scripts/scaffold_eval_workspace.mjs \
  --workspace /private/tmp/position-manager-evals \
  --iteration 1 \
  --skill-path skill \
  --copy-skill-snapshot
node scripts/aggregate_eval_results.mjs \
  --iteration-dir /private/tmp/position-manager-evals/iteration-1 \
  --skill-name solana-position-manager
```

## Safety Posture

This skill is read-only by default. It should not ask for private keys, produce signing transactions, or enable automated rebalancing without explicit user approval and a separate protocol-specific execution path.

## License

MIT. See `LICENSE`.
