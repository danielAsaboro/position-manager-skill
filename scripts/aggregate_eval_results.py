#!/usr/bin/env python3
"""Aggregate eval grading and timing files into benchmark artifacts."""

from __future__ import annotations

import argparse
import json
import statistics
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text())


def assertion_results(grading: dict[str, Any]) -> list[dict[str, Any]]:
    for key in ("assertion_results", "assertions", "expectations"):
        value = grading.get(key)
        if isinstance(value, list):
            return [item for item in value if isinstance(item, dict)]
    return []


def run_stats(run_dir: Path) -> dict[str, Any] | None:
    grading_path = run_dir / "grading.json"
    if not grading_path.exists():
        return None
    grading = load_json(grading_path)
    assertions = assertion_results(grading)
    total = len(assertions)
    passed = sum(1 for item in assertions if item.get("passed") is True)
    pass_rate = passed / total if total else None

    timing_path = run_dir / "timing.json"
    tokens = None
    duration_ms = None
    if timing_path.exists():
        timing = load_json(timing_path)
        tokens = timing.get("total_tokens")
        duration_ms = timing.get("duration_ms")

    return {
        "run_dir": str(run_dir),
        "assertions_passed": passed,
        "assertions_total": total,
        "pass_rate": pass_rate,
        "total_tokens": tokens,
        "duration_ms": duration_ms,
    }


def numeric_values(records: list[dict[str, Any]], key: str) -> list[float]:
    values: list[float] = []
    for record in records:
        value = record.get(key)
        if isinstance(value, (int, float)):
            values.append(float(value))
    return values


def summarize(records: list[dict[str, Any]]) -> dict[str, Any]:
    def metric(key: str, divisor: float = 1.0) -> dict[str, Any]:
        values = [value / divisor for value in numeric_values(records, key)]
        if not values:
            return {"mean": None, "stddev": None}
        return {
            "mean": statistics.fmean(values),
            "stddev": statistics.pstdev(values) if len(values) > 1 else 0.0,
        }

    return {
        "completed_runs": len(records),
        "pass_rate": metric("pass_rate"),
        "time_seconds": metric("duration_ms", divisor=1000.0),
        "tokens": metric("total_tokens"),
    }


def mean_delta(left: dict[str, Any], right: dict[str, Any], metric_name: str) -> float | None:
    left_mean = left.get(metric_name, {}).get("mean")
    right_mean = right.get(metric_name, {}).get("mean")
    if isinstance(left_mean, (int, float)) and isinstance(right_mean, (int, float)):
        return left_mean - right_mean
    return None


def find_baseline(eval_dir: Path, preferred: str | None) -> str | None:
    if preferred and (eval_dir / preferred).exists():
        return preferred
    for name in ("old_skill", "without_skill"):
        if (eval_dir / name).exists():
            return name
    return None


def aggregate(iteration_dir: Path, skill_name: str, baseline: str | None) -> dict[str, Any]:
    eval_records: list[dict[str, Any]] = []
    with_skill_records: list[dict[str, Any]] = []
    baseline_records: list[dict[str, Any]] = []
    baseline_name = baseline

    for eval_dir in sorted(path for path in iteration_dir.iterdir() if path.is_dir()):
        metadata_path = eval_dir / "eval_metadata.json"
        metadata = load_json(metadata_path) if metadata_path.exists() else {}
        current_baseline = find_baseline(eval_dir, baseline_name)
        if baseline_name is None:
            baseline_name = current_baseline

        with_skill = run_stats(eval_dir / "with_skill")
        baseline_stats = run_stats(eval_dir / current_baseline) if current_baseline else None
        if with_skill:
            with_skill_records.append(with_skill)
        if baseline_stats:
            baseline_records.append(baseline_stats)

        eval_records.append(
            {
                "eval_dir": eval_dir.name,
                "eval_id": metadata.get("eval_id"),
                "eval_name": metadata.get("eval_name"),
                "with_skill": with_skill,
                current_baseline or "baseline_missing": baseline_stats,
            }
        )

    with_summary = summarize(with_skill_records)
    baseline_summary = summarize(baseline_records)
    baseline_key = baseline_name or "baseline"
    benchmark = {
        "skill_name": skill_name,
        "iteration_dir": str(iteration_dir),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "eval_count": len(eval_records),
        "run_summary": {
            "with_skill": with_summary,
            baseline_key: baseline_summary,
            "delta": {
                "pass_rate": mean_delta(with_summary, baseline_summary, "pass_rate"),
                "time_seconds": mean_delta(with_summary, baseline_summary, "time_seconds"),
                "tokens": mean_delta(with_summary, baseline_summary, "tokens"),
            },
        },
        "evals": eval_records,
    }
    return benchmark


def write_markdown(path: Path, benchmark: dict[str, Any]) -> None:
    summary = benchmark["run_summary"]
    baseline_key = next(key for key in summary if key not in {"with_skill", "delta"})

    def fmt(value: Any) -> str:
        if value is None:
            return "n/a"
        if isinstance(value, float):
            return f"{value:.4g}"
        return str(value)

    lines = [
        f"# Eval Benchmark: {benchmark['skill_name']}",
        "",
        f"Iteration: `{benchmark['iteration_dir']}`",
        f"Generated: `{benchmark['generated_at']}`",
        "",
        "| Run | Completed | Pass Rate | Seconds | Tokens |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for run_name in ("with_skill", baseline_key):
        run = summary[run_name]
        lines.append(
            "| {run} | {completed} | {pass_rate} | {seconds} | {tokens} |".format(
                run=run_name,
                completed=run["completed_runs"],
                pass_rate=fmt(run["pass_rate"]["mean"]),
                seconds=fmt(run["time_seconds"]["mean"]),
                tokens=fmt(run["tokens"]["mean"]),
            )
        )
    delta = summary["delta"]
    lines.extend(
        [
            "",
            "## Delta",
            "",
            f"- Pass rate: {fmt(delta['pass_rate'])}",
            f"- Seconds: {fmt(delta['time_seconds'])}",
            f"- Tokens: {fmt(delta['tokens'])}",
            "",
        ]
    )
    path.write_text("\n".join(lines))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Aggregate eval iteration results")
    parser.add_argument("--iteration-dir", required=True, help="Path to iteration-N directory")
    parser.add_argument("--skill-name", required=True, help="Skill name for benchmark metadata")
    parser.add_argument("--baseline", choices=("old_skill", "without_skill"), help="Baseline directory name")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    iteration_dir = Path(args.iteration_dir).resolve()
    if not iteration_dir.exists():
        raise SystemExit(f"iteration directory does not exist: {iteration_dir}")
    benchmark = aggregate(iteration_dir, args.skill_name, args.baseline)
    (iteration_dir / "benchmark.json").write_text(json.dumps(benchmark, indent=2) + "\n")
    write_markdown(iteration_dir / "benchmark.md", benchmark)
    print(json.dumps({"benchmark": str(iteration_dir / "benchmark.json")}, indent=2))


if __name__ == "__main__":
    main()
