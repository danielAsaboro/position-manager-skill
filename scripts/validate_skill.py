#!/usr/bin/env python3
"""Validate the solana-position-manager skill package."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

REQUIRED_PATHS = [
    "README.md",
    "SUBMISSION.md",
    "LICENSE",
    "install.sh",
    "package.json",
    "package-lock.json",
    "skill/SKILL.md",
    "skill/package.json",
    "skill/agents/openai.yaml",
    "skill/references/position-workflow.md",
    "skill/references/protocols.md",
    "skill/references/risk-model.md",
    "skill/references/report-template.md",
    "skill/references/implementation-checklist.md",
    "skill/scripts/position_health.py",
    "skill/scripts/orca_position_fetcher.py",
    "skill/scripts/pool_protocol_registry.py",
    "skill/scripts/sdk_position_adapters.mjs",
    "scripts/test_orca_position_fetcher.py",
    "scripts/test_pool_protocol_registry.py",
    "scripts/test_sdk_adapters.py",
    "scripts/test_eval_workflow.py",
    "scripts/scaffold_eval_workspace.py",
    "scripts/aggregate_eval_results.py",
    "commands/analyze-lp-position.md",
    "commands/rebalance-lp-plan.md",
    "commands/monitor-lp-positions.md",
    "agents/clmm-position-manager.md",
    "rules/position-manager-readonly.md",
    "evals/evals.json",
    "evals/trigger-queries.json",
    "evals/README.md",
    "examples/orca-position-snapshot.json",
    "examples/meteora-dlmm-snapshot.json",
    "examples/meteora-damm-v2-snapshot.json",
    "examples/raydium-clmm-snapshot.json",
    "examples/raydium-cpmm-snapshot.json",
]

EXPECTED_STATUSES = {
    "examples/orca-position-snapshot.json": "near_edge",
    "examples/meteora-dlmm-snapshot.json": "out_of_range_high",
    "examples/meteora-damm-v2-snapshot.json": "in_range",
    "examples/raydium-clmm-snapshot.json": "in_range",
    "examples/raydium-cpmm-snapshot.json": "in_range",
}


def fail(message: str) -> None:
    print(f"FAIL: {message}")
    sys.exit(1)


def check_required_paths() -> None:
    missing = [path for path in REQUIRED_PATHS if not (ROOT / path).exists()]
    if missing:
        fail("missing required paths: " + ", ".join(missing))


def check_frontmatter() -> None:
    text = (ROOT / "skill/SKILL.md").read_text()
    match = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not match:
        fail("skill/SKILL.md missing YAML frontmatter")
    frontmatter = match.group(1)
    if "name: solana-position-manager" not in frontmatter:
        fail("frontmatter name must be solana-position-manager")
    if "description: Use when" not in frontmatter:
        fail("frontmatter description must start with Use when")
    if "TODO" in text or "[TODO" in text:
        fail("skill/SKILL.md still contains TODO placeholders")


def check_no_placeholders() -> None:
    checked_exts = {".md", ".py", ".json", ".yaml", ".yml", ".sh", ".mjs"}
    offenders: list[str] = []
    for path in ROOT.rglob("*"):
        if ".git" in path.parts or "node_modules" in path.parts or not path.is_file() or path.suffix not in checked_exts:
            continue
        if path.relative_to(ROOT) == Path("scripts/validate_skill.py"):
            continue
        text = path.read_text(errors="ignore")
        if "TODO" in text or "[TODO" in text:
            offenders.append(str(path.relative_to(ROOT)))
    if offenders:
        fail("placeholder text remains in: " + ", ".join(offenders))


def check_internal_reference_paths() -> None:
    skill_text = (ROOT / "skill/SKILL.md").read_text()
    refs = sorted(set(re.findall(r"`(references/[^`]+)`", skill_text)))
    missing = [ref for ref in refs if not (ROOT / "skill" / ref).exists()]
    if missing:
        fail("SKILL.md references missing files: " + ", ".join(missing))


def check_evals() -> None:
    data = json.loads((ROOT / "evals/evals.json").read_text())
    if data.get("skill_name") != "solana-position-manager":
        fail("evals/evals.json has wrong skill_name")
    evals = data.get("evals")
    if not isinstance(evals, list) or len(evals) < 3:
        fail("evals/evals.json must contain at least 3 eval prompts")
    for item in evals:
        if not item.get("prompt") or not item.get("expected_output"):
            fail("each eval must include prompt and expected_output")
        assertions = item.get("assertions")
        if not isinstance(assertions, list) or len(assertions) < 3:
            fail("each eval must include at least 3 assertions")
        for assertion in assertions:
            if not isinstance(assertion, str) or not assertion.strip():
                fail("eval assertions must be non-empty strings")


def check_trigger_queries() -> None:
    queries = json.loads((ROOT / "evals/trigger-queries.json").read_text())
    if not isinstance(queries, list) or len(queries) != 20:
        fail("evals/trigger-queries.json must contain exactly 20 queries")
    true_count = 0
    false_count = 0
    seen: set[str] = set()
    for item in queries:
        query = item.get("query") if isinstance(item, dict) else None
        should_trigger = item.get("should_trigger") if isinstance(item, dict) else None
        if not isinstance(query, str) or len(query.strip()) < 20:
            fail("each trigger query must contain a realistic query string")
        if query in seen:
            fail("trigger queries must be unique")
        seen.add(query)
        if should_trigger is True:
            true_count += 1
        elif should_trigger is False:
            false_count += 1
        else:
            fail("each trigger query should_trigger value must be boolean")
    if true_count != 10 or false_count != 10:
        fail(f"trigger queries expected 10 positive and 10 negative, got {true_count}/{false_count}")


def check_health_script() -> None:
    script = ROOT / "skill/scripts/position_health.py"
    for rel_path, expected_status in EXPECTED_STATUSES.items():
        result = subprocess.run(
            [sys.executable, str(script), str(ROOT / rel_path)],
            check=True,
            capture_output=True,
            text=True,
        )
        data = json.loads(result.stdout)
        if data.get("status") != expected_status:
            fail(f"{rel_path} expected status {expected_status}, got {data.get('status')}")
        if "recommendation" not in data or "metrics" not in data:
            fail(f"{rel_path} output missing recommendation or metrics")


def check_orca_fetcher_cli() -> None:
    script = ROOT / "skill/scripts/orca_position_fetcher.py"
    result = subprocess.run(
        [sys.executable, str(script), "--help"],
        check=True,
        capture_output=True,
        text=True,
    )
    if "Fetch Orca Whirlpool positions" not in result.stdout:
        fail("orca_position_fetcher.py help text is missing expected description")


def check_protocol_registry() -> None:
    script = ROOT / "skill/scripts/pool_protocol_registry.py"
    result = subprocess.run(
        [sys.executable, str(script), "--list"],
        check=True,
        capture_output=True,
        text=True,
    )
    data = json.loads(result.stdout)
    ids = {item.get("id") for item in data.get("protocols", [])}
    expected = {
        "orca-whirlpools",
        "raydium-clmm",
        "raydium-cpmm",
        "meteora-dlmm",
        "meteora-damm-v2",
    }
    if ids != expected or data.get("coverage_count") != 5:
        fail(f"protocol registry expected five protocols, got {sorted(ids)}")
    statuses = {item.get("id"): item.get("discovery_status") for item in data.get("protocols", [])}
    for protocol_id in expected - {"orca-whirlpools"}:
        if statuses.get(protocol_id) != "sdk_adapter_supported":
            fail(f"{protocol_id} should be sdk_adapter_supported")


def check_sdk_adapter() -> None:
    root_package = json.loads((ROOT / "package.json").read_text())
    skill_package = json.loads((ROOT / "skill/package.json").read_text())
    required_deps = {
        "@raydium-io/raydium-sdk-v2",
        "@meteora-ag/dlmm",
        "@meteora-ag/cp-amm-sdk",
        "@solana/web3.js",
    }
    for name, package in {"package.json": root_package, "skill/package.json": skill_package}.items():
        missing = required_deps - set(package.get("dependencies", {}))
        if missing:
            fail(f"{name} missing SDK deps: {sorted(missing)}")

    script = ROOT / "skill/scripts/sdk_position_adapters.mjs"
    result = subprocess.run(
        ["node", str(script), "--list"],
        check=True,
        capture_output=True,
        text=True,
    )
    data = json.loads(result.stdout)
    ids = {item.get("id") for item in data.get("protocols", [])}
    expected = {"raydium-clmm", "raydium-cpmm", "meteora-dlmm", "meteora-damm-v2"}
    if ids != expected:
        fail(f"sdk adapter expected four protocols, got {sorted(ids)}")

    if (ROOT / "node_modules").exists():
        result = subprocess.run(
            ["node", str(script), "--self-test"],
            check=True,
            capture_output=True,
            text=True,
        )
        data = json.loads(result.stdout)
        if data.get("ok") is not True:
            fail("sdk adapter self-test did not pass")


def main() -> None:
    check_required_paths()
    check_frontmatter()
    check_no_placeholders()
    check_internal_reference_paths()
    check_evals()
    check_trigger_queries()
    check_health_script()
    check_orca_fetcher_cli()
    check_protocol_registry()
    check_sdk_adapter()
    print("PASS: solana-position-manager skill package is valid")


if __name__ == "__main__":
    main()
