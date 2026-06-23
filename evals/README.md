# Eval Workflow

This folder follows the Agent Skills eval pattern: each test case is run once with the current skill and once against a baseline, then assertion grades and timing data are aggregated into a benchmark.

## Files

- `evals.json` contains output-quality eval prompts, expected output descriptions, optional input files, and objective assertions.
- `trigger-queries.json` contains 20 description-trigger checks: 10 prompts that should load the skill and 10 near-miss prompts that should not.
- `live-summary.json` records the earlier Surfpool-backed manual eval loop.

## Output Quality Evals

Scaffold a clean workspace for an iteration:

```bash
python3 scripts/scaffold_eval_workspace.py \
  --workspace /private/tmp/position-manager-evals \
  --iteration 1 \
  --skill-path skill \
  --copy-skill-snapshot
```

For each generated eval directory, run the task in a clean agent context using:

- `with_skill/run_instructions.md` for the current skill.
- `old_skill/run_instructions.md` for the baseline snapshot.

After each run, save:

- `outputs/` with the produced artifacts.
- `timing.json` with `total_tokens` and `duration_ms`.
- `grading.json` with `assertion_results`, `passed`, and concrete `evidence`.

Aggregate results:

```bash
python3 scripts/aggregate_eval_results.py \
  --iteration-dir /private/tmp/position-manager-evals/iteration-1 \
  --skill-name solana-position-manager
```

The aggregator writes `benchmark.json` and `benchmark.md` in the iteration directory.

## Trigger Evals

Use `trigger-queries.json` to check description precision. Each query should be run multiple times with observability enabled and marked as triggered only if the agent loads `solana-position-manager/SKILL.md`.

Pass criteria:

- Positive queries should trigger more than half the time.
- Negative near-miss queries should trigger less than half the time.
- If a negative query triggers, tighten the description boundary rather than adding a one-off keyword patch.

## Iteration Notes

When improving the skill, snapshot the previous version before editing and use `old_skill` as the baseline. Remove assertions that pass in both configurations without measuring skill value, and revise assertions that cannot be graded from concrete evidence.
