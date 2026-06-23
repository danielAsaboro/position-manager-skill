#!/usr/bin/env python3
"""Regression tests for the skill evaluation workflow assets."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def fail(message: str) -> None:
    print(f"FAIL: {message}")
    sys.exit(1)


def load_json(path: Path) -> object:
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError as exc:
        fail(f"{path.relative_to(ROOT)} is not valid JSON: {exc}")


def check_eval_assertions() -> None:
    data = load_json(ROOT / "evals/evals.json")
    if not isinstance(data, dict):
        fail("evals/evals.json must be a JSON object")
    evals = data.get("evals")
    if not isinstance(evals, list) or not evals:
        fail("evals/evals.json must contain evals")

    for item in evals:
        eval_id = item.get("id", "<missing>")
        assertions = item.get("assertions")
        if not isinstance(assertions, list) or len(assertions) < 3:
            fail(f"eval {eval_id} must include at least 3 assertions")
        for assertion in assertions:
            if not isinstance(assertion, str) or not assertion.strip():
                fail(f"eval {eval_id} has a blank or non-string assertion")


def check_trigger_queries() -> None:
    path = ROOT / "evals/trigger-queries.json"
    queries = load_json(path)
    if not isinstance(queries, list) or len(queries) != 20:
        fail("evals/trigger-queries.json must contain exactly 20 queries")

    true_count = 0
    false_count = 0
    seen: set[str] = set()
    for index, item in enumerate(queries, start=1):
        if not isinstance(item, dict):
            fail(f"trigger query {index} must be an object")
        query = item.get("query")
        should_trigger = item.get("should_trigger")
        if not isinstance(query, str) or len(query.strip()) < 20:
            fail(f"trigger query {index} needs a realistic query string")
        if query in seen:
            fail(f"duplicate trigger query: {query}")
        seen.add(query)
        if should_trigger is True:
            true_count += 1
        elif should_trigger is False:
            false_count += 1
        else:
            fail(f"trigger query {index} should_trigger must be boolean")

    if true_count != 10 or false_count != 10:
        fail(f"trigger queries expected 10 positive and 10 negative, got {true_count}/{false_count}")


def check_workspace_scaffold() -> None:
    script = ROOT / "scripts/scaffold_eval_workspace.py"
    if not script.exists():
        fail("scripts/scaffold_eval_workspace.py is missing")

    with tempfile.TemporaryDirectory(prefix="position-manager-evals-") as tmp:
        workspace = Path(tmp)
        subprocess.run(
            [
                sys.executable,
                str(script),
                "--workspace",
                str(workspace),
                "--iteration",
                "1",
                "--skill-path",
                str(ROOT / "skill"),
                "--copy-skill-snapshot",
            ],
            check=True,
            capture_output=True,
            text=True,
        )

        iteration_dir = workspace / "iteration-1"
        if not iteration_dir.exists():
            fail("scaffold did not create iteration-1")
        snapshot = workspace / "skill-snapshot" / "SKILL.md"
        if not snapshot.exists():
            fail("scaffold did not create skill-snapshot/SKILL.md")

        eval_dirs = sorted(path for path in iteration_dir.iterdir() if path.is_dir())
        eval_count = len(load_json(ROOT / "evals/evals.json")["evals"])
        if len(eval_dirs) != eval_count:
            fail(f"scaffold created {len(eval_dirs)} eval dirs, expected {eval_count}")

        for eval_dir in eval_dirs:
            metadata = eval_dir / "eval_metadata.json"
            if not metadata.exists():
                fail(f"{eval_dir.name} missing eval_metadata.json")
            payload = load_json(metadata)
            if not payload.get("prompt") or not payload.get("assertions"):
                fail(f"{eval_dir.name} metadata missing prompt or assertions")
            for run_name in ("with_skill", "old_skill"):
                outputs = eval_dir / run_name / "outputs"
                if not outputs.exists():
                    fail(f"{eval_dir.name} missing {run_name}/outputs")


def check_aggregator() -> None:
    script = ROOT / "scripts/aggregate_eval_results.py"
    if not script.exists():
        fail("scripts/aggregate_eval_results.py is missing")

    with tempfile.TemporaryDirectory(prefix="position-manager-benchmark-") as tmp:
        iteration_dir = Path(tmp) / "iteration-1"
        eval_dir = iteration_dir / "eval-1-sample"
        for run_name, passed in (("with_skill", 2), ("old_skill", 1)):
            run_dir = eval_dir / run_name
            run_dir.mkdir(parents=True)
            assertions = [
                {"text": "A", "passed": index < passed, "evidence": "fixture"}
                for index in range(3)
            ]
            (run_dir / "grading.json").write_text(
                json.dumps({"assertion_results": assertions, "summary": {}}, indent=2)
            )
            (run_dir / "timing.json").write_text(
                json.dumps({"total_tokens": 1000 + passed, "duration_ms": 5000 + passed}, indent=2)
            )
        (eval_dir / "eval_metadata.json").write_text(
            json.dumps({"eval_id": 1, "eval_name": "sample", "assertions": ["A", "B", "C"]}, indent=2)
        )

        subprocess.run(
            [
                sys.executable,
                str(script),
                "--iteration-dir",
                str(iteration_dir),
                "--skill-name",
                "solana-position-manager",
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        benchmark = load_json(iteration_dir / "benchmark.json")
        summary = benchmark.get("run_summary", {})
        if summary.get("with_skill", {}).get("pass_rate", {}).get("mean") != 2 / 3:
            fail("aggregator computed wrong with_skill pass rate")
        if summary.get("delta", {}).get("pass_rate") != 1 / 3:
            fail("aggregator computed wrong pass-rate delta")
        if not (iteration_dir / "benchmark.md").exists():
            fail("aggregator did not write benchmark.md")


def main() -> None:
    check_eval_assertions()
    check_trigger_queries()
    check_workspace_scaffold()
    check_aggregator()
    print("PASS: eval workflow assets are valid")


if __name__ == "__main__":
    main()
