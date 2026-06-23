#!/usr/bin/env python3
"""Create an Agent Skills style eval workspace for this skill."""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def slugify(value: object, fallback: str) -> str:
    text = str(value or fallback).lower()
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text[:64].strip("-") or fallback


def read_evals(path: Path) -> dict:
    data = json.loads(path.read_text())
    if not isinstance(data, dict) or not isinstance(data.get("evals"), list):
        raise SystemExit(f"{path} must contain an evals list")
    return data


def copy_inputs(files: list[str], destination: Path) -> list[str]:
    copied: list[str] = []
    for rel_file in files:
        source = ROOT / rel_file
        if not source.exists():
            raise SystemExit(f"eval input file does not exist: {rel_file}")
        target = destination / rel_file
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
        copied.append(str(target))
    return copied


def build_run_instruction(
    *,
    skill_path: Path | None,
    prompt: str,
    files: list[str],
    output_dir: Path,
    run_label: str,
) -> str:
    lines = [
        "Execute this eval run in a clean agent context.",
        f"- Run label: {run_label}",
    ]
    if skill_path is not None:
        lines.append(f"- Skill path: {skill_path}")
    else:
        lines.append("- Skill path: none; this is the baseline without the skill.")
    lines.extend(
        [
            f"- Task: {prompt}",
            f"- Input files: {', '.join(files) if files else 'none'}",
            f"- Save outputs to: {output_dir}",
            "- After completion, write timing.json with total_tokens and duration_ms.",
            "- Grade assertions into grading.json using concrete evidence.",
        ]
    )
    return "\n".join(lines) + "\n"


def scaffold(args: argparse.Namespace) -> dict:
    evals_path = Path(args.evals_file)
    if not evals_path.is_absolute():
        evals_path = ROOT / evals_path
    eval_data = read_evals(evals_path)
    workspace = Path(args.workspace).resolve()
    iteration_dir = workspace / f"iteration-{args.iteration}"
    skill_path = Path(args.skill_path).resolve()
    baseline_name = args.baseline

    workspace.mkdir(parents=True, exist_ok=True)
    iteration_dir.mkdir(parents=True, exist_ok=True)

    snapshot_path = None
    if args.copy_skill_snapshot:
        snapshot_path = workspace / "skill-snapshot"
        shutil.copytree(skill_path, snapshot_path, dirs_exist_ok=True)

    created: list[str] = []
    for item in eval_data["evals"]:
        eval_id = item.get("id")
        slug = slugify(item.get("name") or item.get("prompt"), f"eval-{eval_id}")
        eval_dir = iteration_dir / f"eval-{eval_id}-{slug}"
        files = item.get("files", [])
        if not isinstance(files, list):
            raise SystemExit(f"eval {eval_id} files must be a list")

        with_skill_outputs = eval_dir / "with_skill" / "outputs"
        baseline_outputs = eval_dir / baseline_name / "outputs"
        inputs_dir = eval_dir / "inputs"
        with_skill_outputs.mkdir(parents=True, exist_ok=True)
        baseline_outputs.mkdir(parents=True, exist_ok=True)
        copied_files = copy_inputs(files, inputs_dir) if files else []

        metadata = {
            "skill_name": eval_data.get("skill_name"),
            "eval_id": eval_id,
            "eval_name": slug,
            "prompt": item.get("prompt"),
            "expected_output": item.get("expected_output"),
            "files": files,
            "copied_files": copied_files,
            "assertions": item.get("assertions", []),
            "baseline": baseline_name,
            "with_skill_output_dir": str(with_skill_outputs),
            "baseline_output_dir": str(baseline_outputs),
        }
        (eval_dir / "eval_metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")
        (eval_dir / "with_skill" / "run_instructions.md").write_text(
            build_run_instruction(
                skill_path=skill_path,
                prompt=item.get("prompt", ""),
                files=copied_files,
                output_dir=with_skill_outputs,
                run_label="with_skill",
            )
        )
        baseline_skill_path = snapshot_path if baseline_name == "old_skill" and snapshot_path else None
        (eval_dir / baseline_name / "run_instructions.md").write_text(
            build_run_instruction(
                skill_path=baseline_skill_path,
                prompt=item.get("prompt", ""),
                files=copied_files,
                output_dir=baseline_outputs,
                run_label=baseline_name,
            )
        )
        created.append(str(eval_dir))

    summary = {
        "workspace": str(workspace),
        "iteration_dir": str(iteration_dir),
        "skill_snapshot": str(snapshot_path) if snapshot_path else None,
        "baseline": baseline_name,
        "eval_count": len(created),
        "eval_dirs": created,
    }
    print(json.dumps(summary, indent=2))
    return summary


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Scaffold an eval iteration workspace")
    parser.add_argument("--workspace", required=True, help="Directory that will contain iteration-N results")
    parser.add_argument("--iteration", required=True, type=int, help="Iteration number to create")
    parser.add_argument("--skill-path", default=str(ROOT / "skill"), help="Current skill directory")
    parser.add_argument("--evals-file", default="evals/evals.json", help="Path to evals.json")
    parser.add_argument(
        "--baseline",
        default="old_skill",
        choices=("old_skill", "without_skill"),
        help="Baseline run directory name",
    )
    parser.add_argument(
        "--copy-skill-snapshot",
        action="store_true",
        help="Copy --skill-path to workspace/skill-snapshot for old_skill comparisons",
    )
    return parser.parse_args()


def main() -> None:
    scaffold(parse_args())


if __name__ == "__main__":
    main()
